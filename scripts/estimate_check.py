#!/usr/bin/env python3
"""Recompute the switch-economics figures CLAIMS.md cites, from traces/ only.

    python3 scripts/estimate_check.py [traces]

Uses the trials RESULTS.md scores (the latest trial per task, as scripts/results.py chooses) and prints:
  - warm-cache accuracy: |estimated cached tokens - reported cacheRead| / reported, over calls the
    router expected to be warm (est cached > 0, actual cached > 0)
  - every switch: stay estimate, switch estimate, reported cost, estimated and reported prefix
  - total estimated vs reported cost, and the share of the overestimate from cold switches
  - each receipt's pinned-model estimate next to the task's real configuration A cost (from runs/A)
Stdlib only.
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from results import collect  # noqa: E402


def main() -> None:
    tdir = Path(sys.argv[1] if len(sys.argv) > 1 else "traces")
    best = collect(Path("runs"), "Best")
    a_runs = collect(Path("runs"), "A")
    chosen = {v[-1].trial_dir.name: k for k, v in best.items()}
    rel, est_total, act_total, cold_over = [], 0.0, 0.0, 0.0
    print("switches:")
    for tf in sorted(tdir.glob("*.jsonl")):
        trial = tf.stem
        if trial not in chosen:
            continue
        task = chosen[trial]
        for line in tf.read_text().splitlines():
            r = json.loads(line)
            if r.get("kind") == "receipt":
                d = r["data"]
                a = a_runs.get(task, [None])[-1]
                a_cost = a.cost() if a else None
                print(f"  receipt {task}: Best ${d['costUsd']:.4f}  pinned estimate ${d['pinnedEstimate']['costUsd']:.4f}  real A ${a_cost:.4f}  estimate/real {d['pinnedEstimate']['costUsd'] / a_cost:.2f}x  claimed saving ${d['savingsVsPinnedUsd']:.4f}  real saving ${a_cost - d['costUsd']:+.4f}")
                continue
            if r.get("kind") != "decision" or not r.get("check"):
                continue
            c = r["check"]
            est_total += c["est_usd"] or 0
            act_total += c["actual_usd"] or 0
            if (c.get("est_cached_tokens") or 0) > 0 and (c.get("actual_cached_tokens") or 0) > 0:
                rel.append(abs(c["est_cached_tokens"] - c["actual_cached_tokens"]) / c["actual_cached_tokens"])
            if r.get("switched"):
                e = r["estimate"]
                stay, sw = e["stay"]["usd"], e["switch"]["usd"]
                cold = not e["switch"]["cacheWarm"]
                if cold:
                    cold_over += c["est_usd"] - c["actual_usd"]
                print(f"  {task} #{r['decision']} {r['from_model']} -> {r['model']} ({r['rule']}, {'cold' if cold else 'warm'}): stay ${stay:.6f}  switch est ${sw:.6f} ({sw / stay:.0f}x stay)  actual ${c['actual_usd']:.6f} ({c['actual_usd'] / stay:.0f}x stay)  prefix est {c['est_prefix_tokens']:,} actual {c['actual_prefix_tokens']:,} ({(c['actual_prefix_tokens'] / c['est_prefix_tokens'] - 1) * 100:+.1f}%)  cached est {c['est_cached_tokens']:,} actual {c['actual_cached_tokens']:,}")
    rel.sort()
    print(f"\nwarm-cache calls n={len(rel)}  median rel. error {statistics.median(rel) * 100:.2f}%  p90 {rel[int(0.9 * (len(rel) - 1))] * 100:.2f}%")
    over = est_total - act_total
    print(f"total estimated ${est_total:.4f}  reported ${act_total:.4f}  over by ${over:.4f} ({over / act_total * 100:.1f}%)  cold switches account for ${cold_over:.4f} ({cold_over / over * 100:.1f}%)")


if __name__ == "__main__":
    main()
