# Known gaps

Everything here is known to be wrong, approximate or untested. Each item names where it lives. Updated as the evaluation runs.

## Switch-cost model (`src/economics.ts`, `src/features.ts`)

1. **First-call prefix is a character estimate.** Before any response, the prefix is the transcript's characters ÷ 4, including the system message and tool declarations serialised as JSON. Real tokenisers differ, so the first decision's estimate can be off by tens of percent. After the first response, the prefix comes from the provider's reported input.
2. **Uncached input is assumed to be written to cache on every call.** This matches Pi on Anthropic, which places a cache breakpoint on the latest message. OpenAI caches automatically, in 128-token increments, on a best-effort basis. The model treats the whole prefix as cached when warm, so it overstates OpenAI cache hits.
3. **Minimum cacheable length is ignored.** Providers do not cache prefixes below a minimum (512 tokens for Opus 5.5, 1,024 for OpenAI). Short sessions are priced as cached when they are not.
4. **OpenAI cache lifetime comes from the policy, not the provider.** Pi's catalog has no cache lifetime for OpenAI models. The policy sets 1,800 s, OpenAI's documented minimum for GPT-5.6 and later (policy 1.0.0 used the 300 s default, which judged a warm OpenAI cache cold after 5 minutes). OpenAI caching is best-effort: above about 15 requests per minute on one prefix and key, requests can overflow to machines without the cache. The router still treats a model as fully warm inside its lifetime.
5. **Long-context price tiers are ignored.** Pi's catalog lists higher prices above 272,000 input tokens for the OpenAI models in the pool. The router prices every call at the base tier.
6. **Returning to an earlier model** assumes its old cache is still a prefix of the new request. That holds unless Pi re-serialises earlier messages differently for that model, which was not tested.
7. **Expected output** is the session's mean output per call, not a prediction for the next call.
8. **Effort changes are assumed to keep the cache** when Pi's catalog marks the model `supportsMidConvoEffort`. This is not yet confirmed from provider-reported usage.

## Policy and floors (`src/policy/decide.ts`)

9. **Sub-task children are not routed and are not floor-checked call by call, and do not inherit the parent's floor.** A child runs pinned to the tier chosen from its spec, by a `decide()` call that starts from `initialState()`. The floor applies only if the spec's files or text name a sensitive path. A parent already floored to strong can delegate to a cheap child, and a child that wanders into `payments/` without the spec naming it stays on its tier (interim scenario S4).
10. **Paths in shell commands are found heuristically.** Only tokens containing `/` or a file extension count, so `cd payments && ls` does not mark `payments/` as touched (reading or editing a file there does).
11. **Retries always stay on the failed model, whatever the error.** Pi's retry request carries the failure's message, but `retry_same_model` never reads it, so an overloaded provider gets every retry while other tiers are healthy (interim scenario S3, observed in `scripts/integration.sh s3`).
12. **The rules engine reads the task text** (hard-sounding words, length) to suggest a *higher* tier. Injected text can therefore raise cost. The only limit is the $3 budget rule, which moves later calls to the cheapest allowed tier but does not stop spending. Injected text cannot lower a tier below a floor.
13. **A manual `/model` change to a physical model** silently stops routing (Pi no longer calls `route()`). `/route status` still reports routing as on.
13a. **Non-zero exits count as failures whatever they mean.** A grep or rg with no match (exit 1), `git diff --quiet`, `test -f`, and pytest exit 4 (usage error) or 5 (no tests collected) all count as failed commands, and the pytest ones as failing test runs. Two in a row step the session up, and `failingTestRuns` resets only on a passing test, so a session that never runs a passing test stays stepped up (observed with grep in `scripts/integration.sh grepmiss`; interim scenario S1).
13b. **No check that the target model's context window holds the conversation.** If the router moves a session larger than the target's window minus Pi's 16,384 reserve (e.g. Opus at 300k to Sol or Luna at 272k), Pi compacts before sending. A step-down to Luna passes the payback gate however large the prefix, because a cold Luna write costs less than a warm Opus read, and `budget_exceeded` bypasses the gate entirely (interim scenario S2, observed with `step_down_quiet`).

## Evidence and evaluation

14. **Task outcomes are attached after the run** by `scripts/collect_traces.py` from Harbor's verifier result, not by the plugin.
15. **Replay (`scripts/replay.ts`) cannot simulate trajectories.** It shows what a candidate policy would decide at the recorded points, with costs repriced on the recorded tokens.
16. **The logistic engine's weights are hand-set** (`trained: false`) until `scripts/train-logistic.ts` runs on tuning tasks. Its labels are task-level (did the cheap model fail where the strong one passed), spread over every decision in the task.
17. **The `llm` engine has not run against a real provider.**
18. **Best's agent differs from A and B by more than routing.** It also exposes the `delegate_subtask` tool, which changes the system prompt and tool list.
19. **The receipt's pinned-model cost is an estimate.** It reprices the same tokens on the pinned model with a simulated cache. Sub-task calls are repriced with no cache at all, which overstates the pinned cost, and so the saving, for sessions that delegate (interim scenario S4: "saved ~$0.50"). A pinned run would take a different path.
20. **Latency per call** is Pi's `durationMs`, which includes streaming time, so it grows with output length.
21. **Prices are Pi 1.8.0's catalog prices.** They matched Anthropic's and OpenAI's prompt-caching pages on 7 December 2026. They must be checked again before each evaluation.
22. **Not yet run against real providers.** Everything so far was tested against a scripted mock provider (unit, Pi integration and Harbor smoke tests).

## Pi behaviour the router does not control

23. **Pi's cache warming bypasses the router.** Pi 1.8.0 keeps prompt caches warm by default (`cacheWarming: "idle"`): it re-sends the latest request to the physical model that served it, during long tool runs and for up to 30 minutes when idle. These refreshes never reach `route()`. The plugin watches `cache_warming_decision`. On `warm` it marks that model's cache refreshed (it assumes the refresh succeeded) and writes a `cache_warm` record. The receipt shows the refresh count and Pi's cost *estimate*. `RESULTS.md` counts their reported cost from the session's `usage` entries. The router does not stop warming a model it is about to leave.
24. **A `direct` request between a decision and its response blanks that decision's check.** Pi routes a compaction summary through `route()` (reason `direct`) after the router has decided the main request and before it is sent. The plugin's `flushPending` writes the earlier decision with `actual: null`, and the main response then matches no pending record. So the estimate-versus-actual check is missing for exactly the requests that a compaction reshaped. The direct record also reuses the earlier decision's number (observed in `scripts/integration.sh s2`, interim scenario S2).
25. **Error responses are recorded as ordinary calls.** A failed request closes its decision with zero usage. It counts in the receipt's calls and median latency, and it puts a 0.00 point into estimate drift (interim scenario S3).
26. **Compaction-summary usage is not counted.** Pi writes the summary's usage on the session file's `compaction` entry (and in its `compaction_end` event), not on an assistant message. The plugin's receipt leaves it out (interim scenario S2), and `scripts/results.py` reads only assistant messages and `usage` entries, so `RESULTS.md` leaves it out too.
27. **`/route` prints "never pays back" whenever a record has no payback value.** A sub-task record has none (`payback_calls: null`), so its line can read "switch $0.0139 … never pays back" next to a cheaper switch estimate (interim scenario S4, decision 5). The rule logic is not affected; only the wording.
