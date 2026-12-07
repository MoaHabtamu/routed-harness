"""Render interim/world scenario files from scripts/world-templates/*.tmpl and the observed evidence.
Fills {{JSON sN a,b}}, {{ROUTE sN a,b}}, {{RECEIPT sN}}, {{PIEVENTS sN}}, {{COMPACTION sN}} and {{TIMELINE sN a,b}}. Usage: python3 scripts/fill-world.py scripts/world-templates/*.tmpl"""
import re,subprocess,sys,json,os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env=dict(os.environ,PATH=os.path.expanduser("~/.nvm/versions/node/v24.6.0/bin")+":"+os.environ["PATH"])
def run(*a):
    return subprocess.run(["node","--experimental-strip-types","--no-warnings","scripts/render-evidence.ts",*a],cwd=root,env=env,capture_output=True,text=True,check=True).stdout.rstrip()
RENAME={"mock/strong":"anthropic/claude-opus-5-5","mock/mid":"openai/gpt-6.2-sol","mock/cheap":"openai/gpt-6-luna"}
def ev(s): return f"interim/world/evidence/{s}-trace.jsonl"
def sub(m):
    kind,s,arg=m.group(1),m.group(2),m.group(3)
    if kind=="JSON": return run(ev(s),arg,"--json")
    if kind=="ROUTE": return run(ev(s),arg)
    if kind=="RECEIPT": return run(ev(s),"receipt")
    if kind=="PIEVENTS":
        lines=[]
        for l in open(f"{root}/interim/world/evidence/{s}-pi-events.jsonl"):
            r=json.loads(l)
            if r.get("type")=="compaction_end": r["result"]={"tokensBefore":r["result"].get("tokensBefore"),"summary":r["result"].get("summary","")[:160]+"…"}
            lines.append(json.dumps(r,separators=(",",":")))
        return "\n".join(lines)
    if kind=="COMPACTION":
        # The `compaction` entry Pi writes to the session file (session-manager.js appendCompaction):
        # summary, tokensBefore, details and usage. The mock's "[tier effort=…]" debug prefix is removed.
        for l in open(f"{root}/interim/world/evidence/{s}-pi-events.jsonl"):
            r=json.loads(l)
            if r.get("type")!="compaction_end": continue
            res=r["result"]; summ=re.sub(r"\[\w+ effort=\w+\] ","",res.get("summary",""))
            u=res.get("usage") or {}
            entry={"type":"compaction","firstKeptEntryId":res.get("firstKeptEntryId"),"tokensBefore":res.get("tokensBefore"),"summary":summ[:220]+"…",
                   "details":{"readFiles":res.get("details",{}).get("readFiles")},
                   "usage":{k:u.get(k) for k in ("input","output","cacheRead","cacheWrite")}|{"cost":{"total":round(u.get("cost",{}).get("total",0),6)}}}
            return json.dumps(entry,separators=(",",":"))
    if kind=="TIMELINE":
        # Records and events between two decision numbers, in the order they happened (ts), not file order.
        a,b=(int(x) for x in arg.split(","))
        rows=[]
        for l in open(f"{root}/{ev(s)}"):
            r=json.loads(l); k=r.get("kind")
            if k=="decision" and a<=r.get("decision",-1)<=b:
                rows.append((r["ts"],f'decision {r["decision"]:<3} reason={r["reason"]:<12} rule={r["rule"]:<16} model={RENAME.get(r["model"],r["model"])}'))
            elif k not in ("decision","session_start","receipt"):
                rows.append((r["ts"],f'event    {k} {json.dumps(r.get("data"),separators=(",",":"))}'))
        rows=[x for x in rows if rows and x[0]>=min(t for t,s_ in rows if s_.startswith(f"decision {a} "))]
        rows.sort()
        return "\n".join(f"{t_[11:23]}  {s_}" for t_,s_ in rows)
for f in sys.argv[1:]:
    t=open(f).read()
    t=re.sub(r"\{\{(JSON|ROUTE|RECEIPT|PIEVENTS|COMPACTION|TIMELINE) (s\d)(?: ([\d,]+))?\}\}",sub,t)
    out=os.path.join(root,"interim/world",os.path.basename(f).replace(".tmpl",""))
    open(out,"w").write(t); print("wrote",out)
