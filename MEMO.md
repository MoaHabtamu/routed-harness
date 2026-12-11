# Memo: should Copperline turn on model routing in Pi?

**To:** VP of Engineering · **From:** Internal Tooling · **Date:** 12 December 2026

## Recommendation

**Do not turn routing on for the 220 engineers yet. On our tests it did not pay.** The cheap model alone (Muse Ember 1.1) matched the router's results for about a thirteenth of the cost. Next: run Ember pinned, with Sol one command away, on a two-week pilot on our own repositories. Keep Sol as the default until that pilot shows Ember holds up on Copperline code. Leave the router off; reconsider it only after the fixes below.

## What routing saved and cost (5 shared SWE-rebench tasks, list prices)

| | Passed | Cost per passed task | Total |
|---|---:|---:|---:|
| A: Sol pinned (today's default) | 2 / 5 | $0.57 | $1.14 |
| B: Ember pinned | 3 / 5 | $0.02 | $0.06 |
| Best: router | 3 / 5 | $0.27 | $0.81 |

- **Against Sol, the router cut cost per passed task by 52% and passed one more task.** Net, the saving came from the two tasks it kept on Ember. On the three tasks where it escalated to Sol it cost 27% more than Sol alone in total, up to 1.6× on one failed task. It was also slower: 5.4 against 4.4 minutes of agent time per task on average (8.0 against 7.1 for the whole trial).
- **Against Ember, routing showed no benefit.** Ember alone passed the same three tasks; 95% of the router's spend went to Sol calls, and with one run per task we cannot show they were needed. (Ember alone is also exposed to Meta's outages: its first five attempts were all refused.)
- **Caveats.** Five tasks: one task is 20 points of pass rate. Counting the router's first attempt (refused in a Meta outage) it passed 2 / 5. The tasks are public code from April–May 2026, before Ember's release, so the models may have seen them. Under our plan terms we expect no per-token charges (the run files record list prices, not charges): Sol is on our flat plan, Ember free until 15 December.

## What an engineer will see

`/route` explains each call in a sentence: model, rule, what staying would have cost, what a switch loses. Each task ends with a receipt of model mix and spend (cumulative if one Pi session runs several tasks). **Its "saved vs Sol" line is an estimate, not a saving:** its estimate of what pinned Sol would have cost was 77% too high, and it claimed savings on two tasks where the router cost more. Once a session touches `payments/`, `auth/` or `*secret*` files its later calls run on Sol, but detection misses files seen only in command output, and sub-tasks and compaction summaries do not inherit the floor. The agent could also read API keys from its environment and the Codex login file; fix that before any rollout.

## How to turn it off

Type `/route off` in Pi, or start Pi with `PI_ROUTER=off`. Pi goes straight back to Sol, and `/route on` restores routing. Both need Sol to be selectable: without its credentials routing continues while `/route status` says off (`KNOWN_GAPS.md` 41). For the whole organisation, set Pi's default model back to Sol.

## Before routing is reconsidered

Fail over when a provider refuses requests (Meta's 402 and 404 ended runs). Make sub-tasks inherit floors and detect sensitive files the agent reads. Stop counting harmless exit codes as trouble. Check the context window before switching. Details: `KNOWN_GAPS.md`, `FAILURES.md`.
