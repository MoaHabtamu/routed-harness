# routed-harness

A model router for the [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) coding agent. Before each LLM call, and for each sub-task handed to a fresh context, it decides which model and how much reasoning effort does the next piece of work. Decision engines only advise; a policy a non-engineer can read ([`POLICY.md`](POLICY.md)) decides. Every switch is priced against the warm prompt cache before it happens, every decision is logged with the tokens the provider reported and their cost at list price, and one command switches it off. The production pool is two models: GPT-6.2 Sol through a Codex plan (strong) and Muse Ember 1.1 directly through Meta's Model API at `dev.meta.ai` (cheap).

| | |
|---|---|
| Pi | **1.8.0** (`@earendil-works/pi-coding-agent@1.8.0`) |
| Harbor | **0.28.0**; agent adapter `harbor.agents.installed.pi.Pi`, subclassed in [`harbor/routed_pi.py`](harbor/routed_pi.py) (`PoolPi` for A and B, `RoutedPi` for Best) |
| Benchmark | SWE-rebench via Harbor (`swe-rebench/swe-rebench-leaderboard`) |
| Node | ≥ 22.19 (Pi's requirement) |

## Install into the pinned Pi

```bash
npm install -g @earendil-works/pi-coding-agent@1.8.0 && git clone https://github.com/MoaHabtamu/routed-harness.git routed-harness && cd routed-harness && npm ci --omit=dev && pi install "$PWD"
```

Then in Pi: `/model router/auto` (or start Pi with `pi --model router/auto`).

The production pool needs both models available to Pi: sign in to the Codex plan with `/login` (stored in `~/.pi/agent/auth.json`), add Ember 1.1 to Pi's `meta` provider by copying [`policy/models.json`](policy/models.json) to `~/.pi/agent/models.json` (or merging it into yours), and set `META_API_KEY` (from `dev.meta.ai`, in your environment or `.env`). [`scripts/real-smoke.sh`](scripts/real-smoke.sh) runs one small task this way in a container.

| Command | What it does |
|---|---|
| `/route` | Explains the latest 5 decisions in plain words (`/route 10` for 10) |
| `/route off` | Switches routing off and pins Pi to the policy's pinned model. `PI_ROUTER=off` does the same at startup. If the pinned model cannot be selected, routing continues (`KNOWN_GAPS.md` 41) |
| `/route on` | Back to `router/auto` |
| `/route receipt` | The receipt so far, cumulative over the Pi session: model mix, cost, cache hit rate, estimated cost if pinned |
| `/route status` | Routing on/off, engine, the model of the last router decision, spend, trace file |
| `/route engine rules\|logistic\|llm` | Swaps the decision engine; the policy is unchanged |

| Environment | Default |
|---|---|
| `PI_ROUTER_POLICY` | `policy/policy.yaml` |
| `PI_ROUTER_ENGINE` | `rules` |
| `PI_ROUTER_TRACE_DIR` | `~/.pi/router/traces` (one JSONL file per session) |
| `PI_ROUTER` | `off` disables routing |

## Run a configuration through Harbor

```bash
scripts/run-config.sh A    HELDOUT.md     # Pi pinned to the strong model, default effort
scripts/run-config.sh B    HELDOUT.md     # Pi pinned to the cheap model
scripts/run-config.sh Best HELDOUT.md     # Pi + this plugin on router/auto
python3 scripts/collect_traces.py && python3 scripts/results.py && scripts/check-secrets.sh
python3 scripts/estimate_check.py   # switch-economics figures in CLAIMS.md, from traces/
python3 scripts/scan_failures.py runs/Best evidence/tuning-batch/Best evidence/tuning-batch/failed-402/Best evidence/harbor-jobs   # S1–S4 counts in FAILURES.md
```

API keys come from `.env` or the environment. They are never passed with `--ae`, because Harbor writes `--ae` values into its job files in plain text.

## Tests

```bash
npm test                      # unit tests: cost model, policy rules, features (no Pi, no keys)
scripts/integration.sh all    # real Pi 1.8.0 in a container, no network, scripted provider
scripts/harbor-smoke.sh       # real Harbor run of configuration Best on a one-file task, no keys
```

## Layout

`src/index.ts` (Pi glue: virtual model, events, `/route`, sub-task tool) · `src/policy/` (policy file loader and `decide()`) · `src/engines/` · `src/economics.ts` (switch-cost model) · `src/features.ts` (session signals) · `src/trace.ts`, `src/receipt.ts`, `src/explain.ts` · `harbor/` · `scripts/` · `interim/` (Sim Hours world) · `evidence/` (run files of the non-held-out runs that FAILURES.md, CLAIMS.md and KNOWN_GAPS.md cite: tuning batch, Meta 402 cutoff, 8–9 December live checks, Sol-at-high diagnostic, 8 December real-provider smoke runs, and the held-out base-commit dates; one leaked key redacted, Codex login file removed) · [`DESIGN.md`](DESIGN.md) · [`KNOWN_GAPS.md`](KNOWN_GAPS.md).

## Credits and what is ours

- **Pi's `subagent` example extension** (`examples/extensions/subagent/index.ts`, MIT, in the Pi package): the way [`src/subtask.ts`](src/subtask.ts) spawns a child `pi --mode json -p --no-session` and reads `message_end` events follows it, including the Pi-invocation helper. The spec format, model choice, `-ne` isolation, usage accounting and trace records are ours.
- **Pi's `jev-router` example and `pi-jev-router` 0.5.0**: read for the virtual-model API (`registerVirtualModel`, `route()`, router state). No code copied.
- **The mock provider** in `test/fixtures/` uses the stream helpers shown in Pi's `custom-provider-anthropic` example.
- Everything else in `src/`, `scripts/`, `harbor/` and `test/` was written for this project, with an AI coding agent, and reviewed by the author.
