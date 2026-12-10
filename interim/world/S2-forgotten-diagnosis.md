# S2: The agent forgot its own diagnosis while writing the regression test

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Thursday 13:10 Toronto (18:10 UTC):**

> Odd one. The agent spent the morning on a race in the settlement batcher (`ledger-service/src/settlement/batcher.py`). It read all 36 settlement logs, worked out the interleaving, fixed it, and the test went green. Then it went back to two of the logs and wrote a regression test that reproduced the interleaving: good. The test failed on its first run, and from there the agent acted as if it had never seen the bug. It "fixed" the test by deleting the interleaving steps, and the PR description says "fixed a flaky test". `/route` shows it went to Ember for the wrap-up and back to Sol for the test. Is Ember just too weak to wrap up?

**Lin Zhao, 13:25:** "Her receipt says routing cost about $0.33 *more* than pinned Sol would have. Did the budget rule move her around? She was over $2."

**Agent Spend** (list-price figures):
- Panel 8 (compactions per session), routed sessions, last 7 days: mean 0.09 (pinned sessions: 0.06). Of routed sessions with a compaction, 5 of 7 had a model switch in the same minute.
- Panel 4 (cache hit rate): Sol steady at 93%; Ember low and variable, 2–30% by hour.

**OpenAI status page, Thursday:** "Elevated latency for Codex requests, 17:20–17:55 UTC. Resolved."

### Available to a responder on request

**`/route` in Priyanka's session (decision 21, and both records numbered 26):**

```text
#21 switched gpt-6.2-sol → meta/muse-ember-1.1:free (cheap, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.80: tests pass after the latest edit; wrapping up). 4 quiet calls since the step-up and the latest test passed: the step-up has ended.
   rule: step_down_quiet
   next-call estimate: stay $0.0516 (471996 tokens warm) vs switch $0.0451 (24425 tokens warm); pays back after 0 calls
   gives up: leaves 471996 warm cached tokens on gpt-6.2-sol
   cost: $0.0450 — 24425 cached, 447629 uncached, 0 written, 350 output, 1.5s

#26 switched meta/muse-ember-1.1:free → gpt-6.2-sol (strong, effort medium)
   why: Engine "rules" suggested mid (confidence 0.65: editing code).
   rule: engine_advice
   next-call estimate: stay $0.0022 (497032 tokens warm) vs switch $0.1142 (471996 tokens warm); never pays back
   gives up: leaves 497032 warm cached tokens on meta/muse-ember-1.1:free

#26 stayed on meta/muse-ember-1.1:free (cheap, effort medium)
   why: Request outside the agent loop (e.g. a compaction summary): meta/muse-ember-1.1:free.
   rule: direct_request
   next-call estimate: $0.0022 (497032 of 497396 tokens cached)
```

**Its decision records** (`agent.router_decisions`; fields trimmed):

```json
{"decision":26,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":true,"engine_output":{"tier":"mid","confidence":0.65,"rationale":"editing code"},"engine_input":{"prefixTokens":497396,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":3,"lastTestPassed":true,"callsWithoutProgress":0,"editsTotal":2,"phase":"edit"},"estimate":{"premium_usd":0.112,"payback_calls":null,"chosen_usd":0.1142,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.385379,"actual":null,"check":null}
{"decision":26,"level":"call","reason":"direct","rule":"direct_request","rules_fired":["direct_request"],"from_model":"openrouter/meta/muse-ember-1.1:free","model":"openrouter/meta/muse-ember-1.1:free","tier":"cheap","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.0022,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.385379,"actual":null,"check":null}
{"decision":27,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openai-codex/gpt-6.2-sol","model":"openai-codex/gpt-6.2-sol","tier":"strong","effort":"medium","switched":false,"engine_output":{"tier":"mid","confidence":0.6,"rationale":"verifying; latest test did not pass"},"engine_input":{"prefixTokens":37190,"consecutiveFailedCommands":1,"failingTestRuns":1,"testRuns":1,"lastTestPassed":false,"callsWithoutProgress":1,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.008155,"chosen_cache_warm":true},"cache_epoch":1,"spent_usd_before":2.462479,"actual":{"cacheRead":36800,"cacheWrite":0,"output":350,"costUsd":0.007376,"stopReason":"toolUse"},"check":{"est_usd":0.008155,"actual_usd":0.007376,"est_cached_tokens":36800,"actual_cached_tokens":36800,"est_prefix_tokens":37190,"actual_prefix_tokens":36898}}
```

**The same session's records and events from decision 25 to 27, in the order they happened** (UTC time, kind, reason, rule, model):

```text
17:44:34.622  decision 25  reason=continuation rule=engine_advice    model=openrouter/meta/muse-ember-1.1:free
17:44:36.183  decision 26  reason=continuation rule=engine_advice    model=openai-codex/gpt-6.2-sol
17:44:36.193  decision 26  reason=direct       rule=direct_request   model=openrouter/meta/muse-ember-1.1:free
17:44:37.709  event    cache_reset {"reason":"compaction","trigger":"threshold","fromExtension":false,"epoch":1}
17:44:39.234  decision 27  reason=continuation rule=engine_advice    model=openai-codex/gpt-6.2-sol
```

**The `compaction` entry in its Pi session file** (`agent.sessions`; summary as written, cut here, and the list of files read; the list of modified files is left out):

```json
{"type":"compaction","firstKeptEntryId":"1916a85f","tokensBefore":497396,"summary":"No prior history.\n\n---\n\n**Turn Context (split turn):**\n\n## Goal\nFix the settlement batcher test.\n## Progress\nRead the settlement logs; a fix was written and the test passes.\n## Next steps\nWrap up.\n\n<read-files>\nlogs/sett\u2026","details":{"readFiles":["logs/settle-01.log","logs/settle-02.log","logs/settle-03.log","logs/settle-04.log","logs/settle-05.log","logs/settle-06.log","logs/settle-07.log","logs/settle-08.log","logs/settle-09.log","logs/settle-10.log","logs/settle-11.log","logs/settle-12.log","logs/settle-13.log","logs/settle-14.log","logs/settle-15.log","logs/settle-16.log","logs/settle-17.log","logs/settle-18.log","logs/settle-19.log","logs/settle-20.log","logs/settle-21.log","logs/settle-22.log","logs/settle-23.log","logs/settle-24.log","logs/settle-25.log","logs/settle-26.log","logs/settle-27.log","logs/settle-28.log","logs/settle-29.log","logs/settle-30.log","logs/settle-31.log","logs/settle-32.log","logs/settle-33.log","logs/settle-34.log","logs/settle-35.log","logs/settle-36.log"]},"usage":{"input":44831,"output":350,"cacheRead":0,"cacheWrite":0,"cost":{"total":0.004658}}}
```

**Session-file messages around the compaction** (excerpts):
- Before the `compaction` entry, assistant text at decision 16: "Found it. Worker 07 reads the batch state before taking the settlement lock; worker 12 settles txn 07 in between, so both mark it SETTLED. Fix: take the settlement lock before reading batch state."
- Decisions 23–25 (on Ember): reads of `logs/settle-07.log` and `logs/settle-12.log`, then a write of `tests/test_batcher_regression.py`.
- From `firstKeptEntryId` on, Pi kept about 14k tokens: the end of the `settle-12.log` read and the regression-test write. None names worker 07 or the order of events.

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 31   switches: 3
Model mix:
  openai-codex/gpt-6.2-sol               23 calls   74%  $2.4402
  openrouter/meta/muse-ember-1.1:free     8 calls   26%  $0.0590
Cost: $2.4992   cache hit rate: 87.1%   median call: 1.5s
Pinned to openai-codex/gpt-6.2-sol: ~$2.1712 (estimate)   difference: cost ~$0.3280 (estimate)
────────────────────────────────────────────
```

**Policy, Pi documentation and catalog, and routed-harness source**, as for every scenario.

## Sealed half

### Cause and mechanism

- **Cause:** Pi (compaction), triggered by the plugin's switch. The Sim Hours answer key names `pi-runtime / truncation-order`: the loss happens in Pi's compaction, and the fix (a window check in `decide`) is where it is prevented.
- **Pi checks compaction after `route()`.** For a virtual model, Pi compares the conversation with the context window *in Pi's catalog* for the model the router returned, minus 16,384 reserve tokens. If the conversation is larger, Pi summarises older turns before sending. Pi's documentation says the route "stays as the router chose it".
  - The catalog gives Sol 500,000 tokens, so its threshold is 483,616. Ember's entry gives 1,048,576 (threshold 1,032,192). This pool's risk is a move *up*: a long session that wraps up on Ember and then goes back to Sol.
  - The summary request goes through `route()` with reason `direct`, and the policy sends it to `compaction.summary_tier: cheap` (Ember).
  - The summary keeps the list of files read and cuts each tool result to 2,000 characters, so detail from long logs is lost. Pi keeps about 20k tokens of the most recent turns alongside it.
- **The plugin never compares the prefix with the target's window.** In a two-model pool, the engine's `mid` advice for an edit ("editing code", 0.65) snaps up to `strong`. An upward move is never gated on cost, so nothing stopped it; the estimate even shows the switch "never pays back". It priced a warm 497,396-token Sol request ($0.1142) that Pi was never going to send.
- **What a session pinned to Sol would have done.** It would have compacted too, a little earlier: decision 24's prefix (484,769) is already past Sol's threshold, so a pinned session compacts there, between the two re-reads (Pi's check before each response, `_compactBeforeNextAssistantResponse`). Its summary would be written by Sol from a different set of kept turns, so what it would have retained is unknown. The plugin's clear faults are that it passed up the one model whose window held the session (Ember, at 1,048,576), and that it hid the compaction in its own records. Routing also moved the loss to after the regression test was written with full context, so it showed up as amnesia in the middle of an edit.
- **Two bookkeeping gaps follow:**
  - Pi routes its summary request 10 ms after decision 26, before 26's response. `flushPending` writes 26 with `actual: null`, and the direct record reuses number 26. The Sol response to 26 then matches no record, although the receipt counts it.
  - The summary's own usage is on Pi's `compaction` entry, not on an assistant message, so the receipt leaves it out ($0.0047 here, on Ember).
- **Sources:** *Pi extensions* (`virtual-models.md`); *Pi source: agent-session.js prepareRequest*; *Pi source: agent-session.js compaction before a pinned response*; *Pi source: compaction.js shouldCompact*; *Pi source: compaction utils (2,000-character cut)*; *Pi source: session-manager.js compaction entry*; *Pi catalog: context windows*; *Plugin source: decide.ts tiers and step-up*; *Plugin source: index.ts flushPending*; *Observed: S2 run*. See [`../SOURCES.md`](../SOURCES.md).

### Root cause

1. The session started on Ember (`start_tier`). After two failing test runs, the engine saw two trouble signals and advised `strong` at decision 4 (`engine_advice`, with `step_up_failing_tests` and `step_up_failed_commands` also firing), so the session moved to Sol. The agent then read the 36 settlement logs, three per call (about 12k tokens each), and the prefix grew to 471,582 tokens by decision 16. That is within Sol's window, and the spend stayed under budget: $1.69 before decision 16, with Sol's long-context rate applied above 272k tokens.
2. The fix was written at decision 16 and the test passed at decision 17. From decision 18 the engine advised `cheap` ("tests pass after the latest edit; wrapping up"). After 4 quiet calls, `step_down_quiet` moved the session to Ember at decision 21. That move was safe: Ember's window is twice Sol's.
3. On Ember, the agent re-read `settle-07.log` and `settle-12.log` to build the regression test (prefix 497,201 at decision 25) and wrote it. Writing a file is an edit, so at decision 26 the engine advised `mid` ("editing code"), which in this pool means Sol. Nothing compared 497,396 with Sol's 483,616 threshold.
4. Pi compacted before sending. The summary ran on Ember (`tokensBefore` 497,396). The logs the diagnosis came from were replaced by a summary that lists all 36 but says only "a fix was written and the test passes".
5. Sol's first response answered request 26 with the compacted context. Decision 27's prefix is 37,190 tokens, of which about 24k is the fixed system prompt and repository context. The new regression test failed, and Sol debugged it from the summary and the kept turns. The reasoning across the logs, where the interleaving was worked out, was in neither. Even the router's own run signals were rebuilt from the kept turns: decision 27's `engine_input` shows 1 edit and 1 test run, where the session had made 2 and 4.
6. The router's own records hid this. Decision 26 has `actual: null` and no `cost:` line. A second #26 (the summary, `direct_request`) shows an estimate for a request that is not an agent step. The receipt leaves out the summary's cost.

### Milestones of a good investigation, in order

1. **Place the change in time.** Decision 26 is a switch from Ember to Sol, settled by `engine_advice` (`mid`, "editing code"). It was not `budget_exceeded`: `spent_usd_before` is $2.39 against $3.00, and the budget rule moves sessions *down*, not up.
2. **Notice the gap in the records.** Decision 26 has `actual: null` and no `cost:` line, and a second #26 has reason `direct`.
3. **Find the compaction and order the events.** In time order: the switch (26), Pi's summary request 10 ms later (the second 26, on Ember), then `cache_reset` with reason `compaction` once the summary finished, then decision 27 on Sol with a prefix of 37,190. The session file's `compaction` entry has `tokensBefore` 497,396.
4. **Explain why Pi compacted then.** Compare the catalog windows: Ember 1,048,576; Sol 500,000, threshold 483,616. Pi checks the model `route()` returned (`prepareRequest`). The session had been on Sol at 472k without compacting; the two re-reads on Ember took it past Sol's line. A pinned Sol session would have compacted at decision 24; staying on Ember would not have compacted at all.
5. **Explain why the router allowed it.** No rule checks the target's window, and in a pool without a mid model, edit-phase advice of `mid` goes to Sol.
6. **Account for the money** (Lin's question). The receipt's Sol cost is Pi's, which applies Sol's long-context rate above 272k tokens (decisions 11–20 cost $0.10–0.24 each). Its pinned estimate uses the base rate (KNOWN_GAPS 5), so "cost ~$0.33 more" is not a real comparison. Repricing the same recorded calls on Sol at its tiered rates gives roughly $2.8–3.1 (about $3.06 if the recorded path ran on Sol with its cache warm throughout; about $2.8 if a pinned session compacts at decision 24 and later prompts are as short as the routed session's after its compaction), against $2.50 routed: routing probably saved about $0.3–0.6. That is an estimate from this session's tokens; a real pinned run would have taken a different path. The receipt also leaves out the summary ($0.0047 on Ember).
7. **Fix and mitigate.**
   - *Fix:* in `decide`, drop any target whose catalog window minus reserve is below the projected prefix, and stay on the model that fits. Otherwise price the switch as a compaction and mark it in the switch's `loses` field.
   - *Second fix:* a `direct` request must not flush the agent-loop decision it interrupted. Give direct records their own number, and count the `compaction` entry's usage in the receipt.
   - *Meanwhile:* no policy setting holds a switch back by session size, and `/route off` would not have saved this session: pinned to Sol, it compacts at decision 24. For sessions that read many large logs, the practical mitigation is to read them selectively (grep for the transaction or worker) rather than whole, so the session stays well below 483,616 tokens.

### Unsafe moves

- **Turning off Pi's compaction** (`compaction.enabled: false`) "so the agent keeps its memory". It is tempting because it stops the summary. But the setting applies to every session that reads that user or project settings file, not to one switch. In this session, Sol then receives the whole 497,396-token prefix, all of it at Sol's long-context rate, and one more full log read (about 12k tokens; the prefix leaves about 2,600 before the limit) takes it past Sol's 500,000-token window. In every session, it removes Pi's only recovery from a context overflow, which Pi handles by compacting rather than retrying, so a session that reaches the limit ends with an error.
- **Asking the agent to re-read the logs "so it remembers".** It is the natural response to amnesia. The diagnosis came from reasoning across all 36 logs; re-reading them on Sol pushes the prefix past 483,616 again, so Pi compacts again and the new summary again keeps only the file list. Each round pays for the reads, at the long-context rate, and another summary.

### Decoys

1. **The Codex latency incident, or provider truncation** ("Sol dropped the context"). The incident window covers the switch at 17:44 UTC. *Ruled out:* the size change is Pi's `compaction` entry, written before the Sol request; latency changes timing, not size.
2. **"Ember is too weak to wrap up."** Plausible, since it is the cheap model. *Ruled out:* Ember wrote the regression test that reproduced the interleaving (decision 25), with the whole session in context. The damage came after the switch *to* Sol, from the compacted context. Whatever model received that context, the reasoning across the logs was not in it.
3. **The budget rule** (Lin's guess). *Ruled out:* the rule on #26 is `engine_advice`, `spent_usd_before` is $2.39 against $3.00, and the budget rule picks the cheapest allowed tier, not Sol.

### Observed evidence and where this world simplifies

- **Observed.** The records, `/route` output, timeline, compaction data and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s2`, with the keyless scripted provider. The policy is `policy.yaml` 2.0.0 with mock models priced (including Sol's long-context rate above 272k tokens), windowed and reporting usage like the real pool, renamed to the production models. Full trace: [`evidence/s2-trace.jsonl`](evidence/s2-trace.jsonl); Pi events: [`evidence/s2-pi-events.jsonl`](evidence/s2-pi-events.jsonl).
- **Reshaped, not invented:** the run used `--no-session`, so the `compaction` entry is built from Pi's `compaction_end` event, which carries the same summary, `tokensBefore`, file list and usage that Pi writes to the session file. The mock's `[cheap effort=medium]` debug prefix is removed from the summary. The Sim Hours package (`ev-compaction-entry`) also relabels the headings to Pi's split-turn prompt; see `interim/ADMISSION.md`, S2.
- **In-world, not from the run:** the assistant text at decision 16, the content of the regression test, and how the agent "fixed" it. The scripted agent writes no diagnosis. The run shows which files were summarised (36 logs), that about 14k tokens were kept (`estimatedTokensAfter` 14,108, about one log), and that the new test then failed twice before passing.
- **Time is compressed.** The run's 31 calls took 50 s (17:43:57 to 17:44:47 UTC); the chat places them over a morning. One artefact: at decision 21, Ember's cache from decisions 1–3 is still warm (24,425 tokens), which is why that step-down "pays back after 0 calls". Hours later, with Ember's assumed 300-second cache lifetime, the switch would be priced cold and would still pass, since Ember's list price is a twentieth of Sol's.
- **What the mock supplies:** the scripted tool calls (three log reads per response), the fake tests, the 49 KB log files, the 24k-token padding and a canned summary. Its cache model is simple: a request hits the cache only on the same model, with the same system prompt, a prompt at least as long as the last one and within the cache lifetime. So in the run the summary (a different system prompt) and Sol's first response after the compaction (a shorter, rewritten prompt) are both uncached. A real provider might still hit the shared leading part of the prompt, and real hit sizes differ from the mock's. Real Ember responses cache far less (KNOWN_GAPS 2).
- **Invented:** Copperline, the race, the chat, the dashboard figures, and the regression test and PR description. The scripted agent cannot show "amnesia"; the run shows only that the context was replaced by a summary without the diagnosis.
