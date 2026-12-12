# Design

Built on **Pi 1.8.0** (`@earendil-works/pi-coding-agent@1.8.0`), evaluated through **Harbor 0.28.0** with Harbor's built-in `pi` adapter (`harbor.agents.installed.pi.Pi`). [`harbor/routed_pi.py`](harbor/routed_pi.py) adds a thin no-plugin `PoolPi` subclass for A and B (injecting `policy/models.json`, `~/.pi/agent/auth.json` and forwarded keys) and `RoutedPi` for Best (adding the plugin).

## Shape and routing levels

```
transcript ──► features ──► engine (advice: tier, effort, confidence) ──► policy (decision + rule) ──► Pi
                 │                                                          ▲      │
                 └──────────── cache tracker + prices ──── stay/switch estimate ┘      └──► trace (JSONL)
```

- **Level 1 — between LLM calls.** The plugin registers a virtual model `router/auto` ([`src/index.ts`](src/index.ts)). Pi calls `route()` before every request with the messages, reason (`user`, `continuation`, `retry`, `direct`), previous model and saved state; `route()` returns a physical model and thinking level. **Context received:** whatever Pi built (system prompt, tools, full history after Pi's compaction). The plugin only reads it—there is no `context`, `context_with_system` or `before_provider_request` hook. `route()` alters no request: it returns only a model and a thinking level. Level 2 needs an entry point the model can call, so when `subtasks.enabled` is set the plugin registers the `delegate_subtask` tool once, at load (`pi.registerTool` in `src/index.ts`). Its declaration is in Pi's tool list from the first request and is identical on every request: no routing decision adds, removes or edits it, and it touches no message and not the system prompt. Best's tool list therefore has one declaration more than A's and B's (plain Pi), and the system-prompt text is identical (`copier-2646`: same `sections` in A and Best; `KNOWN_GAPS.md` 18). **Cost:** switching on a warm session rebuilds the full prefix at the new model's cache-write (or input) price.
- **Level 2 — sub-tasks.** The `delegate_subtask` tool ([`src/subtask.ts`](src/subtask.ts)) spawns a fresh `pi -ne --mode json -p --no-session` child on a model chosen by the same engine and policy. **Context received:** Pi's system prompt, tools, and a written spec assembled by the router (goal, what is already known, relevant files, constraints, acceptance check, report format)—the only place the plugin assembles context. The child sees none of the parent's conversation, so each field stands in for something it would otherwise have had: the goal and what is already known replace the history (so it does not redo the parent's reading), the files point it at the code, the constraints keep it from touching unrelated files, the acceptance check tells it when to stop, and the report format makes its single tool result usable by the parent. **Cost:** a cold start on a small prefix (spec plus ~3,000 tokens of system prompt and tools) with no warm cache lost; the parent's cache stays intact and the child's report returns as one tool result. Usage is recorded via `pi.appendUsage` and logged as `level: "subtask"` with inline-warm vs. child-cold estimates (for the child's first call; its `actual` block totals the whole child run, `KNOWN_GAPS.md` 42).

**Every place the code touches the request Pi sends** (all in `src/`; Pi 1.8.0's extension docs say `appendEntry` and `appendUsage` records do not enter LLM context):

| Place | Messages | System prompt | Tool list | When |
|---|---|---|---|---|
| `route()` (`index.ts`) | read only | read only | read only | every parent call; returns model and thinking level |
| `context`, `context_with_system`, `before_provider_request` hooks | none registered | none registered | none registered | never |
| `pi.registerTool("delegate_subtask")` (`index.ts`) | unchanged | unchanged | one fixed declaration: the level-2 entry point | once, at load; the same on every call from the first |
| `delegate_subtask.execute()` → `renderSpec()`, `runChild()` (`subtask.ts`) | the child's only message is the spec | Pi's own, in the child | Pi's built-ins, in the child (`-ne`: no extensions) | inside a sub-task |
| `delegate_subtask` result | the child's report returns as an ordinary tool result | unchanged | unchanged | only when the model calls the tool |
| `LlmEngine.suggest()` (`engines/llm.ts`) | a separate classifier request; the agent's request is untouched | — | — | only with `/route engine llm` |
| `appendEntry("router-receipt")`, `appendUsage()` (`index.ts`) | not in LLM context | — | — | after a turn / with sub-task or `llm` usage |

## Engines and shared interface

`Engine.suggest(features, currentTier, signal) → { tier, effort, confidence, rationale, inputs }` ([`src/types.ts`](src/types.ts)). Engines swap via `PI_ROUTER_ENGINE` or `/route engine <name>` with zero policy changes:

- **`rules`** (no LLM, [`src/engines/rules.ts`](src/engines/rules.ts)): fixed table over phase (`explore`/`edit`/`verify`), trouble signals, task length and hard-work keywords.
- **`logistic`** (no LLM, [`src/engines/logistic.ts`](src/engines/logistic.ts)): logistic regression over 12 bounded features estimating P(needs strong), with confidence from distance to the tier boundary. Hand-set prior until `scripts/train-logistic.ts` fits tuning runs; traces record whether weights are trained.
- **`llm`** (optional, [`src/engines/llm.ts`](src/engines/llm.ts)): queries a hosted model (default: cheap tier), billing its tokens via `appendUsage`, falling back to `rules` on error. Jev was not used.

## Policy after the engine

[`src/policy/decide.ts`](src/policy/decide.ts) evaluates [`POLICY.md`](POLICY.md) in fixed order: off switch, direct requests, retries, engine advice + confidence gates, step-up/active-hold/step-down from run signals, sensitive-path floor, budget, no-switch vetoes (cap, hysteresis, payback), and latency effort reduction. Floors and budget run after engine advice, so neither an engine nor prompt text can drop the parent agent's calls below a floor (sub-task children and compaction summaries are exceptions: `KNOWN_GAPS.md` 9, 44). Signals are recomputed deterministically from the transcript on every call ([`src/features.ts`](src/features.ts)). Router state (tier, step-up, sticky floor, switches) is returned as virtual-model state so Pi persists it on the session branch across forks and compaction.

## Switch-cost model

[`src/economics.ts`](src/economics.ts). For model *m* and next prefix *P*:

```
cost(m) = cached·read(m) + (P − cached)·write(m) + out·output(m)        (USD per 1M tokens)
cached  = min(P, prefix of m's last call)   if age < TTL(m) and same cache epoch; else 0
write   = cacheWrite price if billed, else input price
```

*P* is the latest response's provider-reported input (`input + cacheRead + cacheWrite`) plus its output plus newly appended characters ÷ 4; *out* is the session's mean output. Prices come from Pi's catalog or policy `price:` overrides: GPT-6.2 Sol at $2/$10 (read 0.05×, write 1.25×; TTL 1,800 s per OpenAI docs) and Muse Ember 1.1 (`meta/muse-ember-1.1` via `policy/models.json`) at $0.07/$0.35 (read $0.002, no write charge; assumed TTL 300 s). Both models are $0 marginal this week (Codex plan + Meta launch promo), so all dollars are list-price equivalents. Before every decision the router logs `stay`/`switch` estimates (when a no-switch veto keeps the current model, only the stay estimate is kept: `KNOWN_GAPS.md` 30), `premium = switch − stay`, steady per-call saving once both caches are warm, and `payback = ⌈premium ÷ saving⌉`; after the response it logs reported tokens and cost (`check`). Warm downgrades require `payback ≤ 5` calls. On the brief's example (60k prefix, 0.05× read, 1.25× write, 1/5 target price), `stay = 3,000` and `switch = 15,000` token-equivalents ([`test/economics.test.ts`](test/economics.test.ts)): a premium of 12,000. With the prefix growing 500 tokens a call and no output, the steady saving is 2,900 a call (3,625 staying against 725 on the cheaper model), so the switch breaks even after ⌈12,000 ÷ 2,900⌉ = **5 calls**, exactly the limit: a warm downgrade on that example is allowed, and one on a slower-growing session is vetoed. With this pool's prices the same arithmetic never vetoes a move down (`KNOWN_GAPS.md` 48). Cold moments (idle past TTL, post-compaction, sub-task start) remove the warm-cache penalty of switching: a cold move to a cheaper model has a negative premium, while a cold move to a dearer model still costs the price difference.

## What a switch loses and how compaction is handled

Every switch logs `loses`: warm cached tokens left behind, thinking blocks from other models (which Pi drops on switch, counted per model), and whether the provider changes (re-serialising tool calls and reasoning). Returning to an earlier model within its TTL reuses its remaining cache prefix.

When Pi compacts (threshold or `/compact`) or navigates `/tree`, old messages are replaced, invalidating every provider cache. The plugin handles `session_compact` and `session_tree` by resetting all cache epochs (`CacheTracker.reset`) and writing a `cache_reset` record, so the next decision prices every model cold. Compaction summaries arrive as `direct` requests and run on `compaction.summary_tier` (`cheap`). Pi's compaction logic itself is untouched.

## Next-call model switching and evaluation path

Tested in real Pi 1.8.0 inside a network-isolated container against a scripted provider ([`scripts/integration.sh`](scripts/integration.sh), [`test/fixtures/`](test/fixtures/)):

- **`pi.setModel()` mid-run** (`probe`): calling `pi.setModel(mock/cheap)` after the first tool result switches the very next LLM call in the same run (`strong`, `setModel -> true`, `cheap`, `cheap`).
- **Virtual model** (`stepup`): `route()` executes before every call; the 11 responses step across `mid → cheap → cheap → mid` (7 calls) `→ strong`, matching both trace and session logs. The plugin uses `route()` for routing and `pi.setModel()` only for `/route off`.

[`scripts/run-config.sh`](scripts/run-config.sh) runs A, B and Best through Harbor on `swe-rebench/swe-rebench-leaderboard`; [`scripts/collect_traces.py`](scripts/collect_traces.py) exports Best traces with verifier outcomes; [`scripts/results.py`](scripts/results.py) builds `RESULTS.md` solely from run files; [`scripts/harbor-smoke.sh`](scripts/harbor-smoke.sh) proves plugin loading in Harbor via the `session_start` trace record.
