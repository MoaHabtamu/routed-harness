# Predictions

For each scenario in [`interim/world/`](interim/world/), this is the probability that it happens in my own runs this week. It is scored against `FAILURES.md` with a Brier score (Brier 1950).

**What counts as "my runs":** every Harbor run of configuration Best with real providers this week, tuning tasks and held-out tasks alike, with the plugin as committed at the interim (policy 1.1.0). Configurations A and B have no router, so they cannot produce these failures. The keyless mock runs do not count: S1 already happened there, which is why it is in the world.

If I change the plugin after the interim in a way that affects a scenario, `FAILURES.md` will say which runs used which commit. The score stays against the probabilities below.

Each scenario has an event definition below that can be checked from the traces, so `FAILURES.md` can say yes or no without judgement calls.

| Scenario | Cause | Event, checked from traces | P |
|---|---|---|---|
| S1: harmless exits trigger a step-up | plugin | At least one `step_up_*` decision whose trigger counts include a non-zero exit that is not a failure, such that without those exits the trigger would not fire. Non-failure exits: grep/rg exit 1, `test`/`[` exit 1, `git diff --quiet/--exit-code` exit 1, `diff`/`cmp` exit 1, pytest exit 4 or 5 | **0.85** |
| S3: OpenAI overflow misses | provider | At least 3 decisions on an OpenAI model with a warm estimate (`cacheWarm: true`, no switch, no `cache_reset` since the previous call) whose `actual.cacheRead` is below half of the estimated cached tokens | **0.45** |
| S2: downgrade forces compaction | Pi | A switched decision to a model with a smaller window, followed by a `cache_reset` (reason `compaction`) before that decision's response | **0.08** |
| S4: sub-task bypasses the floor | plugin | A `level: "subtask"` decision below a floor the parent session held at that moment, or a child that edits a path matching `sensitive_paths` | **0.04** |

## Reasons

### S1 (0.85)

- The mechanism has already fired in Pi 1.8.0 with this plugin: two grep misses in the keyless `grepmiss` run switched cheap → mid.
- With real models the conditions are routine:
  - Pi's default tools are `read`, `bash`, `edit` and `write` (`docs/cli.md`), so every search is a bash `grep`, `rg` or `find`. A search that finds nothing exits 1.
  - `features.ts` counts any `isError` as a failed command, and only a successful bash call resets the run of failures. Two consecutive empty searches are common when an agent hunts for a symbol under a few spellings.
  - SWE-rebench tasks are Python repositories, where agents run filtered `pytest -k …` or a single test path. A filter that matches nothing exits 5 and counts as a failing test run.
- Best starts most work on Sol or Luna, so a step-up has somewhere to go.
- Why not higher: the production policy raises effort first (`raise_effort_first: true`). A single trigger on a warm Sol or Luna therefore only changes effort, which still counts as an event here. The event also needs the counter to reach 2 *because of* a harmless exit. In a short task it may never get there.

### S3 (0.45)

- Best's start tier is Sol, and Luna is the cheap tier, so most Best calls go to OpenAI. The router assumes every call within 1,800 s of the last is a full hit (`CacheTracker`).
- OpenAI documents caching as best-effort, with overflow above about 15 requests per minute per prefix and key.
- Pi's agent loop with fast local tools in a Harbor container can exceed that in bursts, especially on Luna.
- Across tens of tasks and hundreds of OpenAI calls, three warm-estimated calls that miss by half seem about as likely as not. The event counts misses from any provider-side cause, not only overflow.
- Why not higher: I have not yet seen a single real OpenAI response through this plugin. Sol at medium effort may be slow enough to stay under the rate. And the 1,800 s lifetime is OpenAI's documented minimum, so expiry should not cause misses.

### S2 (0.08)

The event needs three things together:
1. A Best session that has stepped up to Opus.
2. A prefix grown past 255,616 tokens while there. Pi sessions are lean, and most SWE-rebench fixes finish well under 150k.
3. A switch away while that large.

The third is the tightest. `step_down_quiet` is not forced, so the payback gate blocks it on a warm Opus cache. At a 260k prefix the rebuild on Sol costs about $0.65 against a saving of about $0.03 per call, so payback is roughly 20 calls, far over 5. Pi's cache warming keeps Opus warm during long tool runs, and the plugin records those refreshes. That leaves `budget_exceeded`, which is forced: the session must also cross $3.00 while above 256k. That happens only on the longest tasks.

### S4 (0.04)

Three rare things must line up:
1. The agent must call `delegate_subtask`. Untested with real models, and agents often ignore optional tools.
2. A SWE-rebench repository must have paths under `auth/`, `payments/` or `*secret*`. A few web and API libraries have `auth/` modules.
3. Either the parent must already hold the floor, or the child must wander into such a path that its spec did not name.

The mechanism is certain if those occur, since the code does not carry the floor (KNOWN_GAPS 9). The low number reflects how rarely the conditions meet in this benchmark, not doubt about the bug.

## What the spread says about the router

S1 is the likeliest failure, and it is the cheapest to fix: classify exit codes before counting them. It makes Best look more expensive than it is. S3 is about how much the router trusts the provider's cache. If it happens, the receipt's savings are overstated for OpenAI-heavy sessions, and the `check` records will show by how much. S2 and S4 are rare in this benchmark but serious at Copperline: one loses the diagnosis in long sessions, the other runs payments edits below their floor. Their fixes, a window check in `decide` and an inherited floor for sub-tasks, matter more for the VP's memo than for the pass rate.
