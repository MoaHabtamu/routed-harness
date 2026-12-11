# Failures

Every failure of the plugin observed across real-provider Harbor runs of configuration **Best** between the interim deadline and Saturday 12 December 2026, 20:00 UTC, matched against [`PREDICTIONS.md`](PREDICTIONS.md) and scored with the Brier score (Brier 1950).

## Run window scored

All **18** real-provider Best Harbor trials run under policy `2.2.0` (`openai-codex/gpt-6.2-sol` + `meta/muse-ember-1.1`, `rules` engine):

| Batch | Commit | Trials | Decisions | Outcome | Where |
|---|---|---:|---:|---|---|
| Held-out (final) | `99d6527` | 5 | 190 | 3 / 5 pass | `runs/Best/`, `traces/` |
| Held-out (Meta 404 blip, archived) | `99d6527` | 1 | 1 | 0 / 1 (`copier-2646` aborted on call 1) | `tmp/heldout-404/` (not committed) |
| Tuning batch (5 tasks) | `4677d88` | 5 | 131 | 3 / 5 pass | `tmp/tuning-batch/Best/` (not committed) |
| Tuning batch (Meta 402 cutoff, archived) | `4677d88` | 5 | 5 | 0 / 5 (aborted on call 1) | `tmp/tuning-batch/failed-402/` (not committed) |
| Live 2.2.0 check (9 Dec: `freezegun`, `pyfakefs`) | `9fafcb0`+dirty | 2 | 53 | 2 / 2 pass | `tmp/harbor-jobs/rebench-compare-220/Best/` (not committed) |
| **Total** | | **18** | **380** | **8 / 18 (8 / 12 completed)** | |

No S1–S4 mechanism was fixed before or during these runs (honouring `PREDICTIONS.md`).

## Scenario scorecard and Brier score

| Scenario | Predicted `P` (`PREDICTIONS.md`, 2.2.0) | Observed `y` | Squared error `(P − y)²` | Evidence checked |
|---|---:|---:|---:|---|
| **S1:** answer-exits trigger step-up | 0.80 | **0** | 0.6400 | Scanned all 380 decisions and Pi session bash tool results across all 18 trials; 0 step-ups caused by answer-exits (1 near-miss: `fusesoc-776` call #9) |
| **S2:** switch forces compaction (`tokensBefore` in 483,616–1,032,192) | 0.07 | **0** | 0.0049 | 0 `cache_reset` events in traces and 0 `compaction_start` events in `pi.txt`; max prefix across all runs was 65,280 tokens (`ytmusicapi-909` #64) |
| **S3:** retryable 429/5xx retries stay on failed model (`retry_same_model`) | 0.15 | **0** | 0.0225 | 0 `retry_same_model` decisions and 0 `auto_retry_start` events in `pi.txt` across all 18 trials |
| **S4:** sub-task bypasses parent's sensitive floor | 0.04 | **0** | 0.0016 | 0 `level: "subtask"` decisions and 0 `sensitive_floor` firings across all 18 trials |
| **Brier score** `mean((P − y)²)` | | | **0.1673** | *(0.1861 against pre-Meta-API commit `9fafcb0`: `0.70, 0.06, 0.50, 0.03`)* |

## Why the predicted failures did not happen

- **S1 (`P = 0.80`, missed — 95.7% of the Brier penalty):** Two concrete reasons:
  1. **Exposure was ~3.3× smaller than assumed.** `PREDICTIONS.md` derived `0.80` assuming ~40 completed Best tasks (20 tuning + 20 held-out). The shared held-out list had 5 tasks, giving 12 completed real-provider Best runs (374 decisions) instead of ~40.
  2. **Ember chained commands and didn't repeat bare empty searches back-to-back.** In real runs, Ember frequently piped or chained searches (`grep ... | head`, `rg ...; ls ...`) or switched to `read`/`python3` after a single miss. One genuine bare empty-grep answer-exit *did* occur on a held-out run (`runs/Best/Best-20261211T121320Z/olofk__fusesoc-776_interface__LzjeBNU`, call #9: `grep -rn "Parse error\|Ignoring file" tests/ --include="*.py"`, `(no output)`, exit 1), raising `consecutiveFailedCommands` to `1`, but the next command succeeded before hitting the threshold of `2`. Meanwhile, real `step_up_failed_commands` triggers in tuning (`sql-metadata-553` #6, `icalendar-880` #17, `sqlglot-4696` #17) and held-out (`ytmusicapi-909` #25–#57) were genuine Python/environment errors (`ModuleNotFoundError`, `AttributeError`, missing `rg` exit 127, timeouts), not answer-exits.
- **S2 (`P = 0.07`, matched):** Sessions stayed compact — the longest held-out prefix reached 65,280 tokens (`traces/sigma67__ytmusicapi-909_interfac__4zWZihm.jsonl`, decision #64), less than 14% of Sol's 483,616-token compaction threshold.
- **S3 (`P = 0.15`, matched):** Moving Ember from OpenRouter's free pool to Meta's direct Model API eliminated 429 rate-limit throttling across 374 completed calls (0 retryable 429/5xx errors). However, Meta produced *non-retryable* 402/404 failures instead (see unpredicted failures below).
- **S4 (`P = 0.04`, matched):** Neither condition aligned — the agent never invoked optional `delegate_subtask` unprompted across 18 runs, and none of the 5 held-out repositories matched `**/payments/**`, `**/auth/**`, or `**/*secret*`.

## Failures observed in real runs (outside S1–S4)

1. **Unpredicted — No failover on non-retryable provider errors on `start_tier: cheap` (closest to S3, but outside S3's retryable-error scope):**
   - **Meta `402 billing_not_configured` (10 Dec, tuning):** After 44 Ember calls in tuning `B`, Meta's Model API cut off the unbilled key mid-promo with HTTP 402 (`willRetry: false`). All 5 subsequent tuning `Best` runs died on decision #1 while `openai-codex/gpt-6.2-sol` was healthy (`tmp/tuning-batch/failed-402/`).
   - **Meta transient `404 model_not_found` outage (11 Dec, 12:07–12:14 UTC, held-out):** A ~7-minute Meta outage returned HTTP 404 for `muse-ember-1.1` (`willRetry: false`), killing all 5 initial `B` runs and `Best`'s first `copier-org__copier-2646` trial on decision #1 (`tmp/heldout-404/`). Both `B` and `Best`'s `copier-2646` were re-run cleanly once Meta returned HTTP 200.
   - **Plugin failure:** Because `start_tier` is `cheap` and Pi does not trigger `reason: "retry"` on 402/404, the plugin never failed over to `strong` when the cheap provider was unavailable.
2. **Cost overshoot on a failed long session (`traces/sigma67__ytmusicapi-909_interfac__4zWZihm.jsonl`):**
   - Best spent 24 calls on Ember (`$0.0098`), then switched cold to Sol at decision #25 (`$0.0663` for 32,104 uncached tokens) and ran 40 Sol calls up to 65k tokens (`$0.4610` total, 1.59× configuration A's `$0.2908`), still failing the task. Not matched to S1–S4 (driven by genuine trouble signals: failing tests, timeouts, and 4+ edits to the same file).
3. **S1 near-miss (`traces/olofk__fusesoc-776_interface__LzjeBNU.jsonl`, call #9):**
   - One bare empty `grep` exited 1 and was counted as a failed command (`consecutiveFailedCommands: 1`). Did not step up only because the following call succeeded.
4. **Missing CLI tool `rg` (exit 127) counted as failed command:**
   - On `copier-2646` (#21), `fusesoc-776` (#26), and `ytmusicapi-909` (#25), Sol ran `rg` inside minimal SWE-rebench containers where ripgrep is not installed (exit 127), incrementing `consecutiveFailedCommands`. All three happened *after* the session had already switched to Sol, so none caused an unintended upgrade.
