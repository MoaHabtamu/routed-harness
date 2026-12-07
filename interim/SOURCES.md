# Sources

Each mechanism in the world and the scenarios is cited by the aliases below. External pages were read on 7 December 2026. Pi source paths are relative to `node_modules/@earendil-works/` in this repository, at the pinned Pi 1.8.0. Plugin paths are relative to the repository root at the interim commit.

## Brief aliases

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **Pi extensions** | Pi, Extension API, local copy `pi-coding-agent/docs/extensions.md` and `docs/virtual-models.md` (Pi 1.8.0) | See below | World, S1–S4 |
| **Prompt caching prices A** | Anthropic, Prompt caching, https://platform.claude.com/docs/en/build-with-claude/prompt-caching | See below | World |
| **Prompt caching prices B** | OpenAI, Prompt caching, https://developers.openai.com/api/docs/guides/prompt-caching (redirected from platform.openai.com) | See below | World, policy 1.1.0 |
| **Brier 1950** | Brier, *Verification of forecasts expressed in terms of probability*, Monthly Weather Review 78(1), 1950 | The score applied to `PREDICTIONS.md` | PREDICTIONS |

What each brief source supports:
- **Pi extensions:**
  - `registerVirtualModel` and `route()` decide every request. The `request.reason` values are `user`, `continuation`, `retry` and `direct`; `direct` covers compaction summaries (`virtual-models.md` lines 77–84).
  - Compaction is checked against the routed model's window. If that window is too small, "Pi compacts before sending the request; the route stays as the router chose it" (`virtual-models.md` line 29).
  - Switching models "loses the prompt cache" (line 84).
  - `pi.setModel`, `pi.appendUsage` and `before_provider_request`.
- **Prompt caching prices A:**
  - The default lifetime is 5 minutes, refreshed on use; the 1-hour option costs extra.
  - Writes cost 1.25× input (5-minute) or 2× (1-hour). Reads cost 0.1×, and 0.05× for Opus 5.5 (example: Opus 5.5 at $4 input, $5 write, $0.20 read).
  - The minimum cacheable prompt is 512 tokens for Opus 5.5.
  - The usage fields are `cache_creation_input_tokens` and `cache_read_input_tokens`.
  - Changing thinking or effort parameters can invalidate message caches.
- **Prompt caching prices B:**
  - Caching is automatic for prompts of at least 1,024 tokens.
  - Cached state lives on individual machines. Routing uses a prefix hash and `prompt_cache_key`, and "traffic above 15 requests per minute can lead to overflow routing". Keys "do not pin requests to a machine or guarantee a cache hit".
  - GPT-5.6 and later: default lifetime "30m" (at least 30 minutes, refreshed by reads), or "12h". Writes cost 1.25× input ("30m") or 2.5× ("12h"). Reads cost 0.1×, and 0.05× for GPT-6.2 Sol.
  - The usage fields are `input_tokens_details.cached_tokens` and `cache_write_tokens`.

## Pi 1.8.0 source and catalog (read in this repository)

| Alias | Location | What it shows | Used in |
|---|---|---|---|
| **Pi source: bash tool** | `pi-coding-agent/dist/core/tools/bash.js` lines 335–340 | A non-zero exit code makes the tool result an error for the model (`isError: true`) | S1 |
| **Pi source: agent-session.js prepareRequest** | `pi-coding-agent/dist/core/agent-session.js` lines 489–557 | `route()` runs first. Then `_exceedsCompactionThreshold(route.model, projection)` triggers `_runAutoCompaction("threshold")`, and the request goes to the routed model with the compacted context ("The route stands") | S2 |
| **Pi source: compaction.js shouldCompact** | `pi-coding-agent/dist/core/compaction/compaction.js` lines 173–177; `settings-defaults.js` line 10; `docs/compaction.md` lines 32–35 | Compaction when `contextTokens > contextWindow − reserveTokens`, default reserve 16,384 | S2 |
| **Pi source: agent-session.js summary routing** | `pi-coding-agent/dist/core/agent-session.js` lines 292–299 | A summary request under a virtual model is routed with `reason: "direct"`, and sized to the model it gets | S2 |
| **Pi source: compaction utils (2,000-character cut)** | `pi-coding-agent/dist/core/compaction/utils.js` lines 83–95 and 134–137 | Tool results are cut to 2,000 characters when the transcript is serialised for the summary | S2 |
| **Pi source: overflow not retryable** | `pi-coding-agent/dist/core/agent-session.js` lines 3180–3188; `docs/virtual-models.md` line 81 | A context overflow is not a retryable error; Pi recovers from it by compacting, then retrying | S2 |
| **Pi settings: retry** | `pi-coding-agent/docs/settings.md` lines 131–134; `settings-defaults.js` lines 19–20 | Automatic retry on transient errors: `retry.maxRetries` 3, `retry.baseDelayMs` 2000 (delays 2, 4, 8 s) | S3 |
| **Pi source: cache warming** | `pi-coding-agent/docs/settings.md` line 24; `docs/models.md` line 112; `settings-defaults.js` line 64 | `cacheWarming: "idle"` by default. Only models with a catalog cache lifetime are warmed | World |
| **Pi source: openai-responses.js prompt_cache_key** | `pi-ai/dist/api/openai-responses.js` lines 255–265 and 96–104 | Pi sends `prompt_cache_key` = session id. `PI_CACHE_RETENTION=long` adds at most a `"30m"` cache option | World |
| **Pi source: openai-responses-shared.js usage** | `pi-ai/dist/api/openai-responses-shared.js` lines 519–533 | OpenAI `cached_tokens` maps to `cacheRead` and `cache_write_tokens` to `cacheWrite`; cost is computed from the catalog | World |
| **Pi source: anthropic getCacheControl** | `pi-ai/dist/api/anthropic-messages.js` lines 38–48 | `PI_CACHE_RETENTION=long` sends a 1-hour cache TTL to Anthropic (supported by default) | World |
| **Pi catalog: prices** | `pi-ai/dist/providers/data/openai.json`, `anthropic.json` | See below | World, S1–S4 |
| **Pi catalog: context windows** | Same files | Opus 5.5: 1,000,000. Sol and Luna: 272,000, with a long-context price tier above 272,000 input tokens (`tiers: inputTokensAbove 272000`). Pi compacts at the catalog window | S2 |
| **Pi source: session-manager.js compaction entry** | `pi-coding-agent/dist/core/session-manager.js` lines 920–935 (`appendCompaction`) | The session file's `compaction` entry carries the summary, `tokensBefore`, details (files read) and the summary's usage | S2 |
| **Pi source: retry classifier** | `pi-ai/dist/utils/retry.js` lines 1–60 | Retryable: overloads, rate limits, 429 and listed 5xx. Not retryable: quota, billing and subscription limits | S3, PREDICTIONS |

Catalog prices in USD per million tokens (input / cache read / cache write / output). They match Prompt caching prices A and B:

| Model | Input | Cache read | Cache write | Output | Cache lifetime in catalog |
|---|---|---|---|---|---|
| Opus 5.5 | 4 | 0.20 | 5 | 20 | `promptCache` 300 / 3600 s |
| GPT-6.2 Sol | 2 | 0.10 | 2.50 | 10 | none |
| GPT-6 Luna | 0.10 | 0.01 | 0.125 | 0.50 | none |

## The plugin (routed-harness, read at the interim commit)

| Alias | Location | What it shows | Used in |
|---|---|---|---|
| **Plugin source: features.ts** | `src/features.ts` lines 166–194 | Every bash result with `isError` counts as a failed command. A test command with `isError` counts as a failing test run. `failingTestRuns` resets only on a passing test | S1 |
| **Plugin source: decide.ts forced switches** | `src/policy/decide.ts` lines 329–379 | `budget_exceeded` picks the cheapest tier the floor allows. Budget switches, tier step-ups (up to the step-up's own tier) and moves up to meet a floor are `forced` past the spacing and payback gates; only a move up from below the floor passes the switch cap. No rule checks the target's context window | World, S2 |
| **Plugin source: decide.ts step-up** | `src/policy/decide.ts` lines 261–298 and 381–396 (the effort raise is settled in step 9) | Failed-command, failing-test, same-file and no-progress triggers; on a warm model that accepts effort changes, the first trigger raises effort (`step_up_effort`) | S1 |
| **Plugin source: decide.ts step-down and payback** | `src/policy/decide.ts` lines 299–310 and 367–372 | `step_down_quiet` after `quiet_calls` and a passing test. A non-forced downgrade on a warm cache must pay back within `require_payback_within_calls`; the target's window is never checked | S2 |
| **Plugin source: decide.ts retry rule** | `src/policy/decide.ts` lines 227–232 | Every `retry` request stays on the failed model, whatever the error | S3 |
| **Plugin source: rules engine** | `src/engines/rules.ts` lines 11–60 | Trouble = failed commands ≥ 2, failing test runs ≥ 1, same-file edits ≥ 3, calls without progress ≥ 6; two or more advise `strong` at 0.85. A sub-task's first call on a task without hard words advises `mid` at 0.55 | S1, S4 |
| **Plugin source: receipt.ts** | `src/receipt.ts` lines 49–97; `src/index.ts` lines 231–258 (`message_end` records every response) | Every recorded call counts in the receipt, including error responses with zero usage; compaction-summary usage is not a recorded call | S2, S3 |
| **Plugin source: decide.ts sensitive_floor** | `src/policy/decide.ts` lines 313–327; helper lines 124–147 | The sticky floor from touched sensitive paths, applied after engine advice | S4 |
| **Plugin source: index.ts flushPending** | `src/index.ts` lines 128–133, 183 and 231–277 | Each `route()` call first writes any pending decision as "no response". `message_end` closes a pending decision only if its model matches | S2 |
| **Plugin source: index.ts delegate_subtask** | `src/index.ts` lines 415–560 | The sub-task tier comes from `decide()` with `initialState()` and spec-only features; the parent's floor is not passed | S4 |
| **Plugin source: subtask.ts runChild** | `src/subtask.ts` | The child runs `pi -ne … --model <tier> --no-session`: no extensions, no router | S4 |
| **Plugin source: economics.ts CacheTracker** | `src/economics.ts` | A model counts as warm if its last call was within its lifetime in the same epoch. There is no notion of hit probability or request rate | World |
| **KNOWN_GAPS 9** | `KNOWN_GAPS.md` item 9 | Sub-task children are not routed or floor-checked call by call | S4 |
| **Policy 1.1.0** | `policy/policy.yaml` | Tiers, thresholds, `cache_ttl_seconds: 1800` for Sol and Luna, budget $3.00, `sensitive_paths` | World, S1–S4 |

## Observed in our own runs

| Alias | Where | What was observed | Used in |
|---|---|---|---|
| **Observed: grepmiss run** | `scripts/integration.sh grepmiss` (Pi 1.8.0, plugin, keyless scripted provider `test/fixtures/mock-provider.ts`, no network); trace saved as `interim/world/evidence/s1-grepmiss-observed.jsonl` | Two `grep -rn` searches with no match (exit 1) gave `consecutiveFailedCommands: 2`. `step_up_failed_commands` then switched cheap → mid at decision 4, with a $0.000733 premium and "leaves 2131 warm cached tokens on cheap", although nothing had failed | S1 |
| **Observed: S1 run** | `scripts/integration.sh s1`; evidence `interim/world/evidence/s1-trace.jsonl`, `s1-receipt.txt` | Empty greps and `pytest -k` (exit 5) step a read-only investigation up to Opus at decision 5 (`engine_advice`, "2 trouble signals at once"); it stays there to the end. Cost $0.3086 against a pinned estimate of $0.2739 | S1 |
| **Observed: S2 run** | `scripts/integration.sh s2`; evidence `s2-trace.jsonl`, `s2-pi-events.jsonl` (`compaction_start`/`compaction_end`), `s2-receipt.txt` | `step_down_quiet` moves a 298,513-token session from Opus to Luna (decision 31, `actual: null`); Pi compacts (`tokensBefore` 298,513); the summary is a second decision 31 (`direct_request`); the receipt leaves out the summary's usage | S2 |
| **Observed: S3 run** | `scripts/integration.sh s3`; evidence `s3-trace.jsonl`, `s3-pi-events.jsonl`, `s3-receipt.txt` | Opus answers `529 overloaded_error` from decision 5; Pi retries 3 times (2/4/8 s), each routed `retry_same_model` to Opus; `auto_retry_end` has `success: false` | S3 |
| **Observed: S4 run** | `scripts/integration.sh s4`; evidence `s4-trace.jsonl`, `s4-receipt.txt` | Parent floored on Opus from decision 2; the sub-task (decision 5) runs on Sol without the floor and rewrites `src/payments/refunds.py`. Run against the files it left, `refund(0.125)` returns 0.12; the original half-up call returns 0.13 | S4 |
| **Observed: integration suite** | `scripts/integration.sh` (stepup, floor, subtask, off, probe) | Sub-task children run pinned on the chosen tier (`subtask`). A `pi.setModel` change takes effect at the next call (`probe`) | S4 |
| **Observed: Harbor smoke** | `scripts/harbor-smoke.sh` (job output in `tmp/`, which is not committed; rerun the script to reproduce) | The plugin loads in Harbor 0.28.0 with Pi 1.8.0, and traces land in `agent/router-traces/` | World (evaluation) |

## Other references

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **grep exit status** | GNU grep manual, "Exit Status"; ripgrep follows the same convention | Exit 0 if a line is selected, 1 if none, 2 on error | S1 |
| **pytest exit codes** | pytest documentation, "Exit codes" (docs.pytest.org) | 1 = tests failed, 4 = usage error, 5 = no tests collected | S1 |

## Corrections made while checking sources

These are recorded for honesty; neither changes a scenario.

- Before reading Prompt caching prices B, I assumed OpenAI bills no cache writes. I changed the estimator to price OpenAI rebuilds at the input price (commit `9e08511`). The page shows that GPT-5.6 and later bill writes at 1.25× and report `cache_write_tokens`, so that change was reverted (`cfbd06d`).
- The real error was the cache lifetime. Policy 1.0.0 used the 300 s default for OpenAI models, because Pi's catalog lists none. OpenAI documents at least 30 minutes, so policy 1.1.0 sets 1,800 s (`c184bef`).
