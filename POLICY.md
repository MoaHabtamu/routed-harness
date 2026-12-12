# Copperline model-routing policy, version 2.2.0

This page explains, in plain words, the rules in [`policy/policy.yaml`](policy/policy.yaml). That file is what the router obeys. This page and that file must say the same thing; if they ever disagree, the file wins and this page is wrong.

**Who decides what.** A *decision engine* looks at the work and suggests a model. It is only advice. The *policy* (these rules) makes the final choice, and it is applied after the engine has spoken, so no engine and no text in a ticket or task can take the agent's own calls below the safety floors below. Two kinds of call are outside the floors: sub-task children (`KNOWN_GAPS.md` 9) and Pi's compaction summaries (rule 2, `KNOWN_GAPS.md` 44).

Each rule has a short name in `code font`. That name appears in every decision record (`traces/`), in `/route`, and in the code ([`src/policy/decide.ts`](src/policy/decide.ts)), so you can follow one decision from this page to the log to the code.

## The models

| Tier | Model | How it is reached | Reasoning effort | List price (USD per million tokens: input / cached read / cache write / output) | Context window |
|---|---|---|---|---|---|
| strong | GPT-6.2 Sol (`openai-codex/gpt-6.2-sol`) | Pi's Codex (ChatGPT plan) login | medium (Pi's default) | 2.00 / 0.10 / 2.50 / 10.00 (4.00 / 0.20 / 5.00 / 15.00 above 272,000 input tokens) | 500,000 |
| cheap | Muse Ember 1.1 (`meta/muse-ember-1.1`) | Meta Model API (`dev.meta.ai`, `META_API_KEY`) | medium | 0.07 / 0.002 / — / 0.35 | 1,048,576 |

There is no mid tier in this version. An engine that suggests "mid" gets **cheap** (`missing_tier_advice: down`): routine edits and test runs stay on Ember. Floors and step-ups still round up, so a one-tier step-up from cheap goes to strong. (Up to 2.1.0 a "mid" suggestion rounded up to strong; in the live runs of 8–9 December that sent every untroubled edit to Sol, and Best cost more than Sol alone.)

**Prices.** Sol's prices are from Pi 1.8.0's catalog. Ember 1.1 is added via `policy/models.json` on Pi's built-in `meta` provider (`https://api.meta.ai/v1`, `openai-responses`) at Meta's standard list prices ($0.07 input, $0.35 output, $0.002 cached input; no long-context surcharge tiers; promotional free through 15 December 2026). The strong model costs ~28.6 times the cheap one per input token. Neither model is billed per token this week (a flat plan and a promotional period), so **every dollar figure the router shows is a list-price figure**: what the same tokens would cost at those prices. When a provider reports its own price ($0 during a free promo), the router keeps that figure in the record as well. Prices should be checked again before each evaluation.

**How long a cache stays warm.** The router assumes 1,800 s for Sol (OpenAI documents at least 30 minutes for GPT-5.6 and later; Pi's catalog has none) and 300 s for Ember, whose cache lifetime is not published (`cache_ttl_seconds`).

**Pinned model:** strong. When routing is switched off, Pi uses only this model. This is also "configuration A" in the evaluation.

**Start tier:** cheap. Used on the first call when the engine is unsure. Unsure work starts on the cheap model, and the step-up rules move it to strong when the run shows trouble.

## The rules, in the order they are applied

1. **Routing off** (`routing_off`). If an engineer types `/route off`, or Pi is started with `PI_ROUTER=off`, Pi is switched to the pinned model itself (if that model can be selected; otherwise routing continues, `KNOWN_GAPS.md` 41), so the router is not consulted at all and nothing else on this page applies (not even the safety floors, which matter only when a cheaper model could be chosen). `/route on` turns routing back on. The sub-task tool stays available while routing is off (`KNOWN_GAPS.md` 40).

2. **Work outside the conversation** (`direct_request`). When Pi needs a model for its own housekeeping, such as summarising a long conversation to make room ("compaction"), it uses the **cheap** model, which also has the larger context window.

3. **Retries** (`retry_same_model`). When a call fails and Pi retries it automatically, the retry goes to the same model that failed. Switching here would throw away that model's cache for no reason.

4. **Start from the engine's advice** (`engine_advice`), with two limits:
   - **An unsure engine cannot save money** (`low_confidence_hold`). The engine must be at least **60% confident** to move work to a cheaper model. Below that, the current model stays. (A non-numeric confidence from the `llm` engine is not caught by this check or by the first-call start-tier check below: `KNOWN_GAPS.md` 47.)
   - **An unsure engine on the first call** (`start_tier`). If the engine is under 60% confident on the first call, the first call uses the start tier, whether the engine suggested something cheaper or something stronger.
   - **The engine chooses a tier, not an effort.** Engines also suggest a reasoning effort (the rules engine says `high` whenever it suggests strong). The suggestion is written to the record and then discarded: each tier runs at the effort in the table above, and effort changes only through the effort-first step-up (rule 5) and slow calls (rule 10). This keeps effort from changing call to call. On the held-out tasks, Sol therefore ran at `medium` on all 72 of its calls, including the 69 where the engine had suggested `high`.
   - **The engine reacts before the step-up rules do.** The rules engine counts a trouble signal at 3 edits to one file, one failing test run, or 6 calls without progress after the first edit (16 before it), earlier than rule 5's thresholds of 4, 2, 8 and 20. While editing, or verifying after a failed test, one such signal is enough for it to suggest strong. So most moves to Sol happen here, by engine advice, before a step-up rule would fire (all four held-out moves to Sol did: three cold, one warm return). An edit to a scratch file such as `/tmp/repro.py` counts as an edit, and a test run through a path-qualified interpreter is not recognised as a test (`KNOWN_GAPS.md` 37).

5. **Step up when the work is going badly.** These signals come from what actually happened in the session, not from the task text:
   - **Failing tests** (`step_up_failing_tests`): **2** failing test runs since the last passing run → go straight to **strong**.
   - **Failed commands** (`step_up_failed_commands`): **2** failed shell commands in a row → **one tier up** (with two tiers, from cheap to strong).
   - **Going in circles** (`step_up_same_file_edits`): the same file edited **4** times → **one tier up**.
   - **No progress** (`step_up_no_progress`): **8** calls in a row without a successful edit or a passing test → **one tier up**. Before the session's first edit every call is reading the code, so there the limit is **20** calls (`calls_without_progress_before_edit`).
   - **Effort before model** (`step_up_effort`): when a step-up is just one tier, the current model can change its reasoning effort without losing its cache, its effort is below `xhigh`, and its cache is warm, the router first raises the effort one step on the same model. In this pool only Sol declares that it can change effort mid-conversation, and Sol is already the top tier, so this rule does not fire with these two models. If the same trouble is still there on the next call, the step-up's target becomes the next tier up (a new kind of trouble, or failing tests, can raise it further, up to strong); the actual model switch is still subject to the later rules (floors, budget, the no-switch gates and the switch cap). Once on the stepped-up tier, continuing trouble keeps that tier, and a new kind of trouble raises again.

6. **Step down again** (`step_down_quiet`). While a step-up is active on quiet calls, `active_step_up` holds the stepped-up tier whenever the engine suggests a lower one. A step-up ends after **4** calls in a row with none of the signals above, and, if any test has run since the step-up, only once the latest test passed. After that the engine's advice applies again (still subject to rules 7 to 9). Edit counts never reset, so once one file has been edited 4 times the same-file step-up fires on every later call and that step-up does not end (`KNOWN_GAPS.md` 31). After a compaction, the test count is recomputed from the shorter transcript, so a step-up can be held until a test passes even after 4 quiet calls (`KNOWN_GAPS.md` 39).

7. **Safety floors for sensitive code** (`sensitive_floor`). Once the router has detected that the session touched one of these paths, its later calls in the agent's conversation never run below the stated tier:

   | Path pattern | Minimum tier |
   |---|---|
   | `**/payments/**` | strong |
   | `**/auth/**` | strong |
   | `**/*secret*` | strong |

   A path counts as touched when the session reads, edits or writes a file there, or runs a command that names it. The router learns that from the tool call, so the call that first touches the path may already have run on a lower tier; the floor holds from the next call. Detection is by pattern: file paths in tool calls, paths found in shell commands, and task-text words that contain a `/`, so a bare file name in the task (say `secrets.env`) does not set the floor until a tool touches it. A path named in the task text raises the floor from the first call, because the task text may only ever raise a tier, never lower it. Once set, a floor holds for the rest of the task, and a move up to meet it is allowed even when the switch cap is reached. Floors apply to calls in the agent's conversation (rules 4 to 9). Compaction summaries and retries are decided earlier (rules 2 and 3), so in a floored session a summary still runs on the cheap model. A sub-task's child does not inherit the parent's floor: its tier is chosen from its own spec (KNOWN_GAPS 9, interim scenario S4).

8. **Budget** (`budget_exceeded`). **$3.00** per task (in practice per Pi session, `KNOWN_GAPS.md` 38) is the threshold for this downgrade rule, not a hard spending cap: calls continue after it. Once a task has spent $3.00, any agent-loop call whose proposed tier is above the cheapest tier the safety floors allow is moved down to that tier. Compaction summaries and retries are decided earlier and are not affected. Floors still win over the budget, and the switch cap can keep a session where it is. The downgrade is forced past hysteresis and payback only when this rule changes the tier; if the engine already advised the cheapest tier, those gates can still hold the session on the strong model. Spend is counted from the router's in-memory record of the current Pi process (`KNOWN_GAPS.md` 38).

9. **When not to switch at all.** Even when the rules above point to a different model, the router stays where it is if:
   - **Too soon** (`no_switch_hysteresis`): fewer than **3** calls since the last switch. This stops flip-flopping. A floor, a step-up or the budget can still force a switch. A step-up forces only the move to its own tier: if the engine asks for a higher one, the call goes only as far as the step-up's tier.
   - **Too many switches** (`no_switch_cap`): the task has already switched model **6** times (counted per Pi session, `KNOWN_GAPS.md` 45). Only a safety floor can force another switch.
   - **The switch would not pay** (`no_switch_payback`): moving to a cheaper model while the current model's cache is warm usually means the next call has to rebuild the conversation on the new model, unless that model still holds a warm cache of it from earlier in the session. The router estimates the extra cost from both models' cache states and how many calls it takes to earn it back. If it takes more than **5** calls, the router stays. Moving to a *stronger* model is never blocked by this rule (it is done for quality, not to save money), and a downgrade forced by `budget_exceeded` also bypasses it. With policy 2.2.0's two models the rule never fires: Ember's uncached input ($0.07 per million tokens) is cheaper than Sol's warm cache read ($0.10), so every move down pays at once (`KNOWN_GAPS.md` 48).

10. **Slow calls** (`latency_lower_effort`). Once at least 3 calls have completed, if the median of the last 5 calls took longer than **60 seconds**, the next call uses one step less reasoning effort (never below `minimal`). This does not apply during a step-up, and it lowers effort without checking whether the model declares mid-conversation cache preservation.

## Sub-tasks

The main agent can hand a self-contained piece of work to a fresh agent that sees only a written spec (`delegate_subtask`). The same engine and the same rules pick its model, with no conversation history and so no warm cache to lose. Sub-tasks may use any tier up to **strong** (`subtask_max_tier`) and stop after **900 seconds**. The cap is applied after the safety floor, so it must never be set below the floor tier (with the cap at strong, it cannot undercut a floor).

## What every decision leaves behind

Each decision writes one line to the decision record: the engine's inputs and suggestion, every rule that fired and the one that settled it, the estimated cost of the next call if the router stays and if it switches, the tokens the provider actually reported with their list-price cost (and the provider's own figure, when it gave one), and, after the run, whether the task passed. `/route` shows the latest decisions in plain words. At the end of a task Pi prints a receipt: models used, cost, cache hit rate, and an *estimate* of what the same work would have cost on the pinned model.

## Changing this policy

Edit `policy/policy.yaml`, bump `version`, update this page, and check the change against past runs before merging:

```
node --experimental-strip-types scripts/replay.ts <candidate policy> traces/
```

Replay runs offline, without Pi's catalog, so the candidate policy file must give each model's `price:` (a copy of `policy.yaml` with Sol's catalog prices filled in; Ember's is already in the file).

The router refuses to start if the file has an unknown rule or is missing one, so the file and the code cannot drift apart silently.
