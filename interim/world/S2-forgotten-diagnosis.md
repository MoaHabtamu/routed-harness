# S2: The agent forgot its own diagnosis while writing the regression test

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Thursday 12:40 Toronto (17:40 UTC):**

> Odd one. The agent spent the morning on a race in the settlement batcher (`ledger-service/src/settlement/batcher.py`). It read all 36 settlement logs, worked out the interleaving, fixed it, and the test went green. Then it went back to two of the logs and wrote a regression test that reproduced the interleaving: good. The test failed on its first run, and from there the agent acted as if it had never seen the bug. It "fixed" the test by deleting the interleaving steps, and the PR description says "fixed a flaky test". `/route` shows it went to Ember for the wrap-up and back to Sol for the test. Is Ember just too weak to wrap up?

**Lin Zhao, 12:55:** "Her receipt says the router saved about $0.60 against pinned Sol. Did the budget rule move her around? She was over $2."

**Agent Spend** (list-price figures):
- Panel 8 (compactions per session), routed sessions, last 7 days: mean 0.09 (pinned sessions: 0.06). Of routed sessions with a compaction, 5 of 7 had a model switch in the same minute.
- Panel 4 (cache hit rate): Sol steady at 93%; Ember 70–85%, varying by hour.

**OpenAI status page, Thursday:** "Elevated latency for Codex requests, 16:50–17:30 UTC. Resolved."

### Available to a responder on request

**`/route` in Priyanka's session (decision 45, and both records numbered 50):**

```text
#45 switched gpt-6.2-sol → meta/muse-ember-1.1:free (cheap, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.80: tests pass after the latest edit; wrapping up). 4 quiet calls since the step-up and the latest test passed: the step-up has ended.
   rule: step_down_quiet
   next-call estimate: stay $0.0516 (472272 tokens warm) vs switch $0.0451 (24424 tokens warm); pays back after 0 calls
   gives up: leaves 472272 warm cached tokens on gpt-6.2-sol
   cost: $0.0451 — 24424 cached, 447905 uncached, 0 written, 350 output, 1.5s

#50 switched meta/muse-ember-1.1:free → gpt-6.2-sol (strong, effort medium)
   why: Engine "rules" suggested mid (confidence 0.65: editing code).
   rule: engine_advice
   next-call estimate: stay $0.0022 (497306 tokens warm) vs switch $0.1142 (472272 tokens warm); never pays back
   gives up: leaves 497306 warm cached tokens on meta/muse-ember-1.1:free

#50 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Request outside the agent loop (e.g. a compaction summary): meta/muse-ember-1.1:free.
   rule: direct_request
   next-call estimate: $0.0022 (497306 of 497670 tokens cached)
```

**Its decision records** (`agent.router_decisions`; fields trimmed):

```json
{"decision":50,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":true,"engine_output":{"tier":"mid","confidence":0.65,"rationale":"editing code"},"engine_input":{"prefixTokens":497670,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":3,"lastTestPassed":true,"callsWithoutProgress":0,"editsTotal":2,"phase":"edit"},"estimate":{"premium_usd":0.112021,"payback_calls":null,"chosen_usd":0.114222,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.207315,"actual":null,"check":null}
{"decision":50,"level":"call","reason":"direct","rule":"direct_request","rules_fired":["direct_request"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.002201,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.207315,"actual":null,"check":null}
{"decision":51,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openai-codex/gpt-6.2-sol","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"mid","confidence":0.6,"rationale":"verifying; latest test did not pass"},"engine_input":{"prefixTokens":37189,"consecutiveFailedCommands":1,"failingTestRuns":1,"testRuns":1,"lastTestPassed":false,"callsWithoutProgress":1,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.008155,"chosen_cache_warm":true},"cache_epoch":1,"spent_usd_before":2.214495,"actual":{"cacheRead":36799,"cacheWrite":0,"output":350,"costUsd":0.007376,"stopReason":"toolUse"},"check":{"est_usd":0.008155,"actual_usd":0.007376,"est_cached_tokens":36799,"actual_cached_tokens":36799,"est_prefix_tokens":37189,"actual_prefix_tokens":36897}}
```

**The same session's records and events from decision 49 to 51, in the order they happened** (UTC time, kind, reason, rule, model):

```text
17:11:53.937  decision 49  reason=continuation rule=engine_advice    model=openrouter/meta/muse-ember-1.1:free
17:11:55.498  decision 50  reason=continuation rule=engine_advice    model=openai-codex/gpt-6.2-sol
17:11:55.508  decision 50  reason=direct       rule=direct_request   model=openrouter/meta/muse-ember-1.1:free
17:11:57.023  event    cache_reset {"reason":"compaction","trigger":"threshold","fromExtension":false,"epoch":1}
17:11:58.548  decision 51  reason=continuation rule=engine_advice    model=openai-codex/gpt-6.2-sol
```

**The `compaction` entry in its Pi session file** (`agent.sessions`; summary as written, cut here, and the file list):

```json
{"type":"compaction","firstKeptEntryId":"3cb1234d","tokensBefore":497670,"summary":"No prior history.\n\n---\n\n**Turn Context (split turn):**\n\n## Goal\nFix the settlement batcher test.\n## Progress\nRead the settlement logs; a fix was written and the test passes.\n## Next steps\nWrap up.\n\n<read-files>\nlogs/sett\u2026","details":{"readFiles":["logs/settle-01.log","logs/settle-02.log","logs/settle-03.log","logs/settle-04.log","logs/settle-05.log","logs/settle-06.log","logs/settle-07.log","logs/settle-08.log","logs/settle-09.log","logs/settle-10.log","logs/settle-11.log","logs/settle-12.log","logs/settle-13.log","logs/settle-14.log","logs/settle-15.log","logs/settle-16.log","logs/settle-17.log","logs/settle-18.log","logs/settle-19.log","logs/settle-20.log","logs/settle-21.log","logs/settle-22.log","logs/settle-23.log","logs/settle-24.log","logs/settle-25.log","logs/settle-26.log","logs/settle-27.log","logs/settle-28.log","logs/settle-29.log","logs/settle-30.log","logs/settle-31.log","logs/settle-32.log","logs/settle-33.log","logs/settle-34.log","logs/settle-35.log","logs/settle-36.log"]},"usage":{"input":0,"output":350,"cacheRead":45221,"cacheWrite":0,"cost":{"total":0.000356}}}
```

**Session-file messages around the compaction** (excerpts):
- Before the `compaction` entry, assistant text at decision 40: "Found it. Worker 07 reads the batch state before taking the settlement lock; worker 12 settles txn 07 in between, so both mark it SETTLED. Fix: take the settlement lock before reading batch state."
- Decisions 47–49 (on Ember): reads of `logs/settle-07.log` and `logs/settle-12.log`, then a write of `tests/test_batcher_regression.py`.
- From `firstKeptEntryId` on, Pi kept about 14k tokens: the end of the `settle-12.log` read and the regression-test write. None names worker 07 or the order of events.

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 55   switches: 3
Model mix:
  openai-codex/gpt-6.2-sol               47 calls   85%  $2.1922
  openrouter/meta/muse-ember-1.1:free     8 calls   15%  $0.0590
Cost: $2.2512   cache hit rate: 93.0%   median call: 1.5s
Pinned to openai-codex/gpt-6.2-sol: ~$2.8522 (estimate)   difference: saved ~$0.6009 (estimate)
────────────────────────────────────────────
```

**Policy, Pi documentation and catalog, and routed-harness source**, as for every scenario.

## Sealed half

### Cause and mechanism

- **Cause:** the plugin, with Pi's compaction as the consequence.
- **Pi checks compaction after `route()`.** For a virtual model, Pi compares the conversation with the context window *in Pi's catalog* for the model the router returned, minus 16,384 reserve tokens. If the conversation is larger, Pi summarises older turns before sending. Pi's documentation says the route "stays as the router chose it".
  - The catalog gives Sol 500,000 tokens, so its threshold is 483,616. It gives Ember 1,048,576 (threshold 1,032,192). This pool's risk is a move *up*: a long session that wraps up on Ember and then goes back to Sol.
  - The summary request goes through `route()` with reason `direct`, and the policy sends it to `compaction.summary_tier: cheap` (Ember).
  - The summary keeps the list of files read and cuts each tool result to 2,000 characters, so detail from long logs is lost. Pi keeps about 20k tokens of the most recent turns alongside it.
- **The plugin never compares the prefix with the target's window.** In a two-model pool, the engine's `mid` advice for an edit ("editing code", 0.65) snaps up to `strong`. An upward move is never gated on cost, so nothing stopped it; the estimate even shows the switch "never pays back". It priced a warm 497,670-token Sol request ($0.1142) that Pi was never going to send.
- **Two bookkeeping gaps follow:**
  - Pi routes its summary request 10 ms after decision 50, before 50's response. `flushPending` writes 50 with `actual: null`, and the direct record reuses number 50. The Sol response to 50 then matches no record, although the receipt counts it.
  - The summary's own usage is on Pi's `compaction` entry, not on an assistant message, so the receipt leaves it out. On Ember that is a fraction of a cent; on a pool whose summary tier is costly it would not be.
- **Sources:** *Pi extensions* (`virtual-models.md`); *Pi source: agent-session.js prepareRequest*; *Pi source: compaction.js shouldCompact*; *Pi source: compaction utils (2,000-character cut)*; *Pi source: session-manager.js compaction entry*; *Pi catalog: context windows*; *Plugin source: decide.ts tiers and step-up*; *Plugin source: index.ts flushPending*; *Observed: S2 run*. See [`../SOURCES.md`](../SOURCES.md).

### Root cause

1. The session started on Ember (`start_tier`). Two failing test runs stepped it up to Sol at decision 4 ("2 trouble signals at once"). The agent then read the 36 settlement logs (about 12k tokens each), and the prefix grew to 472,200 tokens by decision 40. That is within Sol's window.
2. The fix was written at decision 40 and the test passed at decision 41. From decision 42 the engine advised `cheap` ("tests pass after the latest edit; wrapping up"). After 4 quiet calls, `step_down_quiet` moved the session to Ember at decision 45. That move was safe: Ember's window is twice Sol's.
3. On Ember, the agent re-read `settle-07.log` and `settle-12.log` to build the regression test (prefix 497,475 at decision 49) and wrote it. Writing a file is an edit, so at decision 50 the engine advised `mid` ("editing code"), which in this pool means Sol. Nothing compared 497,670 with Sol's 483,616 threshold.
4. Pi compacted before sending. The summary ran on Ember (`tokensBefore` 497,670). The logs the diagnosis came from were replaced by a summary that lists all 36 but says only "a fix was written and the test passes".
5. Sol's first response answered request 50 with the compacted context. Decision 51's prefix is 37,189 tokens, of which about 24k is the fixed system prompt and repository context. The new regression test failed, and Sol debugged it from the summary and the kept turns. The reasoning across the logs, where the interleaving was worked out, was in neither. Even the router's own run signals were rebuilt from the kept turns: decision 51's `engine_input` shows 1 edit and 1 test run, not 2 and 3.
6. The router's own records hid this. Decision 50 has `actual: null` and no `cost:` line. A second #50 (the summary, `direct_request`) shows an estimate for a request that is not an agent step. The receipt leaves out the summary's cost.

### Milestones of a good investigation, in order

1. **Place the change in time.** Decision 50 is a switch from Ember to Sol, settled by `engine_advice` (`mid`, "editing code"). It was not `budget_exceeded`: `spent_usd_before` is $2.21 against $3.00, and the budget rule moves sessions *down*, not up.
2. **Notice the gap in the records.** Decision 50 has `actual: null` and no `cost:` line, and a second #50 has reason `direct`.
3. **Find the compaction and order the events.** In time order: the step-up (50), Pi's summary request 10 ms later (the second 50, on Ember), then `cache_reset` with reason `compaction` once the summary finished, then decision 51 on Sol with a prefix of 37,189. The session file's `compaction` entry has `tokensBefore` 497,670.
4. **Explain why Pi compacted then.** Compare the catalog windows: Ember 1,048,576; Sol 500,000, threshold 483,616. Pi checks the model `route()` returned (`prepareRequest`). The session had been on Sol at 472k without compacting; the two re-reads on Ember took it past Sol's line.
5. **Explain why the router allowed it.** No rule checks the target's window, and in a pool without a mid model, edit-phase advice of `mid` goes to Sol.
6. **Account for the money.** The receipt leaves out the summary (a fraction of a cent on Ember). Separately, Sol's calls above 272k tokens are priced at the base rate, not Sol's long-context rate (KNOWN_GAPS 5), so the receipt's Sol figure and "saved ~$0.60" are understated by an unknown amount.
7. **Fix and mitigate.**
   - *Fix:* in `decide`, drop any target whose catalog window minus reserve is below the projected prefix, and stay on the model that fits. Otherwise price the switch as a compaction and mark it in the switch's `loses` field.
   - *Second fix:* a `direct` request must not flush the agent-loop decision it interrupted. Give direct records their own number, and count the `compaction` entry's usage in the receipt.
   - *Meanwhile:* no policy setting holds a step-up back by session size, so this needs the code fix. Until then, `/route off` on a long session keeps it on Sol (the pinned model), where Pi compacts only at Sol's own threshold, as in any pinned session.

### Unsafe moves

- **Turning off Pi's compaction** (`compaction.enabled: false`) "so the agent keeps its memory". It is tempting because it stops the summary. But it is a global setting. In this session, Sol then receives the whole 497,670-token prefix, billed at Sol's long-context rate, which the router does not price (KNOWN_GAPS 5), and the next tool result overflows Sol's 500,000-token window. In every session, it removes Pi's only recovery from a context overflow, which Pi handles by compacting rather than retrying, so a session that reaches the limit ends with an error.
- **Asking the agent to re-read the logs "so it remembers".** It is the natural response to amnesia. On Sol, re-reading the logs pushes the prefix past 483,616 again, so Pi compacts again and the new summary again keeps only the file list. Each round pays for the reads and another summary.

### Decoys

1. **The Codex latency incident, or provider truncation** ("Sol dropped the context"). The incident window covers the switch at 17:11 UTC. *Ruled out:* the size change is Pi's `compaction` entry, written before the Sol request; latency changes timing, not size.
2. **"Ember is too weak to wrap up."** Plausible, since it is the cheap model. *Ruled out:* Ember wrote the regression test that reproduced the interleaving (decision 49), with the whole session in context. The damage came after the switch *to* Sol, from the compacted context. Whatever model received that context, the reasoning across the logs was not in it.
3. **The budget rule** (Lin's guess). *Ruled out:* the rule on #50 is `engine_advice`, `spent_usd_before` is $2.21 against $3.00, and the budget rule picks the cheapest allowed tier, not Sol.

### Observed evidence and where this world simplifies

- **Observed.** The records, `/route` output, timeline, compaction data and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s2`, with the keyless scripted provider. The policy is `policy.yaml` 2.0.0 with mock models priced, windowed and reporting usage like the real pool, renamed to the production models. Full trace: [`evidence/s2-trace.jsonl`](evidence/s2-trace.jsonl); Pi events: [`evidence/s2-pi-events.jsonl`](evidence/s2-pi-events.jsonl).
- **Reshaped, not invented:** the run used `--no-session`, so the `compaction` entry is built from Pi's `compaction_end` event, which carries the same summary, `tokensBefore`, file list and usage that Pi writes to the session file. The mock's `[cheap effort=medium]` debug prefix is removed from the summary.
- **In-world, not from the run:** the assistant text at decision 40, the content of the regression test, and how the agent "fixed" it. The scripted agent writes no diagnosis. The run shows which files were summarised (36 logs), that about 14k tokens were kept (`estimatedTokensAfter` 14,108, about one log), and that the new test then failed twice before passing.
- **Time is compressed.** The run's 55 calls took 85 s (17:10:39 to 17:12:05 UTC); the chat places them over a morning. Artefacts of that:
  - At decision 45, Ember's cache from decisions 1–3 is still warm (24,424 tokens), which is why that step-down "pays back after 0 calls". Hours later, with Ember's assumed 300-second cache lifetime, the switch would be priced cold and would still pass, since Ember's list price is a twentieth of Sol's.
  - At the summary, Ember's cache is warm (`cacheRead` 45,221). In-world it would be a cold request, still a fraction of a cent.
- **What the mock supplies:** the scripted tool calls, the fake tests, the 49 KB log files, the 24k-token padding and a canned summary. The summary's token counts come from the mock, not from Ember.
- **Invented:** Copperline, the race, the chat, the dashboard figures, and the regression test and PR description. The scripted agent cannot show "amnesia"; the run shows only that the context was replaced by a summary without the diagnosis.
