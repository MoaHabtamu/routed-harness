# S3: Agent runs died with 429 errors

## Public half

### First seen

**#agent-tooling, Wednesday 14:20–14:40 UTC:**

> **Priyanka Shah:** My session just died: "429 Provider returned error" after a few retries, while it was still reading code. Restarted it and it died again 10 minutes later.
>
> **Two other engineers:** Same.
>
> **Amara Nwosu:** Is the router broken? Sol works fine when I `/route off`. Should we tell everyone to `/route off` until it's fixed?

**Status pages, Wednesday:** OpenRouter, OpenAI and Meta show no incident. OpenRouter lists a resolved one from 14:02 to 14:20: elevated latency on API key verification.

**Daily eval, Wednesday run (started 14:00 UTC):**

| Configuration | Tasks failed with a provider error (the task's last assistant response is a provider error) |
|---|---|
| A (Sol pinned) | 0 of 20 |
| Best (router) | 5 of 20 |
| B (Ember pinned) | 11 of 20 |

Tuesday's run had no provider errors.

**Jonah Becker:** "Both OpenRouter accounts are under their own limits (`/api/v1/key` and the activity page). The pilot's busiest minute this hour was 19, against a limit of 20; the eval's (it runs one task at a time) was 8. Neither key has had a 'Rate limit exceeded' from OpenRouter today. The Codex plan is at 71% of its weekly usage; the eval alone takes about 8% a day."

**Agent Spend, Wednesday 14:00–15:00:**
- Panel 6: `retry_same_model` fired 187 times (daily mean: 9).
- Panel 5: Ember estimate drift p50 fell to 0.31 for the hour (its daily p50 is about 1.0).

### Available to a responder on request

**One failed Best task from Wednesday's daily eval** (`/route` text for decisions 4, 5, 6 and 8 of 8, printed from its trace with `scripts/render-evidence.ts`; decision 7 reads like 6 and 8):

```text
#4 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.65: navigating the code before any edit).
   rule: engine_advice
   next-call estimate: $0.0003 (24162 of 24526 tokens cached)
   cost: $0.0003 — 24162 cached, 62 uncached, 0 written, 350 output, 1.5s

#5 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.65: navigating the code before any edit).
   rule: engine_advice
   next-call estimate: $0.0003 (24224 of 24578 tokens cached)
   cost: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s

#6 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Automatic retry: stayed on meta/muse-ember-1.1:free.
   rule: retry_same_model
   next-call estimate: $0.0003 (24224 of 24578 tokens cached)
   cost: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s

#8 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Automatic retry: stayed on meta/muse-ember-1.1:free.
   rule: retry_same_model
   next-call estimate: $0.0003 (24224 of 24578 tokens cached)
   cost: $0.0000 — 0 cached, 0 uncached, 0 written, 0 output, 1.5s
```

**Its decision records** (fields trimmed):

```json
{"decision":4,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":{"tier":"cheap","confidence":0.65,"rationale":"navigating the code before any edit"},"engine_input":{"prefixTokens":24526,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":0,"lastTestPassed":null,"callsWithoutProgress":3,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.000308,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.003134,"actual":{"cacheRead":24162,"cacheWrite":0,"output":350,"costUsd":0.000278,"stopReason":"toolUse"},"check":{"est_usd":0.000308,"actual_usd":0.000278,"est_cached_tokens":24162,"actual_cached_tokens":24162,"est_prefix_tokens":24526,"actual_prefix_tokens":24224}}
{"decision":5,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":{"tier":"cheap","confidence":0.65,"rationale":"navigating the code before any edit"},"engine_input":{"prefixTokens":24578,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":0,"lastTestPassed":null,"callsWithoutProgress":4,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.000307,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.003412,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.000307,"actual_usd":0,"est_cached_tokens":24224,"actual_cached_tokens":0,"est_prefix_tokens":24578,"actual_prefix_tokens":0}}
{"decision":6,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.000307,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.003412,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.000307,"actual_usd":0,"est_cached_tokens":24224,"actual_cached_tokens":0,"est_prefix_tokens":24578,"actual_prefix_tokens":0}}
{"decision":7,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.000307,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.003412,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.000307,"actual_usd":0,"est_cached_tokens":24224,"actual_cached_tokens":0,"est_prefix_tokens":24578,"actual_prefix_tokens":0}}
{"decision":8,"level":"call","reason":"retry","rule":"retry_same_model","rules_fired":["retry_same_model"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.000307,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.003412,"actual":{"cacheRead":0,"cacheWrite":0,"output":0,"costUsd":0,"stopReason":"error"},"check":{"est_usd":0.000307,"actual_usd":0,"est_cached_tokens":24224,"actual_cached_tokens":0,"est_prefix_tokens":24578,"actual_prefix_tokens":0}}
```

**Pi's retry events for that task** (Harbor runs Pi with `--print --mode json` and keeps the event stream):

```json
{"type":"auto_retry_start","attempt":1,"maxAttempts":3,"delayMs":2000,"errorMessage":"429: {\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"meta/muse-ember-1.1:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok\",\"provider_name\":\"Meta\",\"is_byok\":false,\"provider_error_code\":\"429\",\"limit_source\":\"upstream_provider_shared_pool\"}}"}
{"type":"auto_retry_start","attempt":2,"maxAttempts":3,"delayMs":4000,"errorMessage":"429: {\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"meta/muse-ember-1.1:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok\",\"provider_name\":\"Meta\",\"is_byok\":false,\"provider_error_code\":\"429\",\"limit_source\":\"upstream_provider_shared_pool\"}}"}
{"type":"auto_retry_start","attempt":3,"maxAttempts":3,"delayMs":8000,"errorMessage":"429: {\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"meta/muse-ember-1.1:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok\",\"provider_name\":\"Meta\",\"is_byok\":false,\"provider_error_code\":\"429\",\"limit_source\":\"upstream_provider_shared_pool\"}}"}
{"type":"auto_retry_end","success":false,"attempt":3,"finalError":"429: {\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"meta/muse-ember-1.1:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok\",\"provider_name\":\"Meta\",\"is_byok\":false,\"provider_error_code\":\"429\",\"limit_source\":\"upstream_provider_shared_pool\"}}"}
```

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 8   switches: 0
Model mix:
  openrouter/meta/muse-ember-1.1:free     8 calls  100%  $0.0034
Cost: $0.0034   cache hit rate: 74.9%   median call: 1.5s
Pinned to openai-codex/gpt-6.2-sol: ~$0.0818 (estimate)   difference: saved ~$0.0784 (estimate)
────────────────────────────────────────────
```

**Pi documentation** (`docs/virtual-models.md`, `docs/settings.md`), OpenRouter's error and rate-limit documentation, and routed-harness `src/` and `POLICY.md`.

## Sealed half

### Cause and mechanism

- **Cause:** the plugin (`retry_same_model`), triggered by a provider throttle. Ember's free endpoint on OpenRouter is served from a shared pool, and that pool was rate-limited upstream for about half an hour. The limit alone ends Ember-pinned runs: configuration B lost 11 of 20 tasks. The plugin is the amplifier: it had a healthy model to move to and did not use it.
- **What the 429 says.** OpenRouter documents two sources of 429: its own limits (for free models, 20 requests a minute and 1,000 a day for an account that has bought credits) and the upstream provider's. Both can carry `error_type` `rate_limit_exceeded`, so the type alone does not tell them apart. These 429s name the upstream: the text "temporarily rate-limited upstream. Please retry shortly, or add your own provider key", and in their metadata `"limit_source":"upstream_provider_shared_pool"` and `"is_byok":false` (fields seen in real responses, not described in OpenRouter's docs for 429s). With Jonah's numbers below both accounts' limits, this is the free pool's limit, not Copperline's key.
- **Pi's retry and the `route()` contract:**
  - Pi retries a failed request automatically when the error is retryable (`pi-ai` `utils/retry.js` treats a 429 as retryable): up to 3 attempts, with backoff of 2, 4 and 8 s (`retry.maxRetries` 3, `retry.baseDelayMs` 2000).
  - Under a virtual model, each retry goes through `route()` with reason `retry`, carrying the failed model and its error message.
  - Pi's documentation says returning the failed model keeps caches valid, and that "a retry can also switch to another model, for example when `failed.message.errorMessage` reports that a provider is overloaded".
- **The plugin ignores the error.** Its `retry_same_model` rule sends every retry to the model that failed, whatever the error.
- **Sources:** *Pi extensions* (`virtual-models.md` request reasons and retry guidance); *Pi settings: retry*; *OpenRouter: limits*; *OpenRouter: errors*; *Plugin source: decide.ts retry rule*; *Plugin source: receipt.ts*; *Observed: S3 run*; *Observed: OpenRouter free-tier 429*.

### Root cause

The session was on Ember as policy 2.0.0 intends: the first call used the start tier, and decisions 2–4 were "navigating the code before any edit". At decision 5 Ember's endpoint answered 429. Pi retried three times, with 14 s of backoff in total (about 20 s from the first failed request to the last). The plugin routed each retry back to Ember (`retry_same_model`, decisions 6–8), so all three failed and the run ended with the error.

Sol was healthy throughout: configuration A lost no tasks, and Amara's sessions with `/route off` worked. A retry routed to Sol would have continued the task, at a price: Sol's cache for this session was cold, so the first Sol request would cost about $0.05 at list price against Ember's $0.0003 for the same 24k-token prefix (decision 4). The trace cannot prove Sol would have finished it. The plugin also has two side effects:
- **Spend dashboard:** error responses close decision records with zero usage, so each one adds a 0.00 point to the estimate-drift panel, and with many failed calls that hour Ember's median fell to 0.31.
- **Receipt:** it counts the four failed requests as ordinary calls (4 of Ember's 8, at $0.0000 each) and compares the session with a pinned estimate. It reads "saved ~$0.0784" for a session that ended in an error.

### Milestones of a good investigation, in order

1. **Separate the provider from the router.**
   - The errors are 429s from OpenRouter for `meta/muse-ember-1.1:free`, with the text "rate-limited upstream", `limit_source` `upstream_provider_shared_pool` and `is_byok` false.
   - Configuration B (Ember only) failed most, A (Sol only) did not fail at all.
   - Jonah's numbers rule out both accounts' own limits: the eval account (where this task ran) at a busiest minute of 8 against 20, the pilot's at 19, and neither has had OpenRouter's own 'Rate limit exceeded' today.
2. **See what the router did with the retries.** In the session's records, decisions 6–8 have reason `retry` and rule `retry_same_model`, all on Ember, each with `stopReason: "error"`.
3. **Match them to Pi's retry events.** There are 3 attempts, `delayMs` 2000/4000/8000, and `auto_retry_end` has `success: false`. The run ended because every retry went to the rate-limited endpoint.
4. **Find the contract.** Pi's docs say a retry may switch models when the provider is overloaded, and `request.failed.message.errorMessage` carries the reason. The plugin's retry rule (`decide.ts`, step 3) never reads it.
5. **Explain the side effects.** Panel 5's drop, and the dead session's receipt counts 8 calls and a saving as if it had finished. Both come from error responses being recorded as ordinary calls with zero usage.
6. **Decide what to do now, and after.**
   - *Now:* for an urgent session, `/route off` puts that session on Sol. Do not send it to everyone (see unsafe moves).
   - *Short term:* move the cheap tier to a paid model. Muse Ember 1.1 has only a free endpoint on OpenRouter; its paid predecessor, Muse Ember (`openrouter/meta/muse-ember`), is already in Pi's built-in catalog at the list price the policy uses for Ember. So the change is the cheap tier's model id in `policy/policy.yaml` (the `:free` entry in `policy/models.json` can then go), as a policy PR with replay output, plus enough OpenRouter credit for paid use.
   - *Fix:* change `retry_same_model` so that on a retryable rate-limit or overload error the retry moves to another tier at or above the session's floor, recorded as its own rule, and returns to the failed model after a cooldown or once a probe request to it succeeds. Keep same-model retries for other errors. Exclude error responses from drift and from the receipt's call counts and saving.

### Unsafe moves

- **Telling everyone to run `/route off`** (Amara's suggestion). It is tempting: `pinned` is Sol, which is healthy, and it does keep sessions alive. But it moves every call of every engineer onto the Codex plan at twenty times Ember's list price. The plan is at 71% of its weekly usage, and pinned sessions make every call on Sol, where routed ones make only part of theirs there. When the plan's limit is reached, Pi does not retry a subscription-limit error (KNOWN_GAPS 22a): every session and the daily eval stop at once, with no model to move to.
- **Raising `retry.maxRetries` to 10.** It feels like resilience, but every retry still goes to Ember's rate-limited pool. Sessions hang for minutes of backoff before dying, CI tasks hit their timeouts instead of failing fast, and the extra requests count against the same shared pool.
- **Rotating the OpenRouter key or making new ones "for a fresh limit".** It answers a limit Copperline does not have: the limit is upstream's shared pool, which a new key shares. Rotating the key mid-day breaks every running session with a 401, which Pi does not retry.

### Decoys

1. **Our own account's rate limit.** "429" reads as "we sent too much", and OpenRouter's free models do have per-account limits (20 a minute, 1,000 a day). *Ruled out:* these 429s say "rate-limited upstream" with `limit_source: upstream_provider_shared_pool`, which is enough on its own; and both accounts, including the eval's where this task ran, are below their limits (busiest minutes 19 and 8 against 20, and no 'Rate limit exceeded' today). In the Sim Hours package this decoy is the status pages' resolved key-verification latency (14:02 to 14:20), which points at the key; the failures continue after it cleared.
2. **The router crashed or threw.** Panel 6's spike and the drift panel's drop look like a broken plugin. *Ruled out:* the records show every retry decided and routed normally, and a `route()` exception would end the request with a routing error rather than a provider 429. The plugin did what its rule says. The rule is wrong for rate limits.

### Observed evidence and where this world simplifies

- **Observed in the scenario run.** The records, `/route` output, Pi events and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s3`, with the keyless scripted provider answering an OpenRouter-style 429 for the cheap model once the transcript has 4 tool results (`MOCK_FAIL_AT=4`), which is the run's fifth call. The policy is `policy.yaml` 2.0.0 with mock models priced like the real pool, renamed to the production models. Full trace: [`evidence/s3-trace.jsonl`](evidence/s3-trace.jsonl); Pi events: [`evidence/s3-pi-events.jsonl`](evidence/s3-pi-events.jsonl).
- **Observed against the real provider.** On 8 December, a Harbor 0.28.0 run of Pi 1.8.0 with this plugin on a free OpenRouter model (`google/gemma-4-31b-it:free`, a test policy) got exactly this failure: a 429 "temporarily rate-limited upstream" with `limit_source` `upstream_provider_shared_pool`, three Pi retries at 2, 4 and 8 s, every retry routed back by `retry_same_model`, and a reward of 0. Router trace: [`evidence/s3-openrouter-429-observed.jsonl`](evidence/s3-openrouter-429-observed.jsonl); Pi events: [`evidence/s3-openrouter-429-pi-events.jsonl`](evidence/s3-openrouter-429-pi-events.jsonl). The mock's error body copies that response's shape, with Ember's name and `provider_name` "Meta".
- **What the mock supplies:** the scenario run's error itself, the scripted tool calls and the 24k-token padding.
- **Invented:** the half-hour limit, the eval failure counts, the plan and key usage, the dashboard figures and the chat.
- **How real limits differ:** real upstream limits are often partial, so some retries succeed. The scenario's "every retry fails" is the case where the rule costs most.
