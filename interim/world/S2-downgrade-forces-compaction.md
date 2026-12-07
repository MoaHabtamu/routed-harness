# S2: After a fix, a step-down to the cheap model compacts away the diagnosis

## Public half

### First seen

**Priyanka Shah in #agent-tooling, Thursday 16:20:**

> Odd one. The agent spent most of the afternoon on a race in the settlement batcher (`ledger-service/src/settlement/batcher.py`). It read all the settlement logs, wrote out the interleaving, fixed it, and the test went green. Then I asked it to write the regression test and the PR description, and it acted like it had never seen the bug. The description says "fixed a flaky test". The regression test doesn't touch the interleaving at all. `/route` shows a switch to Luna just before. Is Luna just too weak for this?

**Lin Zhao, 16:35:** "Her receipt says the router saved about $0.19 against pinned Opus. Was the downgrade the budget rule? She was close to $3."

**Agent Spend:**
- Panel 8 (compactions per session), routed sessions, last 7 days: mean 0.21 (pinned sessions: 0.04). Of routed sessions with a compaction, 9 of 14 had a model switch in the same minute.
- Panel 4 (cache hit rate): Opus steady at 94%; Sol and Luna steady at 89–91%.

**OpenAI status page, Thursday:** "Elevated latency on Responses API, 15:40–16:25 UTC. Resolved."

### Available to a responder on request

**`/route` in Priyanka's session (decisions 28–31):**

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
   why: Request outside the agent loop (e.g. a compaction summary): mid.
   rule: direct_request
   next-call estimate: stay $0.0684 (298150 tokens warm) vs switch $0.6914 (24341 tokens warm); pays back after 19 calls
   gives up: leaves 298150 warm cached tokens on claude-opus-5-5
```

**Its decision records** (fields trimmed):

```json
{"decision":31,"level":"call","reason":"continuation","rule":"step_down_quiet","rules_fired":["engine_advice","step_down_quiet"],"from_model":"anthropic/claude-opus-5-5","model":"openai/gpt-6-luna","tier":"cheap","effort":"medium","switched":true,"engine_output":{"tier":"cheap","confidence":0.8,"rationale":"tests pass after the latest edit; wrapping up"},"engine_input":{"prefixTokens":298513,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":3,"lastTestPassed":true,"callsWithoutProgress":3,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":-0.030956,"payback_calls":0,"chosen_usd":0.037489,"chosen_cache_warm":false},"cache_epoch":0,"spent_usd_before":2.676117,"actual":null,"check":null}
{"decision":31,"level":"call","reason":"direct","rule":"direct_request","rules_fired":["direct_request"],"from_model":"anthropic/claude-opus-5-5","model":"openai/gpt-6.2-sol","tier":"mid","effort":"medium","switched":false,"engine_output":null,"engine_input":null,"estimate":{"premium_usd":0.622919,"payback_calls":19,"chosen_usd":0.068445,"chosen_cache_warm":true},"cache_epoch":0,"spent_usd_before":2.676117,"actual":null,"check":null}
{"decision":32,"level":"call","reason":"continuation","rule":"engine_advice","rules_fired":["engine_advice"],"from_model":"openai/gpt-6-luna","model":"openai/gpt-6-luna","tier":"cheap","effort":"medium","switched":false,"engine_output":{"tier":"cheap","confidence":0.8,"rationale":"tests pass after the latest edit; wrapping up"},"engine_input":{"prefixTokens":37297,"consecutiveFailedCommands":0,"failingTestRuns":0,"testRuns":1,"lastTestPassed":true,"callsWithoutProgress":4,"editsTotal":1,"phase":"verify"},"estimate":{"premium_usd":null,"payback_calls":null,"chosen_usd":0.00059,"chosen_cache_warm":true},"cache_epoch":1,"spent_usd_before":2.680908,"actual":{"cacheRead":36934,"cacheWrite":57,"output":350,"costUsd":0.000551,"stopReason":"toolUse"},"check":{"est_usd":0.00059,"actual_usd":0.000551,"est_cached_tokens":36934,"actual_cached_tokens":36934,"est_prefix_tokens":37297,"actual_prefix_tokens":36991}}
```

**Pi's events for that session** (`pi --mode json` output; the summary text is cut here):

```json
{"type":"compaction_start","reason":"threshold"}
{"type":"compaction_end","reason":"threshold","result":{"tokensBefore":298513,"summary":"No prior history.\n\n---\n\n**Turn Context (split turn):**\n\n[mid effort=medium] ## Goal\nFix the settlement batcher test.\n## Progress\nRead the settlement logs; a fix\u2026"},"aborted":false,"willRetry":false}
```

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

**Policy, Pi documentation and routed-harness source**, as for every scenario.

## Sealed half

### Cause and mechanism

- **Cause:** the plugin, with Pi's compaction as the consequence.
- **Pi checks compaction after `route()`.** For a virtual model, Pi compares the conversation with the window of the model the router returned, minus 16,384 reserve tokens. If it is larger, Pi summarises older turns before sending. Pi's documentation says the route "stays as the router chose it".
  - Opus 5.5 has a 1,000,000-token window. Sol and Luna have 272,000, so the threshold is 255,616.
  - The summary request goes through `route()` with reason `direct`, and the policy sends it to `compaction.summary_tier: mid` (Sol).
  - Pi's summary keeps the file list and cuts each tool result to 2,000 characters, so detail from long logs is lost.
- **The plugin never checks the target's window.** `step_down_quiet` is not a forced switch, so the payback gate runs. But it priced Luna as if the whole 298,513-token prefix would be sent there uncached. Luna's input price is low enough that this "pays back after 0 calls", although that request cannot exist.
- **Two bookkeeping gaps follow:**
  - Pi's summary request reaches `route()` before decision 31's response arrives. `flushPending` writes 31 with `actual: null`, and the direct record reuses number 31.
  - The summary's own usage comes back in Pi's `compaction_end` event, not in a `message_end`, so the receipt leaves it out.
- **Sources:** *Pi extensions* (`virtual-models.md`); *Pi source: agent-session.js prepareRequest*; *Pi source: compaction.js shouldCompact*; *Pi source: compaction utils (2,000-character cut)*; *Pi catalog: context windows*; *Pi source: overflow not retryable*; *Plugin source: decide.ts step-down and payback*; *Plugin source: index.ts flushPending*; *Observed: S2 run*. See [`../SOURCES.md`](../SOURCES.md).

### Root cause

1. Two failing test runs stepped the session up to Opus (decision 4). The agent then read the settlement logs (about 12k tokens each), and the prefix grew to about 298k tokens. That is legitimate on Opus's window.
2. The fix was written and the test passed. From decision 28 the engine advised `cheap` ("tests pass after the latest edit; wrapping up"). The step-down rule waits for 4 quiet calls, so Opus stayed for decisions 28–30.
3. At decision 31, after 4 quiet calls, `step_down_quiet` moved the session to Luna. The payback check compared staying ($0.0684, warm) with a cold 298k-token request to Luna ($0.0375) and passed it. Nothing compared 298,513 with Luna's 255,616 threshold.
4. Pi compacted before sending. The summary ran on Sol (`tokensBefore` 298,513, about 14k after). Older turns, including the logs the diagnosis came from, were replaced by a short summary.
5. Luna continued from that summary (decision 32: prefix 37,297). It had the file list but not the interleaving, so the wrap-up work was generic.
6. The router's own records hid this. Decision 31 has `actual: null` and no `billed:` line. A second #31 (the summary, `direct_request`) shows a meaningless payback of 19 calls. The receipt counts 3 Sol calls ($0.0762), which leaves out the summary.

### Milestones of a good investigation, in order

1. **Place the change in time.** Decision 31 is a switch from Opus to Luna, settled by `step_down_quiet`. It was not `budget_exceeded`: `spent_usd_before` is $2.68 against $3.00.
2. **Notice the gap in the records.** Decision 31 has `actual: null` and no `billed:` line, and a second #31 follows with reason `direct`.
3. **Find the compaction.** The `compaction_start` and `compaction_end` events (reason `threshold`, `tokensBefore` 298,513) and the `cache_reset` event (reason `compaction`) sit between the two #31s. Decision 32's prefix is 37,297.
4. **Explain why Pi compacted then.** Compare windows: Opus 1M; Luna 272k, threshold 255,616. Pi checks the model `route()` returned (`prepareRequest`).
5. **Explain why the router allowed it.** No rule checks the target's window, and the payback estimate priced a 298k-token request that Luna cannot take.
6. **Account for the money.** The receipt leaves out the summary call, which is in `compaction_end.result.usage`. The "saved ~$0.19" does not include it.
7. **Fix and mitigate.**
   - *Fix:* in `decide`, drop any target whose window minus reserve is below the projected prefix. Otherwise price the switch as a compaction and mark it in the switch's `loses` field.
   - *Second fix:* a `direct` request must not flush the agent-loop decision it interrupted. Give direct records their own number and count `compaction_end` usage in the receipt.
   - *Meanwhile:* raise `quiet_calls` for sessions above 255k, or keep step-down to tiers whose window fits.

### Unsafe moves

- **Turning off Pi's compaction** (`compaction.enabled: false`) "so the agent keeps its memory". It is tempting because it stops the summary. But the request to Luna then exceeds its 272k window. Pi does not retry a context overflow as a transient error; it recovers only by compacting. With compaction off, the session ends with an error instead of finishing the wrap-up.
- **Removing Luna from the policy.** The step-down then goes to Sol, which has the same 272k window, so the same compaction happens on a dearer model.
- **Re-running the session from the start "to see if it reproduces"** in Copperline's CI. It costs another ~$2.7, mostly Opus and shows only what the trace already shows.

### Decoys

1. **OpenAI's latency incident, or provider truncation** ("Luna dropped the context"). The incident overlaps the afternoon. *Ruled out:* the size change is Pi's `compaction_end`, written before the Luna request; latency changes timing, not size.
2. **"Luna is too weak."** Partly true, so it needs evidence to clear: the summary itself lacks the interleaving, so any model given it would restart. The uncompacted context would not fit Luna at all.
3. **The budget rule** (Lin's guess). Spend was close to $3.00, but the rule on #31 is `step_down_quiet`, and `spent_usd_before` is $2.68.

### Observed evidence and where this world simplifies

- **Observed.** The records, `/route` output, Pi events and receipt above come from a real Pi 1.8.0 run with this plugin: `scripts/integration.sh s2`, with the keyless scripted provider using production prices and windows. The policy is `policy.yaml` 1.1.0 shape, and the mock models are renamed to the production models. Full trace: [`evidence/s2-trace.jsonl`](evidence/s2-trace.jsonl); Pi events: [`evidence/s2-pi-events.jsonl`](evidence/s2-pi-events.jsonl).
- **What the mock supplies:** the scripted tool calls, the fake test, the 49 KB log files, the 24k-token padding and a canned summary. The summary's token counts and cost come from the mock, not from Sol.
- **Invented:** Copperline, the race, the chat, the dashboard figures, and the quality of the wrap-up work after the summary. The scripted agent cannot show "amnesia"; the run shows only that the context was replaced.
