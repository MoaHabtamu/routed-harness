#!/usr/bin/env python3
"""Check every Best trial for the four PREDICTIONS.md events (S1-S4) and print the counts FAILURES.md uses.

    python3 scripts/scan_failures.py <dir> [<dir> ...]

Each <dir> is searched for Harbor trials (a folder with result.json and agent/router-traces/).
For each trial it reads the router's decision records, Pi's session file (agent/pi/sessions/) and
Pi's event stream (agent/pi.txt), and reports:

  S1  candidates: decisions settled by a step_up_* rule, decisions whose explanation says effort was
      raised for trouble, and engine_advice switches to a higher tier with 2+ trouble signals.
      For each, the transcript before that call is recounted with every answer-exit treated as a
      successful non-test command (PREDICTIONS.md's procedure, a deterministic proxy). The event holds
      when nothing that raised the tier still holds after the recount.
  S2  `compaction_start` with reason threshold in pi.txt (and `cache_reset` records in the trace).
  S3  `auto_retry_start` in pi.txt and decisions settled by `retry_same_model`.
  S4  decisions with level "subtask" (and whether a floor was held).
plus decisions, outcome, the largest prompt (input + cacheRead + cacheWrite) and provider errors.
Stdlib only. Policy thresholds are read from the policy version each trace records (2.x share them).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

TEST_RUNNER = re.compile(r"^(pytest|py\.test|python[0-9.]* (-\S+ )*-m (pytest|unittest)|tox|nox|(npm|yarn|pnpm) (run )?test|npx (jest|vitest|mocha)|jest|vitest|mocha|go test|cargo test|mvn( -\S+)* test|gradle(w)? test|\./gradlew test|rspec|phpunit|make (test|check)|ctest|dotnet test|bundle exec rspec|bin/rails test|\./(run)?tests?(\.\w+)?\b)")
WRAPPER = re.compile(r"^((\w+=\S*|timeout( -\S+)* \d+\w?|uv run|poetry run|pipenv run|hatch run|xvfb-run( -\S+)*|sudo|env|nice|time|conda run( -\S+)*( \S+)?) +)")
TRAILER = re.compile(r"\n*Command exited with code (\d+)\s*$")
FAILED_CMDS, FAILING_TESTS = 2, 2  # policy step_up thresholds (2.0.0-2.2.0)


def is_test(cmd: str) -> bool:
    for seg in re.split(r"&&|\|\||[;|\n]", cmd):
        seg = re.sub(r"^\(+", "", seg.strip())
        for _ in range(5):
            m = WRAPPER.match(seg)
            if not m:
                break
            seg = seg[len(m.group(0)):]
        if TEST_RUNNER.match(seg):
            return True
    return False


def answer_exit(cmd: str, text: str) -> bool:
    """PREDICTIONS.md S1: a harmless non-zero exit of a single command."""
    bare = re.sub(r"'[^']*'|\"(?:[^\"\\]|\\.)*\"", "''", cmd.strip())  # operators inside quotes do not count
    if re.search(r"&&|\|\||;|\||>|<|\n", bare):
        return False
    m = TRAILER.search(text)
    if not m:
        return False
    code = int(m.group(1))
    out = TRAILER.sub("", text).strip()
    if out == "(no output)":
        out = ""
    if out.startswith("bash:") or out.startswith("/bin/bash:"):
        return False
    words = cmd.strip().split()
    if not words:
        return False
    tool = Path(words[0]).name
    if tool in ("grep", "egrep", "fgrep", "rg") and code == 1 and out == "":
        return True
    if tool == "git" and "diff" in words and ("--quiet" in words or "--exit-code" in words) and code == 1:
        return True
    if tool in ("diff", "cmp") and code == 1:
        return True
    if is_test(cmd):
        if code == 5 or "no tests ran" in out:
            return True
        if code == 4 and "file or directory not found" in out:
            return True
    return False


def transcript(trial: Path) -> list[dict]:
    msgs = []
    for sf in sorted((trial / "agent" / "pi" / "sessions").glob("*.jsonl")):
        for line in sf.read_text(errors="replace").splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if e.get("type") == "message":
                msgs.append(e["message"])
    return msgs


def counters(msgs: list[dict], upto_calls: int, reclassify: bool) -> dict:
    """Failure counters over the transcript before assistant call number upto_calls (0-based count)."""
    calls: dict[str, tuple[str, dict]] = {}
    bash: list[bool] = []
    failing = 0
    seen = 0
    for m in msgs:
        if m.get("role") == "assistant":
            if seen >= upto_calls:
                break
            seen += 1
            for b in m.get("content") or []:
                if b.get("type") == "toolCall":
                    calls[b.get("id")] = (b.get("name"), b.get("arguments") or {})
        elif m.get("role") == "toolResult":
            name, args = calls.get(m.get("toolCallId"), (m.get("toolName"), {}))
            if name != "bash":
                continue
            cmd = args.get("command") if isinstance(args.get("command"), str) else ""
            text = "\n".join(c.get("text", "") for c in m.get("content") or [] if isinstance(c, dict))
            err = bool(m.get("isError"))
            if reclassify and err and answer_exit(cmd, text):
                bash.append(False)  # a successful non-test command
                continue
            bash.append(err)
            if is_test(cmd):
                failing = failing + 1 if err else 0
    cfc = 0
    for x in reversed(bash):
        if not x:
            break
        cfc += 1
    return {"cfc": cfc, "ftr": failing}


def scan(trial: Path) -> dict:
    recs = []
    for tf in sorted((trial / "agent" / "router-traces").glob("*.jsonl")):
        recs += [json.loads(l) for l in tf.read_text().splitlines() if l.strip()]
    decs = [r for r in recs if r.get("kind") == "decision"]
    start = next((r for r in recs if r.get("kind") == "session_start"), {})
    msgs = transcript(trial)
    pitxt = (trial / "agent" / "pi.txt").read_text(errors="replace") if (trial / "agent" / "pi.txt").exists() else ""
    res = json.loads((trial / "result.json").read_text())
    reward = ((res.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    max_prompt = 0
    errors = []
    for m in msgs:
        if m.get("role") == "assistant":
            u = m.get("usage") or {}
            max_prompt = max(max_prompt, (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0))
            if m.get("stopReason") == "error":
                errors.append((m.get("errorMessage") or "")[:60])
    s1_candidates, s1_events = [], []
    for d in decs:
        rule = d.get("rule") or ""
        fired = d.get("rules_fired") or []
        eo = d.get("engine_output") or {}
        trouble = (eo.get("inputs") or {}).get("trouble") or 0
        up_switch = rule == "engine_advice" and d.get("switched") and d.get("tier") == "strong" and trouble >= 2
        effort_raise = "raised effort" in (d.get("explanation") or "")
        if not (rule.startswith("step_up_") or effort_raise or up_switch):
            continue
        n = (d.get("engine_input") or {}).get("callIndex", 0)
        before, after = counters(msgs, n, False), counters(msgs, n, True)
        changed = before != after
        holds_after = False
        for r in fired:
            if r == "step_up_failed_commands":
                holds_after |= after["cfc"] >= FAILED_CMDS
            elif r == "step_up_failing_tests":
                holds_after |= after["ftr"] >= FAILING_TESTS
            elif r.startswith("step_up_"):
                holds_after = True  # no-progress and same-file edits do not depend on exit codes
        if up_switch:
            ei = d.get("engine_input") or {}
            t2 = trouble - (1 if before["cfc"] >= 2 else 0) - (1 if before["ftr"] >= 1 else 0) + (1 if after["cfc"] >= 2 else 0) + (1 if after["ftr"] >= 1 else 0)
            phase = (eo.get("inputs") or {}).get("phase")
            still_strong = t2 >= 2 or (phase == "edit" and t2 == 1) or (phase == "verify" and not (eo.get("inputs") or {}).get("lastTestPassed") and t2 >= 1)
            holds_after |= still_strong
        cand = {"decision": d.get("decision"), "rule": rule, "fired": fired, "counters": before, "recounted": after}
        s1_candidates.append(cand)
        if changed and not holds_after:
            s1_events.append(cand)
    return {
        "trial": str(trial),
        "policy": (start.get("data") or {}).get("policy_version"),
        "decisions": len(decs),
        "passed": reward in (1, 1.0),
        "reward": reward,
        "max_prompt_tokens": max_prompt,
        "provider_errors": errors,
        "s1_candidates": s1_candidates,
        "s1_events": s1_events,
        "s2_compactions": len(re.findall(r'"type":\s*"compaction_start"[^\n]*"reason":\s*"threshold"', pitxt)),
        "s2_cache_resets": sum(1 for r in recs if r.get("kind") == "cache_reset"),
        "s3_auto_retries": pitxt.count('"auto_retry_start"'),
        "s3_retry_same_model": sum(1 for d in decs if d.get("rule") == "retry_same_model"),
        "s4_subtask_decisions": sum(1 for d in decs if d.get("level") == "subtask"),
        "sensitive_floor": sum(1 for d in decs if "sensitive_floor" in (d.get("rules_fired") or [])),
    }


def main() -> None:
    trials = []
    for root in sys.argv[1:] or ["runs/Best"]:
        for rj in sorted(Path(root).rglob("result.json")):
            if (rj.parent / "agent" / "router-traces").exists():
                trials.append(rj.parent)
    tot = {"trials": 0, "decisions": 0, "s1": 0, "s2": 0, "s3": 0, "s4": 0}
    for t in trials:
        s = scan(t)
        tot["trials"] += 1
        tot["decisions"] += s["decisions"]
        tot["s1"] += len(s["s1_events"])
        tot["s2"] += s["s2_compactions"]
        tot["s3"] += s["s3_auto_retries"] + s["s3_retry_same_model"]
        tot["s4"] += s["s4_subtask_decisions"]
        cands = ", ".join(f"#{c['decision']} {c['rule']} cfc {c['counters']['cfc']}->{c['recounted']['cfc']} ftr {c['counters']['ftr']}->{c['recounted']['ftr']}" for c in s["s1_candidates"]) or "none"
        print(f"{s['trial']}\n  policy {s['policy']}  decisions {s['decisions']}  {'pass' if s['passed'] else 'fail'}  max prompt {s['max_prompt_tokens']:,}  provider errors {len(s['provider_errors'])} {s['provider_errors'][:1]}")
        print(f"  S1 candidates: {cands}\n  S1 events {len(s['s1_events'])}  S2 compactions {s['s2_compactions']} (cache_reset {s['s2_cache_resets']})  S3 auto-retries {s['s3_auto_retries']} retry_same_model {s['s3_retry_same_model']}  S4 subtask decisions {s['s4_subtask_decisions']}  sensitive_floor {s['sensitive_floor']}")
    print(f"\nTOTAL: {tot['trials']} trials, {tot['decisions']} decisions; S1 events {tot['s1']}, S2 {tot['s2']}, S3 {tot['s3']}, S4 {tot['s4']}")


if __name__ == "__main__":
    main()
