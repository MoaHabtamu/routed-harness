# Admission

Each scenario's result from Sim Hours **Import & check**. Each result is pasted here exactly as the check reports it.

| Scenario | File | Admission result | Checked on |
|---|---|---|---|
| S1: read-only investigations cost more | `world/S1-investigation-costs.md` | _not yet checked_ | — |
| S2: step-down forces compaction | `world/S2-downgrade-forces-compaction.md` | _not yet checked_ | — |
| S3: overload retries stay on the failed model | `world/S3-overload-retries.md` | _not yet checked_ | — |
| S4: sub-task bypasses the floor | `world/S4-subtask-floor-bypass.md` | _not yet checked_ | — |

The world file is `world/WORLD.md`. Each scenario's observed evidence (trace, receipt and, for S2 and S3, Pi's events) is in `world/evidence/`. The scenario files are generated from `scripts/world-templates/` and that evidence by `scripts/fill-world.py`.
