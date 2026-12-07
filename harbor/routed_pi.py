"""Harbor agent: Harbor's built-in Pi adapter plus the routed-harness plugin.

Usage (configuration Best):

    PYTHONPATH=harbor harbor run -a routed_pi:RoutedPi -m router/auto --ak version=1.8.0 \
        --skip-credential-checks --ae ANTHROPIC_API_KEY=... --ae OPENAI_API_KEY=... ...

Everything else is Harbor's `harbor.agents.installed.pi.Pi`: the same install, the same
`pi --print --mode json` command, the same session and trajectory handling. This class only

1. uploads the plugin (src/, policy/, package.json and its one runtime dependency, yaml) to
   /installed-agent/routed-harness and links it into Pi's global extensions directory, where Pi
   discovers it through package.json's `pi.extensions` field;
2. sets the router's environment for the run: where to write decision records (inside the
   agent logs directory, so Harbor downloads them with the trial), the task id, and the Pi and
   Harbor versions, which the plugin writes into its `session_start` trace record as proof
   that it was loaded in this Harbor run.

Configurations A and B use Harbor's stock `pi` agent with no plugin.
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
# Provider keys the router may need (it calls models from more than one provider). Forwarded from
# the host environment at run time; never passed with --ae, which Harbor records in config.json.
FORWARD_KEYS = ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GEMINI_API_KEY", "DEEPSEEK_API_KEY")


def _harbor_version() -> str:
    try:
        from importlib.metadata import version

        return version("harbor")
    except Exception:  # pragma: no cover
        return "unknown"


class RoutedPi(Pi):
    @staticmethod
    @override
    def name() -> str:
        return "pi"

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
        if (REPO / "harbor" / "extra").exists():
            # Smoke test only: load the scripted mock provider as a second global extension.
            await self.exec_as_agent(
                environment,
                command=(
                    f"for f in {REMOTE_PLUGIN}/extra/*.ts; do ln -sfn \"$f\" ~/.pi/agent/extensions/; "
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
        router_env.update({k: os.environ[k] for k in FORWARD_KEYS if os.environ.get(k)})
        with environment.scoped_exec_env(router_env):
            await super().run(instruction, environment, context)
