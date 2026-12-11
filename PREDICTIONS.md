# Predictions

For each scenario in [`interim/world/`](interim/world/), this is the probability that it happens in my own runs this week: from the interim commit to the final deadline, Saturday 12 December 2026, 20:00 UTC. It is scored against `FAILURES.md` with a Brier score (Brier 1950).

**What counts as "my runs":**
- Every Harbor run of configuration Best with real providers this week (the production pool: Sol through the Codex plan, Ember through OpenRouter's free endpoint), on tuning and held-out tasks alike.
- Configurations A and B have no router, so they cannot produce these failures.
- The keyless mock runs do not count. Every scenario was reproduced there on purpose (`scripts/integration.sh s1`–`s4`), which shows the mechanism, not how often real runs hit it.

**Which plugin version:**
- The probabilities were made for the plugin as committed at the interim (policy 2.0.0: Sol strong, Ember cheap, start tier cheap).
- Every Best run in the window counts, whatever commit it ran; `FAILURES.md` tags each run with its commit. I may tune thresholds after the interim, but I will not fix a scenario's mechanism before the held-out runs, so a fix cannot make an event disappear from the score.
- **Exposure I expect:** about 40 Best tasks (20 tuning, 20 held-out), typically 20–60 calls each, run a few at a time.
- **Whether the runs happen at all.** Harbor cannot yet run the production pool (KNOWN_GAPS 22: the Codex login and `policy/models.json` still have to be wired into the container), although `scripts/real-smoke.sh` already runs it outside Harbor. I put that wiring at 0.85. If there are no real-provider Best runs, `FAILURES.md` will say so and every event is scored as "did not happen". Each probability below is 0.85 × the chance of the event given that the runs happen.

Each event below can be checked from the traces, plus Pi's session files where stated, so `FAILURES.md` can say yes or no without judgement calls.

| Scenario | Cause | Event | P |
|---|---|---|---|
| S1: read-only investigations cost more | plugin | A decision whose settling rule is `step_up_*`, a decision whose explanation says effort was raised for trouble (this includes calls where the cap or hysteresis vetoed a switch and the effort raise applied), or an `engine_advice` switch to a higher tier whose engine input has 2+ trouble signals (only runs on the `rules` engine, which Best uses, are scored), where the trigger would not hold without answer-exits. Answer-exits (counted only for a bash call that is a single command, with no `&&`, `\|\|`, `;`, pipe or redirect, whose output, after removing Pi's `Command exited with code N` trailer (the exit code is read from it) and treating Pi's `(no output)` placeholder as empty, is empty or is that utility's own message, such as pytest's "no tests ran" or "file or directory not found"; a shell error such as `bash: …: No such file or directory` does not count): grep/rg exit 1, `git diff --quiet`/`--exit-code` exit 1, `diff`/`cmp` exit 1, pytest exit 5 (no tests collected) and pytest exit 4 on a path that does not exist. **Procedure (a deterministic proxy, not a full re-decision):** from Pi's session file, take the transcript Pi routed on at that decision (its pre-route projection, after any earlier compaction) and recount `consecutiveFailedCommands` and `failingTestRuns` with each answer-exit counted as a successful non-test command (it breaks a run of failures; it is neither a test run nor progress), keeping the recorded `sameFileEditsMax`, `callsWithoutProgress` and `editsTotal`; `testRuns`, `lastTestPassed` and `phase` are recomputed from the reclassified transcript the same way. The event holds if, after the recount, nothing that raised the tier still holds: every `step_up_*` trigger in the decision's `rules_fired` is below its policy threshold, and, for an `engine_advice` switch, the rules engine run again on the recounted features (`src/engines/rules.ts`), with its advice snapped to the pool and the session's floor applied, gives a lower tier than the one recorded. A decision where another trigger (for example two genuinely failing test runs) would still force the higher tier does not count | **0.70** |
| S2: a switch forces compaction | plugin (Pi compacts) | A switched decision with reason `user` or `continuation` to a model with a smaller catalog window than the model it left, where Pi's event stream shows a successful threshold compaction (`compaction_start` with reason `threshold`, then `compaction_end` with a result) after that decision and before the response to that request (`message_end`), with `targetWindow − 16,384 < tokensBefore ≤ sourceWindow − 16,384` (catalog windows). In this pool that is a move from Ember (1,048,576) to Sol (500,000) with a prefix between 483,616 and 1,032,192 tokens. Pi's events carry no timestamps, so the compaction is matched to the decision by order: the decision's trace record, then `compaction_start` before that request's `message_end` in the event stream, confirmed by the trace's `cache_reset` with reason `compaction` | **0.06** |
| S3: rate-limit retries stay on the failed model | provider | A provider error that Pi classifies as retryable (`pi-ai` `utils/retry.js`: overloads, rate limits, 429 and listed 5xx; not quota or billing), followed in Pi's event stream by one automatic-retry sequence (`auto_retry_start` for attempts 1 to `maxAttempts`, then `auto_retry_end` with `success: false`) with no abort by the user or harness, where each of those attempts was routed with rule `retry_same_model` and answered with an error | **0.60** |
| S4: sub-task bypasses the floor | plugin | A `level: "subtask"` decision below a floor the parent session held at that moment. The parent's floor is read from the router state Pi stores in the session file (custom entries of type `pi.virtual-model-state`, field `data.state.floor`), since a trace shows `sensitive_floor` only when the floor raised the tier | **0.03** |

## Reasons

### S1 (0.70 = 0.85 × about 0.82)

- The mechanism fires in Pi 1.8.0 with this plugin: two empty greps stepped a keyless run up (`grepmiss`), and in the S1 run, on policy 2.0.0, two empty greps moved a read-only session from Ember to Sol, and `pytest -k` (exit 5) then held it there.
- With real models the conditions are routine:
  - Pi's default tools are `read`, `bash`, `edit` and `write` (`docs/cli.md`), so searches run in bash. A `grep` or `rg` that finds nothing exits 1.
  - `features.ts` counts any `isError` as a failed command, and only a successful bash call resets the run of failures. Two consecutive empty searches are common when an agent hunts for a symbol under a few spellings.
  - SWE-rebench tasks are Python repositories, where agents run filtered `pytest -k …` or a single test path. A filter that matches nothing exits 5 and counts as a failing test run.
- Policy 2.0.0 starts unsure work on Ember, which is exactly where searching happens, so a step-up always has somewhere to go. Ember does not declare mid-conversation effort changes, so every such step-up is a switch to Sol.
- Why not higher: the counter must reach 2 *because of* a harmless exit, and in a short task it may never get there. The event also does not count a decision that genuine failures would have forced anyway, and in a bug-fix task real failing tests are common.

### S2 (0.06 = 0.85 × about 0.07)

The event needs a session whose prefix has grown past Sol's threshold (483,616 tokens) while on Ember, then a switch to Sol.
- **The switch is easy once the prefix is large.** Upward moves are never gated on cost, and any edit after a wrap-up step-down asks for `mid`, which is Sol in this pool (the S2 run, decision 26). A session that stays on Sol the whole way compacts at Sol's own threshold, which is ordinary Pi behaviour and not this event.
- **The size is the hard part, and harder than in the three-tier pool.** The threshold is 483,616 tokens, not 255,616. Pi sessions are lean, and most SWE-rebench fixes finish well under 150k tokens. A session must read large files or logs, step down to Ember, and keep growing there.
- **The budget usually blocks it.** Pi charges Sol's long-context rate above 272k tokens, so a session that grows past 400k on Sol a little at a time (many calls, each re-reading a large cached prefix) is near the $3.00 budget; once over it, `budget_exceeded` holds the session on Ember and the move back to Sol never happens. The S2 run stayed under budget only because it read three logs per call. The likelier path is a session that grows mostly on Ember (cheap exploration) and then makes its first edit or step-up above 483,616 tokens.
- Across this week's Best runs, I expect at most one or two sessions above 480k, and fewer of those on Ember at the time of a step-up.

### S3 (0.60 = 0.85 × about 0.70)

- Pi retries rate limits, overloads, 429s and listed 5xx errors automatically (not quota, billing or plan-limit errors), and the plugin sends every retry to the model that failed.
- Ember is served from OpenRouter's free endpoint, whose upstream shared pool is rate-limited for everyone at busy times. On 8 December a real Harbor run with this plugin on another free OpenRouter model got exactly this event: a 429 "rate-limited upstream", three retries routed back with `retry_same_model`, and the run lost ([`interim/world/evidence/s3-openrouter-429-observed.jsonl`](interim/world/evidence/s3-openrouter-429-observed.jsonl)).
- Policy 2.0.0 sends most Best calls to Ember (start tier, exploring and wrapping up), so most calls are exposed to that pool.
- Running a few Harbor tasks at once also makes OpenRouter's own limit (20 requests a minute on the free models) a second source of 429s; those count too. A limited pool tends to fail several concurrent tasks together, so the event, which needs only one, is likelier than the per-task rate suggests.
- Why not higher: the event needs all three retries to fail, 14 s of backoff in total. A limit that clears within that window gives no event, and short Harbor runs make few calls to be unlucky on.

### S4 (0.03 = 0.85 × about 0.04)

Three rare things must line up:
1. The agent must call `delegate_subtask`. Untested with real models, and agents often ignore optional tools.
2. A SWE-rebench repository must have paths under `auth/`, `payments/` or `*secret*`. A few web and API libraries have `auth/` modules.
3. The parent must already hold the floor when it delegates.

If those occur, the child almost always runs below the floor: an unsure sub-task decision now takes the start tier, Ember, and the code does not carry the parent's floor (KNOWN_GAPS 9). Only a spec that names a sensitive path, or engine advice of `strong` at 0.6 or more, would put it on Sol. The low number reflects how rarely the conditions meet in this benchmark, not doubt about the bug.

## What the spread says about the router

S1 is the likeliest failure, and it is cheap to fix: classify exit codes before counting them, and stop counting read-only exploration as "no progress". It moves cheap work onto Sol, so it makes Best look more expensive than it is. S3 is now nearly as likely: building the cheap tier on a free endpoint trades money for availability, and when the pool is limited the plugin ends runs that one switched retry would have saved. S2 and S4 are rare in this benchmark but serious at Copperline: one loses the diagnosis in long sessions, the other runs payments edits below their floor, on the free model. Their fixes, a window check in `decide` and an inherited floor for sub-tasks, matter more for the VP's memo than for the pass rate.

## Addendum, written after the interim deadline (not the scored forecast)

Everything above this heading is the file exactly as committed at the interim (`9fafcb0`, 8 December 2026, 18:03 UTC, the tip of `main` at the Wednesday 20:00 UTC deadline), and that is the forecast `FAILURES.md` scores.

After the interim I moved Ember to Meta's Model API (policy 2.1.0) and tuned thresholds (policy 2.2.0), and I re-estimated the four probabilities for the changed plugin: **S1 0.80, S2 0.07, S3 0.15, S4 0.04**. The revision was drafted on 9 December, before the deadline, but was committed to `main` only on 10 December (`4677d88`), so it is not the interim forecast. Commit `4677d88` replaced this file with the revision; this commit restores the interim text and keeps the revision here. The main reasons for each change: S3 fell from 0.60 to 0.15 because a direct Meta key has no shared free pool (no 429 or 5xx in more than 100 Ember calls on 9 December); S1 rose to 0.80 because 2.2.0 keeps long searches on Ember. No scenario's mechanism was fixed. `FAILURES.md` reports the revision's Brier score alongside the scored one, for comparison only.
