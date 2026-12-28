"""A page that shows what the drone processing is doing: http://localhost:5230

    python pipeline/progress.py

Reads the files that prepare.py and train_ready.py write, so it can be opened and closed at any time. Finished
splats can be looked at and commented on at /view, or in the real site at /camino/ when CAMINO_SITE names a built site
folder. All it writes: the comments (<footage>/_work/prep/comments.json), how each place is shown (scenes.json here,
see docs/scene-settings.md) and the measured ground of the splats (<footage>/_work/cache/ground, can be deleted at any time).
Answers this computer and the home network only.

While a night run exists (<footage>/_work/night/state.json, written by the night harness), the front page shows that run
and the page below moves to /overview. Without the file nothing is different.
"""
import copy, glob, hashlib, io, ipaddress, json, os, re, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse
from PIL import Image

HERE = os.environ.get("CAMINO_PIPELINE") or os.path.dirname(os.path.abspath(__file__))  # set only when this file runs from another folder
if HERE not in sys.path: sys.path.insert(0, HERE)
PREP = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work", "prep")
NAMES = json.load(open(os.path.join(HERE, "drone_names.json"), encoding="utf8"))
MERGED, SKIP, GOOD, PORT = {"drone-0079"}, {"drone-0050"}, 0.85, int(os.environ.get("PROGRESS_PORT", 5230))
RECIPES = ["half-the-frames", "standard", "full-width", "long"]  # train_ready.py compares these first
BORN = str(time.time())  # an open page reloads itself when this changes
HIDE = 0x08000000 if os.name == "nt" else 0  # no console window flashing up


def load(*p):
    try: return json.load(open(os.path.join(PREP, *p), encoding="utf8"))
    except (OSError, ValueError): return {}


def ask(*cmd):
    try: return subprocess.run(cmd, capture_output=True, text=True, timeout=8, creationflags=HIDE).stdout
    except (OSError, subprocess.SubprocessError): return ""


def lining_up(t):
    """Stage, share done and a line of detail, from a line-up log."""
    total = max([int(m) for m in re.findall(r"\[extract\] +\d+/(\d+)", t)] or [0])
    placed = re.findall(r"images in the model: (\d+)", t)
    if placed and total:
        n = min(int(placed[-1]), total)
        return "Working out where the camera was", n / total, f"{n} of {total} photos placed"
    if "[match]" in t: return "Comparing the photos with each other", None, f"{total} photos"
    n = re.findall(r"\[extract\] +(\d+)/", t)
    if n and total: return "Finding details in each photo", int(n[-1]) / total, f"{n[-1]} of {total} photos"
    return "Starting", None, ""


def training(t):
    steps = re.findall(r"step +(\d+)/(\d+).*?splats (\d+).*?ETA ([\d:.\-]+)\].*?psnr=([\d.]+)", t)
    if not steps: return "Loading the photos", None, "", []
    n, total, splats, eta, _ = steps[-1]
    left = re.match(r"(\d+):(\d+):(\d+)", eta)
    left = f", about {int(left[1]) * 60 + int(left[2]) + 1} min left" if left else ""
    curve = [float(s[4]) for s in steps if float(s[4]) > 0]
    curve = [round(sum(curve[max(0, i - 4):i + 1]) / len(curve[max(0, i - 4):i + 1]), 2) for i in range(len(curve))]
    return "Training the splat", int(n) / int(total), f"step {int(n):,} of {int(total):,}, {int(splats):,} points{left}", curve


WORK_LAB = os.path.join(os.path.dirname(PREP), "lab")


def now():
    logs = glob.glob(os.path.join(PREP, "drone-*", "align", "*.log")) + [f for f in glob.glob(os.path.join(PREP, "drone-*", "runs", "*.log")) if not f.endswith("-export.log")]
    gpu = [x.strip() for x in ask("nvidia-smi", "--query-gpu=temperature.gpu,utilization.gpu", "--format=csv,noheader,nounits").split(",")]
    on = "spirula.exe" in ask("tasklist", "/fi", "imagename eq spirula.exe", "/nh")
    r = {"on": on, "heat": gpu[0] if len(gpu) == 2 else "?", "load": gpu[1] if len(gpu) == 2 else "?"}
    logs += [f for f in glob.glob(os.path.join(WORK_LAB, "*", "runs", "*.log")) if not re.search(r"-(export|thin)\.log$", f)]  # trials of other settings
    if not logs: return r
    f = max(logs, key=os.path.getmtime)
    text = open(f, encoding="utf8", errors="replace").read().replace("\r", "\n")
    trial = f.startswith(WORK_LAB)
    place, kind = ("drone-" + (re.findall(r"\d{4}", os.path.relpath(f, WORK_LAB)) or ["?"])[0], "runs") if trial else os.path.relpath(f, PREP).split(os.sep)[:2]
    out = (*lining_up(text), []) if kind == "align" else training(text)
    quiet = time.time() - max(os.path.getmtime(f), *[os.path.getmtime(x) for x in glob.glob(os.path.join(PREP, "logs", "*.log"))] or [0])
    return {**r, "id": place, "name": NAMES.get(place, place), "kind": kind, "way": os.path.basename(f)[:-4], "stage": f'Trying other settings ("{os.path.basename(f)[:-4]}")' if trial else out[0], "share": out[1],
            "detail": out[2], "curve": out[3], "quiet": round(quiet), "since": round(time.time() - os.path.getctime(f))}


def activity():
    """What happened last, newest first, in plain words."""
    out = []
    for f in sorted(glob.glob(os.path.join(PREP, "logs", "*.log")), key=os.path.getmtime):
        for line in open(f, encoding="utf8", errors="replace").read().splitlines():
            m = re.match(r"(drone-\d+)[: ]+(.*)", line)
            if m and " frames, smear" in line: continue  # the summary table at the end of a line-up run
            if not m:
                if line.startswith("recipe:"): out.append(["", "Best training recipe: " + line[8:]])
                continue
            name, what = NAMES.get(m[1], m[1]), m[2]
            a, b = re.match(r"frames ready, ([\d.]+) min", what), re.match(r"([\w-]+): (\d+)% of (\d+) frames, ([\d.]+) min", what)
            minutes = re.search(r"'minutes': ([\d.]+)", what)
            out.append([name, f"photos picked in {a[1]} min" if a else f"{b[2]}% of {b[3]} photos lined up in {b[4]} min" + (f" ({b[1]})" if b[1] != "standard" else "") if b
                        else "failed: " + what.split("failed:")[1].strip()[:110] if "failed:" in what else f"trained in {minutes[1]} min" if minutes else "lined up, but the flight is too straight to place it on the map yet" if "GPS does not say where" in what else what[:120]])
    return out[-9:][::-1]


def ahead(rows, recipe):
    """What comes after the current job, and a rough time for the training still to do."""
    tests = [load("drone-0062", "runs", x + ".json") for x in RECIPES]
    tested = sum(bool(x) for x in tests)
    ready = sorted((p for p in rows if p["state"] == "lined up"), key=lambda p: -p["rank"])
    spent = [load(p["id"], "runs", f"{recipe}.json").get("minutes") for p in rows if p["state"] == "trained"] if recipe else []
    spent = [m for m in spent if m]
    left = sum(p["state"] not in ("trained", "left out") for p in rows)
    return {"tested": tested, "recipes": len(RECIPES), "next": [p["name"] for p in ready[:3]], "each": round(sum(spent) / len(spent), 1) if spent else None,
            "hours": round(sum(spent) / len(spent) * left / 60, 1) if spent else None}


def places(current):
    rows = []
    for id in NAMES:
        if id in MERGED: continue
        frames, line = load(id, "frames.json"), load(id, "lineup.json")
        done, share = os.path.exists(os.path.join(PREP, id, "result.json")), line.get("share", 0)
        state = ("left out" if id in SKIP else "trained" if done else "working" if current.get("on") and current.get("id") == id
                 else "lined up" if share >= GOOD else "weak" if line else "photos ready" if frames else "waiting")
        rows.append({"id": id, "name": NAMES[id], "state": state, "rank": share - (frames.get("smear") or [0])[0] / 20, "photos": len(frames.get("train", [])),
                     "share": share, "pic": "result" if os.path.exists(os.path.join(PREP, id, "compare.jpg")) else "photo" if glob.glob(os.path.join(PREP, id, "images", "*", "*.jpg")) else ""})
    return rows


saved, lock = {"at": 0, "state": b""}, threading.Lock()


def state():
    with lock:  # several open pages cost no more than one
        if time.time() - saved["at"] > 2:
            n = now(); rows = places(n); recipe = load("recipe.json").get("recipe")
            saved.update(state=json.dumps({"now": n, "places": rows, "recipe": recipe, "ahead": ahead(rows, recipe), "activity": activity(), "born": BORN + str(os.path.exists(STATE)), "night": os.path.exists(STATE), "viewable": bool(glob.glob(os.path.join(PREP, "drone-*", "runs", "*.spz")))}).encode(), at=time.time())
        return saved["state"]


thumbs = {}


def picture(id, big, plain=False):
    if id not in NAMES: return None
    result = os.path.join(PREP, id, "compare.jpg")
    all_ = sorted(glob.glob(os.path.join(PREP, id, "images", "*", "*.jpg")))
    f = result if os.path.exists(result) and not plain else all_[len(all_) // 2] if all_ else None
    if not f: return None
    key = (f, os.path.getmtime(f), big)
    if key not in thumbs:
        im = Image.open(f).convert("RGB"); im.thumbnail((1800, 1800) if big else (420, 420)); b = io.BytesIO(); im.save(b, "JPEG", quality=84)
        thumbs[key] = b.getvalue()
    return thumbs[key]


PAGE = """<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width"><link rel=icon href="data:,"><title>Camino drone processing</title><style>
:root{--ink:#f3ead9;--soft:#b3aebb;--bg:#1b1d2b;--card:#262939;--warm:#f5b567;--ok:#8fc79a;--bad:#e58a72}
*{box-sizing:border-box}body{margin:0 auto;max-width:1240px;padding:28px 24px 60px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
a{color:var(--warm)}#look{margin:-8px 0 18px}h1{font:500 30px Georgia,serif;margin:0 0 18px}h2{font:500 26px Georgia,serif;margin:0}p{margin:4px 0}.soft{color:var(--soft)}
#now{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:26px;background:var(--card);border-radius:14px;padding:22px;margin-bottom:26px}
#now img{width:100%;border-radius:8px;display:block}.bar{height:12px;border-radius:6px;background:#3a3e52;overflow:hidden;margin:16px 0 8px}
.bar i{display:block;height:100%;background:var(--warm);border-radius:6px;transition:width .8s}.bar.wait i{width:30%!important;animation:s 1.8s infinite ease-in-out alternate}
@keyframes s{from{margin-left:0}to{margin-left:70%}}@media(prefers-reduced-motion:reduce){.bar.wait i{animation:none}}
#steps{display:flex;gap:26px;flex-wrap:wrap;margin:0 0 20px}#steps b{font-size:22px;font-weight:600;margin-right:6px}
#grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:16px}
.p{background:var(--card);border:2px solid transparent;border-radius:10px;overflow:hidden;color:inherit;font:inherit;text-align:left;padding:0;cursor:pointer;display:flex;flex-direction:column}
.p.working{border-color:var(--warm)}.p img,.p .none{width:100%;aspect-ratio:16/9;object-fit:cover;display:block;background:#313549}.p div.t{padding:9px 12px 12px;line-height:1.35}
.p small{display:block;color:var(--soft);font-size:14px;margin-top:3px}.lined small,.trained small{color:var(--ok)}.weak small{color:var(--bad)}.working small{color:var(--warm)}
svg{width:100%;height:90px;margin-top:12px}#more{display:grid;grid-template-columns:1fr 1fr;gap:26px;margin:0 0 30px}#more h3{font:500 19px Georgia,serif;margin:0 0 6px}#more ul{list-style:none;margin:0;padding:0}#more li{padding:3px 0;color:var(--soft);font-size:15px}#more li b{color:var(--ink);font-weight:500}
dialog{border:0;padding:0;background:none;max-width:96vw}dialog img{max-width:96vw;max-height:92vh;display:block;border-radius:8px}dialog::backdrop{background:#000b}
@media(max-width:800px){#now,#more{grid-template-columns:1fr}}</style>
<h1>Drone processing</h1><p id=look hidden><a href=view>Look at the finished splats</a></p><section id=now aria-live=off></section><div id=steps></div><div id=more><div id=ahead></div><div id=log></div></div><div id=grid></div><dialog id=d onclick="this.close()"><img alt=""></dialog>
<script>
const $=q=>document.querySelector(q),esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt()+';'),mins=s=>s<90?s+' s':Math.round(s/60)+' min'
const say=p=>({'left out':'Left out (swimmers)',trained:'Trained, click to look',working:'Working on it now','lined up':`Ready to train, ${Math.round(p.share*100)}% lined up`,weak:`Only ${Math.round(p.share*100)}% lined up, will retry`,'photos ready':'Photos picked',waiting:'Waiting'})[p.state]
let last='',born
function curve(c){if(c.length<3)return'';const a=Math.min(...c),b=Math.max(...c),w=600;return`<svg viewBox="0 0 ${w} 90" preserveAspectRatio=none role=img aria-label="Match with the real photos over time"><path fill=none stroke=#f5b567 stroke-width=2.5 vector-effect=non-scaling-stroke d="M${c.map((v,i)=>(i/(c.length-1)*w).toFixed(1)+' '+(84-(v-a)/(b-a||1)*78).toFixed(1)).join('L')}"/></svg><p class=soft>Match with the real photos: ${c.at(-1).toFixed(1)} dB (higher is better)</p>`}
async function tick(){let s;try{s=await(await fetch('state')).json()}catch{$('#now').innerHTML='<div><h2>The progress page has stopped</h2><p class=soft>The processing itself may still be running.</p></div>';return}
if(born&&born!=s.born)return location.reload();born=s.born
const n=s.now,busy=n.on,idle=!busy&&n.quiet>1500
const head=!n.id?'Nothing has started yet':idle?'Nothing is running':busy?esc(n.name):'Between two jobs'
const line=idle?`Last activity ${mins(n.quiet)} ago.`:busy?`${n.stage}${n.detail?': '+n.detail:''}`:`${n.heat>=78?'Letting the graphics card cool down':'Preparing the next job'}. Last: ${esc(n.name??'')}`
$('#now').innerHTML=`<div><p class=soft>${busy?(n.kind=='align'?'Step 2 of 3, lining up':(s.recipe?'Step 3 of 3, training':`Step 3 of 3, comparing training recipes (${Math.min(s.ahead.tested+1,s.ahead.recipes)} of ${s.ahead.recipes}: ${esc(n.way)})`)):'Now'}</p><h2>${head}</h2><div class="bar ${busy&&n.share==null?'wait':''}"><i style="width:${busy?Math.round((n.share??0)*100):0}%"></i></div><p>${line}</p>${busy?`<p class=soft>Running for ${mins(n.since)}</p>`:''}${busy?curve(n.curve):''}<p class=soft>Graphics card: ${Math.round(n.heat)} °C, ${n.load}% busy</p></div>${n.id&&!idle?`<img alt="" src="pic?id=${n.id}">`:''}`
const h=s.ahead
$('#ahead').innerHTML=s.night?'<h3>Next</h3><p>What comes next and when it is finished is on <a href="./">the page of the night run</a>.</p>':'<h3>Next</h3><ul>'+[s.places.some(p=>p.state=='photos ready'||p.state=='waiting')?'Line up the remaining places, then retry the weak ones':'',s.recipe?'':`Compare ${h.recipes} training recipes on one place${h.tested?`, ${h.tested} done`:''}`,h.next.length?`Train, strongest first: <b>${h.next.map(esc).join(', ')}</b>`:'',h.hours?`About ${h.hours} hours of training left, ${h.each} min per place`:'Time left: known once the first places are trained'].filter(Boolean).map(x=>`<li>${x}</li>`).join('')+'</ul>'
$('#log').innerHTML='<h3>Just happened</h3><ul>'+s.activity.map(([a,b])=>`<li>${a?`<b>${esc(a)}</b> `:''}${esc(b)}</li>`).join('')+'</ul>'
$('#look').hidden=!s.viewable;const P=s.places,c=f=>P.filter(f).length,total=c(p=>p.state!='left out')
const now=JSON.stringify(P)+s.recipe;if(now==last)return;last=now
$('#steps').innerHTML=[['Photos picked',c(p=>p.photos&&p.state!='left out')],['Lined up',c(p=>p.share>=.85&&p.state!='left out')],['Trained',c(p=>p.state=='trained')]].map(([t,k])=>`<span><b>${k} of ${total}</b><span class=soft>${t}</span></span>`).join('')
$('#grid').innerHTML=P.map(p=>`<button class="p ${p.state.split(' ')[0]}" data-id="${p.id}">${p.pic?`<img loading=lazy alt="" src="pic?id=${p.id}&v=${p.pic}">`:'<div class=none></div>'}<div class=t>${esc(p.name)}<small>${say(p)}</small></div></button>`).join('')}
$('#grid').onclick=e=>{const b=e.target.closest('.p');if(b?.classList.contains('trained'))return location.href='view?id='+b.dataset.id;if(b?.querySelector('img')){$('#d img').src='pic?big=1&id='+b.dataset.id;$('#d').showModal()}}
tick();setInterval(tick,3000)</script></html>"""


STATE = os.environ.get("NIGHT_STATE") or os.path.join(os.path.dirname(PREP), "night", "state.json")
latest, trials, once = {"tag": "", "data": None, "bad": False}, {"at": 0, "found": None}, threading.Lock()  # not the lock of state(), which can wait for nvidia-smi


def tests():
    """The trials of other settings, if one has written something in the last ten minutes. Looks at files only, at most every ten seconds."""
    if time.time() - trials["at"] > 10:
        trials.update(at=time.time(), found=None)
        logs = [f for f in glob.glob(os.path.join(WORK_LAB, "*", "runs", "*.log")) if not re.search(r"-(export|thin)\.log$", f)]
        try:
            signs = [os.path.getmtime(f) for f in logs + glob.glob(os.path.join(WORK_LAB, "*", "*.log"))]
            if logs and time.time() - max(signs) < 600:
                f = max(logs, key=os.path.getmtime)
                _, share, detail, _ = training(open(f, encoding="utf8", errors="replace").read().replace("\r", "\n"))
                trials["found"] = {"way": os.path.basename(f)[:-4], "share": share, "detail": detail}
        except OSError: pass  # a log was just moved away
    return trials["found"]


def night(seen):
    """The night run for its page. The state itself is sent only when it is newer than what the page has seen. None: there is no night run."""
    try: s = os.stat(STATE)
    except OSError: return None
    with once:
        tag = f"{s.st_mtime_ns:x}-{s.st_size:x}"
        if tag != latest["tag"]:
            try:
                data = read(STATE, parse_constant=lambda x: None)  # NaN means nothing to a browser
                if not isinstance(data, dict) or not isinstance(data.get("queue"), list): raise ValueError("no queue in it")
                for k in ("queue", "events"): data[k] = [x for x in data.get(k) or [] if isinstance(x, dict)] if isinstance(data.get(k), list) else []
                latest.update(tag=tag, data=data, bad=False)
            except (OSError, ValueError) as e:  # keep showing the last good one, and say so
                if not latest["bad"]: print("night state unreadable", type(e).__name__, e, flush=True)
                latest["bad"] = True
        else: latest["bad"] = False
        r, data = {"clock": time.time(), "born": BORN, "tag": latest["tag"], "bad": latest["bad"]}, latest["data"]
        if data and data.get("phase") == "waiting": r["tests"] = tests()
        if data and seen != latest["tag"]: r.update(state=data, names=NAMES)
    return json.dumps(r).encode()


NIGHT = r"""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width"><link rel=icon href="data:,"><title>Camino night run</title><style>
:root{--ink:#f3ead9;--soft:#b3aebb;--bg:#1b1d2b;--card:#262939;--line:#3a3e52;--warm:#f5b567;--ok:#8fc79a;--bad:#f0a08a}
*{box-sizing:border-box}body{margin:0 auto;max-width:1080px;padding:28px 24px 60px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
a{color:var(--warm)}a:focus-visible{outline:3px solid var(--warm);outline-offset:3px;border-radius:3px}p{margin:4px 0}.soft{color:var(--soft)}
h1,h2,.name{font-family:Georgia,serif;font-weight:500}h1{margin:0;line-height:1.2}h1 span{display:block;font:16px/1.5 system-ui,sans-serif;color:var(--soft)}h1 b{font-weight:500;font-size:clamp(32px,7vw,52px)}
h2{font-size:21px;margin:0 0 4px}header{margin-bottom:22px}
#warn>div{border-left:4px solid var(--bad);background:#3a2a31;border-radius:6px;padding:12px 16px;margin:0 0 12px}#warn b{display:block}#warn:not(:empty){margin-bottom:22px}
.bar{height:10px;border-radius:5px;background:var(--line);overflow:hidden;margin:12px 0 8px;display:flex}.bar i{background:var(--warm);height:100%}.bar i.done{background:var(--ok)}.bar i.later{background:#6f7690}
#now{background:var(--card);border-radius:14px;padding:20px;margin-bottom:30px;display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:center}#now.plain{grid-template-columns:1fr}
#now img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;background:var(--line)}.name{font-size:26px;margin:0}
main{display:grid;grid-template-columns:1fr 1fr;gap:34px 40px;align-items:start}main>div{display:grid;gap:34px;min-width:0}section:empty,div:empty{display:none!important}
ul{list-style:none;margin:8px 0 0;padding:0}li{padding:9px 0;border-top:1px solid var(--line);display:flex;justify-content:space-between;gap:4px 16px;line-height:1.35}
li>span{min-width:0}li small{display:block;font-size:14px;color:var(--soft);margin-top:2px}li time,li .when{flex:none;color:var(--soft);font-variant-numeric:tabular-nums}li.running{color:var(--warm)}li.running .when{color:inherit}.failed .when{color:var(--bad)}
#log time{order:-1}#log li{justify-content:flex-start}footer{margin-top:34px;padding-top:14px;border-top:1px solid var(--line);font-size:14px;color:var(--soft)}
.off #now,.off main{opacity:.55}
@media(max-width:760px){body{padding:20px 16px 40px}main,#now{grid-template-columns:minmax(0,1fr)}#now{padding:16px}#now img{order:-1}}</style>
<header id=head><h1><span>Camino night run</span><b>Loading</b></h1></header>
<div id=warn role=status></div><section id=now aria-label="Running now"></section>
<main><div><section id=done></section><section id=todo></section></div><div><section id=failed></section><section id=store></section><section id=log></section><section id=aside></section></div></main>
<footer id=foot></footer><p><a href=walk/>Walk it as a visitor</a> &nbsp; <a href=view>Look at the finished splats</a> &nbsp; <a href=overview>All places in pictures</a></p>
<script>
const $=q=>document.querySelector(q),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';'),EVERY=5000,DEAD=600
const num=v=>typeof v=='number'&&isFinite(v),n0=v=>Math.round(v).toLocaleString('en-GB'),at=v=>{const t=Date.parse(v??'');return isNaN(t)?null:t}
const hm=t=>new Date(t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),date=t=>new Date(t).toDateString(),round=t=>Math.round(t/3e5)*3e5
const day=(t,now)=>date(t)==date(now)?'today':new Date(t).toLocaleDateString('en-GB',Math.abs(t-now)<6*864e5?{weekday:'long'}:{weekday:'long',day:'numeric',month:'long'})
const when=(t,now)=>(date(t)==date(now)?'':new Date(t).toLocaleDateString('en-GB',Math.abs(t-now)<6*864e5?{weekday:'short'}:{day:'numeric',month:'short'})+' ')+hm(t)
const long=ms=>{const m=Math.max(1,Math.round(ms/6e4));return m<90?m+' min':m<1440?`${Math.round(m/60)} hours`:`${(m/1440).toFixed(1)} days`}
const size=mb=>num(mb)?`${mb<100?mb.toFixed(1):n0(mb)} MB`:'',points=p=>num(p)?p>=1e6?`${(p/1e6).toFixed(2)} million points`:`${n0(p/1e3)},000 points`:''
const score=s=>s&&typeof s=='object'?score(s.psnr??s.ssim):num(s)?s>1?`match ${s.toFixed(1)} dB`:`match ${s.toFixed(2)}`:''
const DOING={waiting:'Waiting to start',training:'Training now',cooling:'Letting the graphics card cool down',exporting:'Saving the splat',scoring:'Comparing it with the real photos',paused:'Paused',done:'Finished',stopped:'Stopped'}
let seen='',born='',S,N={},timer,shown={}
function put(q,html){if(shown[q]===html)return;shown[q]=html;const e=$(q),f=e.contains(document.activeElement)&&document.activeElement.getAttribute('href');e.innerHTML=html;if(f)[...e.querySelectorAll('a')].find(a=>a.getAttribute('href')==f)?.focus()}
const list=(title,rows,note='')=>rows.length?`<h2>${title}</h2>${note?`<p class=soft>${note}</p>`:''}<ul>${rows.join('')}</ul>`:''
const line=(p,right,small,link)=>{const name=esc(N[p.id]??p.id);return`<li class="${esc(p.state)}"><span>${link?`<a href="${esc('view?id='+encodeURIComponent(p.id))}">${name}</a>`:name}${small?`<small>${small}</small>`:''}</span>${right?`<span class=when>${right}</span>`:''}</li>`}
const bar=(parts,label,now)=>`<div class=bar role=progressbar aria-label="${label}" aria-valuemin=0 aria-valuemax=100 aria-valuenow=${Math.round(now)}>${parts.map(([w,c])=>`<i class="${c}" style="width:${Math.max(0,Math.min(100,w)).toFixed(1)}%"></i>`).join('')}</div>`

function draw(r){
 const now=r.clock*1000,Q=S.queue,of=(...s)=>Q.filter(p=>s.includes(p.state)),done=of('done'),failed=of('failed'),held=of('held'),out=of('left-out')
 const todo=Q.filter(p=>!['done','failed','held','left-out'].includes(p.state)),all=done.length+failed.length+todo.length,h=S.health??{},e=S.eta??{},c=S.current,ph=S.phase
 const last=at(S.updated),over=ph=='done'||ph=='stopped',dead=!over&&(last==null||now-last>DEAD*1000),likely=at(e.likely),early=at(e.early),late=at(e.late),why=S.why?esc(S.why):''
 // The large answer
 const range=early&&late?`between ${when(round(early),likely??now)} and ${when(round(late),likely??now)}`:'',guess=likely?`${day(round(likely),now)} about ${hm(round(likely))}`:'',live=!over&&!dead,rough=!(e.based_on>=3)
 let small='All splats finished:',big=guess||'Not known yet',sub=likely?[range,likely>now?`${long(likely-now)} from now`:'any moment now'].filter(Boolean).join(', '):'The time is known once the first splats are done.'
 const ended=Math.max(0,...done.map(p=>at(p.endedAt)??0))
 if(live&&ph!='paused'&&likely){
  if(likely<=now){big='Any moment now';sub=''}
  else if(rough&&range){small='All splats finished, a rough guess:';big=`${when(round(early),now)} to ${when(round(late),now)}`;sub=`Most likely ${guess}, ${long(likely-now)} from now. The guess gets better once three splats are finished`}}
 if(ph=='done'){small='Camino night run';big=!done.length&&failed.length?'None of the splats worked':failed.length?`Finished, ${failed.length} did not work`:'All splats are finished';sub=(ended?`The last one was ready ${day(ended,now)} at ${hm(ended)}.`:failed.length?'The reasons are below.':'')+(held.length?` <a href="#aside">${held.length} more ${held.length==1?'is':'are'} on hold</a> until lined up again.`:'')}
 else if(ph=='stopped'){small='Camino night run';big='Stopped before the end';sub=why}
 else if(dead){small='Camino night run';big='No longer answering';sub=guess?`Before that it expected to finish ${guess}.`:''}
 else if(ph=='paused'){small='Camino night run';big='Paused';sub=guess?`If it goes on soon, all splats are finished ${guess}.`:''}
 else if(likely>now&&e.based_on)sub+=`. Based on ${num(e.based_on)?`${e.based_on} finished ${e.based_on==1?'splat':'splats'}`:esc(e.based_on)}`
 put('#head',`<h1><span>${small}</span><b>${big}</b></h1>${sub?`<p>${sub}</p>`:''}${all?bar([[done.length/all*100,'done']],'Splats finished',done.length/all*100):''}<p class=soft>${done.length} of ${all} splats finished${todo.length?`, ${todo.length} to go`:''}${failed.length?`, <a href="#failed">${failed.length} failed</a>`:''}</p>`)
 document.title=dead||ph=='paused'||ph=='stopped'?'! Night run '+(dead?'silent':ph):ph=='done'?'Night run finished':`${done.length}/${all}${likely?', ready '+hm(round(likely)):''}`
 // Only what needs him
 const W=[]
 if(r.bad)W.push(['The state of the night run cannot be read','This page shows the last state it could read.'])
 if(dead)W.push([last?`Nothing heard from the night run since ${when(last,now)}`:'Nothing heard from the night run yet','It may have stopped, or the computer may have restarted. Please look at the laptop and start the night run again. Splats listed as finished stay finished.'])
 else if(ph=='paused')W.push(['The night run is paused',why||'No reason was given.'])
 else if(ph=='stopped')W.push(['The night run has stopped',`${why?why+' ':''}${todo.length} ${todo.length==1?'splat is':'splats are'} still to do.`])
 if(live){if(h.on_mains===false)W.push(['The laptop is running on its battery','Please plug it in.'])
 if(num(h.disk_gb)&&h.disk_gb<40)W.push([`Only ${n0(h.disk_gb)} GB of disk space left`,'Please free some space.'])
 if(ph!='cooling'&&num(h.temp)&&h.temp>=90)W.push([`The graphics card is too hot: ${n0(h.temp)} °C`,'86 to 87 °C is normal here. Please check that air can reach the fans.'])}
 put('#warn',W.map(([a,b])=>`<div><b>${a}</b>${b}</div>`).join(''))
 // Running now
 let n='',pic=''
 if(!over&&!dead){
  if(ph=='waiting'&&!c?.id){const t=/other tests/i.test(S.why??'')&&r.tests,rest=done.length+failed.length;n=`<p class=soft>Now</p><p class=name>${t?'Trying other settings first':rest?'Taking a break':'Waiting to start'}</p>${t?`${t.share!=null?bar([[t.share*100,'']],'Test',t.share*100):''}<p>Test "${esc(t.way)}"${t.detail?': '+esc(t.detail):''}</p><p class=soft>The queue starts by itself when these tests are finished.</p>`:''}${why?`<p class=soft>${why}</p>`:''}`}
  else if(c?.id){const s=num(c.step)&&c.steps>0?c.step/c.steps*100:null,end=at(c.expectedEnd),from=at(c.startedAt);pic=N[c.id]?c.id:''
   n=`<p class=soft>${DOING[ph]??esc(ph)}</p><p class=name>${esc(N[c.id]??c.id)}</p>${s!=null?bar([[s,'']],'This splat',s):''}<p>${ph=='paused'?'Waiting to go on':end?end>now?`Finished about ${when(end,now)}, in ${long(end-now)}`:'Finished any moment now':'Finish time not known yet'}</p><p class=soft>${[s!=null?`step ${n0(c.step)} of ${n0(c.steps)}`:'',from?`started ${day(from,now)} at ${hm(from)}`:''].filter(Boolean).join(', ')}</p>${ph!='paused'&&why?`<p class=soft>${why}</p>`:''}`}
  else if(ph!='paused')n=`<p class=soft>Now</p><p class=name>${DOING[ph]??esc(ph)}</p>${why?`<p>${why}</p>`:''}`}
 put('#now',n&&`<div>${n}</div>${pic?`<img alt="Drone photo of ${esc(N[pic])}" src="pic?big=1&amp;plain=1&amp;id=${esc(pic)}">`:''}`);$('#now').className=pic?'':'plain'
 // The queue
 const later=dead||ph=='stopped'
 put('#done',list('Finished',[...done].sort((a,b)=>(at(b.endedAt)??0)-(at(a.endedAt)??0)).map(p=>line(p,at(p.endedAt)?when(at(p.endedAt),now):'',[size(p.megabytes),score(p.score),points(p.points),num(p.minutes)?`${n0(p.minutes)} min`:''].filter(Boolean).join(', ')+(p.why?'<br>'+esc(p.why):''),true)),'The match is measured on real photos the training never saw. Higher is better.'))
 put('#todo',list('Still to do',todo.map(p=>{const t=at(p.expectedEnd);return line(p,p.state=='running'?later?'was running':ph=='paused'?'paused':t&&t>now?`now, until ${hm(t)}`:'now':later||!t||t<now?'':`about ${when(round(t),now)}`,p.why?esc(p.why):'')}),later?'':'With the time each one should be finished.'))
 put('#failed',list('Did not work',failed.map(p=>line(p,'failed',esc(p.why||'No reason was given.')))))
 put('#aside',list('Not in this run',[...held.map(p=>line(p,'on hold',esc(p.why))),...out.map(p=>line(p,'left out',esc(p.why)))]))
 const m=S.storage??{},lim=m.limit||1000,too=m.expected>lim
 put('#store',num(m.megabytes)?`<h2>Storage for the site</h2>${bar([[m.megabytes/lim*100,'done'],[((m.expected??0)-m.megabytes)/lim*100,'later']],'Storage used',m.megabytes/lim*100)}<p>${n0(m.megabytes)} of ${n0(lim)} MB used, of the room left beside the phone scans</p>${num(m.expected)?`<p class=soft>${ph=='done'?'':`About ${n0(m.expected)} MB when all are finished. `}${too?'That is over the limit, so some splats will have to be smaller.':'That fits.'}</p>`:''}`:'')
 put('#log',list('Just happened',[...S.events??[]].reverse().sort((a,b)=>(at(b.at)??0)-(at(a.at)??0)).slice(0,8).map(x=>`<li><span>${esc(x.text)}</span>${at(x.at)?`<time>${when(at(x.at),now)}</time>`:''}</li>`)))
 const R=S.recipe??{}
 put('#foot',[R.text||R.name?`Recipe: ${esc(R.text||R.name)}${R.sure===false?' (may still change after the tests)':''}`:'',(live?[num(h.temp)?`Graphics card ${n0(h.temp)} °C`:'',num(h.disk_gb)?`${n0(h.disk_gb)} GB of disk free`:'',h.on_mains?'plugged in':'']:[]).filter(Boolean).join(', '),last?`Last update from the night run: ${when(last,now)}`:''].filter(Boolean).map(x=>`<p>${x}</p>`).join(''))}

async function tick(){clearTimeout(timer)
 try{const a=await fetch('night?seen='+seen,{signal:AbortSignal.timeout(8000)});if(a.status==404)return location.reload()
  if(!a.ok)throw 0;const r=await a.json();if(born&&born!=r.born)return location.reload();born=r.born
  if(r.state){S=r.state;N=r.names;seen=r.tag}
  document.body.classList.remove('off')
  if(S)try{draw(r)}catch(e){console.error(e);put('#warn','<div><b>Something in the state of the night run is not understood</b>What you see below may be old.</div>')}
  else{put('#head','<h1><span>Camino night run</span><b>Cannot be read</b></h1>');put('#warn','<div><b>The state of the night run cannot be read</b>Nothing else is known here yet.</div>')}}
 catch(e){console.error(e);document.body.classList.add('off');put('#warn',e instanceof SyntaxError?'<div><b>The laptop answers, but its answer cannot be read</b>What you see below may be old.</div>':'<div><b>This page cannot reach the laptop</b>The laptop may be off, asleep or on another network, or the page may have stopped. What you see below may be old.</div>')}
 clearTimeout(timer);if(!document.hidden)timer=setTimeout(tick,EVERY)}
document.addEventListener('visibilitychange',()=>document.hidden?clearTimeout(timer):tick());tick()
</script></html>"""


NODE = os.path.join(HERE, "..", "site", "node_modules")
LIB = {"three.module.min.js": "three/build/three.module.min.js", "three.core.min.js": "three/build/three.core.min.js", "OrbitControls.js": "three/examples/jsm/controls/OrbitControls.js",
       **{x: "three/examples/jsm/lines/" + x for x in ("LineSegments2.js", "LineSegmentsGeometry.js", "LineMaterial.js")},
       "Pass.js": "three/examples/jsm/postprocessing/Pass.js", "spark.module.min.js": "@sparkjsdev/spark/dist/spark.module.min.js"}
NOTES, writing = os.environ.get("PROGRESS_NOTES") or os.path.join(PREP, "comments.json"), threading.Lock()


def notes():
    """What was said about each splat. A damaged file is an error here, never an empty start."""
    return read(NOTES)


def splats():
    """Everything that can be looked at, newest first."""
    out, said = [], notes()
    for f in glob.glob(os.path.join(PREP, "drone-*", "runs", "*.spz")):
        id, way = os.path.basename(os.path.dirname(os.path.dirname(f))), os.path.basename(f)[:-4]
        r = load(id, "runs", way + ".json")
        if r and id in NAMES and id not in SKIP: out.append((id, {**r, "way": way, "at": int(os.path.getmtime(f))}))
    rows = []
    for id in {i for i, _ in out}:
        ways = sorted((w for i, w in out if i == id), key=lambda w: w["at"]); result = load(id, "result.json"); where = result or seat(id, ways[-1]["way"])
        if not where: continue
        mine = said.get(id, {})
        # The version the place's result was made from, then the general recipe, then the newest that did not come out worse.
        find = lambda n: next((w for w in ways if n and w["way"] == n), None)
        way = find(result.get("run")) or find(load("recipe.json").get("recipe")) or next((w for w in reversed(ways) if not w.get("worse")), ways[-1]); verdict = mine.get("verdict", "")
        # A verdict is about the version that was on screen. If a newer one is recommended now, the place needs another look.
        stale = verdict in ("keep", "redo") and way["at"] > mine.get("judged", {}).get("at", 0)
        rows.append({"id": id, "name": NAMES[id], "ways": ways, "way": way["way"], "position": where["position"], "transform": where["transform"], "view": where["view"], "verdict": verdict, "judged": mine.get("judged"),
                     "group": "look" if stale or not verdict else verdict, "stale": stale, "comments": mine.get("comments", []), "again": os.path.isdir(os.path.join(PREP, id, "images"))})
    return sorted(rows, key=lambda p: -p["ways"][-1]["at"])


seats = {}


def seat(id, way):
    """Where to look from, for a place that only has test runs so far."""
    if id not in seats:
        try:
            from build_journey import read_srt
            from run_place import describe
            root = os.path.dirname(os.path.dirname(PREP)); flights = [read_srt(os.path.join(root, c + ".SRT"))[0] for c in load(id, "frames.json")["clips"]]
            found = describe(os.path.join(PREP, id, "runs", way, way + ".ply"), os.path.join(PREP, id, "sets", "every-1", "sparse", "0", "gauge.txt"), [f for f in flights if f])
            seats[id] = json.loads(json.dumps(found, default=float))  # some of its numbers are numpy's, and one of those would break the whole list
        except (Exception, SystemExit) as e: print("no view for", id, e, flush=True); return None
    return seats[id]


# The phone scans: nothing of them was trained here, so there is one version of each, the one on the site. What was said about them is
# kept beside the rest in comments.json, under their own id.
ONLINE = "on-the-site"
seen_scans = {"key": None, "scans": {}}


def scans():
    """Every phone scan the site knows: {id: (name, file, is it on the site)}. The file is also looked for by its name, because a site
    that was built after "Leave out" no longer says it."""
    data = os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "journey.json")
    key = [os.path.getmtime(f) if os.path.exists(f) else 0 for f in (data, *SCANS)]
    if key != seen_scans["key"]:
        from build_journey import slug
        files = {}
        for d in reversed(SCANS):
            for f in glob.glob(os.path.join(glob.escape(d), "*.spz")): files["luma-" + slug(os.path.basename(f)[:-4])] = f
        out = {}
        for p in read(data).get("places", []):
            if not p["id"].startswith("luma-"): continue
            url = next((a["url"] for a in p["assets"] if a["type"] == "splat"), None) if p["display"] != "none" else None
            file = next((f for d in SCANS if url and os.path.exists(f := os.path.join(d, os.path.basename(url)))), None) or files.get(p["id"])
            if url or file: out[p["id"]] = (p["name"], file, bool(url))
        seen_scans.update(key=key, scans=out)
    return seen_scans["scans"]


# The phone's own recordings that are on this computer, and which scan each of them shows (join_phone.py). Luma never gave the others back.
TAKES = os.environ.get("CAMINO_TAKES") or os.path.join(WORK_LAB, "..", "phone-train", "places.json")
FILMS = os.environ.get("CAMINO_FILMS") or os.path.join(WORK_LAB, "..", "phone-videos-repaired")
OWN = {"phone-negreira-fountain": "luma-a-vaca"}  # trained under another name, see own_scans.json


def recorded():
    """The phone scans that can be trained again: their pictures are here."""
    try: return {OWN.get(id, id) for id, p in read(TAKES).items() if any(glob.glob(os.path.join(FILMS, r + "*", "frames", "*")) for r in p.get("recordings", []))}
    except (OSError, ValueError, AttributeError, TypeError): return set()


def phones():
    """The phone scans with what was said about them, in the form of splats(). off: the site was built without it. again: it can be trained again."""
    said, rows, films = notes(), [], recorded()
    for id, (name, file, on) in scans().items():
        mine = said.get(id, {}); verdict = mine.get("verdict", ""); at = int(os.path.getmtime(file)) if file and os.path.exists(file) else 0
        stale = verdict in ("keep", "redo") and at > (mine.get("judged") or {}).get("at", 0)  # it was cleaned or made again since
        rows.append({"id": id, "name": name, "at": at, "off": not on, "verdict": verdict, "judged": mine.get("judged"), "group": "look" if stale or not verdict else verdict, "stale": stale, "comments": mine.get("comments", []), "again": id in films})
    return rows


rooms, turns = {}, threading.Semaphore(3)


def cameras(id):
    """Where every photo was taken, in the splat's own axes, and how its lens bends the picture."""
    f = os.path.join(PREP, id, "sets", "every-1", "sparse", "0", "images.bin")
    if not os.path.exists(f): return None
    key = (id, os.path.getmtime(f))
    if key not in rooms:
        import numpy as np, rescue, struct
        # Only the cameras: the points in the same folder are large and not needed here.
        raw = open(f.replace("images.bin", "cameras.bin"), "rb").read(); o, lenses = 8, {}
        for _ in range(struct.unpack_from("<Q", raw)[0]):
            c, model, w, h = struct.unpack_from("<IiQQ", raw, o); v = struct.unpack_from(f"<{rescue.SIZES[model]}d", raw, o + 24); o += 24 + 8 * len(v)
            if model > 4: return None  # a lens this page cannot draw
            fx, fy, cx, cy, *k = v if model in (1, 4) else (v[0], *v)
            k = (k + [0] * 4)[:4]; lenses[c] = dict(w=w, h=h, fx=fx, fy=fy, cx=cx, cy=cy, k1=k[0], k2=k[1], p1=k[2], p2=k[3])
        raw, o, shots = open(f, "rb").read(), 8, []
        for _ in range(struct.unpack_from("<Q", raw)[0]):
            _, qw, qx, qy, qz, *t, lens = struct.unpack_from("<I7dI", raw, o); e = raw.index(b"\0", o + 64)
            at = -rescue.rotation((qw, qx, qy, qz)).T @ np.array(t)
            # The inverse turn, then half a turn about x: photos look along +z with y down, three.js along -z with y up.
            shots.append({"name": raw[o + 64:e].decode(), "lens": lens, "at": [round(float(x), 4) for x in at], "turn": [round(x, 7) for x in (qw, -qz, qy, qx)]})
            o = e + 9 + 24 * struct.unpack_from("<Q", raw, e + 1)[0]
        rooms[key] = json.dumps({"lenses": lenses, "shots": sorted(shots, key=lambda s: s["name"])}).encode()
    return rooms[key]


flights = {}


def about(id):
    """Where, when and how a place was filmed, from the drone's own log: one part for the place, one line per photo."""
    if id in flights: return flights[id]
    from datetime import datetime, timedelta, timezone
    from build_journey import clip_time, metres
    root, data = os.path.dirname(os.path.dirname(PREP)), os.path.join(HERE, "..", "site", "public", "data")
    p = next((p for p in json.load(open(os.path.join(data, "journey.json"), encoding="utf8"))["places"] if p["id"] == id), None)
    if not p: return None
    clock = timezone(timedelta(hours=2 if p["position"][1] > 42.035 else 1))  # August; the walk crossed into Spain on the bridge from Valença to Tui
    local = lambda t: datetime.fromtimestamp(t, clock)
    clips, photos = [], {}
    kept = {s["name"] for s in json.loads(cameras(id) or b'{"shots":[]}')["shots"]}
    for c in load(id, "frames.json").get("clips", []):
        cid, text = c[-6:-2], open(os.path.join(root, c + ".SRT"), encoding="utf8", errors="replace").read()
        rows = text.split("FrameCnt")[1:]; stamp = re.search(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", rows[0])[0]; begin, sure = clip_time(cid, stamp)
        first = datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S"); path, high = [], []
        for i, row in enumerate(rows):
            v = dict(re.findall(r"(\w+): ?(-?[\d./]+)", row)); name = f"{cid}/{i:05d}.jpg"
            if "rel_alt" not in v: continue
            high.append(float(v["rel_alt"])); fix = abs(float(v.get("latitude", 0))) > 1
            if fix and i % 24 == 0: path.append((float(v["longitude"]), float(v["latitude"])))
            if name in kept:
                at = re.search(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", row)
                passed = (datetime.strptime(at[0], "%Y-%m-%d %H:%M:%S") - first).total_seconds() if at else 0
                photos[name] = {"time": local(begin + passed).strftime("%H:%M:%S"), "high": float(v["rel_alt"]), "iso": v.get("iso"), "shutter": v.get("shutter", "").replace(".0", ""), "f": v.get("fnum"),
                                "at": [float(v["latitude"]), float(v["longitude"])] if fix else None}
        clips.append({"id": cid, "start": local(begin).strftime("%H:%M"), "seconds": round(len(rows) * .0417), "sure": sure, "day": local(begin).strftime("%A %d %B %Y").replace(" 0", " "),
                      "low": min(high, default=0), "top": max(high, default=0), "flown": round(sum(metres(a, b) for a, b in zip(path, path[1:])))})
    way = json.load(open(os.path.join(data, "names.json"), encoding="utf8")).get(p["stage"], {})
    flights[id] = json.dumps({"day": int(p["stage"][-2:]), "from": way.get("from"), "to": way.get("to"), "at": [p["position"][1], p["position"][0]], "off": p["routeDistance"], "clips": clips, "photos": photos}).encode()
    return flights[id]


def photo(id, name, w):
    f = os.path.join(PREP, id, "images", *name.split("/"))
    if not re.fullmatch(r"\d{4}/\d{5}\.jpg", name) or not os.path.exists(f): return None
    with turns:
        im = Image.open(f); im.draft("RGB", (w, w)); im = im.convert("RGB"); im.thumbnail((w, w)); b = io.BytesIO(); im.save(b, "JPEG", quality=86)
    return b.getvalue()


class No(Exception): """What was sent cannot be stored. The text says why, for the page to show."""


def put_down(path, data, keep=False):
    """Write a JSON file in one step, so that nobody ever reads half of it. keep: the one before stays as .bak"""
    with open(path + ".new", "w", encoding="utf8") as f: json.dump(data, f, indent=1, ensure_ascii=False); f.flush(); os.fsync(f.fileno())
    if keep and os.path.exists(path): shutil.copyfile(path, path + ".bak")
    for go in range(40):  # OneDrive, a build or another page may be reading the file at this moment
        try: os.replace(path + ".new", path); break
        except PermissionError:
            if go == 39: raise
            time.sleep(.05)


REASONS = ("floaters", "blurry", "wrong-size", "wrong-place", "holes", "wrong-colour", "cut-off", "surroundings", "trained-wrong")  # as in site/src/studio/desk.ts


def reasons(v):
    """What is wrong at a spot, as chosen from the list: each one once, in the order of the list."""
    if not isinstance(v, list) or any(x not in REASONS for x in v): raise ValueError("not a reason")
    return [x for x in REASONS if x in v]


def decision(b, way, was):
    """What is stored beside a verdict: about which version, when, and for "redo" how ("clean": keep the splat and tidy it, "train": train it again;
    older ones do not say) and why (the same words as in comments). ago: it was made so many seconds before it could be sent.
    back: "Undo" puts back a decision with the time it was made, so that a version finished since still asks for another look."""
    now = time.time(); made = now - number(0, 1e8)(b.get("ago", 0), "ago")
    # Said on a device that could not reach this page, and by now decided again on another one: the later one counts.
    if "ago" in b and was.get("at", 0) > made + 2: raise No("Another device has decided about this splat since. That later decision stays.")
    at = int(min(number(1, 1e11)(b["back"], "back"), now)) if b.get("back") else int(made)
    out = {"way": way, "at": at, "when": time.strftime("%Y-%m-%d %H:%M", time.localtime(at))}
    if b["verdict"] == "redo" and b.get("how") is not None:
        if b["how"] not in ("clean", "train"): raise ValueError("not a way to redo")
        out["how"] = b["how"]
    if b["verdict"] and b.get("reasons"): out["reasons"] = reasons(b["reasons"])
    return out


# What a comment can be about besides a spot, and what the computer worked out for each scan (site/src/world/five.ts, simple.py).
PARTS = ("sphere", "path", "me", "water", "fog")


def checked(b):
    """A new comment as it will be stored. Everything that came from outside is looked at here, before any file is touched."""
    at = lambda v: [round(x, 3) for x in row(*[number(-1e6, 1e6)] * 3)(v, "a spot")]
    c = {"text": (b.get("text") or "").encode("utf8", "replace").decode().strip()[:2000], "when": time.strftime("%Y-%m-%d %H:%M")}
    # Written from the list of all scans it is about the scan as a whole: then there is no view of it.
    if "view" in b: c["view"] = {k: at(b["view"][k]) for k in ("from", "to")}
    if b.get("part") is not None:
        if b["part"] not in PARTS: raise ValueError("not a part")
        c["part"] = b["part"]
    if b.get("reasons"): c["reasons"] = reasons(b["reasons"])
    if b.get("spot"): c["spot"] = at(b["spot"])
    if b.get("photo"):
        name, x, y = (b["photo"][k] for k in ("name", "x", "y"))
        if not re.fullmatch(r"\d{4}/\d{5}\.jpg", name): raise ValueError("not a photo")
        c["photo"] = {"name": name, **{k: round(min(1, max(0, number(-1, 2)(v, k))), 4) for k, v in (("x", x), ("y", y))}}
    if b.get("key") is not None:
        if not re.fullmatch(r"[\w-]{8,40}", b["key"]): raise ValueError("not a key")
        c["key"] = b["key"]
    return c


def comment(b):
    """Save a comment or a verdict. No: it was not understood, or may not be stored."""
    id, way = (b.get("id"), b.get("way")) if isinstance(b, dict) else (None, None)
    phone = isinstance(id, str) and id not in NAMES and id in scans()
    if not isinstance(id, str) or id not in NAMES and not phone or not isinstance(way, str) or not re.fullmatch(r"[\w-]{1,80}", way): raise No("There is no such splat.")
    if phone and way != ONLINE: raise No("There is no such version.")
    new = None
    if (isinstance(b.get("text"), str) or b.get("reasons")) and "verdict" not in b:
        if not b.get("reasons") and not b["text"].strip(): raise No("The comment is empty.")
        try: new = checked(b)
        except (ValueError, KeyError, TypeError, AttributeError, IndexError, OverflowError): raise No("This comment came with a spot, a view or a photo that cannot be right.") from None
    with writing:
        all_ = notes(); mine = all_.setdefault(id, {"verdict": "", "comments": []})
        if b.get("verdict") in ("", "keep", "redo", "out"):
            if b["verdict"] and not phone and not os.path.exists(os.path.join(PREP, id, "runs", way + ".spz")): raise No("This version is no longer there.")
            try: mine["judged"] = decision(b, way, mine.get("judged") or {})
            except (ValueError, KeyError, TypeError, OverflowError, OSError): raise No("This decision came with something that cannot be right.") from None
            mine["verdict"] = b["verdict"]
        elif new:
            # Sent again because the answer was lost on the way: it is here already.
            if "key" in new and any(c.get("key") == new["key"] for c in mine["comments"]): return
            if sum(not c.get("solved") for c in mine["comments"]) >= 100 or len(mine["comments"]) >= 1000: raise No("This splat has too many comments. Mark some as solved, or delete some, then save again.")
            n = max([time.time_ns() // 1_000_000, *(c["n"] + 1 for c in mine["comments"])])
            mine["comments"].append({"n": n, "way": way, **new})
        elif isinstance(b.get("solve"), int):
            c = next((c for c in mine["comments"] if c["n"] == b["solve"]), None)
            if not c: raise No("This comment is no longer there.")
            c["solved"] = bool(b.get("on"))
        elif isinstance(b.get("remove"), int): mine["comments"] = [c for c in mine["comments"] if c["n"] != b["remove"]]
        else: raise No("There is nothing to save in this.")
        put_down(NOTES, all_)


# What Claude thought of each splat at first sight, to compare with one's own opinion. Only read here, and only sent when somebody asks for it.
OPINIONS = os.environ.get("CAMINO_OPINIONS") or os.path.join(PREP, "first-opinions.json")


def opinions():
    """{id: {grade, reason}}. The file may be missing, or be a list, or groups by id, or have those one level down."""
    try: said = read(OPINIONS)
    except (OSError, ValueError, RecursionError): return {}
    names, out = {**{n.lower(): id for id, (n, *_) in scans().items()}, **{n.lower(): id for id, n in NAMES.items()}}, {}
    text = lambda v: " ".join(str(v).split())[:300] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""
    def take(id, x):
        if not isinstance(x, dict): x = {"grade": x}
        id = str(x.get("id") or id or ""); id = id if id in NAMES or id in scans() else names.get(str(x.get("name") or id).lower())
        grade, reason = (next((t for k in keys if (t := text(x.get(k)))), "") for keys in (("grade", "verdict", "opinion"), ("reason", "why", "note", "text")))
        if id and (grade or reason): out[id] = {"grade": grade, "reason": reason}
    def walk(v, deep=0):
        if isinstance(v, list): [take(None, x) for x in v if isinstance(x, dict)]
        elif isinstance(v, dict):
            for k, x in v.items():
                if k in NAMES or k in scans() or str(k).lower() in names: take(k, x)
                elif isinstance(x, (list, dict)) and deep < 2: walk(x, deep + 1)
    walk(said)
    return out


WORK = os.path.dirname(PREP)
# How the five parts of each scan were worked out, and how sure that is: written by simple.py. Only read here.
FOUND = os.path.join(os.environ.get("CAMINO_SIMPLE_WORK") or os.path.join(WORK, "simple-parts"), "overview.json")


def found():
    """{id: {from, sure, doubts, ask}}. The file may be missing, and more may stand in it: only what is known goes out."""
    try: said = read(FOUND)["places"]
    except (OSError, ValueError, RecursionError, KeyError, TypeError): return {}
    text = lambda v: [str(x)[:400] for x in v][:9] if isinstance(v, list) else []
    of = lambda v, sort: {k: v[k] for k in PARTS if isinstance(v.get(k), sort) and not isinstance(v[k], bool)} if isinstance(v, dict) else {}
    return {id: {"from": {k: x[:400] for k, x in of(p.get("from"), str).items()}, "sure": of(p.get("sure"), (int, float)), "doubts": text(p.get("doubts")), "ask": text(p.get("ask"))} for id, p in said.items() if isinstance(p, dict)} if isinstance(said, dict) else {}


SITE = os.environ.get("CAMINO_SITE")  # a built site folder (dist), shown at /camino/
WALK = os.environ.get("CAMINO_WALK")  # the site as visitors get it (dist), shown at /walk/ with the scans of preview.py
PREVIEW = os.environ.get("CAMINO_PREVIEW") or os.path.join(WORK, "preview")
FITS = os.environ.get("CAMINO_FITS") or HERE  # the folder with anchors.json (fitted to the map) and overrides.json
SCENES = os.environ.get("CAMINO_SCENES") or os.path.join(HERE, "scenes.json")
# The built site has no scans in it. The same folders, in the same order, as SPLAT_DIRS of the site's own preview.
SCANS = [d for d in os.environ.get("CAMINO_SPLATS", "").split(";") if d] or [os.path.join(HERE, "..", "public", "splats"), os.path.join(PREP, "splats"), os.path.join(WORK, "splats"), os.path.join(WORK, "web", "splats")]
KINDS = {"html": "text/html; charset=utf-8", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "webp": "image/webp",
         "ico": "image/x-icon", "woff": "font/woff", "woff2": "font/woff2", "wasm": "application/wasm", "txt": "text/plain; charset=utf-8"}  # not mimetypes: Windows may call .js plain text


def inside(root, path):
    """The file at this address below root, or None. Nothing outside root, and no hidden files."""
    parts = path.split("/")
    if any(not x or x[0] == "." or x[-1] in ". " or re.search(r'[\\:*?"<>|\x00-\x1f]', x) for x in parts): return None
    root = os.path.realpath(root); f = os.path.realpath(os.path.join(root, *parts))
    return f if f.startswith(root + os.sep) and os.path.isfile(f) else None


def read(path, **how):
    for go in range(10):
        try:
            with open(path, encoding="utf8") as f: return json.load(f, **how)
        except FileNotFoundError: return {}
        except PermissionError:  # it is being replaced at this very moment
            if go == 9: raise
            time.sleep(.02)


def scenes():
    """How each place is shown. A damaged file is an error here, never an empty start."""
    with writing: return {"places": {}, **read(SCENES)}


READY = os.environ.get("CAMINO_READY") or os.path.join(WORK, "night", "ready")  # what the night worked out for each place; may be missing


MADE = os.environ.get("CAMINO_MADE") or os.path.join(WORK, "web", "manifest.json")  # what compress.py wrote for visitors


def ready(id):
    """What was measured and suggested for a place (night/ready), as its parts were written. Any of them may be missing or half written."""
    out = {}
    for part in ("view", "align", "details"):
        try: out[part] = read(os.path.join(READY, part, id + ".json")) or None
        except (OSError, ValueError): out[part] = None
    if not out["details"]:
        try: out["details"] = read(os.path.join(READY, "details.json")).get("places", {}).get(id)
        except (OSError, ValueError, AttributeError): pass
    try: out["identify"] = read(os.path.join(os.path.dirname(READY), "identify", "places", id + ".json")) or None
    except (OSError, ValueError): out["identify"] = None
    return out


def journey(host):
    """The site's journey.json with every finished drone splat in it, published or not, and the settings saved so far."""
    import buildings, hubs, parts
    from build_journey import chosen, indoors, merge, moved, settle, starts
    inside_, begin = indoors(), starts()
    try: cut = {i for i, d in read(MADE).items() if d.get("cut")}
    except (OSError, ValueError, AttributeError): cut = set()
    data = json.load(open(os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "journey.json"), encoding="utf8"))
    anchors, hand, said, rows = read(os.path.join(FITS, "anchors.json")), read(os.path.join(FITS, "overrides.json")).get("places", {}), scenes(), {r["id"]: r for r in splats()}
    known, talk = scans(), notes(); off = {i for i, s in known.items() if not s[2]}  # phone scans that the site was built without
    for p in data["places"]:
        r, mine, by_hand = rows.get(p["id"]), said["places"].get(p["id"], {}), dict(hand.get(p["id"], {}))
        online = {k: p[k] for k in ("position", "transform", "view", "scene", "assets", "fitted") if k in p}
        if p["id"] in off:  # here it can still be looked at, and taken back
            p.update(display="splat", assets=[{"type": "splat", "source": "luma", "url": "splats/" + os.path.basename(known[p["id"]][1])}])
        p.pop("scene", None)  # the build may hold older settings
        if p["id"] in inside_: p["scene"] = {"setting": "indoor"}
        if begin.get(p["id"]): p["scene"] = merge(p.get("scene", {}), begin[p["id"]])
        extra = {"scene": by_hand["scene"]} if "scene" in by_hand else {}
        if r:
            shown = p["display"] != "none" and p["assets"]
            p["studio"] = {"state": r["group"], "stale": r["stale"], "way": r["way"], "published": online if shown else None}
            p.pop("fitted", None); settle(p, {**r, "asset": {}}, anchors)
            # Left out on the site or not, here it can be looked at. The recommended version comes first.
            if p["display"] == "none": p["display"] = "splat" if p.get("coverage", 0) >= 300 and p.get("seconds", 0) >= 20 else "window"
            p["assets"] = [{"type": "splat", "source": "drone", "way": w["way"], "at": w["at"], "url": f"http://{host}/splat?id={p['id']}&way={w['way']}&at={w['at']}"}
                           for w in sorted(r["ways"], key=lambda w: (w["way"] != r["way"], -w["at"]))]
            extra = {k: v for k, v in by_hand.items() if k not in ("assets", "display")}
            merge(p, anchors.get("places", {}).get(p["id"], {}))
        merge(p, extra)
        parts.lay(p)
    # The rooms of one building lie beside each other. That is where they begin, so "Reset" goes back to it.
    buildings.begin(data["places"], said, read(os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "terrain.json")))
    for p in data["places"]:
        r, mine = rows.get(p["id"]), said["places"].get(p["id"], {})
        p.setdefault("studio", {})["base"] = {k: copy.deepcopy(p[k]) for k in ("view", "scene") if k in p}  # what "Reset" goes back to
        chosen(p, mine, studio=True)
        if moved(p, mine): p["studio"]["moved"] = True
        if not r and p["id"] in cut: p["studio"]["cleaned"] = True
    for path in data["paths"]:
        stops = set(path["stops"]) | {i for i, r in rows.items() if r["verdict"] != "out"} | {i for i in off if talk.get(i, {}).get("verdict") != "out"}
        path["stops"] = [p["id"] for p in data["places"] if p["id"] in stops and p["stage"] in path["stages"]]
    return hubs.lay(buildings.lay(data, said, read(os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "names.json")), say=lambda t: None, studio=True), say=lambda t: None)


# The ground a scan stands on, so that the land of the site can grow into it. Published scans have theirs in the site; the others are measured here.
MEASURE = os.environ.get("CAMINO_GROUND") or os.path.join(HERE, "..", "site", "scripts", "ground.mjs")
GROUNDS = os.path.join(os.environ.get("CAMINO_CACHE") or os.path.join(WORK, "cache"), "ground")
spots, spotting, measuring = {"at": 0, "places": {}}, threading.Lock(), threading.Lock()


def placed(again=False):
    """Every place with a finished scan, as journey() has it. Kept for some seconds, because every open page asks."""
    with spotting:
        if again or time.time() - spots["at"] > 5: spots.update(places={p["id"]: p for p in journey("")["places"] if p["studio"].get("state")}, at=time.time())
        return spots["places"]


def spot(id, way):
    """The place, the file and the folder for the ground of one version. Another training, fit or way of measuring gives another folder."""
    p = placed().get(id); w = next((a for a in p["assets"] if a["way"] == way), None) if p else None
    if not w: return None
    mark = hashlib.sha1(json.dumps(p["transform"], sort_keys=True).encode() + open(MEASURE, "rb").read()).hexdigest()[:8]
    return p, os.path.join(PREP, id, "runs", way + ".spz"), os.path.join(GROUNDS, f"{id}-{way}-{w['at']}-{mark}")


def ground(id, way, calm=False):
    """The entry for splat-info.json, measured first if it has to be (some seconds). None: there is no such version."""
    found = spot(id, way)
    if not found: placed(True); found = spot(id, way)  # it may just have been finished
    if not found: return None
    p, scan, folder = found; done = os.path.join(folder, "info.json")
    if not os.path.exists(done):
        with measuring:  # one at a time, and never in the way of the training
            if not os.path.exists(done):
                os.makedirs(folder + ".new", exist_ok=True); place = os.path.join(folder + ".new", "place.json")
                with open(place, "w", encoding="utf8") as f: json.dump({"id": id, "transform": p["transform"]}, f)
                r = subprocess.run([shutil.which("node") or "node", MEASURE, scan, place, folder + ".new"], capture_output=True, text=True, encoding="utf8", errors="replace", timeout=300,
                                   creationflags=HIDE | (0x40 if calm else 0x4000) if os.name == "nt" else 0)  # idle, or below normal when somebody is waiting
                if r.returncode: raise RuntimeError(r.stderr.strip()[-400:])
                os.replace(folder + ".new", folder)
    info = json.load(open(done, encoding="utf8"))
    info["patch"]["url"] = f"ground.bin?id={id}&way={way}&v={os.path.basename(folder)[len(id) + len(way) + 2:]}"
    return info


def measured(rows):
    """Marks the versions whose ground is known already."""
    try:
        for r in rows:
            for w in r["ways"]: f = spot(r["id"], w["way"]); w["ground"] = bool(f and os.path.exists(os.path.join(f[2], "info.json")))
    except (ValueError, KeyError, TypeError, OSError) as e: print("ground unknown", type(e).__name__, e, flush=True)  # the list itself is still right
    return rows


def measure():
    """Measures the recommended versions while nobody waits for them."""
    tried = set()
    while True:
        try:
            for id, p in list(placed().items()):
                f = spot(id, p["studio"]["way"])
                if not f or f[2] in tried or os.path.exists(os.path.join(f[2], "info.json")): continue
                tried.add(f[2])
                try: ground(id, p["studio"]["way"], calm=True)
                except (RuntimeError, OSError, subprocess.SubprocessError) as e: print("no ground for", id, e, flush=True)
                time.sleep(.5)  # let somebody who is waiting go first
        except Exception as e: print("ground", type(e).__name__, e, flush=True)
        time.sleep(60)


# Comparing the versions of a place: each one as it would be on the site, what was said about them, and which one Claude would take.
# The cut files are kept in <footage>/_work/cache/cut and can be deleted at any time.
import sys
CUT, PICKS = os.path.join(FITS, "cut.py"), os.path.join(FITS, "picks.json")
CUTS, cutting = os.path.join(os.path.dirname(GROUNDS), "cut"), threading.Lock()


def trimmed(id, way, calm=False):
    """The folder with scan.spz, one version cut to what visitors would see, and info.json. Cut first if it has to be (some seconds). None: there is no such version."""
    found = spot(id, way)
    if not found: placed(True); found = spot(id, way)
    if not found: return None
    p, scan, folder = found; folder = trim_folder(p, folder); done = os.path.join(folder, "info.json")
    if not os.path.exists(done):
        with cutting:
            if not os.path.exists(done):
                part = folder + ".new"; os.makedirs(part, exist_ok=True)
                with open(os.path.join(part, "place.json"), "w", encoding="utf8") as f: json.dump({"transform": p["transform"]}, f)
                r = subprocess.run([sys.executable, CUT, scan, os.path.join(part, "place.json"), part], capture_output=True, text=True, encoding="utf8", errors="replace", timeout=300, creationflags=HIDE | (0x40 if calm else 0x4000) if os.name == "nt" else 0)
                if r.returncode: raise RuntimeError(r.stderr.strip()[-400:])
                os.replace(part, folder)
    return folder


def trim_folder(p, ground):
    """Where it is kept. Another training, another place on the map or another way of cutting gives another folder."""
    with open(CUT, "rb") as f: mark = hashlib.sha1(json.dumps(p["transform"], sort_keys=True).encode() + f.read()).hexdigest()[:8]
    return os.path.join(CUTS, os.path.basename(ground).rsplit("-", 1)[0] + "-" + mark)


def compared(rows):
    """Adds to the list of splats what is needed to compare: points and size on the site as far as known, the answers so far, and the pick."""
    try: best = read(PICKS); best = best if isinstance(best, dict) else {}
    except (ValueError, OSError) as e: print("picks.json cannot be read", e, flush=True); best = {}
    said = notes()
    for r in rows:
        pick = best.get(r["id"]); r["pick"] = pick if isinstance(pick, dict) and isinstance(pick.get("way"), str) else None
        r["trial"] = sound(said.get(r["id"], {}).get("trial"))
        for w in r["ways"]:
            try:
                f = spot(r["id"], w["way"]); f = f and os.path.join(trim_folder(f[0], f[2]), "info.json")
                if f and os.path.exists(f): w["cut"] = read(f)
            except (ValueError, KeyError, TypeError, AttributeError, OSError) as e: print("no size for", r["id"], w["way"], type(e).__name__, e, flush=True)
    return rows


def sound(trial):
    """The answers that can be understood. A damaged one is left out here, and stays in the file."""
    name = lambda v: isinstance(v, str)
    def fine(x):
        if not isinstance(x, dict) or not name(x.get("key")): return False
        if "order" in x: return isinstance(x["order"], list) and all(isinstance(t, list) and t and all(map(name, t)) for t in x["order"])
        return name(x.get("a")) and name(x.get("b")) and x.get("win") in ("a", "b", "same")
    trial = trial if isinstance(trial, dict) else {}; log, words = trial.get("log"), trial.get("words")
    return {"log": [x for x in log if fine(x)] if isinstance(log, list) else [], "words": {k: v for k, v in words.items() if name(v)} if isinstance(words, dict) else {}}


def trim():
    """Cuts every version while nobody waits for it, so that sizes are known and switching is quick."""
    tried = set()
    while True:
        try:
            for id, p in list(placed().items()):
                for a in p["assets"]:
                    if (id, a["way"], a["at"]) in tried or a["way"].endswith("-as-on-site"): continue
                    tried.add((id, a["way"], a["at"]))
                    try: trimmed(id, a["way"], calm=True)
                    except (RuntimeError, OSError, subprocess.SubprocessError) as e: print("not cut", id, a["way"], e, flush=True)
                    time.sleep(1)
        except Exception as e: print("cut", type(e).__name__, e, flush=True)
        time.sleep(60)


def rank(b):
    """Save what was said while comparing: {id, key, order: [[way, ...], ...]} best first, {id, key, a, b, win: a|b|same}, {id, undo: key}, or {id, way, words}.

    The page works the order out from this list (site/src/studio/order.ts). Sent twice with the same key, it is stored once. No: it cannot be stored.
    """
    id = b.get("id") if isinstance(b, dict) else None
    if not isinstance(id, str) or id not in NAMES: raise No("There is no such splat.")
    def known(w):
        if not isinstance(w, str) or not re.fullmatch(r"[\w-]{1,60}", w) or w != "on-the-site" and not os.path.exists(os.path.join(PREP, id, "runs", w + ".spz")): raise No("This version is no longer there.")
        return w
    key = b.get("key", b.get("undo")); new = None
    if "words" in b:
        if not isinstance(b["words"], str): raise No("There is nothing to save in this.")
        known(b.get("way"))
    elif not isinstance(key, str) or not re.fullmatch(r"[\w-]{8,40}", key): raise No("There is nothing to save in this.")
    elif "order" in b:
        if not isinstance(b["order"], list) or not all(isinstance(t, list) and t for t in b["order"]): raise No("This order cannot be right.")
        new = {"order": [[known(w) for w in t] for t in b["order"]]}; all_ = sum(new["order"], [])
        if not 0 < len(all_) <= 60 or len(set(all_)) != len(all_): raise No("This order cannot be right.")
    elif "win" in b:
        new = {"a": known(b.get("a")), "b": known(b.get("b")), "win": b["win"], "blind": b.get("blind") is True}
        if b["win"] not in ("a", "b", "same") or b["a"] == b["b"]: raise No("This answer cannot be right.")
    elif "undo" not in b: raise No("There is nothing to save in this.")
    with writing:
        all_ = notes(); mine = all_.setdefault(id, {"verdict": "", "comments": []}); trial = mine.setdefault("trial", {}); log = trial.setdefault("log", [])
        if "words" in b:
            text = b["words"].encode("utf8", "replace").decode().strip()[:500]; trial.setdefault("words", {}).pop(b["way"], None)
            if text: trial["words"][b["way"]] = text
        elif new:
            if any(isinstance(x, dict) and x.get("key") == key for x in log): return
            log.append({"key": key, "when": time.strftime("%Y-%m-%d %H:%M"), **new}); del log[:-400]
        else: log[:] = [x for x in log if not isinstance(x, dict) or x.get("key") != key]
        put_down(NOTES, all_)


# What may be saved for a place. Each rule takes a value and its name, and returns the clean value or says what is wrong.
def number(low, high, digits=4):
    def rule(v, at):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high: raise ValueError(f"{at} must be a number from {low} to {high}")
        return round(v, digits)
    return rule


def yes(v, at):
    if not isinstance(v, bool): raise ValueError(f"{at} must be true or false")
    return v


def choice(*words):
    def rule(v, at):
        if not isinstance(v, str) or v not in words: raise ValueError(f"{at} must be one of: {', '.join(words)}")
        return v
    return rule


def words(most):
    def rule(v, at):
        v = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", v).encode("utf8", "replace").decode().strip() if isinstance(v, str) else ""
        if not 0 < len(v) <= most: raise ValueError(f"{at} must be a text of 1 to {most} letters")
        return v
    return rule


def row(*rules, rising=False):
    def rule(v, at):
        if not isinstance(v, list) or len(v) != len(rules): raise ValueError(f"{at} must be a list of {len(rules)} numbers")
        v = [r(x, f"{at}[{i}]") for i, (r, x) in enumerate(zip(rules, v))]
        if rising and not v[0] < v[1]: raise ValueError(f"{at}: the first number must be smaller than the second")
        return v
    return rule


def many(item, low, high):
    def rule(v, at):
        if not isinstance(v, list) or not low <= len(v) <= high: raise ValueError(f"{at} must be a list of {low} to {high} things")
        return [item(x, f"{at}[{i}]") for i, x in enumerate(v)]
    return rule


def group(fields, need=None):
    """need: the fields a complete thing must have. Without it, any may be missing, and null takes one away."""
    def rule(v, at):
        if not isinstance(v, dict): raise ValueError(f"{at} must be a group of settings")
        for k in v:
            if k not in fields: raise ValueError(f"{at} has no setting called {k[:40]}")
        for k in need or ():
            if k not in v: raise ValueError(f"{at}.{k} is missing")
        return {k: None if x is None and need is None else fields[k](x, f"{at}.{k}") for k, x in v.items()}
    return rule


def keys(v, at):
    v = many(group({"t": number(0, 1), "eye": SPOT, "look": SPOT, "fov": number(10, 120)}, ("t", "eye", "look")), 2, 200)(v, at)
    for i, k in enumerate(v):
        if i and k["t"] <= v[i - 1]["t"]: raise ValueError(f"{at}[{i}].t must be later than the one before")
        if max(abs(a - b) for a, b in zip(k["eye"], k["look"])) < .01: raise ValueError(f"{at}[{i}] looks at the spot it stands on")
    return v


def name_of(v, at):  # the id of a building, see buildings.py
    if not isinstance(v, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", v): raise ValueError(f"{at} must be the short name of a building")
    return v


SPOT, TURN = row(*[number(-5000, 5000)] * 3), 6.2832  # metres east, up and south of the place; a full turn
FORM = group({"kind": choice("ball", "box", "cylinder", "plane"), "at": SPOT, "size": row(*[number(.01, 5000)] * 3), "turn": row(*[number(-TURN, TURN)] * 3), "keep": yes, "off": yes}, ("kind", "at"))


def shape(v, at):  # a clean-up shape, see site/src/world/setup.ts
    v = FORM(v, at)
    if v["kind"] != "plane" and "size" not in v: raise ValueError(f"{at}.size is missing")
    return v


def colour(v, at):
    if not isinstance(v, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", v): raise ValueError(f"{at} must be a colour like #2f6f6a")
    return v.lower()


def side(v, at):
    if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v < 200: raise ValueError(f"{at} must be the number of a side")
    return v


FLAT = row(*[number(-5000, 5000)] * 2)  # metres east and south of the place
WATER = group({"kind": choice("basin", "spout", "river", "sea"), "outline": many(FLAT, 3, 200), "holes": many(many(FLAT, 3, 200), 0, 20), "open": many(side, 0, 200),
               "level": number(-200, 200), "flow": row(number(0, 5), number(-TURN, TURN)), "colour": colour, "clearness": number(.02, 60), "waves": number(0, 3),
               "spouts": many(row(number(-5000, 5000), number(-5000, 5000), number(0, 3)), 0, 3), "on": yes,
               "zones": many(group({"is": choice("sand", "surf"), "at": many(FLAT, 3, 80), "much": number(0, 1)}, ("is", "at")), 0, 12)}, ("kind", "outline", "level"))


def water(v, at):  # one water of a place, see docs/scene-settings.md
    v = WATER(v, at)
    if any(i >= len(v["outline"]) for i in v.get("open", [])): raise ValueError(f"{at}.open names a side that is not there")
    if v.get("zones") and v["kind"] != "sea": raise ValueError(f"{at}.zones are only for the sea")
    return v


DOTS = 8  # points of a path between its in and out, as many as the studio lets one make (MOST in site/src/studio/handles/parts.ts)


def looks(v, at):  # one spot for the whole path, or one for each of its points
    return many(SPOT, 2, 2 + DOTS)(v, at) if isinstance(v, list) and v and isinstance(v[0], list) else SPOT(v, at)


def each(rule):  # one number for the whole path, or one for each of its points
    return lambda v, at: many(rule, 2, 2 + DOTS)(v, at) if isinstance(v, list) else rule(v, at)


LOOK_FROM = {"azimuth": number(-TURN, TURN), "pitch": number(-1.5, 1.5), "distance": number(.1, 5000), "focus": SPOT, "turn": number(-3.1416, 3.1416)}
STAND = {k: LOOK_FROM[k] for k in ("azimuth", "pitch", "distance", "focus")}
RULES = {
    "scene": group({
        "shift": group({"east": number(-300, 300), "south": number(-300, 300), "up": number(-100, 100), "turn": number(-3.1416, 3.1416), "size": number(.2, 5)}),
        "come": group({"from": number(5, 5000), "whole": number(0, 5000), "gone": number(5, 5000), "style": choice("wave", "fade"), "seconds": number(.2, 20), "stop": number(-3000, 3000)}),
        "walk": group({**STAND, "portrait": group(STAND)}), "dan": group({"at": SPOT, "yaw": number(-TURN, TURN)}, ("at",)), "find": yes,
        "about": group({"name": words(80), "text": words(600)}), "checked": many(words(40), 0, 60),
        "setting": choice("outdoor", "indoor", "covered"), "inside": name_of, "move": choice("orbit", "path"),
        "limits": group({"yaw": row(number(-TURN, TURN), number(0, 3.1416)), "pitch": row(number(-1.5, 1.5), number(-1.5, 1.5), rising=True), "distance": row(number(.1, 5000), number(.1, 5000), rising=True)}),
        "path": group({"seconds": number(1, 600), "loop": choice("none", "repeat", "pingpong"), "keys": keys,
                       "in": SPOT, "via": many(SPOT, 0, DOTS), "out": SPOT, "look": looks, "metres": number(1, 5000), "lens": each(number(20, 90)), "blur": each(number(0, 1)), "fog": each(number(0, 1))}),
        "sphere": group({"c": SPOT, "r": number(.2, 5000)}, ("c", "r")), "me": group({"at": SPOT, "from": choice("recording", "seen", "guess"), "sure": number(0, 1)}, ("at", "from", "sure")),
        "fog": number(0, 1),
        "look": group({"exposure": number(-3, 3), "warmth": number(-1, 1), "saturation": number(0, 2), "contrast": number(.5, 2), "haze": number(0, 1), "vignette": number(0, 1), "sight": number(5, 5000), "hour": number(0, 24)}),
        "clean": group({"middle": row(number(-400, 400), number(-400, 400)), "soft": number(0, .9), "reach": number(2, 400), "haze": number(0, 1), "largest": number(.3, 3.6),
                        "loose": number(0, 1), "shapes": many(shape, 0, 40)}),
        "water": many(water, 0, 6),
        "notes": many(group({"at": SPOT, "title": words(60), "text": words(1000), "view": group(LOOK_FROM, ())}, ("at", "title")), 0, 50)}),
    "view": group({**LOOK_FROM, "fixed": yes, "portrait": group({**LOOK_FROM, "fixed": yes})})}


def whole(k, v):
    """Said whole or not at all: half a sphere means nothing, and the dots of two paths do not mix."""
    return k in ("sphere", "me") or k == "path" and isinstance(v, dict) and "in" in v


def lay(old, new):
    """new on top of old: groups field by field, null takes a field away, empty groups disappear. Only an empty list of water stays: no water here."""
    out = dict(old) if isinstance(old, dict) else {}
    for k, v in new.items():
        if isinstance(v, dict): v = lay({} if whole(k, v) else out.get(k), v)
        if v is None or v == {} or v == [] and k != "water": out.pop(k, None)
        else: out[k] = v
    return out


class Later(ValueError): """Somebody else was faster. The page takes in what is there now, and sends again."""


def settings(b, host):
    """Save how one place is shown: only the fields that were sent change. ValueError says what was wrong."""
    if not isinstance(b, dict) or not isinstance(b.get("id"), str): raise ValueError("id is missing")
    for k in b:
        if k not in ("id", "rev", "offset", *RULES): raise ValueError(f"there is no setting called {k[:40]}")
    new = {k: None if b[k] is None else RULES[k](b[k], k) for k in RULES if k in b}
    if not new: raise ValueError("nothing to save")
    if b.get("offset") is not None: SPOT(b["offset"], "offset")
    p = next((p for p in journey(host)["places"] if p["id"] == b["id"]), None)
    if not p: raise ValueError("no such place")
    with writing:
        all_ = {"places": {}, **read(SCENES)}; old = all_["places"].get(b["id"], {})
        if "rev" in b and b["rev"] != old.get("rev", 0): raise Later("Another device saved at the same moment. Please save once more.")
        # Points count from where the scan stands now: what is there already moves along, and so does what a page sends that was opened before a new training.
        from build_journey import carry, moved
        here_ = p.get("transform", {}).get("offset"); again, seat = moved(p, old), old.get("seat") or {}
        old = carry(old, seat.get("offset"), here_); new = carry(new, b.get("offset"), here_)
        mine = lay(old, new); scene = mine.get("scene", {})
        if way := scene.get("path"):
            if ("in" in way) != ("out" in way): raise ValueError("scene.path needs both in and out")
            if "in" not in way and not {"seconds", "keys"} <= way.keys(): raise ValueError("scene.path needs both seconds and keys")
            if "in" in way and way.get("look") and isinstance(way["look"][0], list) and len(way["look"]) != 2 + len(way.get("via", [])): raise ValueError("scene.path.look needs one spot for each point of the path")
            for k in ("lens", "blur", "fog"):
                if isinstance(way.get(k), list) and len(way[k]) != 2 + len(way.get("via", [])): raise ValueError(f"scene.path.{k} needs one number for each point of the path")
        if scene.get("move") == "path" and "keys" not in scene.get("path", {}): raise ValueError("scene.move is path, but there is no path yet")
        if mine.keys() & RULES.keys():
            # Where the scan stood then. look: it was placed again, and none of its views and points has been chosen anew since.
            said = new.get("scene") or {}; fresh = new.get("view") or {"path", "notes", "walk", "dan", "water", "sphere", "me"} & said.keys() or "shapes" in (said.get("clean") or {})
            mine["seat"] = {"position": p["position"][:2], "offset": here_, **({"look": True} if again and not fresh else {})}
            all_["places"][b["id"]] = {**mine, "rev": time.time_ns() // 1000000, "saved": time.strftime("%Y-%m-%d %H:%M")}
        else: all_["places"].pop(b["id"], None)
        put_down(SCENES, all_, keep=True)
    return all_["places"].get(b["id"], {})


def on_map(v, at):  # a house of OpenStreetMap
    if not isinstance(v, str) or not re.fullmatch(r"[nwr][0-9]{1,15}", v): raise ValueError(f"{at} must be a house of the map")
    return v


# What can be answered about a building. Anything may be missing, and null takes an answer away.
BUILDING = group({"name": words(80), "the": yes, "named": yes, "osm": on_map, "at": row(number(-180, 180, 7), number(-90, 90, 7)), "order": many(name_of, 0, 40)})


def building(b, host):
    """Save what was answered about one building. It has its own `rev`, so that it does not get in the way of the settings of its rooms.
    homes: {scan: building it was made in, or null for what buildings.json says}. All of it is saved at the same moment, or nothing."""
    import buildings
    if not isinstance(b, dict) or not b.keys() <= {"id", "rev", "homes", "set"}: raise ValueError("only id, rev, homes and set belong here")
    id, new, homes = name_of(b.get("id"), "id"), BUILDING(b.get("set") or {}, "set"), b.get("homes") or {}
    if not isinstance(homes, dict) or not new and not homes: raise ValueError("nothing to save")
    data = journey(host); there = {p["id"]: p for p in data["places"]}; taken = there.keys() | {s["id"] for s in data["stages"] + data.get("hubs", []) + [v for q in data["paths"] for v in q.get("visits", []) if "id" in v]}
    if id in taken: raise ValueError("a place, a day or a town has this short name already")
    for r, home in homes.items():
        if r not in there: raise ValueError("no such place")
        if home is not None and name_of(home, "homes") in taken: raise ValueError("a place, a day or a town has this short name already")
    with writing:
        all_ = {"places": {}, **read(SCENES)}; every = dict(all_.get("buildings") or {}); old = every.get(id, {})
        if "rev" in b and b["rev"] != old.get("rev", 0): raise Later("Another device saved at the same moment. Please save once more.")
        stamp = {"rev": time.time_ns() // 1000000, "saved": time.strftime("%Y-%m-%d %H:%M")}
        mine = {k: v for k, v in {**old, **new}.items() if v is not None and k not in stamp}
        by_hand = next((q for q in buildings.read(buildings.HAND).get("buildings", []) if q["id"] == id), {})
        if mine.get("named") and not mine.get("name") and not by_hand.get("name"): raise ValueError("a building without a name cannot be confirmed")
        if mine: every[id] = {**mine, **stamp}
        else: every.pop(id, None)
        for r, home in homes.items():
            q = dict(all_["places"].get(r, {})); scene = {k: v for k, v in q.get("scene", {}).items() if k != "inside"}
            if home: scene["inside"] = home
            if scene: q["scene"] = scene
            else: q.pop("scene", None)
            if not q.keys() & RULES.keys(): all_["places"].pop(r, None); continue
            q.setdefault("seat", {"position": there[r]["position"][:2], "offset": there[r].get("transform", {}).get("offset")})
            all_["places"][r] = {**q, **stamp}
        all_.pop("buildings", None)
        if every: all_["buildings"] = every
        put_down(SCENES, all_, keep=True)
    now = journey(host); rooms = {p["id"]: p for p in now["places"] if p.get("inside")}
    return {"answers": every, "buildings": now["buildings"], "inside": {i: p["inside"] for i, p in rooms.items()},
            "base": {i: p["studio"]["base"] for i, p in rooms.items()}, "places": {r: all_["places"].get(r, {}) for r in homes}}


HOME = ipaddress.ip_network(os.environ.get("PROGRESS_NETWORK", "192.168.0.0/16"))  # who may look, besides this computer


try: import bring
except ImportError: bring = None  # a copy of this page without it


class Page(BaseHTTPRequestHandler):
    timeout = 20

    def allowed(self):
        who, host = ipaddress.ip_address(self.client_address[0]), self.headers.get("Host", "").rsplit(":", 1)[0]
        ok = (who.is_loopback or who in HOME) and (host == "localhost" or re.fullmatch(r"[\d.]+", host))  # only by address, so no other website can pose as this one
        if not ok: self.send_error(403)
        return ok

    def reply(self, body, kind="text/plain", code=200, keep=False):
        self.send_response(code if body else 404); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body or b"")))
        self.send_header("Cache-Control", "max-age=86400" if keep else "no-store"); self.end_headers()
        try: self.wfile.write(body or b"")
        except OSError: pass

    def file(self, path, kind, keep="max-age=86400"):
        try: f = open(path, "rb")
        except OSError: return self.reply(None)
        with f:
            s = os.fstat(f.fileno()); size, tag = s.st_size, f'"{s.st_size:x}-{s.st_mtime_ns:x}"'; start, end, code = 0, size - 1, 200
            m = re.fullmatch(r"bytes=([0-9]{0,15})-([0-9]{0,15})", self.headers.get("Range", ""))
            if self.headers.get("If-None-Match") == tag: code = 304
            elif m and (m[1] or m[2]) and self.headers.get("If-Range", tag) == tag and not (m[1] and m[2] and int(m[2]) < int(m[1])):  # one piece; anything odder gets the whole file
                start = int(m[1]) if m[1] else max(0, size - int(m[2])) if int(m[2]) else size
                if m[1] and m[2]: end = min(int(m[2]), end)
                code = 206 if start < size else 416
            left = end - start + 1 if code in (200, 206) else 0
            self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Accept-Ranges", "bytes"); self.send_header("ETag", tag); self.send_header("Cache-Control", keep)
            if code != 304: self.send_header("Content-Length", str(left))
            if code in (206, 416): self.send_header("Content-Range", f"bytes {start}-{end}/{size}" if left else f"bytes */{size}")
            self.end_headers()
            try:
                f.seek(start)
                while left > 0 and (piece := f.read(min(left, 1 << 18))): self.wfile.write(piece); left -= len(piece)
            except OSError: pass

    def told(self, make):
        """Answer with what make() returns, as JSON. What was wrong is said in plain words, for the page to show."""
        try: body, code = make(), 200
        except (ValueError, KeyError, TypeError, AttributeError, OSError, RecursionError) as e:
            print(self.path, type(e).__name__, e, flush=True)
            body, code = {"error": "A file with the saved notes, settings or places could not be read. Nothing was changed."}, 500
        self.reply(json.dumps(body, ensure_ascii=False).encode("utf8", "replace"), "application/json", code)

    def camino(self, path):
        """The built site. Everything in it is asked for relative to /camino/."""
        if path == "data/journey.json": return self.told(lambda: journey(self.headers["Host"]))
        if path.startswith("splats/"): f = next((f for d in SCANS if "/" not in path[7:] and (f := inside(d, path[7:]))), None)
        else: f = SITE and inside(SITE, path or "index.html")
        if not f: return self.reply(None)
        # Only names with a fingerprint in them can be kept for good; the rest is asked about each time and mostly answered with "unchanged".
        self.file(f, KINDS.get(f.rsplit(".", 1)[-1].lower(), "application/octet-stream"), "max-age=31536000, immutable" if re.fullmatch(r"assets/.+-[\w-]{8}\.\w+", path) else "no-cache")

    def walk(self, path):
        """The site as visitors get it, with the finished scans of preview.py laid over it. Its other files are private."""
        roots = ([PREVIEW] if path.startswith(("splats/", "data/")) else []) + ([WALK] if WALK else [])
        f = next((f for d in roots if (f := inside(d, path or "index.html"))), None)
        if not f and path.startswith("splats/") and "/" not in path[7:]: f = next((f for d in SCANS if (f := inside(d, path[7:]))), None)
        if not f: return self.reply(None)
        self.file(f, KINDS.get(f.rsplit(".", 1)[-1].lower(), "application/octet-stream"), "max-age=31536000, immutable" if re.fullmatch(r"assets/.+-[\w-]{8}\.\w+", path) else "no-cache")

    def ground(self, id, way):
        try: body, code = ground(id, way), 200
        except (RuntimeError, ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as e:
            print("no ground for", id, way, type(e).__name__, e, flush=True); body, code = {"error": "The ground of this splat could not be measured."}, 500
        self.reply(json.dumps(body or {"error": "There is no such version."}).encode(), "application/json", code if body else 404)

    def cut(self, id, way):
        try: folder = trimmed(id, way)
        except (RuntimeError, ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as e:
            print("not cut", id, way, type(e).__name__, e, flush=True); return self.reply(b"This version could not be cut to what the site shows.", code=500)
        self.file(os.path.join(folder, "scan.spz"), "application/octet-stream") if folder else self.reply(None)

    def do_GET(self):
        if not self.allowed(): return
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query, keep_blank_values=True).items()}; id = q.get("id", "")
        if u.path in ("/", "/overview"):  # finished splats open in the real site, if there is one here; /view stays for comparing
            page = NIGHT if u.path == "/" and os.path.exists(STATE) else PAGE
            self.reply((page.replace("href=view>", "href=camino/>").replace("'view?id='", "'camino/?id='") if SITE and inside(SITE, "index.html") else page).encode(), "text/html; charset=utf-8")
        elif u.path == "/night": self.reply(night(q.get("seen")), "application/json")
        elif u.path == "/state": self.reply(state(), "application/json")
        elif u.path == "/pic" and id in NAMES: self.reply(picture(id, "big" in q, "plain" in q), "image/jpeg")
        elif u.path == "/view" and SITE and inside(SITE, "index.html") and "old" not in q:  # old links and bookmarks: the one viewer that knows the details
            self.send_response(302); self.send_header("Location", "/camino/" + ("?" + u.query if u.query else "")); self.send_header("Content-Length", "0"); self.end_headers()
        elif u.path == "/view": self.file(os.path.join(HERE, os.environ.get("PROGRESS_VIEW") or "viewer.html"), "text/html; charset=utf-8")
        elif u.path == "/splats": self.reply(json.dumps(compared(measured(splats()))).encode(), "application/json")
        elif u.path == "/phones": self.told(phones)
        elif u.path == "/opinions": self.told(opinions)
        elif u.path == "/found": self.told(found)
        elif u.path == "/ground" and id in NAMES and re.fullmatch(r"[\w-]{1,80}", q.get("way", "")): self.ground(id, q["way"])
        elif u.path == "/ground.bin" and id in NAMES and re.fullmatch(r"[\w-]{1,80}", q.get("way", "")) and re.fullmatch(r"[0-9]{1,12}-[0-9a-f]{8}", q.get("v", "")):
            self.file(os.path.join(GROUNDS, f"{id}-{q['way']}-{q['v']}", "patch.bin"), "application/octet-stream", "max-age=31536000, immutable")
        elif u.path == "/splat" and id in NAMES and re.fullmatch(r"[\w-]{1,80}", q.get("way", "")): self.file(os.path.join(PREP, id, "runs", q["way"] + ".spz"), "application/octet-stream")
        elif u.path == "/cut" and id in NAMES and re.fullmatch(r"[\w-]{1,80}", q.get("way", "")): self.cut(id, q["way"])
        elif u.path == "/cameras" and id in NAMES: self.reply(cameras(id), "application/json")
        elif u.path == "/about" and id in NAMES: self.reply(about(id), "application/json")
        elif u.path == "/photo" and id in NAMES: self.reply(photo(id, q.get("name", ""), 256 if q.get("w") == "256" else 2400), "image/jpeg", keep=True)
        elif u.path[:5] == "/lib/" and u.path[5:] in LIB: self.file(os.path.join(NODE, LIB[u.path[5:]]), "text/javascript")
        elif u.path == "/scenes": self.told(scenes)
        elif u.path == "/houses" and re.fullmatch(r"[a-z0-9-]{1,80}", id or ""):  # names that nobody has confirmed: never in the public site
            import buildings; self.told(lambda: buildings.suggest(id))
        elif u.path == "/bring" and bring: self.reply(bring.page(), "text/html; charset=utf-8")
        elif u.path == "/bring/have" and bring: self.told(lambda: bring.ask(q))
        elif u.path == "/ready" and re.fullmatch(r"[a-z0-9-]{1,80}", id or ""): self.told(lambda: ready(id))
        elif u.path == "/camino":  # the site's own addresses only work below a folder
            self.send_response(302); self.send_header("Location", "/camino/" + ("?" + u.query if u.query else "")); self.send_header("Content-Length", "0"); self.end_headers()
        elif u.path[:8] == "/camino/": self.camino(unquote(u.path[8:]))
        elif u.path == "/walk": self.send_response(302); self.send_header("Location", "/walk/"); self.send_header("Content-Length", "0"); self.end_headers()
        elif u.path[:6] == "/walk/": self.walk(unquote(u.path[6:]))
        else: self.reply(None)

    def do_POST(self):
        if not self.allowed(): return
        size = self.headers.get("Content-Length") or ""; size = int(size) if re.fullmatch(r"[0-9]{1,9}", size) else 0
        if self.path in ("/scenes", "/building"): return self.save(size)
        if self.path.startswith("/bring?") and bring: return self.bring(size)
        if self.path not in ("/comment", "/rank") or self.headers.get("Content-Type") != "application/json" or not 0 < size < 20000: return self.reply(b"no", code=400)
        try: body = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError): return self.reply(b"That is not JSON.", code=400)
        except OSError: return
        try: (rank if self.path == "/rank" else comment)(body)
        except No as e: return self.reply(str(e).encode(), code=400)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            print("comment not saved", type(e).__name__, e, flush=True); return self.reply(b"The file with the comments could not be read or written. Nothing was changed.", code=500)
        self.reply(b"saved")

    def bring(self, size):
        """A piece of a video from the phone, see bring.py. No other website can send this kind without asking first."""
        if self.headers.get("Content-Type") != "application/octet-stream" or not 0 < size <= bring.PIECE: return self.reply(b"no", code=400)
        try: body = self.rfile.read(size)
        except OSError: return
        if len(body) == size: self.told(lambda: bring.take({k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}, body))

    def save(self, size):
        said = lambda code, **x: self.reply(json.dumps(x).encode(), "application/json", code)
        if self.headers.get("Content-Type") != "application/json" or not 0 < size < 200000: return said(400, error="Send the settings of one place as JSON, less than 200 kB.")
        try: body = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError): return said(400, error="That is not JSON.")
        except OSError: return
        try: scenes(), notes()  # a damaged file is not the sender's mistake
        except (ValueError, OSError): return said(500, error="The saved settings or comments could not be read. Nothing was changed.")
        try: now = (settings if self.path == "/scenes" else building)(body, self.headers["Host"])
        except Later as e: return said(409, error=str(e))
        except ValueError as e: return said(400, error=str(e))
        except (OSError, KeyError, TypeError, AttributeError) as e: print("settings not saved", type(e).__name__, e, flush=True); return said(500, error="The settings could not be saved. Nothing was changed.")
        said(200, id=body["id"], **now)

    def log_message(self, *_): pass


if __name__ == "__main__":
    print(f"http://localhost:{PORT}", flush=True)
    if SITE: threading.Thread(target=measure, daemon=True).start(); threading.Thread(target=trim, daemon=True).start()
    ThreadingHTTPServer.request_queue_size = 128  # a page of the site asks for many files at once; with the usual 5 some would be turned away
    ThreadingHTTPServer(("0.0.0.0", PORT), Page).serve_forever()
