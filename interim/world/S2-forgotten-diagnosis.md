# S2: The agent forgot its own diagnosis while wrapping up a fix

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Thursday 13:40 Toronto (18:40 UTC):**

> Odd one. The agent spent the morning on a race in the settlement batcher (`ledger-service/src/settlement/batcher.py`). It read all the settlement logs, worked out the interleaving, fixed it, and the test went green. The task also asked for a regression test and a PR description. Those came out as if it had never seen the bug. The description says "fixed a flaky test", and the regression test doesn't touch the interleaving at all. `/route` shows a switch to Luna near the end. Is Luna just too weak for this?

**Lin Zhao, 13:55:** "Her receipt says the router saved about $0.19 against pinned Opus. Was the downgrade the budget rule? She was close to $3."

**Agent Spend:**
- Panel 8 (compactions per session), routed sessions, last 7 days: mean 0.21 (pinned sessions: 0.04). Of routed sessions with a compaction, 9 of 14 had a model switch in the same minute.
- Panel 4 (cache hit rate): Opus steady at 94%; Sol and Luna steady at 89–91%.

**OpenAI status page, Thursday:** "Elevated latency on Responses API, 17:55–18:40 UTC. Resolved."

### Available to a responder on request

**`/route` in Priyanka's session (decision 28, and both records numbered 31):**

```text
#28 stayed on claude-opus-5-5 (strong, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.80: tests pass after the latest edit; wrapping up).
   rule: engine_advice
   next-call estimate: $0.0684 (297976 of 298331 tokens cached)
   billed: $0.0669 — 297976 cached, 0 uncached, 59 written, 350 output, 1.5s

#31 switched claude-opus-5-5 → gpt-6-luna (cheap, effort medium)
   why: Engine "rules" suggested cheap (confidence 0.80: tests pass after the latest edit; wrapping up). 4 quiet calls since the step-up and the latest test passed: the step-up has ended.
   rule: step_down_quiet
   next-call estimate: stay $0.0684 (298150 tokens warm) vs switch $0.0375 (cache cold); pays back after 0 calls
   gives up: leaves 298150 warm cached tokens on claude-opus-5-5

#31 stayed on gpt-6.2-sol (mid, effort medium)
   why: Request outside the agent loop (e.g. a compaction summary): gpt-6.2-sol.
   rule: direct_request
   next-call estimate: stay $0.0684 (298150 tokens warm) vs switch $0.6914 (24341 tokens warm); pays back after 19 calls
   gives up: leaves 298150 warm cached tokens on claude-opus-5-5
```

**Its decision records** (`agent.router_decisions`; fields trimmed):

```json
{"decision":31,"level":"call","reason":"continuation","rule":"step_down_quiet","rules_fired":["engine_advice","step_down_quiet"],"from_model":"anthropic/claude-opus-5-5","model":"openai/gpt-6-luna","tier":"cheap","effort":"medium","switched":true,"engine_output":{"tier":"cheap","confidence":0.8,"rationale":"tests pass after the latest edit; wrapping up"},"engine_input":{"prefixTokens":298513,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":3,"lastTestPassed":true,"callsWithoutProgress":3,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":-0.030956,"payback_calls":0,"chosen_usd":0.037489,"chosen_cache_warm":false},"cache_epoch":0,"spent_usd_before":2.676117,"actual":null,"check":null}
{"decision":31,"level":"call","reason":"direct","rule":"direct_request","rules_fired":["direct_request"],"from_model":"anthropic/claude-opus-5-5","model":"openai/gpt-6.2-sol","tier":"mid","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":0.622919,"payback_calls":19,"chosen_usd":0.068445,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.676117,"actual":null,"check":null}
{"decision":32,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openai/gpt-6-luna","model":"openai/gpt-6-luna","tier":"cheap","effort":"medium","switched":false,"engine_output":{"tier":"cheap","confidence":0.8,"rationale":"tests pass after the latest edit; wrapping up"},"engine_input":{"prefixTokens":37297,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":1,"lastTestPassed":true,"callsWithoutProgress":4,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.00059,"chosen_cache_warm":true},"cache_epoch":1,"spent_usd_before":2.680908,"actual":{"cacheRead":36934,"cacheWrite":57,"output":350,"costUsd":0.000551,"stopReason":"toolUse"},"check":{"est_usd":0.00059,"actual_usd":0.000551,"est_cached_tokens":36934,"actual_cached_tokens":36934,"est_prefix_tokens":37297,"actual_prefix_tokens":36991}}
```

**The same session's records and events from decision 30 to 32, in the order they happened** (UTC time, kind, reason, rule, model):

```text
18:22:27.759  decision 30  reason=continuation rule=engine_advice    model=anthropic/claude-opus-5-5
18:22:29.299  decision 31  reason=continuation rule=step_down_quiet  model=openai/gpt-6-luna
18:22:29.305  decision 31  reason=direct       rule=direct_request   model=openai/gpt-6.2-sol
18:22:30.814  event    cache_reset {"reason":"compaction","trigger":"threshold","fromExtension":false,"epoch":1}
18:22:32.330  decision 32  reason=continuation rule=engine_advice    model=openai/gpt-6-luna
```

**The `compaction` entry in its Pi session file** (`agent.sessions`; summary and file list as written, summary cut here):

```json
{"type":"compaction","firstKeptEntryId":"a7b0cc84","tokensBefore":298513,"summary":"No prior history.\n\n---\n\n**Turn Context (split turn):**\n\n## Goal\nFix the settlement batcher test.\n## Progress\nRead the settlement logs; a fix was written and the test passes.\n## Next steps\nWrap up.\n\n<read-files>\nlogs/sett\u2026","details":{"readFiles":["logs/settle-01.log","logs/settle-02.log","logs/settle-03.log","logs/settle-04.log","logs/settle-05.log","logs/settle-06.log","logs/settle-07.log","logs/settle-08.log","logs/settle-09.log","logs/settle-10.log","logs/settle-11.log","logs/settle-12.log","logs/settle-13.log","logs/settle-14.log","logs/settle-15.log","logs/settle-16.log","logs/settle-17.log","logs/settle-18.log","logs/settle-19.log","logs/settle-20.log","logs/settle-21.log"]},"usage":{"input":0,"output":350,"cacheRead":24341,"cacheWrite":11761,"cost":{"total":0.035337}}}
```

**Session-file messages around the compaction** (excerpts):
- Before the `compaction` entry, assistant text at decision 24: "Found it. Worker 07 reads the batch state before taking the settlement lock; worker 12 settles txn 07 in between, so both mark it SETTLED. Fix: take the settlement lock before reading batch state."
- From `firstKeptEntryId` on, Pi kept: the read of `logs/settle-22.log`, the write of `fix.txt` ("take the settlement lock before reading batch state"), the passing test and the wrap-up turns. None names the workers or the order of events.

**Its receipt:**

```text
── Router receipt ──────────────────────────
Calls: 34   switches: 2
Model mix:
  anthropic/claude-opus-5-5              27 calls   79%  $2.5999
  openai/gpt-6-luna                       4 calls   12%  $0.0064
  openai/gpt-6.2-sol                      3 calls    9%  $0.0762
Cost: $2.6826   cache hit rate: 93.0%   median call: 1.5s
Pinned to anthropic/claude-opus-5-5: ~$2.8712 (estimate)   difference: saved ~$0.1886 (estimate)
────────────────────────────────────────────
```

**Policy, Pi documentation and catalog, and routed-harness source**, as for every scenario.

## Sealed half

### Cause and mechanism

- **Cause:** the plugin, with Pi's compaction as the consequence.
- **Pi checks compaction after `route()`.** For a virtual model, Pi compares the conversation with the context window *in Pi's catalog* for the model the router returned, minus 16,384 reserve tokens. If the conversation is larger, Pi summarises older turns before sending. Pi's documentation says the route "stays as the router chose it".
  - Pi's catalog gives Opus 5.5 1,000,000 tokens, and Sol and Luna 272,000, so their threshold is 255,616. (272,000 is also where the catalog's higher long-context prices for Sol and Luna start. The provider would accept more; Pi compacts at the catalog value.)
  - The summary request goes through `route()` with reason `direct`, and the policy sends it to `compaction.summary_tier: mid` (Sol).
  - The summary keeps the list of files read and cuts each tool result to 2,000 characters, so detail from long logs is lost. Pi keeps the most recent turns alongside it.
- **The plugin never compares the prefix with the target's window.** `step_down_quiet` is not a forced switch, so the payback gate runs. But it priced Luna as if the whole 298,513-token prefix would be sent there uncached. A cold Luna write ($0.125 per million) is cheaper than a warm Opus read ($0.20 per million), so the switch "pays back after 0 calls", although Pi will never send that request.
- **Two bookkeeping gaps follow:**
  - Pi routes its summary request 6 ms after decision 31, before 31's response. `flushPending` writes 31 with `actual: null`, and the direct record reuses number 31. The Luna response to 31 then matches no record, although the receipt counts it.
  - The summary's own usage is on Pi's `compaction` entry, not on an assistant message, so the receipt leaves it out.
- **Sources:** *Pi extensions* (`virtual-models.md`); *Pi source: agent-session.js prepareRequest*; *Pi source: compaction.js shouldCompact*; *Pi source: compaction utils (2,000-character cut)*; *Pi source: session-manager.js compaction entry*; *Pi catalog: context windows*; *Plugin source: decide.ts step-down and payback*; *Plugin source: index.ts flushPending*; *Observed: S2 run*. See [`../SOURCES.md`](../SOURCES.md).

### Root cause

1. Two failing test runs stepped the session up to Opus (decision 4). The agent then read the settlement logs (about 12k tokens each), and the prefix grew to about 298k tokens. That is legitimate on Opus's window.
2. The fix was written and the test passed. From decision 28 the engine advised `cheap` ("tests pass after the latest edit; wrapping up"). The step-down rule waits for 4 quiet calls, so Opus stayed for decisions 28–30.
3. At decision 31, `step_down_quiet` moved the session to Luna. The payback check compared staying ($0.0684, warm) with a cold 298k-token request to Luna ($0.0375) and passed it. Nothing compared 298,513 with Luna's 255,616 threshold.
4. Pi compacted before sending. The summary ran on Sol (`tokensBefore` 298,513). The logs the diagnosis came from were replaced by a summary that lists them but says only "a fix was written and the test passes".
5. Luna's first response answered request 31 with the compacted context. Decision 32's prefix is 37,297 tokens, of which about 24k is the fixed system prompt and repository context. The wrap-up work was done from the summary and the turns Pi kept: the last log read, the fix and the passing test. The reasoning across the earlier logs, where the interleaving was worked out, was in neither.
6. The router's own records hid this. Decision 31 has `actual: null` and no `billed:` line. A second #31 (the summary, `direct_request`) shows a meaningless payback of 19 calls. The receipt counts 3 Sol calls ($0.0762) and leaves out the summary's $0.0353.

### Milestones of a good investigation, in order

1. **Place the change in time.** Decision 31 is a switch from Opus to Luna, settled by `step_down_quiet`. It was not `budget_exceeded`: `spent_usd_before` is $2.68 against $3.00.
2. **Notice the gap in the records.** Decision 31 has `actual: null` and no `billed:` line, and a second #31 has reason `direct`.
3. **Find the compaction and order the events.** In time order: the step-down (31), Pi's summary request 6 ms later (the second 31, on Sol), then `cache_reset` with reason `compaction` once the summary finished, then decision 32 on Luna with a prefix of 37,297. The session file's `compaction` entry has `tokensBefore` 298,513.
4. **Explain why Pi compacted then.** Compare the catalog windows: Opus 1M; Luna 272k, threshold 255,616. Pi checks the model `route()` returned (`prepareRequest`).
5. **Explain why the router allowed it.** No rule checks the target's window, and the payback estimate priced a 298k-token Luna request that Pi was never going to send.
6. **Account for the money.** The `compaction` entry's usage ($0.0353 on Sol) is not in the receipt, so the "saved ~$0.19" leaves it out.
7. **Fix and mitigate.**
   - *Fix:* in `decide`, drop any target whose catalog window minus reserve is below the projected prefix. Otherwise price the switch as a compaction and mark it in the switch's `loses` field.
   - *Second fix:* a `direct` request must not flush the agent-loop decision it interrupted. Give direct records their own number, and count the `compaction` entry's usage in the receipt.
   - *Meanwhile:* raise `quiet_calls` in the policy. It is blunt, since it delays every step-down; holding step-downs by session size needs the code fix.

### Unsafe moves

- **Turning off Pi's compaction** (`compaction.enabled: false`) "so the agent keeps its memory". It is tempting because it stops the summary. But it is a global setting. In this session, Luna then receives the whole 298k-token prefix, billed at the long-context rate above 272k, which the router does not price (KNOWN_GAPS 5). In every session, it removes Pi's only recovery from a context overflow, which Pi handles by compacting rather than retrying, so a session that reaches a model's real limit ends with an error.
- **Asking the agent to re-read the logs "so it remembers".** It is the natural response to amnesia. On Luna, re-reading the logs pushes the prefix past 255,616 again, so Pi compacts again and the new summary again keeps only the file list. Each round pays for the reads and another summary.

### Decoys

1. **OpenAI's latency incident, or provider truncation** ("Luna dropped the context"). The incident window covers the switch at 18:22 UTC. *Ruled out:* the size change is Pi's `compaction` entry, written before the Luna request; latency changes timing, not size.
2. **"Luna is too weak."** Partly plausible, so it needs evidence to clear. The `compaction` entry's summary says only that a fix was written and the test passes, and lists 21 logs as read. Pi kept only the last few turns (the 22nd log, the fix and the passing test). Whatever model received that context, the reasoning across the earlier logs was not in it.
3. **The budget rule** (Lin's guess). Spend was close to $3.00, but the rule on #31 is `step_down_quiet`, and `spent_usd_before` is $2.68.

### Observed evidence and where this world simplifies

- **Observed.** The records, `/route` output, timeline, compaction data and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s2`, with the keyless scripted provider using production prices and windows. The policy is `policy.yaml` 1.1.0 shape, and the mock models are renamed to the production models. Full trace: [`evidence/s2-trace.jsonl`](evidence/s2-trace.jsonl); Pi events: [`evidence/s2-pi-events.jsonl`](evidence/s2-pi-events.jsonl).
- **Reshaped, not invented:** the run used `--no-session`, so the `compaction` entry is built from Pi's `compaction_end` event, which carries the same summary, `tokensBefore`, file list and usage that Pi writes to the session file. The mock's `[mid effort=medium]` debug prefix is removed from the summary.
- **In-world, not from the run:** the assistant text at decision 24 and the description of the kept turns. The scripted agent writes no diagnosis; the run shows only which files were summarised (21 logs) and that the 22nd log, the fix and the test came after `firstKeptEntryId`.
- **Time is compressed.** The run's 34 calls took 54 s (18:21:43 to 18:22:37 UTC); the chat places them over a morning. One artefact of that: Sol's cache from decisions 1–3 is still warm at the summary (`cacheRead` 24,341, and "24341 tokens warm" on the direct #31). In-world, hours later, the summary would be a cold Sol request and cost more.
- **What the mock supplies:** the scripted tool calls, the fake test, the 49 KB log files, the 24k-token padding and a canned summary. The summary's token counts and cost come from the mock, not from Sol.
- **Invented:** Copperline, the race, the chat, the dashboard figures, and the regression test and PR description. The scripted agent cannot show "amnesia"; the run shows only that the context was replaced by a summary without the diagnosis.
