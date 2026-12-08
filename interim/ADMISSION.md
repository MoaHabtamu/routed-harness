# Admission

Each scenario's result from Sim Hours **Import & check**. Each result is pasted here exactly as the check reports it.

| Scenario | File | Admission result | Checked on |
|---|---|---|---|
| S1: read-only investigations started costing eight times as much | `world/S1-investigation-costs.md` | _not yet checked_ | — |
| S2: the agent forgot its own diagnosis while writing the regression test | `world/S2-forgotten-diagnosis.md` | _not yet checked_ | — |
| S3: agent runs died with 429 errors | `world/S3-runs-died-in-incident.md` | _not yet checked_ | — |
| S4: payments code changed with no strong-tier edit on record | `world/S4-payments-edit-without-record.md` | _not yet checked_ | — |

The world file is `world/WORLD.md`. Each scenario's observed evidence (trace, receipt and, for S2 and S3, Pi's events) is in `world/evidence/`. The scenario files are generated from `scripts/world-templates/` and that evidence by `scripts/fill-world.py`.
