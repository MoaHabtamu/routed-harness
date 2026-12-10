#!/usr/bin/env python3
"""Build RESULTS.md from committed run files only.

    python3 scripts/results.py [--heldout HELDOUT.md] [--runs runs] [--out RESULTS.md]

For each configuration directory runs/<A|B|Best>/<job>/<trial>/ it reads:
  result.json                       pass/fail (verifier reward == 1), wall-clock of agent execution
  agent/pi/sessions/*.jsonl         every assistant message: model, usage (tokens and the catalog cost
                                    split), durationMs; plus `usage` entries (sub-task calls)
and reports, per configuration, on the held-out ids only:
  tasks passed / held-out total; cost per passed task split into cached input, uncached input
  (uncached + cache writes) and output; cache hit rate; median latency per LLM call; wall-clock
  per task; number of model switches.

A held-out id with no trial for a configuration is reported as missing (counted as not passed).
If an id has several trials for a configuration, the latest finished one is used and the others
are listed. Stdlib only.
"""
from __future__ import annotations

import argparse
import json
import re
import statistics
from dataclasses import dataclass, field
from pathlib import Path

CONFIGS = ("A", "B", "Best")


def heldout_ids(path: Path) -> list[str]:
    ids: list[str] = []
    for line in path.read_text().splitlines():
        line = re.sub(r"^\s*(?:[-*]|\d+[.)])\s*", "", line).strip().strip("`").strip()
        m = re.match(r"^(?:[A-Za-z0-9_.-]+/)?([A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+)", line)
        if m and m.group(1) not in ids:
            ids.append(m.group(1))
    return ids


@dataclass
class Trial:
    task: str
    trial_dir: Path
    passed: bool
    finished_at: str
    wall_sec: float | None
    error: str | None
    calls: list[dict] = field(default_factory=list)  # assistant messages + sub-task usage
    switches: int = 0


def short_task(name: str) -> str:
    return name.split("/")[-1]


def load_trial(d: Path) -> Trial | None:
    rp = d / "result.json"
    if not rp.exists():
        return None
    r = json.loads(rp.read_text())
    reward = ((r.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    ae = r.get("agent_execution") or {}
    wall = None
    if ae.get("started_at") and ae.get("finished_at"):
        from datetime import datetime

        f = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))  # noqa: E731
        wall = (f(ae["finished_at"]) - f(ae["started_at"])).total_seconds()
    exc = r.get("exception_info")
    t = Trial(
        task=short_task(r.get("task_name") or d.name.split("__")[0]),
        trial_dir=d,
        passed=reward == 1 or reward == 1.0,
        finished_at=r.get("finished_at") or "",
        wall_sec=wall,
        error=(exc or {}).get("exception_type") if exc else None,
    )
    prev_model = None
    for sf in sorted((d / "agent" / "pi" / "sessions").glob("*.jsonl")):
        for line in sf.read_text().splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if e.get("type") == "message" and (e.get("message") or {}).get("role") == "assistant":
                m = e["message"]
                u = m.get("usage") or {}
                model = f'{m.get("provider")}/{m.get("model")}'
                if prev_model and model != prev_model:
                    t.switches += 1
                prev_model = model
                t.calls.append({"model": model, "usage": u, "durationMs": m.get("durationMs"), "level": "call"})
            elif e.get("type") == "usage":
                u = e.get("usage") or (e.get("record") or {}).get("usage") or {}
                t.calls.append({"model": f'{e.get("provider")}/{e.get("model")}', "usage": u, "durationMs": None, "level": e.get("kind") or "usage"})
    return t


def collect(runs: Path, config: str) -> dict[str, list[Trial]]:
    out: dict[str, list[Trial]] = {}
    base = runs / config
    if not base.exists():
        return out
    for result in sorted(base.glob("*/*/result.json")):
        t = load_trial(result.parent)
        if t:
            out.setdefault(t.task, []).append(t)
    for v in out.values():
        v.sort(key=lambda t: t.finished_at)
    return out


def money(x: float) -> str:
    return f"${x:,.4f}"


def summarize(ids: list[str], trials: dict[str, list[Trial]]) -> dict:
    chosen: dict[str, Trial | None] = {i: (trials.get(i) or [None])[-1] for i in ids}
    present = [t for t in chosen.values() if t]
    passed = [t for t in present if t.passed]
    cached = uncached = output = total = 0.0
    tok_in = tok_cr = tok_cw = 0
    durations: list[float] = []
    for t in present:
        for c in t.calls:
            u = c["usage"]
            cost = u.get("cost") or {}
            c_cr = cost.get("cacheRead", 0) or 0
            c_un = (cost.get("input", 0) or 0) + (cost.get("cacheWrite", 0) or 0)
            c_out = cost.get("output", 0) or 0
            cached += c_cr
            uncached += c_un
            output += c_out
            total += (cost.get("total") or (c_cr + c_un + c_out))
            tok_in += u.get("input", 0) or 0
            tok_cr += u.get("cacheRead", 0) or 0
            tok_cw += u.get("cacheWrite", 0) or 0
            if c["durationMs"] is not None and c["level"] == "call":
                durations.append(c["durationMs"] / 1000)
    n_pass = len(passed)
    per = lambda x: (x / n_pass) if n_pass else None  # noqa: E731
    walls = [t.wall_sec for t in present if t.wall_sec is not None]
    prompt = tok_in + tok_cr + tok_cw
    return {
        "chosen": chosen,
        "n": len(ids),
        "present": len(present),
        "passed": n_pass,
        "missing": [i for i, t in chosen.items() if t is None],
        "errors": [(i, t.error) for i, t in chosen.items() if t and t.error],
        "cost_total": total,
        "cost_split": (cached, uncached, output),
        "per_pass": (per(cached), per(uncached), per(output), per(total)),
        "cache_hit": (tok_cr / prompt) if prompt else None,
        "median_call_sec": statistics.median(durations) if durations else None,
        "calls": len(durations),
        "wall_median": statistics.median(walls) if walls else None,
        "wall_mean": statistics.mean(walls) if walls else None,
        "switches": sum(t.switches for t in present),
        "dupes": {i: len(v) for i, v in trials.items() if i in ids and len(v) > 1},
        "extra": sorted(set(trials) - set(ids)),
    }


def fmt(x, f=money, none="n/a"):
    return none if x is None else f(x)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--heldout", default="HELDOUT.md")
    ap.add_argument("--runs", default="runs")
    ap.add_argument("--out", default="RESULTS.md")
    a = ap.parse_args()
    ids = heldout_ids(Path(a.heldout))
    if not ids:
        raise SystemExit(f"no task ids found in {a.heldout}")
    S = {c: summarize(ids, collect(Path(a.runs), c)) for c in CONFIGS}

    L: list[str] = []
    L.append("# Results on the held-out tasks")
    L.append("")
    L.append(f"Generated by `scripts/results.py` from `{a.runs}/` and `{a.heldout}` ({len(ids)} task ids). Every figure follows from the run files; nothing here is typed by hand.")
    L.append("")
    L.append("| | A (strong, pinned) | B (cheap, pinned) | Best (router) |")
    L.append("|---|---|---|---|")
    row = lambda label, key: L.append(f"| {label} | " + " | ".join(key(S[c]) for c in CONFIGS) + " |")  # noqa: E731
    row("Tasks passed", lambda s: f"{s['passed']} / {s['n']}")
    row("Trials missing", lambda s: str(len(s["missing"])))
    row("Cost per passed task", lambda s: fmt(s["per_pass"][3]))
    row("· cached input", lambda s: fmt(s["per_pass"][0]))
    row("· uncached input (incl. cache writes)", lambda s: fmt(s["per_pass"][1]))
    row("· output", lambda s: fmt(s["per_pass"][2]))
    row("Total cost (all held-out trials)", lambda s: money(s["cost_total"]))
    row("Cache hit rate", lambda s: fmt(s["cache_hit"], lambda x: f"{x * 100:.1f}%"))
    row("Median latency per LLM call", lambda s: fmt(s["median_call_sec"], lambda x: f"{x:.1f} s"))
    row("LLM calls", lambda s: str(s["calls"]))
    row("Wall-clock per task (median / mean)", lambda s: "n/a" if s["wall_median"] is None else f"{s['wall_median'] / 60:.1f} / {s['wall_mean'] / 60:.1f} min")
    row("Model switches", lambda s: str(s["switches"]))
    L.append("")
    L.append("Cost is the list-price cost Pi recorded for each response (`usage.cost`), from Pi 1.8.0's model catalog and `policy/models.json` (neither pool model is billed per token this week, so every dollar figure is a list-price equivalent); cost per passed task divides all spend, including failed tasks, by tasks passed. Cache hit rate is cached input tokens over all input tokens. Latency is each response's `durationMs`. Wall-clock is Harbor's agent-execution time. Switches count consecutive responses from different models in a session.")
    L.append("")
    L.append("## Per task")
    L.append("")
    L.append("| Task | A | B | Best | Best switches | Best cost |")
    L.append("|---|---|---|---|---|---|")
    for i in ids:
        cells = []
        for c in CONFIGS:
            t = S[c]["chosen"][i]
            cells.append("missing" if t is None else ("pass" if t.passed else (f"fail ({t.error})" if t.error else "fail")))
        tb = S["Best"]["chosen"][i]
        def call_cost(c: dict) -> float:
            cost = (c["usage"].get("cost") or {})
            return cost.get("total") or ((cost.get("cacheRead", 0) or 0) + (cost.get("input", 0) or 0) + (cost.get("cacheWrite", 0) or 0) + (cost.get("output", 0) or 0))
        bc = sum(call_cost(c) for c in tb.calls) if tb else None
        L.append(f"| `{i}` | " + " | ".join(cells) + f" | {tb.switches if tb else 'n/a'} | {fmt(bc)} |")
    L.append("")
    worse = [i for i in ids if S["A"]["chosen"][i] and S["A"]["chosen"][i].passed and not (S["Best"]["chosen"][i] and S["Best"]["chosen"][i].passed)]
    better = [i for i in ids if S["Best"]["chosen"][i] and S["Best"]["chosen"][i].passed and not (S["A"]["chosen"][i] and S["A"]["chosen"][i].passed)]
    L.append("## Where Best did worse than A")
    L.append("")
    L.append(("Tasks A passed and Best did not: " + ", ".join(f"`{i}`" for i in worse)) if worse else "No task that A passed was failed by Best.")
    L.append("")
    L.append(("Tasks Best passed and A did not: " + ", ".join(f"`{i}`" for i in better)) if better else "No task that A failed was passed by Best.")
    L.append("")
    notes = []
    for c in CONFIGS:
        s = S[c]
        if s["missing"]:
            notes.append(f"- {c}: no trial for {', '.join(s['missing'])} (counted as not passed).")
        if s["errors"]:
            notes.append(f"- {c}: trials ended with an exception: " + ", ".join(f"{i} ({e})" for i, e in s["errors"]))
        if s["dupes"]:
            notes.append(f"- {c}: more than one trial for " + ", ".join(f"{i} ({n})" for i, n in s["dupes"].items()) + "; the latest finished trial is used.")
        if s["extra"]:
            notes.append(f"- {c}: {len(s['extra'])} trial(s) for ids outside HELDOUT.md exist in {a.runs}/{c} and are excluded.")
    if notes:
        L.append("## Notes")
        L.append("")
        L.extend(notes)
        L.append("")
    Path(a.out).write_text("\n".join(L))
    print(f"wrote {a.out}")


if __name__ == "__main__":
    main()
