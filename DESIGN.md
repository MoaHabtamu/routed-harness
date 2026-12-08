# Design

Built on **Pi 1.8.0** (`@earendil-works/pi-coding-agent@1.8.0`), evaluated through **Harbor 0.28.0** with Harbor's built-in `pi` agent adapter (`harbor.agents.installed.pi.Pi`); configuration Best adds the plugin through a thin subclass, [`harbor/routed_pi.py`](harbor/routed_pi.py).

## Shape

```
transcript ──► features ──► engine (advice: tier, effort, confidence) ──► policy (decision + rule) ──► Pi
                 │                                                          ▲      │
                 └──────────── cache tracker + prices ──── stay/switch estimate ┘      └──► trace (JSONL)
```

- **Level 1, between LLM calls.** The plugin registers a virtual model, `router/auto` ([`src/index.ts`](src/index.ts)). Pi calls its `route()` before *every* request, with the request's messages, the reason (`user`, `continuation`, `retry`, `direct`), the model that answered last and the router's saved state. The router returns a physical model and a thinking level. **Context received:** whatever Pi built (system prompt, tools, full history after Pi's own compaction). The router reads it and never changes it. No `context`, `context_with_system` or `before_provider_request` handler exists in the plugin. **Cost:** a switch on a warm session rebuilds the whole prefix at the new model's cache-write price (below).
- **Level 2, sub-tasks.** A `delegate_subtask` tool ([`src/subtask.ts`](src/subtask.ts)) runs a fresh `pi -ne --mode json -p --no-session` process on a model the same engine and policy choose. **Context received:** Pi's system prompt, its tools, and a spec the router writes from the parent's arguments: goal, what is already known, relevant files, constraints, the acceptance check, and how to report back. This is the only place the plugin assembles context. **Cost:** a cold start on a small prefix (spec plus about 3,000 tokens of system prompt and tools), with no warm cache to lose. The parent's cache is untouched, and the child's report re-enters the parent as one tool result. Its usage is recorded with `pi.appendUsage` and as a `level: "subtask"` decision. The decision logs both "stay inline on the parent's warm model" and "child, cold" estimates.

## Engines and their interface

`Engine.suggest(features, currentTier, signal) → { tier, effort, confidence, rationale, inputs }` ([`src/types.ts`](src/types.ts)). Engines are swapped with `PI_ROUTER_ENGINE` or `/route engine <name>` without touching the policy.

- **`rules`** (no LLM, [`src/engines/rules.ts`](src/engines/rules.ts)): a fixed table over phase (explore / edit / verify), trouble signals, task length and "hard" words in the task.
- **`logistic`** (no LLM, [`src/engines/logistic.ts`](src/engines/logistic.ts)): logistic regression over 12 bounded session features. It gives P(task needs the strong model), mapped to a tier with confidence equal to the distance from the tier boundary. The weights are hand-set until `scripts/train-logistic.ts` fits them on tuning tasks, and every trace records which kind of weights it used.
- **`llm`** (optional, [`src/engines/llm.ts`](src/engines/llm.ts)): asks a hosted model (default: the cheap tier) for a tier. If the call fails, it falls back to `rules` and the trace says so. Its own tokens are recorded with `appendUsage`. Jev was not used.

## Policy after the engine

[`src/policy/decide.ts`](src/policy/decide.ts) applies the rules in [`POLICY.md`](POLICY.md) in a fixed order: off switch, direct requests, retries, engine advice with confidence gates, step-up and step-down from run signals, sensitive floor, budget, no-switch vetoes (hysteresis, cap, payback), effort. The floor and budget come after the engine, so an engine's answer (and any text that moved it) can raise a tier but cannot go below a floor. Signals are recomputed from the transcript every call ([`src/features.ts`](src/features.ts)): failed commands (bash `isError`), test runs by command shape, edits per file, calls without progress. Router state (current tier, step-up, sticky floor, switch count) is returned as virtual-model state, so Pi stores it on the session branch and it follows forks and survives compaction.

## Switch-cost model

[`src/economics.ts`](src/economics.ts). For a model *m* and the next request's prefix *P* tokens:

```
cost(m) = cached·read(m) + (P − cached)·write(m) + out·output(m)        (USD per 1M tokens)
cached  = min(P, prefix of m's last call)   if that call was < TTL(m) ago and no compaction since; else 0
write   = cacheWrite price if the provider bills cache writes, else the input price
```

*P* is the provider-reported input of the latest response (input + cache read + cache write), plus its output, plus the characters appended since divided by 4. *out* is the session's mean output per call. Prices come from Pi's catalog, or from the policy's `price:` where a model has none or is free: GPT-6.2 Sol at 2 / 10 per million (read 0.05×, write 1.25×), Muse Ember 1.1 at the list price of its paid predecessor, Muse Ember, 0.10 / 0.50 (read 0.04×, no write charge). Neither model is billed per token here (a Codex plan and a free endpoint), so all figures are list-price equivalents. TTL: neither catalog entry has one, so the policy sets 1,800 s for Sol (OpenAI documents at least 30 minutes for GPT-5.6 and later, Prompt caching prices B) and assumes 300 s for Ember. Before every decision the router logs `stay` and `switch` estimates, the premium (switch − stay), the steady per-call saving once both caches are warm, and `payback = ⌈premium ÷ saving⌉` calls. After the response it logs the provider's reported tokens and cost next to the estimate (`check`). A cheaper model is chosen on a warm cache only if payback ≤ 5 calls. With the brief's numbers (60,000-token prefix, read 0.05×, write 1.25×, target at one fifth of the price) the model gives stay = 3,000 and switch = 15,000 input-token-equivalents ([`test/economics.test.ts`](test/economics.test.ts)). Cold moments make the switch premium zero or negative: idle past the TTL, after compaction, or at a sub-task's start.

## What a switch loses

Each switching decision records `loses`:

- the warm cached tokens left on the old model;
- the thinking blocks from other models, which Pi does not replay to a different model (counted per model from the transcript);
- whether the provider changes, which means tool calls and reasoning are re-serialised in the new provider's format.

Switching back to an earlier model inside its TTL reuses its cache up to the point it left. The tracker models this.

## Compaction

Pi compacts when context exceeds the window minus a reserve, or on `/compact`. It replaces old messages with a summary, which changes the prefix. The plugin treats `session_compact` (and `/tree` navigation) as a **cache reset**: every model's cache epoch is invalidated and a `cache_reset` record is written. The next decision therefore prices every model cold, which makes it a cheap moment to switch. Compaction summaries are `direct` requests and go to the summary tier. The plugin does not customise compaction.

## Does a model change take effect at the next LLM call?

Yes, for both mechanisms, tested in real Pi 1.8.0 in a container with no network and no keys, against a scripted provider ([`scripts/integration.sh`](scripts/integration.sh), [`test/fixtures/`](test/fixtures/)):

- **`pi.setModel()` during a run** (`probe`): after the first tool result, an extension calls `pi.setModel(mock/cheap)`. The next assistant message, in the same agent run, comes from `mock/cheap` (log: `strong`, then `setModel -> true`, then `cheap`, `cheap`).
- **Virtual model**: `route()` runs before every request. In the `stepup` run (three-tier test policy), consecutive responses come from mid, cheap, cheap, then mid after two failed commands, and later strong. The trace and the session's assistant messages agree.

The plugin uses the virtual model for routing and `pi.setModel()` only for the off switch.

## Evaluation path

`scripts/run-config.sh <A|B|Best> HELDOUT.md` runs one configuration through Harbor on SWE-rebench (`swe-rebench/swe-rebench-leaderboard`). `scripts/collect_traces.py` copies Best's decision records into `traces/` with each task's outcome. `scripts/results.py` writes `RESULTS.md` from the run files alone. [`scripts/harbor-smoke.sh`](scripts/harbor-smoke.sh) proves the plugin loads in a Harbor run: its `session_start` record names Pi 1.8.0, Harbor 0.28.0 and the adapter.
