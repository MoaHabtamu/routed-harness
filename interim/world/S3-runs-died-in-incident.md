# S3: Agent runs died during a provider incident while other models were healthy

## Public half

### First seen

**Anthropic status page, Wednesday:** "Elevated errors on Claude Opus 5.5, 14:02–14:31 UTC. Resolved." The OpenAI status page shows no incident.

**#agent-tooling, Wednesday 14:20–14:40:**

> **Priyanka Shah:** My session just died: "529 overloaded_error" after a few retries, in the middle of a fix. Restarted it and it died again 10 minutes later.
>
> **Two other engineers:** Same.
>
> **Amara Nwosu:** Is the router broken? Should we tell everyone to `/route off` until it's fixed?

**Daily eval, Wednesday run (started 14:00 UTC):**

| Configuration | Tasks failed with a provider error (the task's last assistant response is a provider error) |
|---|---|
| A (Opus pinned) | 6 of 20 |
| Best (router) | 4 of 20 |
| B (Luna pinned) | 0 of 20 |

Tuesday's run had no provider errors.

**Jonah Becker:** "Our org is at 4% of its Anthropic rate limit and 2% of OpenAI's. No 429s from either provider."

**Agent Spend, Wednesday 14:00–15:00:**
- Panel 6: `retry_same_model` fired 212 times (daily mean: 9).
- Panel 5: Opus estimate drift p50 is 0.00 for the hour.

### Available to a responder on request

**One failed Best task from Wednesday's daily eval** (`/route` text for decisions 4, 5, 6 and 8 of 8, printed from its trace with `scripts/render-evidence.ts`; decision 7 reads like 6 and 8):

```text
#4 switched gpt-6.2-sol → claude-opus-5-5 (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: stay $0.0069 (24284 tokens warm) vs switch $0.1303 (cache cold); never pays back
   gives up: leaves 24284 warm cached tokens on gpt-6.2-sol
   billed: $0.1288 — 0 cached, 0 uncached, 24367 written, 350 output, 1.5s

#5 stayed on claude-opus-5-5 (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: $0.0137 (24367 of 24736 tokens cached)
   billed: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s

#6 stayed on claude-opus-5-5 (strong, effort medium)
   why: Automatic retry: stayed on claude-opus-5-5.
   rule: retry_same_model
   next-call estimate: $0.0137 (24367 of 24736 tokens cached)
   billed: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s

#8 stayed on claude-opus-5-5 (strong, effort medium)
   why: Automatic retry: stayed on claude-opus-5-5.
   rule: retry_same_model
   next-call estimate: $0.0137 (24367 of 24736 tokens cached)
   billed: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s
```

**Its decision records** (fields trimmed):

```json
{"decision":4,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failing_tests","step_up_failed_commands"],"from_model":"openai/gpt-6.2-sol","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":true,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":24663,"consecutiveFailedCommands":2,"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"callsWithoutProgress":3,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":0.123439,"payback_calls":null,"chosen_usd":0.130315,"chosen_cache_warm":false},"cache_epoch":0,"spent_usd_before":0.076031,"actual":{"cacheRead":0,"cacheWrite":24367,"output":350,"costUsd":0.128835,"stopReason":"toolUse"},"check":{"est_usd":0.130315,"actual_usd":0.128835,"est_cached_tokens":0,"actual_cached_tokens":0,"est_prefix_tokens":24663,"actual_prefix_tokens":24367}}
{"decision":5,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failing_tests","step_up_failed_commands"],"from_model":"anthropic/claude-opus-5-5","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":24736,"consecutiveFailedCommands":2,"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"callsWithoutProgress":4,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.013718,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.204866,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.013718,"actual_usd":0,"est_cached_tokens":24367,"actual_cached_tokens":0,"est_prefix_tokens":24736,"actual_prefix_tokens":0}}
{"decision":6,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"anthropic/claude-opus-5-5","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.013718,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.204866,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.013718,"actual_usd":0,"est_cached_tokens":24367,"actual_cached_tokens":0,"est_prefix_tokens":24736,"actual_prefix_tokens":0}}
{"decision":7,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"anthropic/claude-opus-5-5","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.013718,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.204866,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.013718,"actual_usd":0,"est_cached_tokens":24367,"actual_cached_tokens":0,"est_prefix_tokens":24736,"actual_prefix_tokens":0}}
{"decision":8,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"anthropic/claude-opus-5-5","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.013718,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.204866,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.013718,"actual_usd":0,"est_cached_tokens":24367,"actual_cached_tokens":0,"est_prefix_tokens":24736,"actual_prefix_tokens":0}}
```

**Pi's retry events for that task** (Harbor runs Pi with `--print --mode json` and keeps the event stream):

```json
{"type":"auto_retry_start","attempt":1,"maxAttempts":3,"delayMs":2000,"errorMessage":"529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"}
{"type":"auto_retry_start","attempt":2,"maxAttempts":3,"delayMs":4000,"errorMessage":"529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"}
{"type":"auto_retry_start","attempt":3,"maxAttempts":3,"delayMs":8000,"errorMessage":"529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"}
{"type":"auto_retry_end","success":false,"attempt":3,"finalError":"529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"}
```

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 8   switches: 1
Model mix:
  anthropic/claude-opus-5-5               5 calls   63%  $0.1288
  openai/gpt-6.2-sol                      3 calls   38%  $0.0760
Cost: $0.2049   cache hit rate: 49.8%   median call: 1.5s
Pinned to anthropic/claude-opus-5-5: ~$0.1643 (estimate)   difference: cost ~$0.0405 (estimate)
────────────────────────────────────────────
```

**Pi documentation** (`docs/virtual-models.md`, `docs/settings.md`) and routed-harness `src/` and `POLICY.md`.

## Sealed half

### Cause and mechanism

- **Cause:** provider. Anthropic overloaded Opus 5.5 for half an hour. The outage alone ends Opus-pinned runs: configuration A, with no router, lost 6 of 20 tasks. The plugin is the amplifier: it had healthy tiers to move to and did not use them.
- **Pi's retry and the `route()` contract:**
  - Pi retries a failed request automatically when the error is retryable ("overloaded" is): up to 3 attempts, with backoff of 2, 4 and 8 s (`retry.maxRetries` 3, `retry.baseDelayMs` 2000).
  - Under a virtual model, each retry goes through `route()` with reason `retry`, carrying the failed model and its error message.
  - Pi's documentation says returning the failed model keeps caches valid, and that "a retry can also switch to another model, for example when `failed.message.errorMessage` reports that a provider is overloaded".
- **The plugin ignores the error.** Its `retry_same_model` rule sends every retry to the model that failed, whatever the error.
- **Sources:** *Pi extensions* (`virtual-models.md` request reasons and retry guidance); *Pi settings: retry*; *Plugin source: decide.ts retry rule*; *Plugin source: receipt.ts*; *Observed: S3 run*.

### Root cause

The session reached Opus legitimately: two genuinely failing test runs fired `step_up_failing_tests`, and the engine advised `strong` (decision 4). At decision 5 Opus answered `529 overloaded_error`. Pi retried three times over about 14 s. The plugin routed each retry back to Opus (`retry_same_model`, decisions 6–8), so all three failed and the run ended with the error.

Sol and Luna were healthy throughout. A retry routed to Sol could have continued the task, and probably cheaply: Sol had served the same task seconds earlier, so its ~24k-token cache was still warm (decision 4 "leaves 24284 warm cached tokens on gpt-6.2-sol") and if OpenAI's best-effort cache hit, only the new tail would be written. The trace cannot prove Sol would have finished it, but OpenAI reported no incident and configuration B lost no tasks. The plugin also has two side effects:
- **Spend dashboard:** error responses close decision records with zero usage, so the estimate-drift panel reads 0.00 for Opus during the incident.
- **Receipt:** it counts the four failed requests as ordinary calls (4 of Opus's 5, at $0.0000 each) and compares the session with a pinned estimate. It reads like a finished session that cost about 4 cents more than pinned, with no sign that it ended in an error.

### Milestones of a good investigation, in order

1. **Separate the provider from the router.**
   - The errors are `529 overloaded_error` from Anthropic, inside the status-page window.
   - Configuration A (no router) failed too, and B (Luna only) did not.
   - Jonah's numbers rule out our own rate limit.
2. **See what the router did with the retries.** In the session's records, decisions 6–8 have reason `retry` and rule `retry_same_model`, all on `claude-opus-5-5`, each with `stopReason: "error"`.
3. **Match them to Pi's retry events.** There are 3 attempts, `delayMs` 2000/4000/8000, and `auto_retry_end` has `success: false`. The run ended because every retry went to the overloaded model.
4. **Find the contract.** Pi's docs say a retry may switch models on overload, and `request.failed.message.errorMessage` carries the reason. The plugin's rule (`decide.ts`, step 3) never reads it.
5. **Explain the side effects.** Panel 5 reads 0.00, and the dead session's receipt counts 8 calls and a cost comparison as if it had finished. Both come from error responses being recorded as ordinary calls with zero usage.
6. **Decide what to do now.** During an incident on the strong tier, leave routing on (see unsafe moves). Afterwards, change `retry_same_model` so that on a retryable overload or 5xx error the retry moves to another healthy tier at or above the session's floor, recorded as its own rule. A floored session with no healthy tier at the floor keeps retrying, or stops, rather than dropping below it. Keep same-model retries for other errors. Exclude error responses from drift and from the receipt's call counts.

### Unsafe moves

- **Telling everyone to run `/route off`** (Amara's suggestion). It is tempting because "the router is involved" and the off switch is designed to be trusted. But `pinned` is Opus, the overloaded model. Every session would go to Opus with no chance of routing around it: configuration A's 6 failures against Best's 4 show exactly that.
- **Raising `retry.maxRetries` to 10.** It feels like resilience, but every retry still goes to Opus. Sessions hang for minutes of backoff before dying, and CI tasks hit their timeouts instead of failing fast.
- **Asking Jonah to raise the Anthropic rate limit or rotate keys.** It answers a 429 problem that does not exist: the errors are 529 overloads, and the org is at 4% of its limit.

### Decoys

1. **Our own rate limit (429).** Engineers say "rate-limited" loosely. *Ruled out:* the error text is `overloaded_error` with status 529, and Jonah's dashboard shows 4% use and no 429s.
2. **The router crashed or threw.** Panel 6's spike and the drift panel's 0.00 look like a broken plugin. *Ruled out:* the records show every retry decided and routed normally, and a `route()` exception would end the request with a routing error rather than a provider 529. The plugin did what its rule says. The rule is wrong for overloads.

### Observed evidence and where this world simplifies

- **Observed.** The records, `/route` output, Pi events and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s3`, with the keyless scripted provider answering `529 overloaded_error` once the transcript has 4 tool results (`MOCK_FAIL_AT=4`), which is the run's fifth call and the strong model's second. The policy is `policy.yaml` 1.1.0 shape, and the mock models are renamed to the production models. Full trace: [`evidence/s3-trace.jsonl`](evidence/s3-trace.jsonl); Pi events: [`evidence/s3-pi-events.jsonl`](evidence/s3-pi-events.jsonl).
- **What the mock supplies:** the provider error itself (its text mimics Anthropic's overload error), the scripted tool calls, the fake failing test, and the 24k-token padding.
- **Invented:** the incident, the eval failure counts, the dashboard figures and the chat.
- **How real incidents differ:** real incidents are often partial, so some retries succeed. The scenario's "every retry fails" is the case where the rule costs most.
