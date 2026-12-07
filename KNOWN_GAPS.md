# Known gaps

Everything here is known to be wrong, approximate or untested. Each item names where it lives. Updated as the evaluation runs.

## Switch-cost model (`src/economics.ts`, `src/features.ts`)

1. **First-call prefix is a character estimate.** Before any response, the prefix is the transcript's characters ÷ 4, including the system message and tool declarations serialised as JSON. Real tokenisers differ, so the first decision's estimate can be off by tens of percent. After the first response, the prefix comes from the provider's reported input.
2. **Uncached input is assumed to be written to cache on every call.** This matches Pi on Anthropic, which places a cache breakpoint on the latest message. For OpenAI the router prices those tokens at the input price, not the catalog's cacheWrite price: OpenAI's responses report no cache-write tokens, so Pi bills them as input (`openai-responses-shared.js`). Before this fix the estimator overstated an OpenAI rebuild by 25% and the payback rule wrongly blocked some downgrades (`test/policy.test.ts`). The provider list is in `src/pool.ts` (`PROVIDERS_WITHOUT_BILLED_WRITES`). OpenAI caches automatically, in 128-token increments, on a best-effort basis. The model treats the whole prefix as cached when warm, so it overstates OpenAI cache hits.
3. **Minimum cacheable length is ignored.** Anthropic does not cache prefixes below a model-specific minimum (1,024 to 4,096 tokens). Short sessions are priced as cached when they are not.
4. **OpenAI cache lifetime is a default.** Pi's catalog has no cache lifetime for OpenAI models, so 300 s is used. OpenAI's documented retention is variable and can be longer, so cold-cache moments on OpenAI may be misjudged.
5. **Long-context price tiers are ignored.** Pi's catalog lists higher prices above 272,000 input tokens for the OpenAI models in the pool. The router prices every call at the base tier.
6. **Returning to an earlier model** assumes its old cache is still a prefix of the new request. That holds unless Pi re-serialises earlier messages differently for that model, which was not tested.
7. **Expected output** is the session's mean output per call, not a prediction for the next call.
8. **Effort changes are assumed to keep the cache** when Pi's catalog marks the model `supportsMidConvoEffort`. This is not yet confirmed from provider-reported usage.

## Policy and floors (`src/policy/decide.ts`)

9. **Sub-task children are not routed and are not floor-checked call by call.** A child runs pinned to the tier chosen from its spec. The floor applies if the spec's files or text name a sensitive path. A child that wanders into `payments/` without the spec naming it stays on its tier.
10. **Paths in shell commands are found heuristically.** Only tokens containing `/` or a file extension count, so `cd payments && ls` does not mark `payments/` as touched (reading or editing a file there does).
11. **Retries always stay on the failed model.** There is no fallback to another provider on overload.
12. **The rules engine reads the task text** (hard-sounding words, length) to suggest a *higher* tier. Injected text can therefore raise cost, bounded only by the $3 per-task budget, but it cannot lower a tier below a floor.
13. **A manual `/model` change to a physical model** silently stops routing (Pi no longer calls `route()`). `/route status` still reports routing as on.

## Evidence and evaluation

14. **Task outcomes are attached after the run** by `scripts/collect_traces.py` from Harbor's verifier result, not by the plugin.
15. **Replay (`scripts/replay.ts`) cannot simulate trajectories.** It shows what a candidate policy would decide at the recorded points, with costs repriced on the recorded tokens.
16. **The logistic engine's weights are hand-set** (`trained: false`) until `scripts/train-logistic.ts` runs on tuning tasks. Its labels are task-level (did the cheap model fail where the strong one passed), spread over every decision in the task.
17. **The `llm` engine has not run against a real provider.**
18. **Best's agent differs from A and B by more than routing.** It also exposes the `delegate_subtask` tool, which changes the system prompt and tool list.
19. **The receipt's pinned-model cost is an estimate.** It reprices the same tokens on the pinned model with a simulated cache. A pinned run would take a different path.
20. **Latency per call** is Pi's `durationMs`, which includes streaming time, so it grows with output length.
21. **Prices are Pi 1.8.0's catalog prices**, not yet checked against the providers' current price sheets.
22. **Not yet run against real providers.** Everything so far was tested against a scripted mock provider (unit, Pi integration and Harbor smoke tests).

## Pi behaviour the router does not control

23. **Pi's cache warming bypasses the router.** Pi 1.8.0 keeps prompt caches warm by default (`cacheWarming: "idle"`): it re-sends the latest request to the physical model that served it, during long tool runs and for up to 30 minutes when idle. These refreshes never reach `route()`. The plugin watches `cache_warming_decision`. On `warm` it marks that model's cache refreshed (it assumes the refresh succeeded) and writes a `cache_warm` record. The receipt shows the refresh count and Pi's cost *estimate*. `RESULTS.md` counts their reported cost from the session's `usage` entries. The router does not stop warming a model it is about to leave.
