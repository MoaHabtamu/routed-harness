# Admission

Each scenario's result from Sim Hours **Import & check** is pasted here exactly as the check reports it.

**What was submitted:**
- The world is `world/world.yaml` (`software/copperline-agents` 1.1.0), a world v2 in the `software` domain. The assignment grants `software`, and the engine saves a world made only of built-in units as `data-platforms`. Its 12 original parts are built-in units (`builtin/<kind>@1`) with their v1 ids. Version 1.1.0 adds three more units for the project's observability check: `router-traces` (the router's trace files), `router-decisions` (the `agent.router_decisions` table loaded from them) and `routing-mix` (a Grafana dashboard on that table). All three are passive: no scenario reads them; `usage-meter` is the software library's `software/usage-meter@1.0.0`, a passive daily budget alert that no scenario reads. The engine adds the trainee's handle to the id.
- Each scenario has its own folder: `world/scenarios/<id>/`, with `scenario.yaml` (public), `sealed.yaml` and `rubric.yaml`.
- The upload is one zip, `copperline-agents-bundle.zip`: `world.yaml` and `scenarios/<id>/{scenario,sealed,rubric}.yaml`.
- The authoring skill's `check.py` and `scripts/pack-simhours.sh` read only v1 worlds. The scenarios passed that local check (0 errors, 0 warnings) before the conversion; the 1.1.0 world was checked with Sim Hours' `world_validate` (ok, storable, no issues; world hash `sha256:873edd82…`). The engine's six checks are the result that counts.

| Scenario | Cause | Folder | Admission result | Checked on |
|---|---|---|---|---|
| S2: the agent forgot its own diagnosis while writing the regression test | Pi (compaction), triggered by the plugin's switch | `world/scenarios/s2-forgotten-diagnosis/` | _not yet checked_ | — |
| S3: agent runs died with 429 errors | plugin (`retry_same_model`), triggered by a provider throttle | `world/scenarios/s3-runs-died-429/` | _not yet checked_ | — |
| S4: payments code changed with no strong-tier edit on record | plugin | `world/scenarios/s4-payments-edit-without-record/` | _not yet checked_ | — |
| S1: read-only investigations started costing eight times as much | plugin | `world/S1-investigation-costs.md` only | **not submitted** (see below) | — |

**Design sources.** The Markdown files in `world/` hold the prose design and the observed evidence behind each package: `WORLD.md`, `S1`–`S4`, and `evidence/`. Each package was written from its Markdown scenario and the observed evidence. Where they differ, the YAML package is the submitted version.

## How the simulator stands in for the real mechanism

The engine can plant only faults that have a driver: 26 of its 76 mechanisms. None of those 26 is a model-routing mechanism. So each scenario plants a driver-backed fault that gives the same observable symptom; we call it the carrier. The answer key names the routing mechanism we actually observed.
- `check.py` allows any catalog mechanism that is valid for the component's kind as a root cause.
- The carrier itself is accepted as a close answer, for part credit.

The full mapping, with sources, is in `SOURCES.md` under *Sim Hours carriers*.

**S2: forgotten diagnosis.**
- *Observed mechanism:* the router switched a 497k-token session back to Sol. The prefix was over Sol's compaction line, so Pi compacted before sending. The summary kept only the file list, and the diagnosis was lost.
- *Root cause in the answer key:* `pi-runtime / truncation-order`. In the catalog, `truncation-order` applies only to a service. The answer key names where the loss happens, Pi's compaction; the fix action names where it is prevented, a window check in `decide`. Decision 26 was an ordinary `engine_advice` upgrade, not a forced switch.
- *Carrier:* `cleanup-deletes-pending` on the router's `switch-compaction` job, from about 01:44 into the run. It deletes pending rows older than 60 minutes from `llm-requests`, so the session loses work it had queued.
- *The fix check* (`store_rows_kept`) is met by the action "Ship Tomás's decide.ts patch for long sessions".
- *Where it departs from reality:*
  - Real compaction replaces context with a summary. The simulator only has rows, so it shows the loss as deleted rows.
  - "Pending rows older than an hour" stand in for the session's old turns.
  - What was observed: the switch, the compaction (`tokensBefore` 497,396) and the summary request routed to Ember. The summary's content is the mock provider's. In `ev-compaction-entry` its headings (`## Goal / ## Progress / ## Next steps`, see `evidence/s2-pi-events.jsonl`) were replaced with the headings Pi's split-turn prompt asks for (`compaction.js` lines 669–682, merged at line 706). Real Pi passes assistant text to the summariser whole (only tool results are cut to 2,000 characters) and asks for key decisions. So in a real run, the diagnosis is lost only if the cheap summariser leaves it out. That omission is assumed, not observed.

**S3: runs died with 429 errors.**
- *Observed mechanism:* on 8 December a real run on a free OpenRouter model (Gemma) hit a 429 from the shared upstream pool and exhausted same-model retries; the scripted Ember run (`scripts/integration.sh s3`) reproduced that sequence. In the scenario, OpenRouter's shared upstream pool for the free Ember endpoint was throttled. Every retry went back to Ember: the plugin's `retry_same_model` rule, plus Pi's three automatic retries per session, with nothing shared between sessions. Runs ended. This was a retry storm.
- *Root cause in the answer key:* `router / retry-storm`.
- *The provider side* is the `api.rate_limit` beat on `openrouter`.
- *Carrier:* `rate-limit-per-process` on the router, injected at t=0, right after the `worker.throttle` beat `b-a-throttle`. Each session paces itself, so together they exceed the throttled allowance.
- *The fix action* applies `worker.set_limiter` shared, which meets `callers_within_rate_limit`.
- *Where it departs from reality:*
  - The real fix moves retries to Sol on an upstream 429. The simulator models it as one shared limiter.
  - The 4 replicas stand for the pilot's concurrent sessions.
  - After the fix, the shared limiter lets about 15 requests a minute through, while about 44 arrive, so the `llm-requests` backlog keeps growing. In reality those retries go to Sol instead of waiting; the growing backlog is the simulator's stand-in for that, not a sign that the fix failed.
  - The receipt's and `/route`'s cache figures come from the mock's cache model. Real Ember reports far less cached (often 116 tokens), so a real receipt would show a lower hit rate and a slightly higher Ember cost. The diagnosis does not change.
  - "Raise Pi's retry count" is modelled as more router replicas, each with its own allowance: more uncoordinated retriers against the same throttled pool.

**S4: payments edit without a record.**
- *Observed mechanism:* `delegate_subtask` chose the child's tier with a fresh `decide()` on the spec alone. The child ran `pi -ne` with no router, so the parent's sensitive-path floor never applied, and a payments edit ran on Ember.
- *Root cause in the answer key:* `router / send-gate-misscoped`.
- *Carrier:* `drafter-skips-gate` on `subtask-runner`, so children reach `openrouter` without passing `sensitive-floor`.
- *Containment and fix* are `gate_holds` on the floor. "Pause sub-tasks" meets them.
- *Where it departs from reality:* the real floor is a rule in `decide()`, not a separate gate. The simulator draws it as a gate so that the bypass shows up as traffic that skips it.

## S1 not submitted

S1 is written and sourced in Markdown (`world/S1-investigation-costs.md`), and its prediction stands in `PREDICTIONS.md`. It was not packaged, for two reasons:
- Its mechanism is counting answer-exits (an empty grep, `pytest` exit 5) as failed commands. The driver-backed carriers that fit it (`renamed-field-read-as-default` with `worker.set_reader`) would need a new reader model in the world.
- Three admitted scenarios are enough for the interim, and they already cover both required causes: plugin (S3, S4) and Pi (S2). S3 is also the provider case: OpenRouter's upstream throttle starts it.
