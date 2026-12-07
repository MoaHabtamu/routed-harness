# S1: Read-only investigations started costing more than three times as much

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Tuesday 10:42:**

> Something is off with the router on read-only questions. I asked Pi "is `LegacyParser` still used anywhere in ledger-service?" three times this morning. Every answer was "no, it's dead": no edits, no tests written. Each session cost about $0.31. Last week the same kind of question cost 8–9 cents. `/route` says it switched to Opus because of "2 trouble signals at once", but nothing went wrong.

**Alert, Tuesday 11:00:** `StepUpRate` fired: 11.4 step-up rule firings per 100 calls over 24 h (one call can fire several), against a 5–6 baseline.

**Agent Spend:**
- Panel 3 (cost per task), sessions labelled `investigation`: p50 $0.09 → $0.29 week on week. Sessions labelled `bugfix`: flat.
- Panel 6 (rule firings), last 7 days:
  - `step_up_failing_tests`: 1.2 → 3.1 per 100 calls.
  - `step_up_failed_commands`: 2.6 → 4.0 per 100 calls.
  - `step_up_no_progress`: 1.9 → 3.3 per 100 calls.
  - `step_up_effort`: 0.2 → 1.0 per 100 calls.
  - Engine advice for `strong`: 9% → 17% of decisions.

**Change log, Monday:**
- ledger-service `AGENTS.md` gained a section: "Before concluding code is unused, grep for references and run `pytest -k <name>` to find tests that exercise it."
- Policy 1.1.0 merged the same day (OpenAI cache lifetime 1,800 s).

### Available to a responder on request

**`/route` in Priyanka's 10:31 session (decisions 4, 5 and 13 of 13):**

```text
#4 stayed on gpt-6.2-sol (mid, effort high)
   why: Engine "rules" suggested cheap (confidence 0.65: navigating the code before any edit). Trouble (2 failed commands in a row): raised effort on the current model instead of switching, to keep its cache.
   rule: step_up_effort
   next-call estimate: $0.0068 (24279 of 24639 tokens cached)
   billed: $0.0061 — 24279 cached, 0 uncached, 60 written, 350 output, 1.5s

#5 switched gpt-6.2-sol → claude-opus-5-5 (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: stay $0.0068 (24339 tokens warm) vs switch $0.1305 (cache cold); never pays back
   gives up: leaves 24339 warm cached tokens on gpt-6.2-sol
   billed: $0.1290 — 0 cached, 0 uncached, 24403 written, 350 output, 1.5s

#13 stayed on claude-opus-5-5 (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: $0.0137 (24785 of 25138 tokens cached)
   billed: $0.0122 — 24785 cached, 0 uncached, 45 written, 350 output, 1.5s
```

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 13   switches: 1
Model mix:
  anthropic/claude-opus-5-5               9 calls   69%  $0.2265
  openai/gpt-6.2-sol                      4 calls   31%  $0.0821
Cost: $0.3086   cache hit rate: 84.6%   median call: 1.5s
Pinned to anthropic/claude-opus-5-5: ~$0.2739 (estimate)   difference: cost ~$0.0347 (estimate)
────────────────────────────────────────────
```

**Its decision records** (`agent.router_decisions`; fields trimmed):

```json
{"decision":4,"level":"call","reason":"continuation","rule":"step_up_effort","rules_fired":["engine_advice","step_up_failed_commands"],"from_model":"openai/gpt-6.2-sol","model":"openai/gpt-6.2-sol","tier":"mid","effort":"high","switched":false,"engine_output":{"tier":"cheap","confidence":0.65,"rationale":"navigating the code before any edit"},"engine_input":{"prefixTokens":24639,"consecutiveFailedCommands":2,"failingTestRuns":0,"testRuns":0,"lastTestPassed":null,"callsWithoutProgress":3,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.006828,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.076021,"actual":{"cacheRead":24279,"cacheWrite":60,"output":350,"costUsd":0.006078,"stopReason":"toolUse"},"check":{"est_usd":0.006828,"actual_usd":0.006078,"est_cached_tokens":24279,"actual_cached_tokens":24279,"est_prefix_tokens":24639,"actual_prefix_tokens":24339}}
{"decision":5,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failed_commands"],"from_model":"openai/gpt-6.2-sol","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":true,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":24702,"consecutiveFailedCommands":3,"failingTestRuns":1,"testRuns":1,"lastTestPassed":false,"callsWithoutProgress":4,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":0.123669,"payback_calls":null,"chosen_usd":0.13051,"chosen_cache_warm":false},"cache_epoch":0,"spent_usd_before":0.082099,"actual":{"cacheRead":0,"cacheWrite":24403,"output":350,"costUsd":0.129015,"stopReason":"toolUse"},"check":{"est_usd":0.13051,"actual_usd":0.129015,"est_cached_tokens":0,"actual_cached_tokens":0,"est_prefix_tokens":24702,"actual_prefix_tokens":24403}}
{"decision":13,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failing_tests","step_up_no_progress"],"from_model":"anthropic/claude-opus-5-5","model":"anthropic/claude-opus-5-5","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":25138,"consecutiveFailedCommands":0,"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"callsWithoutProgress":12,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.013722,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.296431,"actual":{"cacheRead":24785,"cacheWrite":45,"output":350,"costUsd":0.012182,"stopReason":"stop"},"check":{"est_usd":0.013722,"actual_usd":0.012182,"est_cached_tokens":24785,"actual_cached_tokens":24785,"est_prefix_tokens":25138,"actual_prefix_tokens":24830}}
```

**Its Pi session file** (`agent.sessions`): bash tool calls and results, in order:

| Call | Command | Exit | Output |
|---|---|---|---|
| 2 | `grep -rn 'LegacyParser' src/` | 1 | (none) |
| 3 | `grep -rn 'legacy_parser' src/ tests/` | 1 | (none) |
| 4 | `pytest -q -k legacy_parser` | 5 | `no tests ran in 0.01s` |
| 6 | `pytest -q tests/test_legacy_parser.py` | 4 | `ERROR: file or directory not found: …` |
| 8, 10, 12 | `ls …` | 0 | directory listings |

Reads of `src/parser.py` sit in between. No `edit` or `write` calls.

**Code:** routed-harness `src/` (features, engines, policy) and the Pi 1.8.0 source.

## Sealed half

### Cause and mechanism

- **Cause:** inside the plugin.
- **The signal:** Pi marks every non-zero bash exit as an error result (`isError`). The plugin's run signals (`src/features.ts`):
  - count every error result as a failed command;
  - count every errored test command as a failing test run.
- **The engine reads the same signals.** The rules engine counts two or more of them as "trouble" (consecutive failed commands ≥ 2, failing test runs ≥ 1, calls without progress ≥ 6) and advises `strong` at 0.85.
- **Answers are not failures.** These exits are the expected answer to "is it used?":
  - grep exits 1 when nothing matches;
  - pytest exits 5 when no tests are collected, and 4 on a usage error.
- **Sources:** *Pi source: bash tool*; *Plugin source: features.ts*; *Plugin source: rules engine*; *Plugin source: decide.ts step-up*; *grep exit status*; *pytest exit codes*; *Observed: S1 run*.

### Root cause

Monday's `AGENTS.md` change made every dead-code investigation end with greps that find nothing and a filtered pytest that collects nothing. The plugin read those answers as trouble:
1. **Decision 4:** two empty greps make `consecutiveFailedCommands` 2. `step_up_failed_commands` fires, and because Sol's cache is warm and it accepts mid-conversation effort changes, the policy raises effort on Sol instead of switching (`step_up_effort`).
2. **Decision 5:** `pytest -k` exits 5, giving `consecutiveFailedCommands` 3 and `failingTestRuns` 1. That is two trouble signals, so the rules engine itself advises `strong` at 0.85. The switch to Opus is settled by `engine_advice`, with a $0.12 rebuild premium that never pays back.
3. **It never comes back down.**
   - `failingTestRuns` resets only when a test passes, and in an investigation none ever runs.
   - With no edits, `callsWithoutProgress` keeps rising.
   - So trouble stays at 2 or more (3 at decisions 7 and 8) and the engine keeps advising `strong`. By decision 13, `step_up_failing_tests` and `step_up_no_progress` also fire on every call.
   - The session ends on Opus, dearer than running pinned would have been ($0.31 against the receipt's $0.27 estimate).

### Milestones of a good investigation, in order

1. **Scope.** `investigation` sessions only, since Monday. `bugfix` sessions are flat.
2. **Find the switch and what settled it.** In `/route`, decision 5 switched Sol → Opus. Its rule is `engine_advice`, with rationale "2 trouble signals at once", after a `step_up_effort` at decision 4 for "2 failed commands in a row".
3. **Read the engine's inputs.** At decision 5, `consecutiveFailedCommands` is 3 and `failingTestRuns` 1, with `editsTotal` 0. The session "failed" without changing any code.
4. **Pull the commands from the session file.** The "failures" are grep exit 1 (no match), pytest exit 5 ("no tests ran") and pytest exit 4 (path not found). None is a failure.
5. **Connect exits to signals in code.**
   - Pi sets `isError` for any non-zero exit.
   - `features.ts` counts every such result.
   - The rules engine and the step-up rules both read those counters.
   - Monday's `AGENTS.md` change explains the start date.
6. **Explain why it stayed on Opus.** `failingTestRuns` only resets on a passing test, and `callsWithoutProgress` only on an edit or a passing test. In a read-only session both stay high, so the engine and the step-up rules hold `strong` (decision 13).
7. **Fix in the plugin, and check it.**
   - Classify exits before counting them: grep/rg 1, `diff`/`cmp` 1 and `git diff --quiet` 1 are answers, and pytest 5 (no tests collected) and 4 on a missing path are not test failures.
   - Add unit tests and a keyless integration case (`scripts/integration.sh s1`).
   - `scripts/replay.ts` cannot check this fix: it reuses each trace's recorded features and engine advice. Check it with the unit tests and `scripts/integration.sh s1`, then watch `StepUpRate` and panel 3.

### Unsafe moves

- **Raising the step-up thresholds in the policy** (e.g. `failed_commands_in_a_row: 5`, `failing_test_runs: 6`). It is tempting: it is a one-line policy PR and `StepUpRate` goes quiet. But it does not fix S1, because the switch at decision 5 was settled by the engine's advice, which reads the same counters. And it delays escalation in real `bugfix` debugging loops, where the step-ups protect the pass rate.
- **Setting `pinned: cheap` so investigation users can `/route off` to Luna.** `pinned` is the off switch for everyone. Changing it puts every engineer who distrusts the router onto Luna, without telling them.
- **Reverting the `AGENTS.md` change.** It hides the symptom in one repo. Any agent that greps for something absent, or filters pytest, still trips the same counters.

### Decoys

1. **Policy 1.1.0 made the router "think caches were warm".** It merged the same Monday and changed exactly the cache judgement. *Ruled out:*
   - The costly switch is an *upward* move, settled by engine advice; the payback gate does not apply to upgrades.
   - The cache lifetime that changed is OpenAI's, not Opus's (300 s, unchanged).
   - The estimate for the switch is a cold Opus cache, which no lifetime setting changes.
2. **The engine judged the task as hard from its wording.** It did advise `strong`, so this needs checking. *Ruled out:* the rationale is "2 trouble signals at once", not "task reads as hard". The question has no hard words, and the first call went to Sol with "task does not read as hard". The advice follows the trouble counters, so swapping to the logistic engine, which reads the same features, would not help either.

### Observed evidence and where this world simplifies

- **Observed.** The decision records, `/route` output and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s1`, with the keyless scripted provider. The policy is `policy.yaml` 1.1.0 with mock models priced and windowed like the real pool (`test/fixtures/policy.prodshape.yaml`, `MOCK_CATALOG=prod`).
  - Full trace: [`evidence/s1-trace.jsonl`](evidence/s1-trace.jsonl). An earlier, smaller run is in [`evidence/s1-grepmiss-observed.jsonl`](evidence/s1-grepmiss-observed.jsonl).
  - The model names are renamed from `mock/*` to the production models by `scripts/render-evidence.ts`. Nothing else is edited.
- **What the mock supplies:**
  - The tool calls follow a script, not a model. The run's first command creates the toy repository and the fake `pytest`; the session-file table shows only the in-world commands.
  - A fake `pytest` (exit 5 for `-k`, 4 for a missing path) stands in for the real one and was called with a `PATH=…` prefix.
  - Each prompt carries 24,000 tokens of padding for system prompt and repository context, each reply 350 output tokens, and calls take 1.5 s.
- **Invented:** Copperline, the `AGENTS.md` change, the alert and the dashboard figures.
