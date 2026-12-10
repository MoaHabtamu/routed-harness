"""Harbor agents: Harbor's built-in Pi adapter with pool credentials/models (PoolPi for A and B)
and with the routed-harness plugin (RoutedPi for Best).

Usage:

    # Configuration A / B (stock Pi, no router plugin, with pool models.json + Codex login):
    PYTHONPATH=harbor harbor run -a routed_pi:PoolPi -m openai-codex/gpt-6.2-sol \
        --ak version=1.8.0 --skip-credential-checks ...

    # Configuration Best (Pi + routed-harness plugin on router/auto):
    PYTHONPATH=harbor harbor run -a routed_pi:RoutedPi -m router/auto \
        --ak version=1.8.0 --skip-credential-checks ...

Everything else is Harbor's `harbor.agents.installed.pi.Pi`: the same install, the same
`pi --print --mode json` command, the same session and trajectory handling.

- `PoolPi` (A and B) only uploads `policy/models.json` (so Pi knows `meta/muse-ember-1.1`),
  uploads the host's Pi login (`$PI_AUTH_FILE` or `~/.pi/agent/auth.json`, mode 600, outside the
  logs directory) when present, and forwards provider API keys at run time via
  `scoped_exec_env` (never `--ae`, which Harbor writes into config.json).
- `RoutedPi` (Best) extends `PoolPi` by uploading the plugin (src/, policy/, package.json and
  its one runtime dependency, yaml) to /installed-agent/routed-harness, symlinking it into Pi's
  global extensions directory, and setting the router's trace/metadata environment variables.
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from typing import override

from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

REPO = Path(__file__).resolve().parent.parent
REMOTE_PLUGIN = "/installed-agent/routed-harness"
ADAPTER = "harbor.agents.installed.pi.Pi via harbor/routed_pi.py:RoutedPi"
# Provider keys the router or pool models may need. Forwarded from the host environment at run
# time; never passed with --ae, which Harbor records in config.json.
FORWARD_KEYS = (
    "META_API_KEY",
    "ANTHROPIC_API_KEY",
    "OPENAI_API_KEY",
    "OPENROUTER_API_KEY",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
)


def _harbor_version() -> str:
    try:
        from importlib.metadata import version

        return version("harbor")
    except Exception:  # pragma: no cover
        return "unknown"


class PoolPi(Pi):
    """Harbor's stock Pi agent with policy/models.json, optional Codex auth.json, and forwarded keys.

    Loads no router plugin; used for configurations A and B on the production pool.
    """

    @staticmethod
    @override
    def name() -> str:
        return "pi"

    async def _install_pool_config(self, environment: BaseEnvironment) -> None:
        await self.exec_as_agent(
            environment,
            command="mkdir -p ~/.pi/agent /tmp/harbor-pi-agent && chmod 700 ~/.pi/agent /tmp/harbor-pi-agent",
        )
        models_file = REPO / "policy" / "models.json"
        if models_file.exists():
            await self._upload_config_text(
                environment,
                content=models_file.read_text(encoding="utf-8"),
                remote_path="/tmp/harbor-pi-agent/models.json",
                filename="models.json",
            )
            await self.exec_as_agent(
                environment,
                command="cp /tmp/harbor-pi-agent/models.json ~/.pi/agent/models.json && chmod 600 ~/.pi/agent/models.json",
            )
        auth_file = Path(os.environ.get("PI_AUTH_FILE") or (Path.home() / ".pi" / "agent" / "auth.json"))
        if auth_file.is_file():
            await self._upload_config_text(
                environment,
                content=auth_file.read_text(encoding="utf-8"),
                remote_path="/tmp/harbor-pi-agent/auth.json",
                filename="auth.json",
            )
            await self.exec_as_agent(
                environment,
                command="cp /tmp/harbor-pi-agent/auth.json ~/.pi/agent/auth.json && chmod 600 ~/.pi/agent/auth.json",
            )

    @override
    async def configure(self, environment: BaseEnvironment) -> None:
        await super().configure(environment)
        await self._install_pool_config(environment)

    def _forwarded_key_env(self) -> dict[str, str]:
        return {k: os.environ[k] for k in FORWARD_KEYS if os.environ.get(k)}

    @override
    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        with environment.scoped_exec_env(self._forwarded_key_env()):
            await super().run(instruction, environment, context)


class RoutedPi(PoolPi):
    def _stage_plugin(self, dest: Path) -> None:
        dest.mkdir(parents=True)
        shutil.copytree(REPO / "src", dest / "src")
        shutil.copytree(REPO / "policy", dest / "policy")
        shutil.copy(REPO / "package.json", dest / "package.json")
        shutil.copytree(REPO / "node_modules" / "yaml", dest / "node_modules" / "yaml")
        extra = REPO / "harbor" / "extra"
        if extra.exists():  # test-only fixtures (e.g. the mock provider for the smoke task)
            shutil.copytree(extra, dest / "extra")

    @override
    async def configure(self, environment: BaseEnvironment) -> None:
        await super().configure(environment)
        with tempfile.TemporaryDirectory(prefix="routed-harness-") as tmp:
            stage = Path(tmp) / "routed-harness"
            self._stage_plugin(stage)
            await environment.upload_dir(stage, REMOTE_PLUGIN)
        await self.exec_as_root(environment, command=f"chmod -R a+rX {REMOTE_PLUGIN}")
        # Global extension directory of the agent user, and Harbor's isolated config dir
        # (used when Harbor writes models.json or MCP config).
        await self.exec_as_agent(
            environment,
            command=(
                "mkdir -p ~/.pi/agent/extensions /tmp/harbor-pi-agent/extensions && "
                f"ln -sfn {REMOTE_PLUGIN} ~/.pi/agent/extensions/routed-harness && "
                f"ln -sfn {REMOTE_PLUGIN} /tmp/harbor-pi-agent/extensions/routed-harness"
            ),
        )
        extra = REPO / "harbor" / "extra"
        if extra.exists() and list(extra.glob("*.ts")):
            # Smoke test only: load the scripted mock provider as a second global extension.
            await self.exec_as_agent(
                environment,
                command=(
                    f"for f in {REMOTE_PLUGIN}/extra/*.ts; do [ -e \"$f\" ] || continue; "
                    "ln -sfn \"$f\" ~/.pi/agent/extensions/; "
                    "ln -sfn \"$f\" /tmp/harbor-pi-agent/extensions/; done"
                ),
            )

    @override
    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        router_env = {
            "PI_ROUTER_TRACE_DIR": f"{self.environment_logs_dir}/router-traces",
            "PI_ROUTER_TASK_ID": self.logs_dir.parent.name,
            "PI_ROUTER_PI_VERSION": self.version() or "unknown",
            "PI_ROUTER_HARBOR_VERSION": _harbor_version(),
            "PI_ROUTER_ADAPTER": ADAPTER,
        }
        with environment.scoped_exec_env(router_env):
            await super().run(instruction, environment, context)
