# Memo: Model Routing Evaluation for Pi at Copperline

**To:** VP of Engineering, Copperline · **From:** Internal Tooling Team · **Date:** 11 December 2026

## Recommendation

**Run a scoped pilot of `routed-harness` on non-critical repos while closing four known failure modes, and benchmark Muse Ember 1.1 on Copperline's private repos before changing our org-wide default.** Do not adopt dynamic routing solely to beat a cheap single model on routine tasks.

The held-out data shows two clear results:
- **Versus today's baseline (`A`, GPT-6.2 Sol at default effort):** `routed-harness` (**Best**, policy `2.2.0`, `rules`) cut list-price cost per passed task by **52.5%** (`$0.2702` vs. `$0.5692`) while passing **more** tasks (**3/5** vs. **2/5**, failing zero tasks Sol passed), with a higher cache hit rate (`94.3%` vs. `91.5%`) and lower median latency (`3.7 s` vs. `5.3 s`).
- **Versus pinning Ember alone (`B`, Muse Ember 1.1):** Ember matched **Best** at **3/5** on the same tasks for **`$0.0203` per passed task** (13× cheaper than Best, 28× cheaper than Sol). On this small set, routing's value was not accuracy over Ember—it was enforcing safety floors (`payments/`, `auth/`, `*secret*`), explainability, and automatic escalation when work stalls.

## Held-out results (5 SWE-rebench tasks, Harbor 0.28.0, Pi 1.8.0)

| Config | Passed | Cost / passed task (cached / uncached / output) | Total cost | Cache hit | Median call | Median wall | Switches |
|---|---:|---|---:|---:|---:|---:|---:|
| **A** (Sol) | 2 / 5 | **$0.5692** ($0.1487 / $0.2749 / $0.1456) | $1.1385 | 91.5% | 5.3 s | 3.9 min | 0 |
| **B** (Ember) | 3 / 5 | **$0.0203** ($0.0050 / $0.0065 / $0.0088) | $0.0609 | 96.4% | 3.3 s | 2.2 min | 0 |
| **Best** (router) | **3 / 5** | **$0.2702** ($0.1003 / $0.1024 / $0.0674) | $0.8105 | 94.3% | 3.7 s | 3.4 min | 6 |

*All dollars are list-price equivalents (`RESULTS.md`, `POLICY.md`).* Caveats: (1) `n = 5` is too small for statistical confidence, and all five issues are from April–May 2026 (before Ember 1.1's Dec 8 release), so Ember must be verified on private Copperline code. (2) On one failed task (`ytmusicapi-909`), a late cold switch at 44k tokens made Best cost **1.59× Sol** (`$0.4610` vs. `$0.2908`). (3) Meta's API had both an unbilled `402` cutoff in tuning and a 7-minute `404` outage in held-out runs—production requires paid billing and automatic failover.

## What engineers will see—and how to turn it off

- **Readable policy ([`POLICY.md`](POLICY.md)):** Versioned YAML (`policy/policy.yaml` v2.2.0). Engines only advise; hard floors (`**/payments/**`, `**/auth/**`, `**/*secret*` → Sol) run after the engine and cannot be lowered by prompt text.
- **Visibility (`/route` and receipts):** `/route` explains recent calls in plain words (model, rule, stay-vs-switch cache estimate, what was lost, billed tokens). Each completed task prints a receipt with model mix, spend, cache hit rate, and an explicitly labelled *estimate* of pinned-Sol cost.
- **One-command kill switch:** Type **`/route off`** in Pi (or launch with **`PI_ROUTER=off`**) to pin Pi back to Sol immediately (`pi.setModel`), bypassing the router entirely. **`/route on`** re-enables it.

## Required before org-wide rollout (220 engineers)

Close four documented plugin gaps (`KNOWN_GAPS.md`, `FAILURES.md`): (1) inherit parent sensitive-path floors in sub-task children (S4), (2) check the target context window before upward switches to prevent forced compaction (S2), (3) fail over to the healthy tier on 429/5xx/402/404 provider errors (S3 + Meta outage), and (4) exclude harmless exit codes (`grep` exit 1, `pytest` exit 5) from failure counters (S1).
