# Predictions

For each scenario in [`interim/world/`](interim/world/), this is the probability that it happens in my own runs this week. It is scored against `FAILURES.md` with a Brier score (Brier 1950).

**What counts as "my runs":**
- Every Harbor run of configuration Best with real providers this week, on tuning and held-out tasks alike.
- Configurations A and B have no router, so they cannot produce these failures.
- The keyless mock runs do not count. Every scenario was reproduced there on purpose (`scripts/integration.sh s1`–`s4`), which shows the mechanism, not how often real runs hit it.

**Which plugin version:**
- The probabilities are for the plugin as committed at the interim (policy 1.1.0).
- I may tune the policy after the interim. `FAILURES.md` will tag every Best run with its commit, and all Best runs count, whatever the commit. I will not fix a scenario's mechanism before the held-out runs, so a fix cannot make an event disappear from the score.
- If I have no real-provider Best runs this week, `FAILURES.md` will say so and every event is scored as "did not happen".

Each event below can be checked from the traces, plus Pi's session files where stated, so `FAILURES.md` can say yes or no without judgement calls.

| Scenario | Cause | Event | P |
|---|---|---|---|
| S1: read-only investigations cost more | plugin | A decision whose settling rule is `step_up_*`, a decision whose explanation says effort was raised for trouble (this includes calls where the cap or hysteresis vetoed a switch and the effort raise applied), or an `engine_advice` switch to a higher tier whose engine input has 2+ trouble signals (only runs on the `rules` engine, which Best uses, are scored), where the trigger would not hold without answer-exits. Answer-exits (counted only for a bash call that is a single command, with no `&&`, `\|\|`, `;`, pipe or redirect, whose output, after removing Pi's `Command exited with code N` trailer (the exit code is read from it) and treating Pi's `(no output)` placeholder as empty, is empty or is that utility's own message, such as pytest's "no tests ran" or "file or directory not found"; a shell error such as `bash: …: No such file or directory` does not count): grep/rg exit 1, `git diff --quiet`/`--exit-code` exit 1, `diff`/`cmp` exit 1, pytest exit 5 (no tests collected) and pytest exit 4 on a path that does not exist. **Procedure (a deterministic proxy, not a full re-decision):** from Pi's session file, take the transcript Pi routed on at that decision (its pre-route projection, after any earlier compaction) and recount `consecutiveFailedCommands` and `failingTestRuns` with each answer-exit counted as a successful non-test command (it breaks a run of failures; it is neither a test run nor progress), keeping the recorded `sameFileEditsMax` and `callsWithoutProgress`. The event holds if the trigger that fired no longer meets its policy threshold (for an effort raise, the `step_up_*` trigger in its `rules_fired`), or, for an `engine_advice` switch, if the recounted trouble signals fall below 2 | **0.85** |
| S2: step-down forces compaction | plugin (Pi compacts) | A switched decision with reason `user` or `continuation` to a model with a smaller catalog window than the model it left, where Pi's event stream shows a successful threshold compaction (`compaction_start` with reason `threshold`, then `compaction_end` with a result) after that decision and before the response to that request (`message_end`), with `targetWindow − 16,384 < tokensBefore ≤ sourceWindow − 16,384` (catalog windows) | **0.20** |
| S3: overload retries stay on the failed model | provider | A provider error that Pi classifies as retryable (`pi-ai` `utils/retry.js`: overloads, rate limits, 429 and listed 5xx; not quota or billing), followed in Pi's event stream by one automatic-retry sequence (`auto_retry_start` for attempts 1 to `maxAttempts`, then `auto_retry_end` with `success: false`) with no abort by the user or harness, where each of those attempts was routed with rule `retry_same_model` and answered with an error | **0.25** |
| S4: sub-task bypasses the floor | plugin | A `level: "subtask"` decision below a floor the parent session held at that moment. The parent's floor is read from the router-state entries in Pi's session file, since a trace shows `sensitive_floor` only when the floor raised the tier | **0.04** |

## Reasons

### S1 (0.85)

- The mechanism fires in Pi 1.8.0 with this plugin: two empty greps stepped a keyless run up (`grepmiss`), and in the S1 run empty greps plus `pytest -k` (exit 5) moved a read-only session to Opus.
- With real models the conditions are routine:
  - Pi's default tools are `read`, `bash`, `edit` and `write` (`docs/cli.md`), so searches run in bash. A `grep` or `rg` that finds nothing exits 1.
  - `features.ts` counts any `isError` as a failed command, and only a successful bash call resets the run of failures. Two consecutive empty searches are common when an agent hunts for a symbol under a few spellings.
  - SWE-rebench tasks are Python repositories, where agents run filtered `pytest -k …` or a single test path. A filter that matches nothing exits 5 and counts as a failing test run.
- Best starts most work on Sol, so a step-up has somewhere to go. A first trigger on a warm Sol may only raise effort (`step_up_effort`), which still counts.
- Why not higher: the counter must reach 2 *because of* a harmless exit, and in a short task it may never get there.

### S2 (0.20)

The event needs a session on Opus whose prefix has grown past 255,616 tokens, then a switch to Sol or Luna.
- **The switch is easy once the prefix is large.** The S2 run shows that the payback gate does not stop a step-down to Luna: a cold Luna request ($0.125 per million written) is cheaper than a warm Opus one ($0.20 per million read), so the payback is 0 calls. Any quiet stretch after a passing test can trigger it.
- **The size is the hard part.** Pi sessions are lean, and most SWE-rebench fixes finish well under 150k tokens. Only long sessions that read large files or logs on Opus get there.
- **The budget makes it likelier.** On Opus above 255k tokens each call costs $0.07–0.13 (the S2 run), so such a session soon crosses the $3.00 budget. `budget_exceeded` then proposes the cheapest allowed tier and bypasses the payback gate, which compacts the same way. It can still be blocked: the rule applies only when it lowers the proposed tier, and the switch cap can keep the session on Opus. So most sessions that reach 255k on Opus and keep going end in this event, by step-down or by budget.
- Across this week's Best runs, I expect a few sessions at most above 255k, and some of those finish first.

### S3 (0.25)

- Pi retries overloads, rate limits, 429s and listed 5xx errors automatically (not quota or billing errors), and the plugin sends every retry to the model that failed.
- The event needs all three retries to fail, about 14 s of backoff. Short provider incidents and rate limits on a new organisation's first days are the likeliest causes, and both tend to last longer than Pi's 14 s of backoff.
- Why not higher: a single transient error usually clears on the first retry, and Harbor runs are short. Why not lower: tens of tasks of hundreds of calls each, on two providers, on accounts with default rate limits.

### S4 (0.04)

Three rare things must line up:
1. The agent must call `delegate_subtask`. Untested with real models, and agents often ignore optional tools.
2. A SWE-rebench repository must have paths under `auth/`, `payments/` or `*secret*`. A few web and API libraries have `auth/` modules.
3. The parent must already hold the floor when it delegates.

If those occur, the child runs below the floor unless its own spec names a sensitive path or the engine advises `strong` for it, since the code does not carry the parent's floor (KNOWN_GAPS 9). The low number reflects how rarely the conditions meet in this benchmark, not doubt about the bug.

## What the spread says about the router

S1 is the likeliest failure, and it is the cheapest to fix: classify exit codes before counting them. It makes Best look more expensive than it is. S3 depends on the providers' week, and when it happens it ends runs that one switched retry would have saved. S2 and S4 are rare in this benchmark but serious at Copperline: one loses the diagnosis in long sessions, the other runs payments edits below their floor. Their fixes, a window check in `decide` and an inherited floor for sub-tasks, matter more for the VP's memo than for the pass rate.
