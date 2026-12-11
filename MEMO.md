# Memo: should Copperline turn on model routing in Pi?

**To:** VP of Engineering · **From:** Internal Tooling · **Date:** 12 December 2026

## Recommendation

**Do not turn routing on for the 220 engineers yet. On our tests it did not pay.** The cheap model alone (Muse Ember 1.1) matched the router's results for about a thirteenth of the cost. Next: run Ember pinned, with Sol one command away, on a two-week pilot on our own repositories. Keep Sol as the default until that pilot shows Ember holds up on Copperline code. Keep the router as an opt-in.

## What routing saved and cost (5 shared SWE-rebench tasks, list prices)

| | Passed | Cost per passed task | Total |
|---|---:|---:|---:|
| A: Sol pinned (today's default) | 2 / 5 | $0.57 | $1.14 |
| B: Ember pinned | 3 / 5 | $0.02 | $0.06 |
| Best: router | 3 / 5 | $0.27 | $0.81 |

- **Against Sol, the router cut cost per passed task by 52% and passed one more task.** The saving came entirely from the two tasks it kept on Ember. On the three tasks where it escalated to Sol it cost 27% more than Sol alone, up to 1.6× on one failed task. It was also slower: 5.4 against 4.4 minutes per task on average.
- **Against Ember, routing added nothing.** 95% of the router's spend went to Sol calls, and those calls changed no outcome compared with Ember alone.
- **Caveats.** Five tasks is a small sample: one task is 20 points of pass rate. Had we counted the router's first attempt, which Meta's API refused during an outage, it would have passed 2 / 5. The tasks are public issues older than both models, so the models may have seen them. No dollar here was billed: Sol runs on our flat plan and Ember is free until 15 December.

## What an engineer will see

`/route` explains each call in a sentence: which model, which rule, what staying would have cost, and what a switch loses. At the end of each task a receipt shows the model mix and spend. **Its "saved vs Sol" line overstates savings** (it ran 77% high on our tasks), so treat it as an upper bound. Sensitive paths (`payments/`, `auth/`, `*secret*`) are always sent to Sol. We also found the agent could read API keys from its environment; that must be fixed before any rollout.

## How to turn it off

Type `/route off` in Pi, or start Pi with `PI_ROUTER=off`. Pi goes straight back to Sol, and `/route on` restores routing. For the whole organisation, set Pi's default model back to Sol.

## Before routing is reconsidered

Fail over to the healthy model when a provider refuses requests (Meta's 402 and 404 ended runs in our tests). Make sub-tasks inherit sensitive-path floors. Stop counting harmless exit codes as trouble. Check the context window before switching. All four are documented in `KNOWN_GAPS.md` and `FAILURES.md`.
