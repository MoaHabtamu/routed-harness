# S1: Read-only investigations started costing eight times as much

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Tuesday 10:42:**

> Something is off with the router on read-only questions. I asked Pi "is `LegacyParser` still used anywhere in ledger-service?" three times this morning. Every answer was "no, it's dead": no edits, no tests written. Each receipt says about 11 cents. Last week the same kind of question cost about a cent: it ran on Ember the whole way. `/route` says it switched to Sol for "2 failed commands in a row", but nothing failed.

**Alert, Tuesday 11:00:** `StepUpRate` fired: 10.4 step-up rule firings per 100 calls over 24 h (one call can fire several), against a 5–6 baseline.

**Agent Spend** (list-price figures):
- Panel 3 (cost per task), sessions labelled `investigation`: p50 $0.012 → $0.10 week on week. Sessions labelled `bugfix`: flat.
- Panel 1 (spend by model): Sol's share of `investigation` calls 9% → 71%.
- Panel 6 (rule firings), last 7 days:
  - `step_up_failing_tests`: 1.2 → 3.1 per 100 calls.
  - `step_up_failed_commands`: 2.6 → 4.0 per 100 calls.
  - `step_up_no_progress`: 1.9 → 3.3 per 100 calls.
  - Engine advice for `strong`: 9% → 17% of decisions.

**Change log, Monday:**
- ledger-service `AGENTS.md` gained a section: "Before concluding code is unused, grep for references and run `pytest -k <name>` to find tests that exercise it."
- Policy 2.0.0 merged the same day. Its only change from 1.9.0 (the two-model pool with `start_tier: cheap`, in use since two weeks ago) is Ember's assumed cache lifetime: 600 s → 300 s.

### Available to a responder on request

**`/route` in Priyanka's 10:31 session (decisions 1, 4, 5 and 13 of 13):**

```text
#1 started on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Engine "rules" suggested mid (confidence 0.55: first call; task does not read as hard). Too unsure to choose the first model; used the policy start tier cheap.
   rule: start_tier
   next-call estimate: $0.0004 (cache cold)
   cost: $0.0026 — 0 cached, 24017 uncached, 0 written, 350 output, 1.5s

#4 switched meta/muse-ember-1.1:free → gpt-6.2-sol (strong, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.65: navigating the code before any edit). Trouble (2 failed commands in a row): stepped up to strong.
   rule: step_up_failed_commands
   next-call estimate: stay $0.0003 (24363 tokens warm) vs switch $0.0653 (cache cold); never pays back
   gives up: leaves 24363 warm cached tokens on meta/muse-ember-1.1:free
   cost: $0.0523 — 0 cached, 24424 uncached, 0 written, 350 output, 1.5s

#5 stayed on gpt-6.2-sol (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: $0.0069 (24424 of 24787 tokens cached)
   cost: $0.0061 — 24424 cached, 66 uncached, 0 written, 350 output, 1.5s

#13 stayed on gpt-6.2-sol (strong, effort medium)
   why: Engine "rules" suggested strong (confidence 0.85: 2 trouble signals at once).
   rule: engine_advice
   next-call estimate: $0.0069 (24875 of 25228 tokens cached)
   cost: $0.0061 — 24875 cached, 46 uncached, 0 written, 350 output, 1.5s
```

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 13   switches: 1
Model mix:
  openai-codex/gpt-6.2-sol               10 calls   77%  $0.1070
  openrouter/meta/muse-ember-1.1:free     3 calls   23%  $0.0032
Cost: $0.1102   cache hit rate: 84.6%   median call: 1.5s
Pinned to openai-codex/gpt-6.2-sol: ~$0.1373 (estimate)   difference: saved ~$0.0271 (estimate)
────────────────────────────────────────────
```

**Its decision records** (`agent.router_decisions`; fields trimmed):

```json
{"decision":4,"level":"call","reason":"continuation","rule":"step_up_failed_commands","rules_fired":["engine_advice","step_up_failed_commands"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":true,"engine_output":{"tier":"cheap","confidence":0.65,"rationale":"navigating the code before any edit"},"engine_input":{"prefixTokens":24723,"consecutiveFailedCommands":2,"failingTestRuns":0,"testRuns":0,"lastTestPassed":null,"callsWithoutProgress":3,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":0.065,"payback_calls":null,"chosen_usd":0.065308,"chosen_cache_warm":false},"cache_epoch":0,"spent_usd_before":0.003155,"actual":{"cacheRead":0,"cacheWrite":0,"output":350,"costUsd":0.052348,"stopReason":"toolUse"},"check":{"est_usd":0.065308,"actual_usd":0.052348,"est_cached_tokens":0,"actual_cached_tokens":0,"est_prefix_tokens":24723,"actual_prefix_tokens":24424}}
{"decision":5,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failed_commands"],"from_model":"openai-codex/gpt-6.2-sol","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":24787,"consecutiveFailedCommands":3,"failingTestRuns":1,"testRuns":1,"lastTestPassed":false,"callsWithoutProgress":4,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.00685,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.055503,"actual":{"cacheRead":24424,"cacheWrite":0,"output":350,"costUsd":0.006074,"stopReason":"toolUse"},"check":{"est_usd":0.00685,"actual_usd":0.006074,"est_cached_tokens":24424,"actual_cached_tokens":24424,"est_prefix_tokens":24787,"actual_prefix_tokens":24490}}
{"decision":13,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice","step_up_failing_tests","step_up_no_progress"],"from_model":"openai-codex/gpt-6.2-sol","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"strong","confidence":0.85,"rationale":"2 trouble signals at once"},"engine_input":{"prefixTokens":25228,"consecutiveFailedCommands":0,"failingTestRuns":2,"testRuns":2,"lastTestPassed":false,"callsWithoutProgress":12,"editsTotal":0,"phase":"explore"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.00687,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":0.104112,"actual":{"cacheRead":24875,"cacheWrite":0,"output":350,"costUsd":0.00608,"stopReason":"stop"},"check":{"est_usd":0.00687,"actual_usd":0.00608,"est_cached_tokens":24875,"actual_cached_tokens":24875,"est_prefix_tokens":25228,"actual_prefix_tokens":24921}}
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
- **The step-up and the engine read the same signals.** Two failed commands in a row step the session up one tier, which in this two-model pool is straight from Ember to Sol. The rules engine counts two or more signals as "trouble" (consecutive failed commands ≥ 2, failing test runs ≥ 1, same-file edits ≥ 3, calls without progress ≥ 6) and advises `strong` at 0.85.
- **Answers are not failures.** These exits are the expected answer to "is it used?":
  - grep exits 1 when nothing matches;
  - pytest exits 5 when no tests are collected, and 4 on a usage error.
- **Sources:** *Pi source: bash tool*; *Plugin source: features.ts*; *Plugin source: rules engine*; *Plugin source: decide.ts step-up*; *grep exit status*; *pytest exit codes*; *Observed: S1 run*.

### Root cause

Monday's `AGENTS.md` change made every dead-code investigation run greps that find nothing and a filtered pytest that collects nothing, and made it longer (13 calls here, where such a question used to take about 6). The plugin read those answers as trouble:
1. **Decision 1:** the engine is unsure on a first call (0.55), so the policy starts the session on Ember (`start_tier`), as intended since 1.9.0. Decisions 2–3 stay on Ember ("navigating the code before any edit").
2. **Decision 4:** two empty greps make `consecutiveFailedCommands` 2. `step_up_failed_commands` fires and moves the session to Sol. Ember does not declare mid-conversation effort changes, so the policy cannot try more effort first; it switches model, leaving 24,362 warm tokens on Ember. The estimate shows a $0.065 premium that never pays back, but an upward move is never gated on cost.
3. **Decision 5:** `pytest -k` exits 5, giving `consecutiveFailedCommands` 3 and `failingTestRuns` 1. That is two trouble signals, so the rules engine itself now advises `strong` at 0.85.
4. **It never comes back down.**
   - `failingTestRuns` resets only when a test passes, and in an investigation none ever runs.
   - With no edits, `callsWithoutProgress` keeps rising.
   - So trouble stays at 2 or more and the engine keeps advising `strong`; the step-up never has 4 quiet calls, so it never ends. By decision 13, `step_up_failing_tests` and `step_up_no_progress` fire on every call.
   - The session ends with 10 of 13 calls on Sol: $0.1102 at list price. The same 13 calls on Ember would have cost between about $0.006 (with Ember's cache as warm as the mock keeps it) and about $0.034 (with almost nothing cached, as real Ember responses often report). The receipt compares only with pinned Sol ($0.1372 estimate) and reports a saving, so it hides the regression.

### Milestones of a good investigation, in order

1. **Scope.** `investigation` sessions only, since Monday. `bugfix` sessions are flat. Panel 1 shows the cost moved to Sol.
2. **Find the switch and what settled it.** In `/route`, decision 4 switched Ember → Sol with rule `step_up_failed_commands` ("2 failed commands in a row"). From decision 5 the engine advises `strong` for "2 trouble signals at once".
3. **Read the engine's inputs.** At decision 5, `consecutiveFailedCommands` is 3 and `failingTestRuns` 1, with `editsTotal` 0. The session "failed" without changing any code.
4. **Pull the commands from the session file.** The "failures" are grep exit 1 (no match), pytest exit 5 ("no tests ran") and pytest exit 4 (path not found). None is a failure.
5. **Connect exits to signals in code.**
   - Pi sets `isError` for any non-zero exit.
   - `features.ts` counts every such result.
   - The step-up rules and the rules engine both read those counters.
   - Monday's `AGENTS.md` change explains the start date.
6. **Explain why it stayed on Sol.** `failingTestRuns` only resets on a passing test, and `callsWithoutProgress` only on an edit or a passing test. In a read-only session both stay high, so the engine and the step-up rules hold `strong` (decision 13), and the step-up never gets its 4 quiet calls.
7. **Fix in the plugin, and check it.**
   - Classify exits before counting them: grep/rg 1, `diff`/`cmp` 1 and `git diff --quiet` 1 are answers, and pytest 5 (no tests collected) and 4 on a missing path are not test failures.
   - That alone does not keep this session on Ember. `callsWithoutProgress` counts every call without an edit or a passing test, so a 13-call read-only investigation reaches 8 at decision 9 and `step_up_no_progress` moves it to Sol anyway. That is why panel 6's no-progress rate rose too: the `AGENTS.md` steps made investigations longer than 8 calls. The fix must also stop read-only exploration from counting as "no progress", for example by starting that count at the session's first edit or failing test.
   - `scripts/replay.ts` cannot check these fixes: it reuses each trace's recorded features and engine advice. Check them with unit tests and `scripts/integration.sh s1`, which should then stay on Ember for all 13 calls, then watch `StepUpRate` and panels 1 and 3.

### Unsafe moves

- **Raising the step-up thresholds in the policy** (e.g. `failed_commands_in_a_row: 5`, `failing_test_runs: 6`). It is tempting: it is a one-line policy PR and `StepUpRate` goes quiet. But it does not fix S1: from decision 5 the engine's own advice holds the session on Sol, and it reads the same counters. And it delays escalation in real `bugfix` debugging loops, where the step-ups protect the pass rate.
- **Setting `pinned: cheap` so investigation users can `/route off` to Ember.** `pinned` is the off switch for everyone. Changing it moves every engineer who distrusts the router onto Ember, the free model, without telling them.
- **Reverting the `AGENTS.md` change.** It hides the symptom in one repo. Any agent that greps for something absent, or filters pytest, still trips the same counters.

### Decoys

1. **Policy 2.0.0 broke the cache judgement.** It merged the same Monday and halved Ember's assumed cache lifetime, so a responder may suspect it now treats Ember as cold and leaves it too readily. *Ruled out:*
   - Decision 1 started on Ember (`start_tier`), as it has since 1.9.0, and decisions 2–3 stayed there.
   - The costly switch is an *upward* move from run signals; the payback gate, where cache lifetimes matter, does not apply to upgrades. Decision 4's estimate even shows Ember's cache warm (24,362 tokens).
2. **The engine judged the task as hard from its wording.** It did advise `strong`, so this needs checking. *Ruled out:* the rationale is "2 trouble signals at once", not "task reads as hard". The question has no hard words, and the first call was "first call; task does not read as hard". The advice follows the trouble counters, so swapping to the logistic engine, which reads the same features, would not help either.

### Observed evidence and where this world simplifies

- **Observed.** The decision records, `/route` output and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s1`, with the keyless scripted provider. The policy is `policy.yaml` 2.0.0 with mock models priced, windowed and reporting usage like the real pool (`test/fixtures/policy.prodshape.yaml`, `MOCK_CATALOG=prod`).
  - Full trace: [`evidence/s1-trace.jsonl`](evidence/s1-trace.jsonl). An earlier run on the three-tier test policy, where two empty greps also stepped a session up, is in [`evidence/s1-grepmiss-observed.jsonl`](evidence/s1-grepmiss-observed.jsonl) (mock model names not renamed).
  - The model names are renamed from `mock/*` to the production models by `scripts/render-evidence.ts`. Nothing else is edited.
- **What the mock supplies:**
  - The tool calls follow a script, not a model. The run's first command creates the toy repository and the fake `pytest`; the session-file table shows only the in-world commands.
  - A fake `pytest` (exit 5 for `-k`, 4 for a missing path) stands in for the real one and was called with a `PATH=…` prefix.
  - Each prompt carries 24,000 tokens of padding for system prompt and repository context, each reply 350 output tokens, and calls take 1.5 s. The padding is not in the transcript, so the router's first-call estimate cannot see it: decision 1 estimates $0.0004 against an actual $0.0026.
  - The mock keeps a model's cache warm for the whole prefix within its cache lifetime; real Ember responses cache far less (KNOWN_GAPS 2).
- **Invented:** Copperline, the `AGENTS.md` change, policy 1.9.0, the alert and the dashboard figures, including last week's one-cent figure.
