#!/usr/bin/env python3
"""Copy decision records out of Best's Harbor trials into traces/, attaching each task's outcome.

    python3 scripts/collect_traces.py [--runs runs/Best] [--out traces]

For every trial with agent/router-traces/*.jsonl, writes traces/<task>__<trial-suffix>.jsonl
with each decision record's `outcome` set from the trial's verifier result:
    {"passed": true|false, "source": "<trial dir>/result.json"}
The original files under runs/ are left untouched, so the copy can be checked against them.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs", default="runs/Best")
    ap.add_argument("--out", default="traces")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    n_files = n_dec = 0
    for result in sorted(Path(a.runs).glob("*/*/result.json")):
        trial = result.parent
        traces = sorted((trial / "agent" / "router-traces").glob("*.jsonl"))
        if not traces:
            continue
        r = json.loads(result.read_text())
        reward = ((r.get("verifier_result") or {}).get("rewards") or {}).get("reward")
        outcome = {"passed": reward in (1, 1.0), "source": str(result)}
        lines = []
        for tf in traces:
            for line in tf.read_text().splitlines():
                if not line.strip():
                    continue
                rec = json.loads(line)
                if rec.get("kind") == "decision":
                    rec["outcome"] = outcome
                    n_dec += 1
                lines.append(json.dumps(rec))
        dest = out / f"{trial.name}.jsonl"
        dest.write_text("\n".join(lines) + "\n")
        n_files += 1
    print(f"{n_files} trial trace files, {n_dec} decision records -> {out}/")


if __name__ == "__main__":
    main()
