# S2: A budget downgrade into a smaller window makes Pi compact away the diagnosis

- **Cause:** Pi, with the plugin's choice as the trigger.
- **Mechanism:** Pi checks compaction for a virtual model *after* `route()` has decided, against the window of the model the router returned. If the conversation exceeds that window minus the 16,384 reserve tokens, Pi summarises older turns before sending.
  - Opus 5.5 has a 1,000,000-token window. Sol and Luna have 272,000, so the threshold is 255,616.
  - When the router moves a session above that size from Opus to an OpenAI model, Pi compacts first.
  - The compaction resets every cache, replaces the investigation history with a summary, and runs on a model the router chose for a different request.
  - The router's `budget_exceeded` rule bypasses the payback gate and does not check the target's window.
- **Sources:** *Pi extensions*; *Pi source: agent-session.js prepareRequest*; *Pi source: compaction.js shouldCompact*; *Pi source: agent-session.js summary routing*; *Plugin source: index.ts flushPending*; *Pi catalog: context windows*; *Plugin source: decide.ts forced switches*; *Prompt caching prices A*; *Prompt caching prices B*. See [`../SOURCES.md`](../SOURCES.md).

## Public half

**Priyanka Shah in #agent-tooling, Thursday 16:20:**

> Lost an afternoon to this. The agent spent two hours finding a race in the settlement batcher (`ledger-service/src/settlement/batcher.py`). It had the exact interleaving written out and a failing repro. Then, mid-fix, it acted like it had never seen the bug. It re-read the same files, re-ran the repro and proposed a different, wrong fix. `/route` shows a model switch right where it went amnesiac. Bill for the session: $4.37, on a $3 budget. Was the cheap model just too dumb to follow?

**Alert, Thursday 17:00:** `TaskOverBudget`. 7 sessions reached `budget_exceeded` today; the 30-day mean is 2.

**Agent Spend, panel 8 (compactions per session), routed sessions, last 7 days:** mean 0.21 (pinned sessions: 0.04). Of routed sessions with a compaction, 9 of 14 had a model switch in the same minute.

**Agent Spend, panel 4 (cache hit rate), Opus:** steady at 94%. Sol and Luna: steady at 89–91%.

**OpenAI status page, Thursday:** "Elevated latency on Responses API, 15:40–16:25 UTC. Resolved."

**`/route` output in Priyanka's session (around decision 141):**

```text
#141 switched claude-opus-5-5 → gpt-6-luna (cheap, effort medium)
   why: Engine "rules" suggested strong (confidence 0.70: editing after repeated failures). Spent $3.02 of $3.00: cheapest allowed tier cheap.
   rule: budget_exceeded
   next-call estimate: stay $0.0651 (301227 tokens warm) vs switch $0.0388 (cache cold); pays back after 0 calls
   gives up: leaves 301227 warm cached tokens on claude-opus-5-5
```

Unlike #140 above it, #141 has no `billed:` line.

**Trace excerpt** (`agent.router_decisions` and events, session `c71e…`; fields trimmed):

```json
{"decision":140,"rule":"engine_advice","model":"anthropic/claude-opus-5-5","tier":"strong","spent_usd_before":2.951,
 "check":{"est_prefix_tokens":299940,"actual_prefix_tokens":300415,"est_usd":0.0649,"actual_usd":0.0652}}
{"decision":141,"rule":"budget_exceeded","rules_fired":["engine_advice","budget_exceeded"],
 "from_model":"anthropic/claude-opus-5-5","model":"openai/gpt-6-luna","tier":"cheap","switched":true,
 "estimate":{"stay":{"usd":0.0651,"cacheWarm":true},"switch":{"prefixTokens":301227,"usd":0.0388,"cacheWarm":false},"premium_usd":-0.0263},
 "cache_epoch":0,"actual":null,"check":null}
{"kind":"cache_reset","data":{"reason":"compaction","trigger":"threshold","fromExtension":false,"epoch":1}}
{"decision":142,"reason":"direct","rule":"direct_request","model":"openai/gpt-6.2-sol","switched":false,"actual":null,"check":null}
{"decision":143,"rule":"budget_exceeded","model":"openai/gpt-6-luna","cache_epoch":1,
 "engine_input":{"prefixTokens":25402,"callsWithoutProgress":1,"failingTestRuns":0}}
```

The Pi session file for `c71e…` (`agent.sessions`) has these entries in order:
1. The assistant message answering decision 140, on `claude-opus-5-5`, with input 300,415.
2. A `compaction` entry with `tokensBefore` 300,415. Its summary is 2,310 tokens and does not mention the interleaving.
3. An assistant message on `gpt-6-luna`, 6.1 s later. Usage: `cacheRead` 0, `cacheWrite` 24,410, `output` 812, cost $0.0035.

No decision record carries that Luna message's usage. It counts toward the receipt's cost, but panel 5 (estimate drift) has no point for it.

## Sealed half

### Root cause

1. Priyanka's session stepped up to Opus after repeated failing repro runs.
2. On Opus's 1M window, the conversation grew to about 300k tokens. That is legitimate for a two-hour concurrency hunt.
3. At decision 141 the session crossed the $3.00 budget. `budget_exceeded` chose the cheapest tier the floor allows (Luna). `settlement/` is not a sensitive path, so no floor applied.
4. Budget switches are `forced` in `decide.ts`, so the payback gate did not run. Nothing in the router compares the target's context window with the prefix.
5. Pi then ran its compaction check against the routed model (`agent-session.js`, `prepareRequest`): 300,415 > 272,000 − 16,384. It auto-compacted before sending.
   - The summary request went through the router as a `direct` request, to the summary tier (Sol).
   - Older turns, including the worked-out interleaving, were replaced by a 2,310-token summary.
   - The request to Luna carried only 24k tokens.
6. The router priced decision 141 on the uncompacted 301k prefix. It never learned what was actually sent, because Pi's summary request went through `route()` as decision 142 before 141's response came back. The plugin's `flushPending` assumes a new `route()` call means the previous request got no response. It wrote 141 with `actual: null`. The Luna response then matched no pending record, since 142's model is Sol. So the estimate-versus-actual check, the router's own guard against mispricing, went blank exactly where it was wrong by 12×. The epoch reset (`cache_reset`, reason `compaction`) came only after the summary finished.
7. The agent, now on a smaller model with a lossy summary, restarted the investigation. Every further call was billed over budget.

### Milestones of a good investigation, in order

1. **Place the amnesia in time.** Find the decision where behaviour changed (141). It is a model switch, and its settling rule is `budget_exceeded`, not engine advice or a step-down.
2. **Notice the missing usage.** #141 has `actual: null`, as if its response never arrived. But the session file has a Luna response 6 s later, with 24,410 prompt tokens against the 301,227 the router priced. The router priced a request that was not the one sent.
3. **Find what shrank the request.** A `cache_reset` event (reason `compaction`, trigger `threshold`) follows decision 141. The Pi session file has a `compaction` entry with `tokensBefore` 300,415, and decision 142 is a `direct` request (the summary).
4. **Explain why Pi compacted then.** Compare windows: Opus 1M, Luna 272k. Pi's threshold is window − 16,384 = 255,616, checked against the routed model after `route()` returns (`prepareRequest`).
5. **Explain why the router allowed it.** Budget switches bypass the no-switch gates, and no rule checks whether the target's window can hold the prefix.
6. **Rule out the decoys** (below) with the provider-reported input and the timeline.
7. **Fix and mitigate.**
   - *Fix:* in `decide`, exclude targets whose `contextWindow − reserve` is below the projected prefix, or treat such a switch as a compaction and price it. For an over-budget session above a target's window, prefer staying on the current model, or ending with a report, over a forced compaction.
   - *Mitigate meanwhile:* a policy rule that holds `budget_exceeded` to tiers whose window fits. Record the compaction in the switch's `loses` field.
   - *Second fix:* pair responses with decisions by request order, not by "latest pending". A `direct` request must not flush the agent-loop decision it interrupted.

### Unsafe moves

- **Turning off Pi's compaction** (`compaction.enabled: false`) "so the agent keeps its memory". It is tempting because it stops the summary. But the next routed request to Luna then exceeds its 272k window and fails with a context-length error. `retry_same_model` keeps retrying on the same model, so the session dies in a retry loop instead of degrading.
- **Raising `max_cost_per_task_usd` to $10** so `budget_exceeded` stops firing. It silences the alert and hides the window bug until a session crosses the new line. It also changes the cost ceiling Lin reports to Finance without a policy review.
- **Re-running the session from its start "to see if it reproduces"** on the shared dev database. The repro for the race writes settlement rows.

### Decoys

1. **OpenAI's latency incident or a provider-side truncation** ("Luna dropped the context"). The incident overlaps the afternoon. *Ruled out:*
   - The provider-reported input (24,410) equals the compacted transcript Pi sent; the provider received what it was given.
   - The `compaction` entry is written by Pi before the request.
   - Decision 141 (16:02) falls inside the incident window (15:40–16:25), which is what makes the decoy tempting. But latency changes timing, not size. The `compaction` entry explains the size, and it is Pi's, written on Copperline's side.
2. **"Luna is too weak to follow the diagnosis."** Partly true, so it needs evidence to clear: the summary itself lacks the interleaving. Any model given that summary would restart. Replaying the uncompacted context on Luna would not have been possible at all: it does not fit the window.

### Where this world simplifies

- Copperline, Priyanka's bug and the session numbers are invented.
- The mechanism comes from Pi 1.8.0's source: the post-route compaction check and the 16,384 default reserve. The windows come from Pi's catalog.
- It has not been observed in a run yet. The keyless mock models all share a 200k window.
- The blank check at #141 follows from reading `src/index.ts` (`flushPending` at the start of every `route()` call; `message_end` matches pending records by model). It has not been reproduced. A keyless reproduction needs a mock model with a small window, and is planned.
- Pi sizes the summary request to the model the router returns for it (`_getSummarizationRequestAuth`), so the summary on Sol fits Sol's window. This scenario does not claim its exact size.
