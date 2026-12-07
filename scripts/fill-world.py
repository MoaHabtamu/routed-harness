"""Render interim/world scenario files from scripts/world-templates/*.tmpl and the observed evidence.
Fills {{JSON sN a,b}}, {{ROUTE sN a,b}}, {{RECEIPT sN}}, {{PIEVENTS sN}}. Usage: python3 scripts/fill-world.py scripts/world-templates/*.tmpl"""
import re,subprocess,sys,json,os
root=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env=dict(os.environ,PATH=os.path.expanduser("~/.nvm/versions/node/v24.6.0/bin")+":"+os.environ["PATH"])
def run(*a):
    return subprocess.run(["node","--experimental-strip-types","--no-warnings","scripts/render-evidence.ts",*a],cwd=root,env=env,capture_output=True,text=True,check=True).stdout.rstrip()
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
for f in sys.argv[1:]:
    t=open(f).read()
    t=re.sub(r"\{\{(JSON|ROUTE|RECEIPT|PIEVENTS) (s\d)(?: ([\d,]+))?\}\}",sub,t)
    out=os.path.join(root,"interim/world",os.path.basename(f).replace(".tmpl",""))
    open(out,"w").write(t); print("wrote",out)
