"""A page that shows what the drone processing is doing: http://localhost:5230

    python pipeline/progress.py

Reads the files that prepare.py and train_ready.py write, so it can be opened and closed at any time. Finished
splats can be looked at and commented on at /view, or in the real site at /camino/ when CAMINO_SITE names a built site
folder. All it writes: the comments (<footage>/_work/prep/comments.json), how each place is shown (scenes.json here,
see docs/scene-settings.md) and the measured ground of the splats (<footage>/_work/cache/ground, can be deleted at any time).
Answers this computer and the home network only.
"""
import copy, glob, hashlib, io, ipaddress, json, os, re, shutil, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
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
            saved.update(state=json.dumps({"now": n, "places": rows, "recipe": recipe, "ahead": ahead(rows, recipe), "activity": activity(), "born": BORN, "viewable": bool(glob.glob(os.path.join(PREP, "drone-*", "runs", "*.spz")))}).encode(), at=time.time())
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
$('#ahead').innerHTML='<h3>Next</h3><ul>'+[s.places.some(p=>p.state=='photos ready'||p.state=='waiting')?'Line up the remaining places, then retry the weak ones':'',s.recipe?'':`Compare ${h.recipes} training recipes on one place${h.tested?`, ${h.tested} done`:''}`,h.next.length?`Train, strongest first: <b>${h.next.map(esc).join(', ')}</b>`:'',h.hours?`About ${h.hours} hours of training left, ${h.each} min per place`:'Time left: known once the first places are trained'].filter(Boolean).map(x=>`<li>${x}</li>`).join('')+'</ul>'
$('#log').innerHTML='<h3>Just happened</h3><ul>'+s.activity.map(([a,b])=>`<li>${a?`<b>${esc(a)}</b> `:''}${esc(b)}</li>`).join('')+'</ul>'
$('#look').hidden=!s.viewable;const P=s.places,c=f=>P.filter(f).length,total=c(p=>p.state!='left out')
const now=JSON.stringify(P)+s.recipe;if(now==last)return;last=now
$('#steps').innerHTML=[['Photos picked',c(p=>p.photos&&p.state!='left out')],['Lined up',c(p=>p.share>=.85&&p.state!='left out')],['Trained',c(p=>p.state=='trained')]].map(([t,k])=>`<span><b>${k} of ${total}</b><span class=soft>${t}</span></span>`).join('')
$('#grid').innerHTML=P.map(p=>`<button class="p ${p.state.split(' ')[0]}" data-id="${p.id}">${p.pic?`<img loading=lazy alt="" src="pic?id=${p.id}&v=${p.pic}">`:'<div class=none></div>'}<div class=t>${esc(p.name)}<small>${say(p)}</small></div></button>`).join('')}
$('#grid').onclick=e=>{const b=e.target.closest('.p');if(b?.classList.contains('trained'))return location.href='view?id='+b.dataset.id;if(b?.querySelector('img')){$('#d img').src='pic?big=1&id='+b.dataset.id;$('#d').showModal()}}
tick();setInterval(tick,3000)</script></html>"""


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
        ways = sorted((w for i, w in out if i == id), key=lambda w: w["at"]); where = load(id, "result.json") or seat(id, ways[-1]["way"])
        if not where: continue
        chosen, mine = load("recipe.json").get("recipe"), said.get(id, {})
        way = next((w for w in ways if w["way"] == chosen), ways[-1]); verdict = mine.get("verdict", "")
        # A verdict is about the version that was on screen. If a newer one is recommended now, the place needs another look.
        stale = verdict in ("keep", "redo") and way["at"] > mine.get("judged", {}).get("at", 0)
        rows.append({"id": id, "name": NAMES[id], "ways": ways, "way": way["way"], "position": where["position"], "transform": where["transform"], "view": where["view"], "verdict": verdict, "judged": mine.get("judged"),
                     "group": "look" if stale or not verdict else verdict, "stale": stale, "comments": mine.get("comments", [])})
    return sorted(rows, key=lambda p: -p["ways"][-1]["at"])


seats = {}


def seat(id, way):
    """Where to look from, for a place that only has test runs so far."""
    if id not in seats:
        try:
            from build_journey import read_srt
            from run_place import describe
            root = os.path.dirname(os.path.dirname(PREP)); flights = [read_srt(os.path.join(root, c + ".SRT"))[0] for c in load(id, "frames.json")["clips"]]
            seats[id] = describe(os.path.join(PREP, id, "runs", way, way + ".ply"), os.path.join(PREP, id, "sets", "every-1", "sparse", "0", "gauge.txt"), [f for f in flights if f])
        except (Exception, SystemExit) as e: print("no view for", id, e, flush=True); return None
    return seats[id]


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


def checked(b):
    """A new comment as it will be stored. Everything that came from outside is looked at here, before any file is touched."""
    at = lambda v: [round(x, 3) for x in row(*[number(-1e6, 1e6)] * 3)(v, "a spot")]
    c = {"text": b["text"].encode("utf8", "replace").decode().strip()[:2000], "view": {k: at(b["view"][k]) for k in ("from", "to")}, "when": time.strftime("%Y-%m-%d %H:%M")}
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
    if not isinstance(id, str) or id not in NAMES or not isinstance(way, str) or not re.fullmatch(r"[\w-]{1,40}", way): raise No("There is no such splat.")
    new = None
    if isinstance(b.get("text"), str) and "verdict" not in b:
        if not b["text"].strip(): raise No("The comment is empty.")
        try: new = checked(b)
        except (ValueError, KeyError, TypeError, AttributeError, IndexError, OverflowError): raise No("This comment came with a spot, a view or a photo that cannot be right.") from None
    with writing:
        all_ = notes(); mine = all_.setdefault(id, {"verdict": "", "comments": []})
        if b.get("verdict") in ("", "keep", "redo", "out"):
            if not os.path.exists(os.path.join(PREP, id, "runs", way + ".spz")): raise No("This version is no longer there.")
            mine["verdict"], mine["judged"] = b["verdict"], {"way": way, "at": int(time.time()), "when": time.strftime("%Y-%m-%d %H:%M")}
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


WORK = os.path.dirname(PREP)
SITE = os.environ.get("CAMINO_SITE")  # a built site folder (dist), shown at /camino/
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


def read(path):
    for go in range(10):
        try:
            with open(path, encoding="utf8") as f: return json.load(f)
        except FileNotFoundError: return {}
        except PermissionError:  # it is being replaced at this very moment
            if go == 9: raise
            time.sleep(.02)


def scenes():
    """How each place is shown. A damaged file is an error here, never an empty start."""
    with writing: return {"places": {}, **read(SCENES)}


def journey(host):
    """The site's journey.json with every finished drone splat in it, published or not, and the settings saved so far."""
    from build_journey import approved, merge, moved, settle
    data = json.load(open(os.path.join(SITE or os.path.join(HERE, "..", "site", "public"), "data", "journey.json"), encoding="utf8"))
    anchors, hand, said, rows = read(os.path.join(FITS, "anchors.json")), read(os.path.join(FITS, "overrides.json")).get("places", {}), scenes(), {r["id"]: r for r in splats()}
    for p in data["places"]:
        r, mine, by_hand = rows.get(p["id"]), said["places"].get(p["id"], {}), dict(hand.get(p["id"], {}))
        online = {k: p[k] for k in ("position", "transform", "view", "scene", "assets", "fitted") if k in p}
        p.pop("scene", None)  # the build may hold older settings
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
        p.setdefault("studio", {})["base"] = {k: copy.deepcopy(p[k]) for k in ("view", "scene") if k in p}  # what "Reset" goes back to
        merge(p, approved(said)["places"].get(p["id"], {}))
        if moved(p, mine): p["studio"]["moved"] = True
    for path in data["paths"]:
        stops = set(path["stops"]) | {i for i, r in rows.items() if r["verdict"] != "out"}
        path["stops"] = [p["id"] for p in data["places"] if p["id"] in stops and p["stage"] in path["stages"]]
    return data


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


# What may be saved for a place. Each rule takes a value and its name, and returns the clean value or says what is wrong.
def number(low, high):
    def rule(v, at):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high: raise ValueError(f"{at} must be a number from {low} to {high}")
        return round(v, 4)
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


SPOT, TURN = row(*[number(-5000, 5000)] * 3), 6.2832  # metres east, up and south of the place; a full turn
LOOK_FROM = {"azimuth": number(-TURN, TURN), "pitch": number(-1.5, 1.5), "distance": number(.1, 5000), "focus": SPOT, "turn": number(-3.1416, 3.1416)}
RULES = {
    "scene": group({
        "setting": choice("outdoor", "indoor", "covered"), "move": choice("orbit", "path"),
        "limits": group({"yaw": row(number(-TURN, TURN), number(0, 3.1416)), "pitch": row(number(-1.5, 1.5), number(-1.5, 1.5), rising=True), "distance": row(number(.1, 5000), number(.1, 5000), rising=True)}),
        "path": group({"seconds": number(1, 600), "loop": choice("none", "repeat", "pingpong"), "keys": keys}),
        "look": group({"exposure": number(-3, 3), "warmth": number(-1, 1), "saturation": number(0, 2), "contrast": number(.5, 2), "haze": number(0, 1), "vignette": number(0, 1)}),
        "clean": group({"reach": number(10, 400), "haze": number(0, 1), "largest": number(.3, 3.6)}),
        "notes": many(group({"at": SPOT, "title": words(60), "text": words(1000), "view": group(LOOK_FROM, ())}, ("at", "title")), 0, 50)}),
    "view": group({**LOOK_FROM, "fixed": yes, "portrait": group({**LOOK_FROM, "fixed": yes})})}


def lay(old, new):
    """new on top of old: groups field by field, null takes a field away, empty groups disappear."""
    out = dict(old) if isinstance(old, dict) else {}
    for k, v in new.items():
        if isinstance(v, dict): v = lay(out.get(k), v)
        if v is None or v == {} or v == []: out.pop(k, None)
        else: out[k] = v
    return out


def settings(b, host):
    """Save how one place is shown: only the fields that were sent change. ValueError says what was wrong."""
    if not isinstance(b, dict) or not isinstance(b.get("id"), str): raise ValueError("id is missing")
    for k in b:
        if k not in ("id", *RULES): raise ValueError(f"there is no setting called {k[:40]}")
    new = {k: None if b[k] is None else RULES[k](b[k], k) for k in RULES if k in b}
    if not new: raise ValueError("nothing to save")
    p = next((p for p in journey(host)["places"] if p["id"] == b["id"]), None)
    if not p: raise ValueError("no such place")
    with writing:
        all_ = {"places": {}, **read(SCENES)}; old = all_["places"].get(b["id"], {}); mine = lay(old, new); scene = mine.get("scene", {})
        if "path" in scene and not {"seconds", "keys"} <= scene["path"].keys(): raise ValueError("scene.path needs both seconds and keys")
        if scene.get("move") == "path" and "path" not in scene: raise ValueError("scene.move is path, but there is no path yet")
        if mine.keys() & RULES.keys():
            # Where the scan stood when these spots were chosen, to notice when it is placed again.
            if "seat" not in old or new.get("view") or {"limits", "path", "notes"} & (new.get("scene") or {}).keys(): mine["seat"] = {"position": p["position"][:2], "offset": p.get("transform", {}).get("offset")}
            all_["places"][b["id"]] = {**mine, "saved": time.strftime("%Y-%m-%d %H:%M")}
        else: all_["places"].pop(b["id"], None)
        put_down(SCENES, all_, keep=True)
    return all_["places"].get(b["id"], {})


HOME = ipaddress.ip_network(os.environ.get("PROGRESS_NETWORK", "192.168.0.0/16"))  # who may look, besides this computer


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

    def ground(self, id, way):
        try: body, code = ground(id, way), 200
        except (RuntimeError, ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as e:
            print("no ground for", id, way, type(e).__name__, e, flush=True); body, code = {"error": "The ground of this splat could not be measured."}, 500
        self.reply(json.dumps(body or {"error": "There is no such version."}).encode(), "application/json", code if body else 404)

    def do_GET(self):
        if not self.allowed(): return
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query, keep_blank_values=True).items()}; id = q.get("id", "")
        if u.path == "/":  # finished splats open in the real site, if there is one here; /view stays for comparing
            self.reply((PAGE.replace("href=view>", "href=camino/>").replace("'view?id='", "'camino/?id='") if SITE and inside(SITE, "index.html") else PAGE).encode(), "text/html; charset=utf-8")
        elif u.path == "/state": self.reply(state(), "application/json")
        elif u.path == "/pic" and id in NAMES: self.reply(picture(id, "big" in q, "plain" in q), "image/jpeg")
        elif u.path == "/view": self.file(os.path.join(HERE, os.environ.get("PROGRESS_VIEW") or "viewer.html"), "text/html; charset=utf-8")
        elif u.path == "/splats": self.reply(json.dumps(measured(splats())).encode(), "application/json")
        elif u.path == "/ground" and id in NAMES and re.fullmatch(r"[\w-]{1,40}", q.get("way", "")): self.ground(id, q["way"])
        elif u.path == "/ground.bin" and id in NAMES and re.fullmatch(r"[\w-]{1,40}", q.get("way", "")) and re.fullmatch(r"[0-9]{1,12}-[0-9a-f]{8}", q.get("v", "")):
            self.file(os.path.join(GROUNDS, f"{id}-{q['way']}-{q['v']}", "patch.bin"), "application/octet-stream", "max-age=31536000, immutable")
        elif u.path == "/splat" and id in NAMES and re.fullmatch(r"[\w-]{1,40}", q.get("way", "")): self.file(os.path.join(PREP, id, "runs", q["way"] + ".spz"), "application/octet-stream")
        elif u.path == "/cameras" and id in NAMES: self.reply(cameras(id), "application/json")
        elif u.path == "/about" and id in NAMES: self.reply(about(id), "application/json")
        elif u.path == "/photo" and id in NAMES: self.reply(photo(id, q.get("name", ""), 256 if q.get("w") == "256" else 2400), "image/jpeg", keep=True)
        elif u.path[:5] == "/lib/" and u.path[5:] in LIB: self.file(os.path.join(NODE, LIB[u.path[5:]]), "text/javascript")
        elif u.path == "/scenes": self.told(scenes)
        elif u.path == "/camino":  # the site's own addresses only work below a folder
            self.send_response(302); self.send_header("Location", "/camino/" + ("?" + u.query if u.query else "")); self.send_header("Content-Length", "0"); self.end_headers()
        elif u.path[:8] == "/camino/": self.camino(unquote(u.path[8:]))
        else: self.reply(None)

    def do_POST(self):
        if not self.allowed(): return
        size = self.headers.get("Content-Length") or ""; size = int(size) if re.fullmatch(r"[0-9]{1,9}", size) else 0
        if self.path == "/scenes": return self.save(size)
        if self.path != "/comment" or self.headers.get("Content-Type") != "application/json" or not 0 < size < 20000: return self.reply(b"no", code=400)
        try: body = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError): return self.reply(b"That is not JSON.", code=400)
        except OSError: return
        try: comment(body)
        except No as e: return self.reply(str(e).encode(), code=400)
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
            print("comment not saved", type(e).__name__, e, flush=True); return self.reply(b"The file with the comments could not be read or written. Nothing was changed.", code=500)
        self.reply(b"saved")

    def save(self, size):
        said = lambda code, **x: self.reply(json.dumps(x).encode(), "application/json", code)
        if self.headers.get("Content-Type") != "application/json" or not 0 < size < 200000: return said(400, error="Send the settings of one place as JSON, less than 200 kB.")
        try: body = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError): return said(400, error="That is not JSON.")
        except OSError: return
        try: scenes(), notes()  # a damaged file is not the sender's mistake
        except (ValueError, OSError): return said(500, error="The saved settings or comments could not be read. Nothing was changed.")
        try: now = settings(body, self.headers["Host"])
        except ValueError as e: return said(400, error=str(e))
        except (OSError, KeyError, TypeError, AttributeError) as e: print("settings not saved", type(e).__name__, e, flush=True); return said(500, error="The settings could not be saved. Nothing was changed.")
        said(200, id=body["id"], **now)

    def log_message(self, *_): pass


if __name__ == "__main__":
    print(f"http://localhost:{PORT}", flush=True)
    if SITE: threading.Thread(target=measure, daemon=True).start()
    ThreadingHTTPServer.request_queue_size = 128  # a page of the site asks for many files at once; with the usual 5 some would be turned away
    ThreadingHTTPServer(("0.0.0.0", PORT), Page).serve_forever()
