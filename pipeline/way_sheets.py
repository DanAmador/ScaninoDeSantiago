"""Pictures of the way past every scan: six along it, two as on a phone, and a map from above with where it was recorded (blue), the old
way (orange) and the new one (green in, red out). Processor only.

    python pipeline/way_sheets.py <out> [<old simple.json>] [ids]     with the Python of simple.py; reads CAMINO_SIMPLE"""
import json, os, subprocess, sys, tempfile
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import simple as S, orbit as O, parts as P
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw
W, L = S.W, S.L
WIDE, HIGH, MAP, TALL = 336, 192, 390, 176     # one wide picture, the map, and the width of an upright one


def eyes_of(p, world):
    """Where the phone or the drone was, and the file of the scan."""
    if p["id"].startswith("drone-"): v = W.Scan(p["id"], world); return v.eye, W.splat_of(p["id"]), v.r["transform"]
    t = p["transform"]; name = os.path.basename(p["assets"][0]["url"]); f = next(q for d in ("studio/public/splats", "prep/splats", "splats") if os.path.exists(q := os.path.join(S.WORK, d, name)))
    return t["scale"] * np.array(S.load(S.poses(p))["c2w"], float)[:, :3, 3] @ W.matrix(t["rotation"]).T + t["offset"], f, t


def sheet(id, places, world, was, now, out):
    p, q = places[id], now[id]; eyes, spz, t = eyes_of(p, world); way = P.seated(q["scene"], q["seat"], t); path = way["path"]; pts = [path["in"], *path["via"], path["out"]]; mid = way["sphere"]["c"]
    looks = path["look"] if isinstance(path["look"][0], list) else [path["look"]] * len(pts); e, l = O.curve(pts, looks, 61); old = None
    if id in was: o = P.seated(was[id]["scene"], was[id]["seat"], t)["path"]; k = o["look"] if isinstance(o["look"][0], list) else [o["look"]] * (2 + len(o["via"])); old = O.curve([o["in"], *o["via"], o["out"]], k, 61)[0]; before = O.degrees([o["in"], *o["via"], o["out"]], k)
    st = p.get("stand") or {}; wide = st.get("wide") or {}; r = wide.get("close" if p.get("scene", {}).get("setting") == "indoor" else "r", 0); r = max(r) if isinstance(r, list) else r; f = st.get("focus", [mid[0], 0, mid[2]]); cut = [f[0], f[2], max(r, st.get("edge", 0)) or way["sphere"]["r"]]
    tmp = tempfile.mkdtemp(); views = []; at = [0, 12, 24, 36, 48, 60]
    for n, i in enumerate(at): views.append({"out": f"{tmp}/{n}", "w": WIDE, "h": HIGH, "eye": e[i].tolist(), "at": l[i].tolist(), "fov": 42, "round": cut, "right": .09, "bg": [.62, .68, .74]})
    for n, i in ((6, 0), (7, 30)): views.append({"out": f"{tmp}/{n}", "w": TALL, "h": MAP, "eye": (l[i] + 1.12 * (e[i] - l[i])).tolist(), "at": l[i].tolist(), "fov": 50, "round": cut, "bg": [.62, .68, .74]})
    all_ = [np.array(e), eyes[np.hypot(*(eyes - mid)[:, [0, 2]].T) < 2.2 * np.hypot(*(e - mid)[:, [0, 2]].T).max()]] + ([old] if old is not None else []); a = np.concatenate(all_)[:, [0, 2]]; c = (a.min(0) + a.max(0)) / 2; half = float(np.abs(a - c).max()) * 1.1
    views.append({"out": f"{tmp}/8", "w": MAP, "h": MAP, "top": [c[0] - half, c[1] - half, c[0] + half, c[1] + half], "eye": [0, 0, 0], "at": [0, 0, 0], "fov": 40, "flat": True, "ymax": float(e[:, 1].max()) + .2, "bg": [.92, .92, .92]})
    json.dump({"spz": spz, "rotation": t["rotation"], "scale": t.get("scale", 1), "offset": t["offset"], "views": views}, open(tmp + "/job.json", "w"))
    subprocess.run(["node", "--max-old-space-size=6000", os.path.join(S.HERE, "draw_splat.mjs"), tmp + "/job.json"], check=True, creationflags=S.LOW if os.name == "nt" else 0)
    pic = lambda n: Image.frombytes("RGB", (views[n]["w"], views[n]["h"]), open(f"{tmp}/{n}.rgb", "rb").read())
    im = Image.new("RGB", (3 * WIDE + 2 * TALL + MAP + 24, 2 * HIGH + 30), (250, 249, 246)); d = ImageDraw.Draw(im); w = q.get("way") or {}
    for n in range(6): im.paste(pic(n), (n % 3 * (WIDE + 4), 26 + n // 3 * (HIGH + 4)))
    for n in (6, 7): im.paste(pic(n), (3 * (WIDE + 4) + (n - 6) * (TALL + 4), 26))
    m = pic(8); md = ImageDraw.Draw(m); to = lambda v: [tuple(u) for u in (np.asarray(v)[:, [0, 2]] - c + half) * MAP / 2 / half]
    for u in to(eyes): md.rectangle([u[0] - 1, u[1] - 1, u[0] + 1, u[1] + 1], fill=(40, 70, 230))
    if old is not None: md.line(to(old), fill=(255, 140, 0), width=4)
    g = to(e)
    for i in range(60): md.line([g[i], g[i + 1]], fill=(int(20 + 220 * i / 59), int(170 - 140 * i / 59), 50), width=5)
    for i in at: md.ellipse([g[i][0] - 4, g[i][1] - 4, g[i][0] + 4, g[i][1] + 4], fill=(255, 255, 255), outline=(0, 0, 0))
    u = to([mid])[0]; md.ellipse([u[0] - 5, u[1] - 5, u[0] + 5, u[1] + 5], fill=(230, 0, 160)); h = world.route.heading(world.route.nearest(*L.xz(*p["position"][:2]), p.get("stage")), 60); md.line([(30, 30), (30 + 24 * h[0], 30 + 24 * h[1])], fill=(200, 100, 0), width=4); md.ellipse([26, 26, 34, 34], fill=(200, 100, 0))
    im.paste(m, (3 * WIDE + 2 * TALL + 24, 26)); d.text((6, 4), f"{id}  {p['name']}   {w.get('kind')}  {before if id in was else 0:.0f} -> {w.get('degrees')} deg   sure {w.get('sure')}   {w.get('why')}", fill=(20, 24, 30), font=S.font(15)); im.save(os.path.join(out, id + ".jpg"), quality=86); print(id, flush=True)


def main():
    out, *rest = sys.argv[1:]; was = S.load(rest.pop(0)).get("places", {}) if rest and rest[0].endswith(".json") else {}; W.low(); os.makedirs(out, exist_ok=True); world = W.World(); places = {p["id"]: p for p in S.journeys()["places"]}; now = S.load(S.FILE)["places"]
    def go(i):
        try: sheet(i, places, world, was, now, out)
        except Exception as x: print(i, "not drawn:", x, flush=True)
    with ThreadPoolExecutor(4) as pool: list(pool.map(go, [i for i in rest if i in now] or list(now)))


if __name__ == "__main__": main()
