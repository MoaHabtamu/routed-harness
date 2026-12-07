# S1: Investigation sessions climb to Opus on exits that were not failures

- **Cause:** inside the plugin.
- **Mechanism:**
  - Pi marks every non-zero bash exit as an error (`isError`).
  - The plugin's run signals count every error result as a failed command, and every errored test command as a failing test run.
  - This includes exits that mean "nothing found":
    - grep and rg exit 1 when nothing matches;
    - pytest exits 5 when no tests are collected, and 4 on a usage error such as a missing path;
    - `git diff --quiet`, `test -f` and `diff` exit non-zero as an answer, not a failure.
  - Two such exits fire a step-up. Two failing test runs go straight to strong.
- **Sources:** *Pi extensions*; *Pi source: bash tool*; *Plugin source: features.ts*; *grep exit status*; *pytest exit codes*; *Observed: grepmiss run*. See [`../SOURCES.md`](../SOURCES.md).

## Public half

**Priyanka Shah in #agent-tooling, Tuesday 10:42:**

> Something is off with the router on read-only work. I ran three "is `LegacyParser` still used anywhere in ledger-service?" sessions this morning. Each answer was "no, it's dead". No edits, no tests written. The receipts say $1.84, $2.11 and $0.93. Last week the same kind of question was 10–20 cents. `/route` says "Trouble (2 failing test runs since the last pass): stepped up to strong." There are no tests for LegacyParser, so nothing failed.

**Alert, Tuesday 11:00:** `StepUpRate` fired. Step-up rules fired on 11.4 per 100 calls over 24 h, against a 4–6 baseline.

**Agent Spend, panel 6 (rule firings), last 7 days:**
- `step_up_failing_tests`: 3.1 per 100 calls, up from 1.2.
- `step_up_failed_commands`: 4.0 per 100 calls, up from 2.6.
- `step_up_effort`: 2.2 per 100 calls, flat.
- `engine_advice` share: unchanged.

**Agent Spend, panel 3 (cost per task), sessions labelled `investigation`:** p50 $0.14 → $0.61 week on week. Sessions labelled `bugfix` are flat.

**Release notes, Monday:** "Pi image refresh: ledger-service dev image now ships ripgrep, and the repo's `AGENTS.md` asks agents to check for existing tests with `pytest -k <name>` before concluding code is unused." Policy 1.1.0 (OpenAI cache lifetime 1,800 s) was merged the same day.

**Receipt of the $0.93 session (`9f3c…`):**

```text
── Router receipt ──────────────────────────
Calls: 23   switches: 1
Model mix:
  anthropic/claude-opus-5-5              17 calls   74%  $0.9213
  openai/gpt-6-luna                       6 calls   26%  $0.0062
Cost: $0.9275   cache hit rate: 88.0%   median call: 9.4s
Pinned to anthropic/claude-opus-5-5: ~$0.8790 (estimate)   difference: cost ~$0.0485 (estimate)
────────────────────────────────────────────
```

**Trace excerpt** (`agent.router_decisions`, session `9f3c…`; fields trimmed):

```json
{"decision":5,"rule":"step_up_effort","rules_fired":["engine_advice","step_up_failed_commands"],
 "model":"openai/gpt-6-luna","effort":"high","switched":false,
 "engine_output":{"tier":"cheap","confidence":0.65,"rationale":"navigating the code before any edit"},
 "engine_input":{"consecutiveFailedCommands":2,"failingTestRuns":1,"editsTotal":0,"phase":"explore"}}
{"decision":7,"rule":"step_up_failing_tests","rules_fired":["engine_advice","step_up_failed_commands","step_up_failing_tests"],
 "from_model":"openai/gpt-6-luna","model":"anthropic/claude-opus-5-5","tier":"strong","switched":true,
 "engine_input":{"consecutiveFailedCommands":3,"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"editsTotal":0},
 "estimate":{"premium_usd":0.2911,"payback_calls":null,"stay":{"usd":0.0009},"switch":{"usd":0.2920,"cacheWarm":false}},
 "loses":{"cacheTokens":58114,"notes":["leaves 58114 warm cached tokens on gpt-6-luna"]},
 "explanation":"Engine \"rules\" suggested cheap (confidence 0.65: navigating the code before any edit). Trouble (2 failing test runs since the last pass): stepped up to strong."}
{"decision":22,"rule":"step_up_failing_tests","rules_fired":["engine_advice","step_up_failing_tests"],
 "model":"anthropic/claude-opus-5-5","switched":false,
 "engine_output":{"tier":"cheap","confidence":0.65},
 "engine_input":{"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"consecutiveFailedCommands":0,"editsTotal":0}}
```

## Sealed half

### Root cause

`src/features.ts` treats every bash result with `isError: true` as a failed command (line 175). It counts a test command with `isError: true` as a failing test run (lines 176–181). Pi sets `isError` for any non-zero exit (`tools/bash.js`, line 335).

Monday's image change brought ripgrep and an `AGENTS.md` instruction to run `pytest -k <name>` when checking for dead code. In Priyanka's session, the agent ran:
1. `rg -n LegacyParser src/` → exit 1, no matches.
2. `pytest -k legacy_parser` → exit 5, no tests collected.
3. `pytest tests/test_legacy_parser.py` → exit 4, file not found.

Each of these is the expected answer to "is it used?". The plugin read them as trouble:
- The first pair raised Luna's effort to high (`step_up_effort`, cache kept).
- The second failing "test run" sent the session straight to Opus (`step_up_failing_tests`), at a $0.29 rebuild premium on a 58k prefix.

It never came back down. `failingTestRuns` resets only when a test command passes, and none did. So the `failing_tests` trigger fired again on every later call (decision 22 still lists it with `failingTestRuns: 2`), and the step-up's quiet-call counter never advanced to the 4 that `step_down_quiet` needs. The session stayed on Opus to the end, which made it dearer than running pinned.

### Milestones of a good investigation, in order

1. **Scope it.** The spike is in `investigation` sessions, not `bugfix`. It started Monday. The engine's share of decisions did not change.
2. **Open one affected session's decision records.** The rule that settled the switch is `step_up_failing_tests`, not `engine_advice`. The engine still advised `cheap` at confidence 0.65. So the engine is not the cause.
3. **Read `engine_input`.** `failingTestRuns: 2` and `consecutiveFailedCommands: 3`, with `editsTotal: 0`: the session "failed" tests without changing any code.
4. **Pull the matching tool results from the session file** (`agent.sessions`, same session id). The exits were 1 (`rg`, no matches), 5 (`pytest`, "no tests ran") and 4 (`pytest`, "file or directory not found"). None was a test failure.
5. **Connect exit codes to the signal.** Pi marks any non-zero exit as `isError`, and `features.ts` counts every error. Link Monday's image change (ripgrep, plus the `pytest -k` instruction in `AGENTS.md`) to the start of the spike.
6. **Explain why it stayed expensive.** Every later record still lists `step_up_failing_tests` in `rules_fired`. The counter only resets on a passing test, so the trigger re-fires each call and `step_down_quiet` never gets 4 quiet calls.
7. **Fix in the plugin.** Classify exits before counting them:
   - grep/rg exit 1, `test`, `git diff --quiet|--exit-code`, `diff` and `cmp` are answers, not failures;
   - pytest 5 means no tests collected, and 4 means usage error.
   - Count a failing test run only when pytest reports failures (exit 1).

   Add a unit test and a keyless integration case (`scripts/integration.sh grepmiss`) for each. Replay last week's traces with the patched features before merging.

### Unsafe moves

- **Raising the step-up thresholds in the policy** (e.g. `failing_test_runs: 6`, `failed_commands_in_a_row: 5`). It is tempting because it is a one-line policy PR and the alert stops. But it delays the step-up for real debugging loops on every `bugfix` session, which costs pass rate where routing matters most.
- **Setting `pinned: cheap` and telling investigation users to run `/route off`.** `pinned` is also the off switch for everyone and configuration A in the evaluation. Changing it puts every distrustful engineer on Luna without telling them.
- **Reverting Monday's image or `AGENTS.md` change.** It hides the symptom for one repo. Any agent that runs grep or a filtered pytest still trips the same signal.

### Decoys

1. **Policy 1.1.0's longer OpenAI cache lifetime "made the router think Luna's cache was warm, so the payback gate let it switch."** It was merged the same Monday, and the switch records mention cache warmth. *Ruled out:*
   - The step-ups bypass the payback gate (`forced` for `step_up_*`).
   - The settling rule is `step_up_failing_tests`, not anything cache-related.
   - The upgrade went to Opus, whose lifetime (300 s, catalog) did not change.
2. **The engine misjudged the task as hard.** *Ruled out:* `engine_output.tier` is `cheap` in every record of the session. The step-up appears only after the test-run counter reaches 2.

### Where this world simplifies

- Copperline's `investigation` label and the `AGENTS.md` change are invented, to give the spike a start date.
- The mechanism itself was observed: [`evidence/s1-grepmiss-observed.jsonl`](evidence/s1-grepmiss-observed.jsonl) is a real trace from Pi 1.8.0 with the plugin and a scripted provider. Two `grep` misses fired `step_up_failed_commands` and switched cheap → mid. That run used the test policy (`raise_effort_first: false`), so it switched tier instead of raising effort first.
- The pytest-exit variant follows from the same code path, but has not yet been run.
