# Failures

Every failure of the plugin seen in real-provider Harbor runs of configuration **Best** from the interim commit (`9fafcb0`, 8 December 2026, 18:03 UTC) to the final deadline, matched against [`PREDICTIONS.md`](PREDICTIONS.md) **as committed at the interim** and scored with the Brier score (Brier 1950). Every count below comes from:

```
python3 scripts/scan_failures.py runs/Best evidence/tuning-batch/Best evidence/tuning-batch/failed-402/Best evidence/harbor-jobs
```

which reads each trial's decision records, Pi session file and Pi event stream The script is a screen, not the full adjudication: for S1 it lists every candidate decision and recounts the two counters answer-exits can change (`consecutiveFailedCommands`, `failingTestRuns`); it does not re-run phase, test state and engine advice in full, which `PREDICTIONS.md`'s procedure would require for a candidate whose counters did change. None did, so that step was never needed. For S2–S4 it counts the indicator events (`compaction_start`, `auto_retry_start`/`retry_same_model`, sub-task decisions); a non-zero count would need reading by hand, and all were zero.

## Run window scored

All 20 Best trials in the window where the plugin ran (430 decisions). One more trial (`BerriAI__litellm-14715`, 8 Dec 22:08 UTC, `evidence/harbor-jobs/rebench-best-20261208-220821/`) never started: Docker's environment build timed out after 1,800 s, so the plugin made no decision and it is not scored.

| Batch | Policy | Trials | Decisions | Outcome | Run files |
|---|---|---:|---:|---|---|
| Live checks, 8–9 Dec (`freezegun-582`, `pyfakefs-1286`) | 2.1.0 (uncommitted, after `9fafcb0`) | 2 | 50 | 2 / 2 pass | `evidence/harbor-jobs/rebench-freezegun-20261208-224123/`, `evidence/harbor-jobs/rebench-pyfakefs-20261209-064544/` |
| Live check, 9 Dec 08:33 UTC (same two tasks) | 2.2.0 (uncommitted) | 2 | 53 | 2 / 2 pass | `evidence/harbor-jobs/rebench-compare-220/Best/` |
| Tuning, Meta 402 cutoff, 10 Dec 22:17 UTC | 2.2.0 (`4677d88`) | 5 | 5 | 0 / 5 (refused on call 1) | `evidence/tuning-batch/failed-402/Best/` |
| Tuning, 11 Dec 06:33 UTC (5 tasks) | 2.2.0 (`4677d88`) | 5 | 131 | 3 / 5 pass | `evidence/tuning-batch/Best/` |
| Held-out, Meta 404 outage, 11 Dec 12:15 UTC | 2.2.0 (`99d6527`) | 1 | 1 | 0 / 1 (`copier-2646` refused on call 1) | `runs/Best/Best-20261211T121320Z/copier-org__copier-2646__MrBgTpW/` |
| Held-out (scored in `RESULTS.md`) | 2.2.0 (`99d6527`) | 5 | 190 | 3 / 5 pass | `runs/Best/`, `traces/` |
| **Total** | | **20** | **430** | **10 / 20 (10 / 14 that reached a model)** | |

No S1–S4 mechanism was fixed before or during these runs: `scripts/integration.sh s1`–`s4` still reproduce all four.

## Scorecard and Brier score

| Scenario | `P` as committed at the interim (`9fafcb0`) | Observed `y` | `(P − y)²` | Evidence (`scan_failures.py`) |
|---|---:|---:|---:|---|
| **S1:** answer-exits trigger a step-up | 0.70 | **0** | 0.4900 | 17 candidate decisions (13 `step_up_no_progress`, 1 `step_up_same_file_edits`, 1 `step_up_failed_commands`, 2 `engine_advice` switches with 2+ trouble signals); the answer-exit recount changed the counters of none of them |
| **S2:** a switch forces compaction | 0.06 | **0** | 0.0036 | 0 threshold `compaction_start` events, 0 `cache_reset` records; largest prompt 65,526 tokens (`ytmusicapi-909`, decision #64: 65,280 cached + 246 uncached), 13.5% of the 483,616 threshold |
| **S3:** retryable-error retries stay on the failed model | 0.60 | **0** | 0.3600 | 0 `auto_retry_start` events, 0 `retry_same_model` decisions |
| **S4:** a sub-task bypasses the parent's floor | 0.03 | **0** | 0.0009 | 0 `level: "subtask"` decisions, 0 `sensitive_floor` firings |
| **Brier score** `mean((P − y)²)` | | | **0.2136** | |

For comparison only: the revision written after the interim (`PREDICTIONS.md` addendum: 0.80, 0.07, 0.15, 0.04) would score 0.1673. It is not the scored forecast.

## Why the predicted failures did not happen

- **S1 (`P = 0.70`, 57% of the penalty).**
  1. *Less exposure than assumed.* The forecast assumed about 40 completed Best tasks; the window had 14 trials that reached a model.
  2. *Answer-exits were rare.* An answer-exit only matters if it is what pushes a counter over its threshold (on its own, or next to a genuine failure). Ember and Sol usually chained or piped searches (`grep … | head`, `rg …; ls …`), which are not answer-exits, or switched to `read` after one miss. The one bare empty grep in a held-out run (`olofk__fusesoc-776_interface`, Pi call 9: `grep -rn "Parse error\|Ignoring file" tests/ --include="*.py"`, `(no output)`, exit 1) raised `consecutiveFailedCommands` to 1 at decision #10; the next command succeeded, so no step-up. It is the only bare answer-exit across the 20 trials.
  3. *The step-ups that settled decisions had other causes.* `step_up_no_progress` (13 decisions in `freezegun`, `pyfakefs` and `tox`) counts calls, not exit codes. `step_up_failed_commands` at tuning `sql-metadata-553` #6 and the 2-trouble `engine_advice` switches at tuning `icalendar-880` #17 and `sqlglot-4696` #17 came from genuine errors (`ModuleNotFoundError`, `AttributeError`, timeouts, a failing test), and the recount leaves them unchanged. In held-out `ytmusicapi-909`, the switch to Sol at #25 was `engine_advice` on an edit with one trouble signal (`sameFileEditsMax` 3; no failed commands). `step_up_failed_commands` appears in `rules_fired` only at #53, #54 and #58, when the session was already on Sol, so no `step_up_*` rule settled a decision there (the active step-up then held #55 via `active_step_up`); likewise held-out `copier-2646` #22–#25 and `ytmusicapi-909` #37–#49 fired `step_up_no_progress` while already on Sol without settling. Neither depends on an answer-exit.
- **S2 (`P = 0.06`).** Sessions stayed small: the largest prompt in any Best session was 13.5% of Sol's compaction threshold.
- **S3 (`P = 0.60`, 42% of the penalty).** The interim forecast was made for Ember on OpenRouter's free endpoint, whose shared pool had returned 429s on 8 December. After the interim, policy 2.1.0 moved Ember to Meta's Model API with its own key, and in 424 routed calls in trials that reached a model there was no retryable 429 or 5xx. The provider change removed the trigger, not the mechanism: `retry_same_model` still sends every retry to the failing model (`scripts/integration.sh s3`). Meta failed in non-retryable ways instead (below).
- **S4 (`P = 0.03`).** No agent called `delegate_subtask` unprompted, so the event could not happen. (One held-out repository, `ytmusicapi`, does have an `auth/` package; see failure 6 below.)

## Failures observed outside S1–S4

1. **No failover on non-retryable provider errors (not predicted; close to S3, but outside its retryable-error scope).**
   - *Meta `402 billing_not_configured`, 10 December, tuning.* The unbilled key was cut off mid-promotion. All five tuning Best trials ended on decision #1 while Sol was healthy (`evidence/tuning-batch/failed-402/`).
   - *Meta `404 model_not_found`, 11 December, held-out.* Meta returned 404 for `muse-ember-1.1` on every request we sent between 12:09:18 and 12:15:11 UTC (first and last refusals in the session files). That ended all five first B trials and Best's first `copier-2646` trial on call 1 (`runs/B/B-20261211T120659Z/`, `runs/Best/Best-20261211T121320Z/copier-org__copier-2646__MrBgTpW/`). Those trials were rerun once Meta answered again. `RESULTS.md` states the rerun rule and gives the pass counts with first attempts counted instead (Best 2 / 5).
   - *The plugin's failure:* `start_tier` is cheap, and Pi does not retry 402 or 404, so the router never moves the session to the healthy tier (`KNOWN_GAPS.md` 22a).
2. **A cost overshoot on a failed task (`traces/sigma67__ytmusicapi-909_interfac__4zWZihm.jsonl`).** Best ran 24 calls on Ember ($0.0098), then switched cold to Sol at #25 ($0.0663 for 32,104 uncached tokens) and ran 40 more calls on Sol. It finished at $0.4610, 1.59× configuration A's $0.2908, and still failed. Not an S1–S4 event: the triggers were real edits and real failing tests.
3. **A missing tool counted as a failed command.** On `copier-2646`, `fusesoc-776` and `ytmusicapi-909`, Sol ran `rg`, which these containers lack (exit 127). Each call counted as a failed command. All three came after the switch to Sol, so none moved a tier.
4. **A secret reached the agent's transcript.** In tuning `sql-metadata-553` (11 December), the agent ran `env` inside the container. `META_API_KEY`, which Harbor passes into the container, was printed into Pi's session and sent to the models. The copy under `evidence/` is redacted. The key should be rotated, and the harness should not expose provider keys to the agent's shell (`KNOWN_GAPS.md` 28).
5. **The receipt told the engineer it had saved money when it had not.** On `copier-2646` the receipt claimed $0.1831 saved against pinned Sol and on `ytmusicapi-909` $0.2661; configuration A actually cost $0.0367 and $0.1702 *less* than Best on those tasks (`python3 scripts/estimate_check.py`; `KNOWN_GAPS.md` 19).
6. **A sensitive path was read without a floor (`traces/sigma67__ytmusicapi-909_interfac__4zWZihm.jsonl`, decision #9).** At Pi call 8 a recursive `grep` printed a line of `ytmusicapi/auth/browser.py`; detection reads paths in commands, not in their output, so `**/auth/**` never applied. No auth file was edited (`KNOWN_GAPS.md` 36).
7. **A scratch file moved the session to Sol (`traces/copier-org__copier-2646__gp4Zpg9.jsonl`, decision #20).** The only "edit" so far was a `write` to `/tmp/repro.py`, which put the session in the edit phase; six calls later the engine advised strong and the cold switch cost $0.0719 (`KNOWN_GAPS.md` 32).
8. **Test runs not recognised (`pyinfra-1679` Pi calls 11, 12, 15; `copier-2646` Pi call 41).** Tests run through a path-qualified interpreter or `uv run --python …` were not counted as tests (pyinfra 11 and 15 had a failing test, piped through `tail` so they exited 0; copier 41 passed), so progress and test state were wrong for those calls. On `pyinfra-1679` `callsWithoutProgress` reached 5 of the engine's 6; no switch resulted (`KNOWN_GAPS.md` 37).
9. **A vetoed switch left no price in the trace (`copier-2646` #36)** and **a step-up that could not end (`copier-2646` #39–#43)**: both are recording/policy defects with no effect on the outcome (`KNOWN_GAPS.md` 30, 31).
10. **A sub-task ran below the parent's floor (outside the scored Harbor window).** In the 9 December real-provider smoke run (`evidence/real-smoke/subtask-floor/traces/01a2598a-cfee-754d-91b6-b39d1b1d055e.jsonl`, policy 2.1.0, not run through Harbor), decisions 1–3 floored the parent to Sol (`sensitive_floor`). Decision 7, a prompted `delegate_subtask` child ("Implement USD cent formatting"), then ran on Ember by `start_tier`. This is the S4 mechanism (`KNOWN_GAPS.md` 9). It is not scored above, because the run was outside Harbor and the delegation was prompted.

