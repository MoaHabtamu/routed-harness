# World: Copperline's agent platform, December 2026

Copperline is a payments company in Toronto with 220 engineers. Most coding work runs through the Pi coding agent (1.8.0). The internal tooling team ships Pi with one plugin, **routed-harness**. The plugin picks the model and reasoning effort for every LLM call and for every sub-task. This month the plugin runs as a pilot for the tooling team and ledger-service (34 engineers); the other teams use Pi without the router, on their own keys, and are out of scope here. This file describes the platform the way the people who run it see it. Scenario files (`S1-*.md` to `S4-*.md`) refer back to the names here. Mechanisms are cited by alias in [`../SOURCES.md`](../SOURCES.md).

## People and what they own

| Person | Role | Owns | Reachable through |
|---|---|---|---|
| Amara Nwosu | Tooling team lead | Pi distribution, plugin roadmap, final say on `policy.yaml` merges | #agent-tooling |
| Tomás Ferreira | Plugin maintainer, tooling on-call (primary) | `src/` of routed-harness: engines, `decide.ts`, traces, `/route` | PagerDuty "agent-tooling", business hours |
| Lin Zhao | FinOps analyst | The **Agent Spend** dashboard, the per-task budget figure ($3.00) | #finops |
| Rafael Duarte | Security engineer | `sensitive_paths` in the policy, the weekly audit of agent-authored changes under `payments/` and `auth/` | #sec-review |
| Jonah Becker | Platform Infra | The Codex plan (its login and usage limits), the two OpenRouter accounts (the pilot's and the eval's) and their keys in Vault | #platform-infra |
| Priyanka Shah | Engineer, Payments platform | A daily Pi user on `ledger-service`; files most routing complaints | — |

`policy.yaml` changes need a pull request approved by tooling (Amara or Tomás). Changes to `sensitive_paths` also need Security (Rafael). Every policy change must attach the output of `scripts/replay.ts` run over last week's traces. Replay runs offline, so the candidate policy must give each model's `price:` (the tooling team keeps a copy of the policy with list prices filled in for this). Replay reuses each trace's recorded run signals and engine advice, so it checks changes to rules and thresholds, not changes to how signals are computed.

## Pi as Copperline runs it

- Pi 1.8.0, installed per laptop and in CI images. Engineers start `pi` in a repo checkout. The default model is the router's virtual model `router/auto`.
- Pi rebuilds the request from the session transcript on every call. Bash tool results carry `isError: true` for any non-zero exit (Pi source, `tools/bash.js`).
- **Compaction** is on, with Pi's default 16,384 reserve tokens. The summary request goes through the router as a `direct` request, which the policy sends to `compaction.summary_tier: cheap` (Ember). When a request would exceed the model's context window minus the reserve, Pi summarises older turns before sending. Under a virtual model, Pi runs this check against the model `route()` returned, after the router has decided (Pi source, `agent-session.js`).
- **Cache warming** is on (`cacheWarming: "idle"`), but it never fires in this pool. Pi only warms models whose catalog entry declares a prompt-cache lifetime (`promptCache`), and neither the Codex entry for Sol nor Ember's entry does.
- **Retries:** Pi retries a retryable provider error (429, 5xx, overload text) up to 3 times, after 2, 4 and 8 s. It does not retry a Codex plan's usage-limit error, or a 401.
- Session files: `~/.pi/agent/sessions/--<checkout path>--/*.jsonl`, one directory per checkout, with every message, its provider-reported usage, and `compaction` entries (summary, `tokensBefore`, files read, and the summary's own usage). A log shipper copies them hourly to the warehouse table `agent.sessions`.

Pi reaches Sol through the Codex plan's login (an OAuth token in `~/.pi/agent/auth.json`, provider `openai-codex`) and Ember through OpenRouter with the pilot's key, which the `pi-launch` wrapper injects from Vault. Ember is not in Pi's built-in catalog; `policy/models.json` adds it to Pi's model registry. `pi-launch commit` commits the working tree with a `Pi-Session: <id>` trailer naming the session.

## The plugin: routed-harness (policy 2.0.0)

| Part | Where | What it does |
|---|---|---|
| Policy | `policy/policy.yaml`, plain-language guide `POLICY.md` (both at commit `9fafcb0`, policy 2.0.0) | Allowed models per tier (two in 2.0.0), $3.00 budget per task, 60 s latency target, sensitive-path floors, step-up and step-down rules, when not to switch |
| Engines | `rules` (default, no LLM), `logistic` (no LLM, hand-set weights), `llm` (asks a cheap model) | Suggest a tier, effort and confidence. Advice only: the policy decides. The rules engine reads the same failed-command and test signals as the step-up rules |
| Decision code | `src/policy/decide.ts` | Applies rules in a fixed order: routing_off → direct_request → retry_same_model → engine_advice → step_up_* / step_down_quiet → sensitive_floor → budget_exceeded → no_switch_* → latency_lower_effort |
| Switch pricing | `src/economics.ts` | Before each call, prices staying against switching using each model's cache state. Logs premium, steady saving and payback in calls |
| Run signals | `src/features.ts` | Rebuilds features from the transcript on each call: failed commands (non-zero bash exits), failing test runs, same-file edits, calls without progress, sensitive paths touched |
| Sub-tasks | `delegate_subtask` tool, `src/subtask.ts` | Runs a fresh child `pi -ne --no-session` (no extensions, no session file) on a tier chosen from the written spec, then logs a `level: "subtask"` decision record |
| Traces | `~/.pi/router/traces/<session-id>.jsonl` (shipped hourly to `agent.router_decisions`) | One decision record per call: rule, rules_fired, engine input and output, estimate (stay / switch / premium / payback), loses, cache_epoch, cache_state, actual usage, check (estimate vs actual). Events: `cache_reset`, `cache_warm`, `routing_toggle`, `receipt` |
| `/route` | In Pi | `/route` explains recent decisions, `/route status`, `/route receipt`, `/route off` / `on`, `/route engine <name>`. On-call can print the same explanation offline for any trace with `scripts/render-evidence.ts <trace> <decision ids>` |
| Receipt | End of each agent run | Model mix, cost, cache hit rate, switches, the pinned-model estimate and savings. Every figure is at list price (see Providers) |
| Off switch | `/route off` or `PI_ROUTER=off` | Pins the session to the policy's `pinned` model (strong) |

Tiers in policy 2.0.0. The pilot has used this two-model pool since policy 1.9.0, two weeks before the scenario week. 2.0.0, merged on the Monday of the scenario week, only changed Ember's assumed cache lifetime from 600 s to 300 s. (Before the pilot, 1.1.0 had three tiers on Anthropic and OpenAI API keys.)

| Tier | Model | Default effort | Notes |
|---|---|---|---|
| strong | openai-codex/gpt-6.2-sol | medium | Also the pinned model when routing is off |
| cheap | openrouter/meta/muse-ember-1.1:free | medium | `start_tier`: an unsure first call starts here, whichever way the engine leaned |

There is no mid tier. Engine advice of `mid` (for example "editing code") goes to strong, and "one tier up" from cheap is strong.

Step-up rules:
- 2 failed commands in a row, 4 edits to one file, or 8 calls without progress: one tier up. On a warm model that accepts mid-conversation effort changes, the first trigger raises effort instead. Ember does not declare that ability, so in this pool a step-up from Ember always switches to Sol.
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

| Model | How Pi reaches it | Context window (Pi's catalog) | Input | Cache read | Cache write | Output | Cache lifetime the router assumes |
|---|---|---|---|---|---|---|---|
| openai-codex/gpt-6.2-sol | Codex plan login | 500,000 | 2.00 | 0.10 | 2.50 | 10.00 | 1,800 s (policy; OpenAI documents at least 30 minutes for its API, assumed for Codex) |
| openrouter/meta/muse-ember-1.1:free | OpenRouter free endpoint, pilot key | 1,048,576 (`policy/models.json`) | 0.10 | 0.004 | 0 | 0.50 | 300 s (policy; assumed) |

Prices are USD per million tokens. Sol's are Pi 1.8.0's catalog prices for the Codex entry; above 272,000 input tokens the catalog charges more (4.00 / 0.20 / 5.00 / 15.00). Pi applies that rate to each call's recorded cost, so the receipt and the budget include it; the router's estimates, and the receipt's pinned estimate, use the base rate. Muse Ember 1.1 has only a free endpoint, so Ember is priced at the list price of its paid predecessor on OpenRouter, Muse Ember, read on 8 December 2026 and set in the policy.

**What Copperline actually pays, and what the dashboards show.** Sol is used under the Codex plan's flat fee and its usage limits; Ember's free endpoint costs nothing and has OpenRouter's free-tier limits. Neither has a per-token bill. So the router reprices every call at the list prices above: the receipt, the traces (`actual.costUsd`) and Agent Spend are all *list-price equivalents*. Where a provider reports its own charge (OpenRouter reports $0 for the free endpoint), the trace keeps it as `actual.providerCostUsd` and `/route` shows both. Ember is twenty times cheaper than Sol on input and output at list price.

How the caches behave (observed in the tooling team's real runs, December 2026):
- **Sol (Codex):** caching is automatic and best-effort. Cached reads come in blocks of 1,024 tokens, and Codex reports no cache-write tokens, so a new tail shows up as ordinary input.
- **Ember (OpenRouter free):** caching is the upstream provider's, and often small: many responses report only 116 cached tokens. OpenRouter reports it in `prompt_tokens_details.cached_tokens`.
- **No sharing between models:** a model cannot read another model's cache. A switch resends the prefix uncached on the target, unless the target still holds a warm cache of the same prefix from earlier in the session.

Rate limits:
- **Codex plan:** usage limits over a few hours and over a week, shown in Jonah's plan dashboard. Hitting one ends requests with a usage-limit error until it resets.
- **OpenRouter free models:** OpenRouter's own limit is 20 requests a minute and 1,000 a day (Copperline has bought credits; without them it is 50 a day). Separately, the upstream provider's shared pool for free traffic can be rate-limited for everyone at once. OpenRouter's own limit answers "Rate limit exceeded" (`error_type` `rate_limit_exceeded`); an upstream one says "rate-limited upstream". `GET /api/v1/key` shows the key's free requests used today.

Status pages (OpenAI, OpenRouter, Meta), Jonah's plan dashboard and the OpenRouter key's activity page are the first place to check for provider trouble.

## CI, evaluation and dashboards

- **Plugin CI** (Copperline's GitHub Actions, on every PR to routed-harness): unit tests (`npm test`) and the keyless Pi integration suite (`scripts/integration.sh`: stepup, floor, subtask, off, setModel probe, grepmiss, and the scenario cases s1–s4) in a container with no network.
- **Daily eval** (14:00 UTC; Harbor 0.28.0, Pi run with `--print --mode json`; the event stream is kept with each task): configurations A (Sol pinned), B (Ember pinned) and Best (router) on 20 SWE-rebench tuning tasks. The eval uses the same Codex plan as the pilot (about 8% of the plan's weekly usage a day) and its own OpenRouter account and key. Posts pass rate, cost and median time to #agent-tooling. Traces land in `runs/<config>/…/agent/router-traces/`.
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
- **Routing mix** (Grafana, owner Tomás; built from the warehouse table `agent.router_decisions`, which loads hourly from the router trace files): the share of agent-loop requests the router sends to Ember, normally about 65%.
- **Agent usage meter** (the Sim Hours software library's `usage-meter`, a budget alert at 5,000 minor units a day). Agent Spend, not the meter, is the spend record the runbooks use.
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
