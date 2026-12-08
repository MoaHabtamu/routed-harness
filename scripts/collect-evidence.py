"""Copy the interim scenario runs into interim/world/evidence/.

After `scripts/integration.sh scenarios`, for each of s1-s4: the router trace (sN-trace.jsonl), the
receipt as /route prints it (sN-receipt.txt, mock models renamed by render-evidence.ts) and Pi's
retry and compaction events from the run's event stream (sN-pi-events.jsonl, only when there are any).

  python3 scripts/collect-evidence.py
"""
import glob, json, os, subprocess

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env = dict(os.environ, PATH=os.path.expanduser("~/.nvm/versions/node/v24.6.0/bin") + ":" + os.environ["PATH"])
out = f"{root}/interim/world/evidence"
EVENTS = ("auto_retry_start", "auto_retry_end", "compaction_start", "compaction_end")

for s in ("s1", "s2", "s3", "s4"):
    run = f"{root}/tmp/integration/{s}"
    [trace] = glob.glob(f"{run}/traces/*.jsonl")
    with open(trace) as f, open(f"{out}/{s}-trace.jsonl", "w") as g:
        g.write(f.read())
    receipt = subprocess.run(
        ["node", "--experimental-strip-types", "--no-warnings", "scripts/render-evidence.ts", f"{out}/{s}-trace.jsonl", "receipt"],
        cwd=root, env=env, capture_output=True, text=True, check=True,
    ).stdout
    with open(f"{out}/{s}-receipt.txt", "w") as g:
        g.write(receipt)
    events = []
    for line in open(f"{run}/pi.jsonl"):
        try:
            r = json.loads(line)
        except json.JSONDecodeError:
            continue
        if r.get("type") in EVENTS:
            events.append(json.dumps(r))
    path = f"{out}/{s}-pi-events.jsonl"
    if events:
        with open(path, "w") as g:
            g.write("\n".join(events) + "\n")
    elif os.path.exists(path):
        os.remove(path)
    print(s, "trace", sum(1 for _ in open(trace)), "lines; pi events", len(events))
