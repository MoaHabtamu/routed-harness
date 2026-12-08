# Sources

Each mechanism in the world and the scenarios is cited by the aliases below. External pages were read on 7 and 8 December 2026. Pi source paths are relative to `node_modules/@earendil-works/` in this repository, at the pinned Pi 1.8.0. Plugin paths are relative to the repository root at the interim commit.

## Brief aliases

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **Pi extensions** | Pi, Extension API, local copy `pi-coding-agent/docs/extensions.md` and `docs/virtual-models.md` (Pi 1.8.0) | See below | World, S1–S4 |
| **Prompt caching prices B** | OpenAI, Prompt caching, https://developers.openai.com/api/docs/guides/prompt-caching (redirected from platform.openai.com) | See below | World (Sol's cache), Corrections |
| **Brier 1950** | Brier, *Verification of forecasts expressed in terms of probability*, Monthly Weather Review 78(1), 1950 | The score applied to `PREDICTIONS.md` | PREDICTIONS |

What each brief source supports:
- **Pi extensions:**
  - `registerVirtualModel` and `route()` decide every request. The `request.reason` values are `user`, `continuation`, `retry` and `direct`; `direct` covers compaction summaries (`virtual-models.md` lines 77–84).
  - Compaction is checked against the routed model's window. If that window is too small, "Pi compacts before sending the request; the route stays as the router chose it" (`virtual-models.md` line 29).
  - Switching models "loses the prompt cache" (line 84).
  - `pi.setModel`, `pi.appendUsage` and `before_provider_request`.
- **Prompt caching prices B:**
  - Caching is automatic for prompts of at least 1,024 tokens.
  - Cached state lives on individual machines. Routing uses a prefix hash and `prompt_cache_key`, and "traffic above 15 requests per minute can lead to overflow routing". Keys "do not pin requests to a machine or guarantee a cache hit".
  - GPT-5.6 and later: default lifetime "30m" (at least 30 minutes, refreshed by reads), or "12h". Writes cost 1.25× input ("30m") or 2.5× ("12h"). Reads cost 0.1×, and 0.05× for GPT-6.2 Sol.
  - The usage fields are `input_tokens_details.cached_tokens` and `cache_write_tokens`. (This page covers the API. Through the Codex login, our real runs saw no cache-write tokens at all; see *Observed: real-provider smoke*.)

## Pi 1.8.0 source and catalog (read in this repository)

| Alias | Location | What it shows | Used in |
|---|---|---|---|
| **Pi source: bash tool** | `pi-coding-agent/dist/core/tools/bash.js` lines 335–340 | A non-zero exit code makes the tool result an error for the model (`isError: true`) | S1 |
| **Pi source: agent-session.js prepareRequest** | `pi-coding-agent/dist/core/agent-session.js` lines 489–557 | `route()` runs first. Then `_exceedsCompactionThreshold(route.model, projection)` triggers `_runAutoCompaction("threshold")`, and the request goes to the routed model with the compacted context ("The route stands") | S2 |
| **Pi source: agent-session.js compaction before a pinned response** | `pi-coding-agent/dist/core/agent-session.js` lines 494–503 (`_compactBeforeNextAssistantResponse`) | For a physical (pinned) model, Pi checks the projected context before each response and compacts first if it is past the threshold | S2 |
| **Pi source: compaction.js shouldCompact** | `pi-coding-agent/dist/core/compaction/compaction.js` lines 173–177; `settings-defaults.js` line 10; `docs/compaction.md` lines 32–35 | Compaction when `contextTokens > contextWindow − reserveTokens`, default reserve 16,384 | S2 |
| **Pi source: agent-session.js summary routing** | `pi-coding-agent/dist/core/agent-session.js` lines 292–299 | A summary request under a virtual model is routed with `reason: "direct"`, and sized to the model it gets | S2 |
| **Pi source: compaction utils (2,000-character cut)** | `pi-coding-agent/dist/core/compaction/utils.js` lines 83–95 and 134–137 | Tool results are cut to 2,000 characters when the transcript is serialised for the summary | S2 |
| **Pi source: overflow not retryable** | `pi-coding-agent/dist/core/agent-session.js` lines 3180–3188; `docs/virtual-models.md` line 81 | A context overflow is not a retryable error; Pi recovers from it by compacting, then retrying | S2 |
| **Pi settings: retry** | `pi-coding-agent/docs/settings.md` lines 131–134; `settings-defaults.js` lines 19–20 | Automatic retry on transient errors: `retry.maxRetries` 3, `retry.baseDelayMs` 2000 (delays 2, 4, 8 s) | S3 |
| **Pi source: cache warming** | `pi-coding-agent/docs/settings.md` line 24; `docs/models.md` line 112; `settings-defaults.js` line 64; `pi-ai/dist/cache-warming.js` lines 26–33 | `cacheWarming: "idle"` by default. A model is warmed only if its catalog entry has `promptCache`; the Codex and OpenRouter entries have none, so nothing in this pool is warmed | World |
| **Pi source: openai-responses-shared.js usage** | `pi-ai/dist/api/openai-responses-shared.js` lines 519–534 | Responses `cached_tokens` maps to `cacheRead` and `cache_write_tokens` to `cacheWrite` (Sol through Codex uses this path); cost is computed from the catalog | World |
| **Pi source: openai-completions.js usage** | `pi-ai/dist/api/openai-completions.js` lines 1128–1135 and 1153–1156; `pi-ai/dist/utils/openrouter-cost.js` | For OpenRouter, `prompt_tokens_details.cached_tokens` is the cache read; a provider-reported cost replaces the catalog cost and is marked `totalFromProvider` | World |
| **Pi catalog: prices** | `pi-ai/dist/providers/data/openai-codex.json` (`gpt-6.2-sol`); `openrouter.json` (`meta/muse-ember`, the paid predecessor, at 0.10 / 0.004 / 0 / 0.50) | See below | World, S1–S4 |
| **Pi catalog: context windows** | Same file; `policy/models.json` for Ember | Sol: 500,000, with a long-context price tier above 272,000 input tokens (`tiers: inputTokensAbove 272000`: 4 / 0.20 / 5 / 15). Ember: 1,048,576. Pi compacts at the catalog window | S2 |
| **Pi models.json** | `policy/models.json`; Pi `docs/models.md` | Adds `meta/muse-ember-1.1:free` to Pi's `openrouter` provider (OpenAI-compatible completions, window 1,048,576, no `supportsMidConvoEffort`) | World |
| **Pi source: session-manager.js compaction entry** | `pi-coding-agent/dist/core/session-manager.js` lines 920–935 (`appendCompaction`) | The session file's `compaction` entry carries the summary, `tokensBefore`, details (files read) and the summary's usage | S2 |
| **Pi source: retry classifier** | `pi-ai/dist/utils/retry.js` lines 1–60 | Retryable: overloads, rate limits, 429 and listed 5xx. Not retryable: quota, billing and subscription limits, including the ChatGPT sign-in's shared usage limit (`subscription_sharing_usage_limit_exceeded`, lines 19–21) | World, S3, PREDICTIONS |

Prices in USD per million tokens (input / cache read / cache write / output):

| Model | Input | Cache read | Cache write | Output | Where the price comes from | Cache lifetime in catalog |
|---|---|---|---|---|---|---|
| GPT-6.2 Sol (Codex) | 2 | 0.10 | 2.50 | 10 | Pi catalog; matches Prompt caching prices B | none |
| Muse Ember 1.1 | 0.10 | 0.004 | 0 | 0.50 | *OpenRouter: Muse Ember*, the list price of the paid predecessor (1.1 has only a free endpoint), set in `policy.yaml` and `policy/models.json` | none |

## The plugin (routed-harness, read at the interim commit)

| Alias | Location | What it shows | Used in |
|---|---|---|---|
| **Plugin source: features.ts** | `src/features.ts` lines 166–194 | Every bash result with `isError` counts as a failed command. A test command with `isError` counts as a failing test run. `failingTestRuns` resets only on a passing test | S1 |
| **Plugin source: decide.ts forced switches** | `src/policy/decide.ts` lines 332–382 | `budget_exceeded` picks the cheapest tier the floor allows. Budget switches, tier step-ups (up to the step-up's own tier) and moves up to meet a floor are `forced` past the spacing and payback gates; only a move up from below the floor passes the switch cap. No rule checks the target's context window | World, S2 |
| **Plugin source: decide.ts step-up** | `src/policy/decide.ts` lines 262–301 and 384–399 (the effort raise is settled in step 9) | Failed-command, failing-test, same-file and no-progress triggers. "One tier up" is counted in the pool's own tiers, so from Ember it is Sol. On a warm model that accepts effort changes, the first trigger raises effort (`step_up_effort`); Ember does not, so in this pool a step-up from Ember switches | S1 |
| **Plugin source: decide.ts step-down and payback** | `src/policy/decide.ts` lines 302–312 and 370–376 | `step_down_quiet` after `quiet_calls` and a passing test. A non-forced downgrade on a warm cache must pay back within `require_payback_within_calls`; the target's window is never checked | S2 |
| **Plugin source: decide.ts retry rule** | `src/policy/decide.ts` lines 227–232 | Every `retry` request stays on the failed model, whatever the error | S3 |
| **Plugin source: decide.ts tiers and step-up** | `src/policy/decide.ts` lines 234–261 and 370 (only a move down meets the payback gate); `src/policy/schema.ts` (`snapTier`, `tierUp`, `availableTiers`) | Engine advice is snapped to the pool's tiers, so `mid` becomes strong in a two-tier pool. On a first call with confidence below 0.6, the policy's `start_tier` is used whichever way the advice leaned. Upward moves are never gated on cost, and no rule checks the target's context window | S2, S4 |
| **Plugin source: rules engine** | `src/engines/rules.ts` lines 18–63 | Trouble = failed commands ≥ 2, failing test runs ≥ 1, same-file edits ≥ 3, calls without progress ≥ 6; two or more advise `strong` at 0.85. A first call (including a sub-task's) on a task without hard words advises `mid` at 0.55; an edit advises `mid` at 0.65 ("editing code") | S1, S2, S4 |
| **Plugin source: receipt.ts** | `src/receipt.ts` lines 49–97; `src/index.ts` lines 245–294 (`message_end` records every response) | Every recorded call counts in the receipt, including error responses with zero usage; compaction-summary usage is not a recorded call | S2, S3 |
| **Plugin source: decide.ts sensitive_floor** | `src/policy/decide.ts` lines 316–330; helper lines 124–147 | The sticky floor from touched sensitive paths, applied after engine advice | S4 |
| **Plugin source: index.ts flushPending** | `src/index.ts` lines 141–147, 197 and 245–294 | Each `route()` call first writes any pending decision as "no response". `message_end` closes a pending decision only if its model matches | S2 |
| **Plugin source: index.ts delegate_subtask** | `src/index.ts` lines 432–580 | The sub-task tier comes from `decide()` with `initialState()` and spec-only features; the parent's floor is not passed | S4 |
| **Plugin source: index.ts list price** | `src/index.ts` lines 127–139 (`listPriceUsd`) | When the provider reports its own cost (OpenRouter's $0 for the free endpoint), the call is repriced at the pool's policy price; the provider's figure is kept as `providerCostUsd` | World, S1–S4 |
| **Plugin source: subtask.ts runChild** | `src/subtask.ts` | The child runs `pi -ne … --model <tier> --no-session`: no extensions, no router | S4 |
| **Plugin source: economics.ts CacheTracker** | `src/economics.ts` | A model counts as warm if its last call was within its lifetime in the same epoch. There is no notion of hit probability or request rate | World |
| **KNOWN_GAPS 9** | `KNOWN_GAPS.md` item 9 | Sub-task children are not routed or floor-checked call by call | S4 |
| **Policy 2.0.0** | `policy/policy.yaml`; `test/fixtures/policy.prodshape.yaml` (the same policy with mock model ids, used by the scenario runs) | Two tiers (Sol strong, Ember cheap), `pinned: strong`, `start_tier: cheap`, `compaction.summary_tier: cheap`, `cache_ttl_seconds` 1,800 for Sol and 300 for Ember (assumed), Ember's `price`, budget $3.00, `sensitive_paths` | World, S1–S4 |

## Observed in our own runs

The scenario runs use `scripts/integration.sh` (Pi 1.8.0, the plugin, the keyless scripted provider `test/fixtures/mock-provider.ts` with `MOCK_CATALOG=prod`, no network) on policy 2.0.0 with mock models priced, windowed and reporting usage like the real pool. `scripts/collect-evidence.py` copies their traces into `interim/world/evidence/`, and `scripts/render-evidence.ts` renames the mock models to the production ones.

| Alias | Where | What was observed | Used in |
|---|---|---|---|
| **Observed: grepmiss run** | `scripts/integration.sh grepmiss` on the three-tier test policy; trace `interim/world/evidence/s1-grepmiss-observed.jsonl` (mock names not renamed) | Two `grep -rn` searches with no match (exit 1) gave `consecutiveFailedCommands: 2`, and `step_up_failed_commands` switched cheap → mid at decision 4, although nothing had failed | S1 |
| **Observed: S1 run** | `scripts/integration.sh s1`; evidence `s1-trace.jsonl`, `s1-receipt.txt` | Two empty greps move a read-only investigation from Ember to Sol at decision 4 (`step_up_failed_commands`); `pytest -k` (exit 5) makes the engine advise `strong` from decision 5; 10 of 13 calls on Sol, $0.1102 against a pinned estimate of $0.1373 | S1 |
| **Observed: S2 run** | `scripts/integration.sh s2`; evidence `s2-trace.jsonl`, `s2-pi-events.jsonl` (`compaction_start`/`compaction_end`), `s2-receipt.txt` | With Sol's long-context rate applied, the session reaches 471,582 tokens on Sol with $1.69 spent; after a step-down to Ember at 472,359 tokens (decision 21), an edit moves the 497,396-token session back to Sol (decision 26, `actual: null`, $2.39 spent); Pi compacts (`tokensBefore` 497,396); the summary is a second decision 26 (`direct_request`, Ember); the receipt leaves out the summary's usage and reports routing as costing more than its base-rate pinned estimate | S2 |
| **Observed: S3 run** | `scripts/integration.sh s3`; evidence `s3-trace.jsonl`, `s3-pi-events.jsonl`, `s3-receipt.txt` | Ember answers an OpenRouter-style 429 from decision 5; Pi retries 3 times (2/4/8 s), each routed `retry_same_model` to Ember; `auto_retry_end` has `success: false`; the receipt shows a saving | S3 |
| **Observed: S4 run** | `scripts/integration.sh s4`; evidence `s4-trace.jsonl`, `s4-receipt.txt` | Parent floored on Sol from decision 2; the sub-task (decision 5) runs on Ember by `start_tier`, without the floor, and rewrites `src/payments/refunds.py`. Run against the files it left, `refund(0.125)` returns 0.12; the original half-up call returns 0.13 | S4 |
| **Observed: OpenRouter free-tier 429** | Harbor 0.28.0 job, 8 December 2026, Pi 1.8.0 and the plugin with a test policy on `google/gemma-4-31b-it:free`; router trace `interim/world/evidence/s3-openrouter-429-observed.jsonl`, Pi events `s3-openrouter-429-pi-events.jsonl` | A real 429 "temporarily rate-limited upstream" with metadata `provider_name` "Google AI Studio", `is_byok` false, `limit_source` `upstream_provider_shared_pool`; 3 Pi retries at 2/4/8 s, all routed `retry_same_model`; the task scored 0 | World, S3, PREDICTIONS |
| **Observed: real-provider smoke** | `scripts/real-smoke.sh` (Docker, the Codex login and `policy/models.json` copied in read-only; output in `tmp/`, not committed) on the production pool, 8 December 2026 | Sol and Ember both answer through Pi with the router; a switch Sol → Ember happened at decision 4 and the small task's tests passed. Codex reported no cache-write tokens and cached reads in 1,024-token blocks; Ember often reported 116 cached tokens; OpenRouter reported a cost of $0, which the plugin repriced to list ($0.0004) | World, KNOWN_GAPS |
| **Observed: integration suite** | `scripts/integration.sh` (stepup, floor, subtask, off, probe) | Sub-task children run pinned on the chosen tier (`subtask`). A `pi.setModel` change takes effect at the next call (`probe`) | S4 |
| **Observed: Harbor smoke** | `scripts/harbor-smoke.sh` (job output in `tmp/`, which is not committed; rerun the script to reproduce) | The plugin loads in Harbor 0.28.0 with Pi 1.8.0, and traces land in `agent/router-traces/` | World (evaluation) |

## Other references

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **grep exit status** | GNU grep manual, "Exit Status"; ripgrep follows the same convention | Exit 0 if a line is selected, 1 if none, 2 on error | S1 |
| **pytest exit codes** | pytest documentation, "Exit codes" (docs.pytest.org) | 1 = tests failed, 4 = usage error, 5 = no tests collected | S1 |
| **OpenRouter: limits** | https://openrouter.ai/docs/api-reference/limits (read 8 December 2026) | Free models: 20 requests a minute; 50 a day, or 1,000 a day once at least 10 credits were bought. A 429 can come from OpenRouter or from the upstream provider. `GET /api/v1/key` reports the day's free requests used | World, S3 |
| **OpenRouter: errors** | https://openrouter.ai/docs/api-reference/errors (read 8 December 2026) | OpenRouter's own 429 is "Rate limit exceeded" with `error_type` `rate_limit_exceeded` (an upstream rate limit can carry the same type); 401 means a missing, invalid or revoked key. The docs do not describe `limit_source` or `is_byok` on a 429; we saw them in real responses. The docs name `metadata.provider_code` for an upstream error's code; the real bodies carried `provider_error_code` | S3 |
| **OpenRouter: Muse Ember 1.1** | OpenRouter model catalog entry for `meta/muse-ember-1.1:free` (read 8 December 2026) | The free endpoint and its 1,048,576-token window; there is no paid 1.1 endpoint | World, policy 2.0.0 |
| **OpenRouter: Muse Ember** | OpenRouter model page for `meta/muse-ember`, the paid predecessor (read 8 December 2026) | The list prices used for Ember as a proxy: 0.10 input, 0.50 output, 0.004 cache read per million tokens | World, S3, policy 2.0.0 |

## Corrections made while checking sources

These are recorded for honesty; none changes a scenario.

- Before reading Prompt caching prices B, I assumed OpenAI bills no cache writes. I changed the estimator to price OpenAI rebuilds at the input price (commit `9e08511`). The page shows that GPT-5.6 and later bill writes at 1.25× and report `cache_write_tokens`, so that change was reverted (`cfbd06d`).
- The real error was the cache lifetime. Policy 1.0.0 used the 300 s default for OpenAI models, because Pi's catalog lists none. OpenAI documents at least 30 minutes, so policy 1.1.0 sets 1,800 s (`c184bef`).
- Policy 2.0.0 (8 December) replaced the Anthropic/OpenAI API-key pool with the Codex plan and OpenRouter's free endpoint, and the scenarios were re-run on it. Since neither model has a per-token bill, every dollar figure became a list-price equivalent (`listPriceUsd`), so a free model is not shown as costing nothing.
