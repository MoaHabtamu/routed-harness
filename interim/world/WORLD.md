# World: Copperline's agent platform, December 2026

Copperline is a payments company in Toronto with 220 engineers. Most coding work runs through the Pi coding agent (1.8.0). The internal tooling team ships Pi with one plugin, **routed-harness**. The plugin picks the model and reasoning effort for every LLM call and for every sub-task. This file describes the platform the way the people who run it see it. Scenario files (`S1-*.md` to `S4-*.md`) refer back to the names here. Mechanisms are cited by alias in [`../SOURCES.md`](../SOURCES.md).

## People and what they own

| Person | Role | Owns | Reachable through |
|---|---|---|---|
| Amara Nwosu | Tooling team lead | Pi distribution, plugin roadmap, final say on `policy.yaml` merges | #agent-tooling |
| Tomás Ferreira | Plugin maintainer, tooling on-call (primary) | `src/` of routed-harness: engines, `decide.ts`, traces, `/route` | PagerDuty "agent-tooling", business hours |
| Lin Zhao | FinOps analyst | The **Agent Spend** dashboard, the per-task budget figure ($3.00) | #finops |
| Rafael Duarte | Security engineer | `sensitive_paths` in the policy, the weekly audit of agent-authored changes under `payments/` and `auth/` | #sec-review |
| Jonah Becker | Platform Infra | Provider org accounts (Anthropic, OpenAI), team-scoped API keys in Vault, provider rate limits | #platform-infra |
| Priyanka Shah | Engineer, Payments platform | A daily Pi user on `ledger-service`; files most routing complaints | — |

`policy.yaml` changes need a pull request approved by tooling (Amara or Tomás). Changes to `sensitive_paths` also need Security (Rafael). Every policy change must attach the output of `scripts/replay.ts` run over last week's traces. Replay runs offline, so the candidate policy must give each model's `price:` (the tooling team keeps a copy of the policy with catalog prices filled in for this).

## Pi as Copperline runs it

- Pi 1.8.0, installed per laptop and in CI images. Engineers start `pi` in a repo checkout. The default model is the router's virtual model `router/auto`.
- Pi rebuilds the request from the session transcript on every call. Bash tool results carry `isError: true` for any non-zero exit (Pi source, `tools/bash.js`).
- **Compaction** is on, with Pi's default 16,384 reserve tokens. The summary request goes through the router as a `direct` request, which the policy sends to `compaction.summary_tier: mid`. When a request would exceed the model's context window minus the reserve, Pi summarises older turns before sending. Under a virtual model, Pi runs this check against the model `route()` returned, after the router has decided (Pi source, `agent-session.js`).
- **Cache warming** is on (`cacheWarming: "idle"`). During long tool runs and idle periods, Pi re-sends the latest request to the physical model that served it, to keep the provider cache alive. These refreshes do not go through the router. Only models with a cache lifetime in Pi's catalog are eligible, so in this pool only Opus is warmed.
- Session files: `~/.pi/agent/sessions/--<checkout path>--/*.jsonl`, one directory per checkout, with every message, its provider-reported usage, and `compaction` entries (summary, `tokensBefore`, files read, and the summary's own usage). A log shipper copies them hourly to the warehouse table `agent.sessions`.

There is no gateway. Pi calls Anthropic and OpenAI directly with team-scoped keys, which the `pi-launch` wrapper injects from Vault. `pi-launch commit` commits the working tree with a `Pi-Session: <id>` trailer naming the session.

## The plugin: routed-harness (policy 1.1.0)

| Part | Where | What it does |
|---|---|---|
| Policy | `policy/policy.yaml`, plain-language guide `POLICY.md` | Allowed models per tier, $3.00 budget per task, 60 s latency target, sensitive-path floors, step-up and step-down rules, when not to switch |
| Engines | `rules` (default, no LLM), `logistic` (no LLM, hand-set weights), `llm` (asks a cheap model) | Suggest a tier, effort and confidence. Advice only: the policy decides. The rules engine reads the same failed-command and test signals as the step-up rules |
| Decision code | `src/policy/decide.ts` | Applies rules in a fixed order: routing_off → direct_request → retry_same_model → engine_advice → step_up_* / step_down_quiet → sensitive_floor → budget_exceeded → no_switch_* → latency_lower_effort |
| Switch pricing | `src/economics.ts` | Before each call, prices staying against switching using each model's cache state. Logs premium, steady saving and payback in calls |
| Run signals | `src/features.ts` | Rebuilds features from the transcript on each call: failed commands (non-zero bash exits), failing test runs, same-file edits, calls without progress, sensitive paths touched |
| Sub-tasks | `delegate_subtask` tool, `src/subtask.ts` | Runs a fresh child `pi -ne --no-session` (no extensions, no session file) on a tier chosen from the written spec, then logs a `level: "subtask"` decision record |
| Traces | `~/.pi/router/traces/<session-id>.jsonl` (shipped hourly to `agent.router_decisions`) | One decision record per call: rule, rules_fired, engine input and output, estimate (stay / switch / premium / payback), loses, cache_epoch, cache_state, actual usage, check (estimate vs actual). Events: `cache_reset`, `cache_warm`, `routing_toggle`, `receipt` |
| `/route` | In Pi | `/route` explains recent decisions, `/route status`, `/route receipt`, `/route off` / `on`, `/route engine <name>`. On-call can print the same explanation offline for any trace with `scripts/render-evidence.ts <trace> <decision ids>` |
| Receipt | End of each agent run | Model mix, cost, cache hit rate, switches, the pinned-model estimate and savings |
| Off switch | `/route off` or `PI_ROUTER=off` | Pins the session to the policy's `pinned` model (strong) |

Tiers in policy 1.1.0:

| Tier | Model | Default effort | Notes |
|---|---|---|---|
| strong | anthropic/claude-opus-5-5 | medium | Also the pinned model when routing is off |
| mid | openai/gpt-6.2-sol | medium | `start_tier` for unsure first calls |
| cheap | openai/gpt-6-luna | medium | |

Step-up rules:
- 2 failed commands in a row, 4 edits to one file, or 8 calls without progress: one tier up. On a warm model that accepts mid-conversation effort changes, the first trigger raises effort instead.
- 2 failing test runs: straight to strong.
- After an effort-only step-up, the same trouble on the next call makes the next tier up the step-up's target (a new kind of trigger, or failing tests, can raise it further). Once at the stepped-up tier, a persisting trigger keeps it, and a new kind of trigger raises again. Later rules (floors, budget, the no-switch gates and the switch cap) can still block the actual switch.

Step-down rules:
- A step-up expires after 4 quiet calls. If tests ran since the step-up, it also needs a passing test.

No-switch rules:
- At least 3 calls between switches, and at most 6 switches per task.
- A downgrade on a warm cache must pay back within 5 calls.
- Forced switches (moves up to meet a floor, step-ups up to their own tier, and the budget rule) bypass the spacing and payback gates. Only a move up to meet a floor bypasses the 6-switch cap.

Sensitive paths: `**/payments/**`, `**/auth/**` and `**/*secret*` are floored at strong. The floor is sticky for the session.

## Providers

| Model | Context window | Input | Cache read | Cache write | Output | Cache lifetime the router assumes |
|---|---|---|---|---|---|---|
| anthropic/claude-opus-5-5 | 1,000,000 | 4.00 | 0.20 (0.05×) | 5.00 (1.25×, 5-min) | 20.00 | 300 s (catalog; refreshed on use) |
| openai/gpt-6.2-sol | 272,000 (Pi catalog; long-context prices above it) | 2.00 | 0.10 (0.05×) | 2.50 (1.25×, 30-min) | 10.00 | 1,800 s (policy; OpenAI's documented minimum) |
| openai/gpt-6-luna | 272,000 (Pi catalog; long-context prices above it) | 0.10 | 0.01 (0.1×) | 0.125 (1.25×) | 0.50 | 1,800 s (policy) |

All prices are USD per million tokens, from Pi 1.8.0's catalog, which matches the providers' pages as read on 7 December 2026.

How the caches behave:
- **Anthropic:** Pi marks a cache breakpoint on the latest message, so each call writes its new tail and reads the rest. The usage fields are `cache_creation_input_tokens` and `cache_read_input_tokens`. Prompts below 512 tokens are not cached for Opus 5.5.
- **OpenAI:** caching is automatic and best-effort. Pi sends `prompt_cache_key` set to the Pi session id. For GPT-5.6 and later, OpenAI routes requests to cached state automatically and uses the key mainly to separate cache accounting; a key does not guarantee a hit. The usage fields are `input_tokens_details.cached_tokens` and `cache_write_tokens`.
- **No sharing between models:** a model cannot read another model's cache. A switch rebuilds the prefix at the target's write price, unless the target still holds a warm cache of the same prefix from earlier in the session.

Provider status pages and Jonah's rate-limit dashboard are the first place to check for provider outages.

## CI, evaluation and dashboards

- **Plugin CI** (Copperline's GitHub Actions, on every PR to routed-harness): unit tests (`npm test`) and the keyless Pi integration suite (`scripts/integration.sh`: stepup, floor, subtask, off, setModel probe, grepmiss, and the scenario cases s1–s4) in a container with no network.
- **Daily eval** (14:00 UTC; Harbor 0.28.0, Pi run with `--print --mode json`; the event stream is kept with each task): configurations A (Opus pinned), B (Luna pinned) and Best (router) on 20 SWE-rebench tuning tasks. Posts pass rate, cost and median time to #agent-tooling. Traces land in `runs/<config>/…/agent/router-traces/`.
- **Agent Spend** (Grafana, owner Lin; built hourly from `agent.sessions` and `agent.router_decisions`) has these panels:
  1. Spend by model by day.
  2. Spend by team.
  3. Cost per task, p50 and p90.
  4. Cache hit rate by model: cacheRead ÷ (input + cacheRead + cacheWrite).
  5. Estimate drift by model: `check.actual_usd ÷ check.est_usd`, p50 and p90.
  6. Rule firings by rule id.
  7. Switches per session.
  8. Compactions per session, routed and pinned.
  9. `cache_warm` refresh cost.
  10. Sessions with routing off.
- **Alerts** (to tooling on-call):
  - `RouterEstimateDrift`: p90 drift for one model above 1.5 for an hour.
  - `StepUpRate`: more than 8 step-up rule firings per 100 calls over a day, counted from `rules_fired` (one call can fire several).
  - `TaskOverBudget`: more than 5 sessions a day reaching `budget_exceeded`.

## Runbook entries (tooling wiki)

- **An engineer distrusts a routing decision:**
  1. Ask them to run `/route` (explains the last 5 decisions) or `/route receipt`.
  2. If they want out, have them run `/route off`. It is always allowed.
- **Cost spike:** Agent Spend panels 1 and 3, then filter `agent.router_decisions` by session and `rule`.
- **Policy change:** open a PR with the replay output. A Security change needs Rafael.
- **Never edit or delete trace files.** They are the audit record for routing and for Security's weekly review.
