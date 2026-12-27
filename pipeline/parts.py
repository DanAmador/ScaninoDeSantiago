"""The five simple parts of a place (sphere, path, me, water, fog; docs/scene-settings.md), as the site is given them.

simple.py works them out and writes them into pipeline/simple.json, each with the seat of the scan they were read in. This file lays
them under what the owner saved, for build_journey.py and progress.py. Plain Python, nothing to install."""
import json, math, os

import filmed

HERE = os.path.dirname(os.path.abspath(__file__))
FILE = os.environ.get("CAMINO_SIMPLE") or os.path.join(HERE, "simple.json")
SOON = {"at": None, "data": {}}


def found():
    """{id: {"scene", "seat"}} as simple.py left it. Missing or half written: what was read before."""
    try:
        at = os.path.getmtime(FILE)
        if at != SOON["at"]:
            with open(FILE, encoding="utf8") as f: SOON.update(data=json.load(f)["places"], at=at)
    except (OSError, ValueError, KeyError): pass
    return SOON["data"]


def spin(q, v):
    n = math.sqrt(sum(a * a for a in q)) or 1; x, y, z, w = (a / n for a in q); a, b, c = v
    t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)]
    return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]]


def spun(v, hand, way=1):
    """After the scan was turned and made larger by hand (scene.shift), or with way -1 backwards."""
    t, k = (hand.get("turn") or 0) * way, (hand.get("size") or 1) ** way; c, s = math.cos(t) * k, math.sin(t) * k
    return [v[0] * c + v[2] * s, v[1] * k, v[2] * c - v[0] * s] if t or k != 1 else list(v)


def points(scene, spot, size=1):
    """The parts with every point sent through `spot` and every length made `size` times as long."""
    out = dict(scene)
    if s := scene.get("sphere"): out["sphere"] = {**s, "c": spot(s["c"]), "r": round(s["r"] * size, 2)}
    if m := scene.get("me"): out["me"] = {**m, "at": spot(m["at"])}
    p = scene.get("path")
    if p and "in" in p:
        q = {**p, "in": spot(p["in"]), "out": spot(p["out"]), "via": [spot(v) for v in p.get("via", [])]}
        if look := p.get("look"): q["look"] = [spot(v) for v in look] if isinstance(look[0], list) else spot(look)
        out["path"] = q
    return out


def seated(scene, was, now):
    """Read on a scan that stood as `was`, for the same scan as it stands `now`: moved, turned and as large."""
    a, b = [{"rotation": [0, 0, 0, 1], "scale": 1, "offset": [0, 0, 0], **(t or {})} for t in (was, now)]
    k = b["scale"] / a["scale"]; x, y, z, w = a["rotation"]; back = [-x, -y, -z, w]
    def spot(p):
        q = spin(b["rotation"], spin(back, [u - v for u, v in zip(p, a["offset"])]))
        return [round(u * k + v, 2) for u, v in zip(q, b["offset"])]
    return points(scene, spot, k)


def older(scene, auto):
    """What the owner saved before there were five parts, said in the new way. `auto`: the parts that were worked out, for what the old
    settings do not say (the height of the middle, which way round)."""
    out, clean, hand = {}, scene.get("clean") or {}, scene.get("shift") or {}
    mid, size = auto.get("sphere", {}).get("c", [0, 2, 0]), hand.get("size") or 1
    # They were chosen where the scan lies now; the parts count as it was measured. site/src/world/five.ts reads them in the same way.
    back = lambda v: [round(a, 2) for a in spun(v, hand, -1)] if hand.get("turn") or hand.get("size") else v
    if "reach" in clean or "middle" in clean:
        m = back([clean["middle"][0], 0, clean["middle"][1]]) if clean.get("middle") else mid
        out["sphere"] = {"c": [m[0], mid[1], m[2]], "r": round(clean["reach"] / size, 2) if "reach" in clean else auto.get("sphere", {}).get("r", 10)}
    keys, walk = (scene.get("path") or {}).get("keys"), scene.get("walk")
    if keys and "in" not in scene["path"]:
        n = len(keys); mids = [int((i + 1) * (n - 1) / (min(3, n - 2) + 1) + .5) for i in range(min(3, n - 2))]; used = [keys[0], *(keys[i] for i in mids), keys[-1]]
        out["path"] = {"in": back(used[0]["eye"]), "via": [back(k["eye"]) for k in used[1:-1]], "out": back(used[-1]["eye"]), "look": [back(k["look"]) for k in used], "seconds": scene["path"].get("seconds")}
        if out["path"]["seconds"] is None: del out["path"]["seconds"]
    elif walk and walk.get("distance") and walk.get("azimuth") is not None:
        # The chosen view is the middle of the way; in and out lie to its sides, round the way the found path goes.
        f, a, up, d = walk.get("focus") or spun(mid, hand), walk["azimuth"], walk.get("pitch", .3), walk["distance"]
        p = auto.get("path") or {}; side = 1
        if p:
            turn = [math.atan2(q[0] - mid[0], q[2] - mid[2]) for q in (p["in"], p["out"])]
            side = 1 if math.sin(turn[1] - turn[0]) >= 0 else -1
        at = lambda da, k: [round(v, 2) for v in back([f[0] + math.sin(a + da) * math.cos(up) * d * k, f[1] + math.sin(up) * d * k, f[2] + math.cos(a + da) * math.cos(up) * d * k])]
        out["path"] = {"in": at(-.5 * side, 1.3), "via": [at(0, 1)], "out": at(.5 * side, 1.3), "look": back(f)}
    if scene.get("dan", {}).get("at"): out["me"] = {"at": back(scene["dan"]["at"]), "from": "seen", "sure": 1}
    if (scene.get("look") or {}).get("haze") is not None: out["fog"] = scene["look"]["haze"]
    return out


def shot(id, f):
    """The parts with their way as the film camera goes it (film.json). Its low spots were found in the axes of its own seat."""
    film = filmed.found().get(id)
    if not film: return f["scene"]
    if film["seat"] == f["seat"]: return filmed.lay(f["scene"], film)
    return seated(filmed.lay(seated(f["scene"], f["seat"], film["seat"]), film), film["seat"], f["seat"])


def lay(p, saved=None):
    """Puts the parts into p["scene"]. What was saved in the studio wins, said in the old way or in the new. Changes p.
    To be called when the saved settings lie on the place already; saved: only those (scenes.json), as they count now."""
    own, scene = (saved or {}).get("scene") or {}, p.get("scene") or {}
    f, now, auto = found().get(p["id"]), p.get("transform"), {}
    # Splats of the first line-ups lie in other axes: nothing of this fits them.
    if f and now and not (p["id"].startswith("drone-") and p.get("fitted", {}).get("lineup") != 2):
        # A way that the owner drew, or looked at and found right, is never filmed another way.
        theirs = own.get("path") or own.get("walk") or "path" in (own.get("checked") or [])
        auto = seated(f["scene"] if theirs else shot(p["id"], f), f["seat"], now)
    was = older(own, auto)
    for k in ("sphere", "path", "me", "fog", "water"):
        mine = own.get(k)
        if mine is not None and not (k == "path" and "in" not in mine): scene[k] = mine; continue
        v = was.get(k, auto.get(k))
        if v is None: continue
        # Nobody asked for none: then the fog that a film view brings with it counts (airOf in site/src/world/five.ts).
        if k == "fog" and not v and k not in was and scene.get("path", {}).get("fog"): scene.pop(k, None); continue
        # An old camera path goes on working beside the new one: the names do not meet.
        scene[k] = {**{q: x for q, x in scene.get("path", {}).items() if q not in ("lens", "blur", "fog")}, **v} if k == "path" else v
    # clean.ball: the site cuts the scan by this sphere (ball.ts), and the camera goes by reach and middle. One that was only worked out leaves it alone.
    if own.get("sphere"):
        s, hand = own["sphere"], scene.get("shift") or {}; c = spun(s["c"], hand); scene["clean"] = {**scene.get("clean", {}), "reach": s["r"] * (hand.get("size") or 1), "middle": [c[0], c[2]], "ball": True}
    if scene: p["scene"] = scene
    return p
