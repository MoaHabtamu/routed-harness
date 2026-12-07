# Sources

Each mechanism in the world and the scenarios is cited by the aliases below. External pages were read on 7 December 2026. Pi source paths are relative to `node_modules/@earendil-works/` in this repository, at the pinned Pi 1.8.0. Plugin paths are relative to the repository root at the interim commit.

## Brief aliases

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **Pi extensions** | Pi, Extension API, local copy `pi-coding-agent/docs/extensions.md` and `docs/virtual-models.md` (Pi 1.8.0) | See below | World, S1–S4 |
| **Prompt caching prices A** | Anthropic, Prompt caching, https://platform.claude.com/docs/en/build-with-claude/prompt-caching | See below | World, S2, S3 |
| **Prompt caching prices B** | OpenAI, Prompt caching, https://developers.openai.com/api/docs/guides/prompt-caching (redirected from platform.openai.com) | See below | World, S3 |
| **Brier 1950** | Brier, *Verification of forecasts expressed in terms of probability*, Monthly Weather Review 78(1), 1950 | The score applied to `PREDICTIONS.md` | PREDICTIONS |

What each brief source supports:
- **Pi extensions:**
  - `registerVirtualModel` and `route()` decide every request. The `request.reason` values are `user`, `continuation`, `retry` and `direct`; `direct` covers compaction summaries (`virtual-models.md` lines 72–84).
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
| **Pi source: bash tool** | `pi-coding-agent/dist/core/tools/bash.js` line 335 | A non-zero exit code makes the tool result an error for the model (`isError: true`) | S1 |
| **Pi source: agent-session.js prepareRequest** | `pi-coding-agent/dist/core/agent-session.js` lines 489–557 | `route()` runs first. Then `_exceedsCompactionThreshold(route.model, projection)` triggers `_runAutoCompaction("threshold")`, and the request goes to the routed model with the compacted context ("The route stands") | S2 |
| **Pi source: compaction.js shouldCompact** | `pi-coding-agent/dist/core/compaction/compaction.js` lines 173–177; `settings-defaults.js` line 10; `docs/compaction.md` lines 32–35 | Compaction when `contextTokens > contextWindow − reserveTokens`, default reserve 16,384 | S2 |
| **Pi source: agent-session.js summary routing** | `pi-coding-agent/dist/core/agent-session.js` lines 292–299 | A summary request under a virtual model is routed with `reason: "direct"`, and sized to the model it gets | S2 |
| **Pi source: cache warming** | `pi-coding-agent/docs/settings.md` line 24; `docs/models.md` line 112; `settings-defaults.js` line 64 | `cacheWarming: "idle"` by default. Only models with a catalog cache lifetime are warmed | World |
| **Pi source: openai-responses.js prompt_cache_key** | `pi-ai/dist/api/openai-responses.js` lines 255–265 and 96–104 | Pi sends `prompt_cache_key` = session id. `PI_CACHE_RETENTION=long` adds at most a `"30m"` cache option | S3 |
| **Pi source: openai-responses-shared.js usage** | `pi-ai/dist/api/openai-responses-shared.js` lines 519–533 | OpenAI `cached_tokens` maps to `cacheRead` and `cache_write_tokens` to `cacheWrite`; cost is computed from the catalog | S3 |
| **Pi source: anthropic getCacheControl** | `pi-ai/dist/api/anthropic-messages.js` lines 38–48 | `PI_CACHE_RETENTION=long` sends a 1-hour cache TTL to Anthropic (supported by default) | S3 |
| **Pi catalog: prices** | `pi-ai/dist/providers/data/openai.json`, `anthropic.json` | See below | World, S2, S3 |
| **Pi catalog: context windows** | Same files | Opus 5.5: 1,000,000. Sol and Luna: 272,000 | S2 |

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
| **Plugin source: decide.ts forced switches** | `src/policy/decide.ts` lines 328–345 | `budget_exceeded` picks the cheapest tier the floor allows. Budget switches and step-ups are `forced` past the no-switch gates. No rule checks the target's context window | S2 |
| **Plugin source: decide.ts sensitive_floor** | `src/policy/decide.ts` lines 310–327 | The sticky floor from touched sensitive paths, applied after engine advice | S4 |
| **Plugin source: index.ts flushPending** | `src/index.ts` lines 127–133, 183 and 230–268 | Each `route()` call first writes any pending decision as "no response". `message_end` closes a pending decision only if its model matches | S2 |
| **Plugin source: index.ts delegate_subtask** | `src/index.ts` lines 415–560 | The sub-task tier comes from `decide()` with `initialState()` and spec-only features; the parent's floor is not passed | S4 |
| **Plugin source: subtask.ts runChild** | `src/subtask.ts` | The child runs `pi -ne … --model <tier> --no-session`: no extensions, no router | S4 |
| **Plugin source: economics.ts CacheTracker** | `src/economics.ts` | A model counts as warm if its last call was within its lifetime in the same epoch. There is no notion of hit probability or request rate | S3 |
| **KNOWN_GAPS 9** | `KNOWN_GAPS.md` item 9 | Sub-task children are not routed or floor-checked call by call | S4 |
| **Policy 1.1.0** | `policy/policy.yaml` | Tiers, thresholds, `cache_ttl_seconds: 1800` for Sol and Luna, budget $3.00, `sensitive_paths` | World, S1–S4 |

## Observed in our own runs

| Alias | Where | What was observed | Used in |
|---|---|---|---|
| **Observed: grepmiss run** | `scripts/integration.sh grepmiss` (Pi 1.8.0, plugin, keyless scripted provider `test/fixtures/mock-provider.ts`, no network); trace saved as `interim/world/evidence/s1-grepmiss-observed.jsonl` | Two `grep -rn` searches with no match (exit 1) gave `consecutiveFailedCommands: 2`. `step_up_failed_commands` then switched cheap → mid at decision 4, with a $0.000733 premium and "leaves 2131 warm cached tokens on cheap", although nothing had failed | S1 |
| **Observed: integration suite** | `scripts/integration.sh` (stepup, floor, subtask, off, probe) | Sub-task children run pinned on the chosen tier (`subtask`). A `pi.setModel` change takes effect at the next call (`probe`) | S4 |
| **Observed: Harbor smoke** | `scripts/harbor-smoke.sh`, job `tmp/harbor-jobs/smoke-20261207-201447` | The plugin loads in Harbor 0.28.0 with Pi 1.8.0, and traces land in `agent/router-traces/` | World (evaluation) |

## Other references

| Alias | Source | What it supports | Used in |
|---|---|---|---|
| **grep exit status** | GNU grep manual, "Exit Status"; ripgrep follows the same convention | Exit 0 if a line is selected, 1 if none, 2 on error | S1 |
| **pytest exit codes** | pytest documentation, "Exit codes" (docs.pytest.org) | 1 = tests failed, 4 = usage error, 5 = no tests collected | S1 |

## Corrections made while checking sources

- Before reading Prompt caching prices B, I assumed OpenAI bills no cache writes. I changed the estimator to price OpenAI rebuilds at the input price (commit `9e08511`). The page shows that GPT-5.6 and later bill writes at 1.25× and report `cache_write_tokens`, so that change was reverted (`cfbd06d`).
- The real error was the cache lifetime. Policy 1.0.0 used the 300 s default for OpenAI models, because Pi's catalog lists none. OpenAI documents at least 30 minutes, so policy 1.1.0 sets 1,800 s (`c184bef`).
