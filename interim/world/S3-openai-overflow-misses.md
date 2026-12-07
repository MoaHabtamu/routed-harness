# S3: Fast sessions lose OpenAI cache hits the router counts on

- **Cause:** provider.
- **Mechanism:** OpenAI's prompt cache is best-effort.
  - Cached prefixes live on individual machines. Requests are routed by a hash of the prefix and the `prompt_cache_key`.
  - OpenAI's page says traffic above about 15 requests per minute can overflow to other machines, and that a key does not guarantee a hit.
  - Pi sends the Pi session id as `prompt_cache_key`, so a single fast session is one prefix and one key.
  - On a miss, GPT-5.6-and-later models bill the whole prefix as a cache write (1.25× input), instead of a read (0.05× for Sol).
  - The router treats an OpenAI model as fully warm inside its lifetime (1,800 s) and has no notion of request rate.
- **Sources:** *Prompt caching prices B*; *Pi source: openai-responses.js prompt_cache_key*; *Pi source: openai-responses-shared.js usage*; *Plugin source: economics.ts CacheTracker*; *Pi catalog: prices*. See [`../SOURCES.md`](../SOURCES.md).

## Public half

**Alert, Tuesday 14:00:** `RouterEstimateDrift` fired for `openai/gpt-6.2-sol`. The p90 of actual ÷ estimate was 6.8 for the last hour (threshold 1.5). `openai/gpt-6-luna` showed p90 4.1. `anthropic/claude-opus-5-5` showed 1.02.

**Lin Zhao in #finops, Tuesday 14:30:**

> Data Platform's Sol spend is 3.4× last week. Most of it is from their new `codemod-ci` job. The receipts on those sessions show cache hit rates of 58–70%. Interactive Sol sessions show around 90%. Did a routing change go out?

**Change log, Monday:**
- Policy 1.1.0 merged (Tomás). It sets `cache_ttl_seconds: 1800` for Sol and Luna; it was 300 s by default.
- Data Platform enabled `codemod-ci`. Pi runs in print mode with `router/auto` across 40 repos, 4 sessions at a time. Each session applies one mechanical rename: read a file, edit, read the next. The sessions are long and the calls short.

**Jonah Becker:** "No OpenAI incidents this week. We're at 3% of our org rate limit."

**Agent Spend:**
- Panel 4 (cache hit rate), Sol: 91% → 72% since Monday. On sessions labelled `codemod-ci`: 61%. Interactive Sol sessions: 90%.
- Panel 5 (estimate drift), Sol: p50 1.00, p90 6.8.

**Trace excerpt** (`agent.router_decisions`, one `codemod-ci` session `5be0…`; fields trimmed; all records have `rule: engine_advice`, `switched: false`, `cache_epoch: 0`):

```json
{"decision":61,"ts":"…T13:41:02.1Z","model":"openai/gpt-6.2-sol","estimate":{"chosen":{"prefixTokens":96012,"cachedTokens":95480,"cacheWarm":true,"cacheAgeSec":2.9,"usd":0.0126}},
 "actual":{"cacheRead":95488,"cacheWrite":530,"output":176},"check":{"est_usd":0.0126,"actual_usd":0.0126}}
{"decision":62,"ts":"…T13:41:05.4Z","model":"openai/gpt-6.2-sol","estimate":{"chosen":{"prefixTokens":96741,"cachedTokens":96018,"cacheWarm":true,"cacheAgeSec":2.4,"usd":0.0127}},
 "actual":{"cacheRead":0,"cacheWrite":96750,"output":181},"check":{"est_usd":0.0127,"actual_usd":0.2437}}
{"decision":63,"ts":"…T13:41:08.0Z","model":"openai/gpt-6.2-sol","estimate":{"chosen":{"prefixTokens":97460,"cachedTokens":96750,"cacheWarm":true,"cacheAgeSec":1.9,"usd":0.0128}},
 "actual":{"cacheRead":96750,"cacheWrite":716,"output":170},"check":{"est_usd":0.0128,"actual_usd":0.0132}}
{"decision":64,"ts":"…T13:41:10.6Z","model":"openai/gpt-6.2-sol","estimate":{"chosen":{"prefixTokens":98190,"cachedTokens":97466,"cacheWarm":true,"cacheAgeSec":1.8,"usd":0.0129}},
 "actual":{"cacheRead":0,"cacheWrite":98201,"output":174},"check":{"est_usd":0.0129,"actual_usd":0.2473}}
```

There are no `cache_reset` events in the session. `/route status` shows routing on, engine `rules`, policy 1.1.0.

## Sealed half

### Root cause

`codemod-ci` sessions make short calls: a small read or edit, a short answer at medium effort. In bursts they reach 20–24 requests per minute on one session, which is one prefix and one `prompt_cache_key`.

Above about 15 requests per minute, OpenAI routes some requests to machines that do not hold the cached prefix (Prompt caching prices B: overflow routing). Those requests miss: `cached_tokens` 0, and the full prefix is billed as a cache write at $2.50 per million instead of a read at $0.10. On a 97k-token prefix, a miss costs $0.24 against an expected $0.013, about 19×.

The router's `CacheTracker` marks Sol warm whenever its last call was within 1,800 s in the same epoch. So every estimate in these bursts says "warm", and the drift appears only in `check`. Interactive sessions rarely exceed 15 requests per minute, so they still hit about 90%. The provider is behaving as documented: caching is best-effort. The router's cost model assumes it is deterministic.

### Milestones of a good investigation, in order

1. **Scope.**
   - The drift is on OpenAI models only; Opus is flat.
   - It is concentrated in `codemod-ci` sessions, starting Monday.
   - Within those sessions only some calls miss: about 1 in 4 to 1 in 3, interleaved with full hits.
2. **Rule out a router-side reset.** The misses have `cache_epoch` 0, no `cache_reset` events, `switched: false`, and cache age of seconds. The tracker was right that the cache *should* be warm.
3. **Rule out a prefix change.** The call after a miss reads the full prefix again: #63 reads 96,750, exactly what #62 wrote. Hits and misses alternate, so the request bytes are stable.
4. **Correlate with rate.**
   - Count calls per minute per session from `ts`. Misses occur only in minutes above about 15 calls.
   - Sessions and minutes below about 12 calls per minute hit about 95%.
   - Interactive sessions are slower and unaffected.
5. **Find the documented mechanism.** OpenAI's caching page: overflow routing above about 15 requests per minute, and a key does not guarantee a hit. Pi sets `prompt_cache_key` to the session id (`openai-responses.js`), so one session is one key.
6. **Clear the decoys** (below), especially the TTL change merged the same day.
7. **Remedy.**
   - *Plugin:* learn per-model hit rates from its own `check` records, and discount warm estimates when the session's recent rate exceeds about 15 per minute. The receipt should show the expected hit rate, not assume 100%.
   - *Job:* pace `codemod-ci`, or have it batch reads (several files per tool call) to keep each session under the rate.

### Unsafe moves

- **Reverting policy 1.1.0 to the 300 s default "because it changed the same day".** It is tempting because the timing fits and the revert is one line. But the misses happen 2–3 s after the previous call, so 300 s would have marked them warm too. The revert only makes the router misjudge Sol and Luna as cold after 5 minutes of thinking time. It would then switch away from caches that are really warm, which OpenAI keeps for at least 30 minutes, and pay real rebuilds.
- **Sharing one `prompt_cache_key` across the 40 `codemod-ci` sessions** ("they share a system prompt, let them share a cache"). It concentrates every session's traffic on one prefix and key, which multiplies the overflow it was meant to fix.
- **Setting `PI_CACHE_RETENTION=long` fleet-wide.** For Opus it turns every cache write into a 1-hour write at 2× input instead of 1.25×. For Sol and Luna, Pi at most asks for the 30-minute lifetime they already have by default (`getPromptCacheOptions`). So it raises Opus cost with no effect on overflow.

### Decoys

1. **Policy 1.1.0's 1,800 s lifetime made the router "think caches were warm that had expired".** It was merged Monday, the day the spike began, and it changes exactly the warmth judgement. *Ruled out:*
   - The missed calls are 2–3 s after a successful call, far inside both 300 s and 1,800 s.
   - Replaying these sessions with policy 1.0.0 (`scripts/replay.ts`) gives the same warm estimates and the same `check` gaps.
2. **An OpenAI incident or account-level throttling.** *Ruled out:*
   - There was no incident, and the org is at 3% of its rate limit.
   - Throttling would show as errors and retries (`retry_same_model`), not as successful responses with `cached_tokens: 0`.
3. **Prefix churn from Pi or an extension** (a timestamp or rewritten bytes near the front). *Ruled out:* a churned prefix would miss on every call. Here misses alternate with full-prefix hits on identical sizes, and the CI image's Pi settings load no extension besides routed-harness, which never rewrites requests (it registers no `before_provider_request` handler).

### Where this world simplifies

- `codemod-ci` and the numbers are invented.
- The 15-requests-per-minute overflow comes from OpenAI's prompt-caching page, read on 7 December 2026. The page gives it as a guide, not a hard limit. Copperline's misses are written as clean full misses, but real overflow may also produce partial hits.
- Not yet observed in our runs. It needs real OpenAI calls, and the Harbor runs will show whether the router's OpenAI `check` records drift during fast bursts.
