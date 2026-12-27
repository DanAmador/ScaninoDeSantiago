"""The film version of any way past a scan: comes in with the usual lens, sinks low and opens wide in front of the thing, leaves as it came.

film.py finds out where that works and writes pipeline/film.json; parts.py lays it under what the owner saved. A way that somebody chose by
hand is never filmed. Plain Python, nothing to install. docs/scene-settings.md, "Lens and focus"."""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
FILE = os.environ.get("CAMINO_FILM") or os.path.join(os.path.dirname(os.environ.get("CAMINO_SIMPLE") or os.path.join(HERE, "")), "film.json")   # beside simple.json
SOON = {"at": None, "data": {}}
USUAL = 42                                   # the site's lens, see site/src/world/film.ts
GROW = 1.2                                   # so much larger is the thing in the middle of the way than at its ends
SURE = .6                                    # below this it is only a proposal
half = lambda lens: math.tan(math.radians(lens) / 2)
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
turn = lambda a, b: math.atan2(math.sin(b - a), math.cos(b - a))


def found():
    """{id: what film.py says}. Missing or half written: what was read before."""
    try:
        at = os.path.getmtime(FILE)
        if at != SOON["at"]:
            with open(FILE, encoding="utf8") as f: SOON.update(data=json.load(f)["places"], at=at)
    except FileNotFoundError: SOON.update(data={}, at=None)
    except (OSError, ValueError, KeyError): pass
    return SOON["data"]


def apart(a, b): return math.sqrt(sum((p - q) ** 2 for p, q in zip(a, b)))


def shares(eyes, looks):
    """How much of the way has passed at each point, as the site counts it (track.ts): by what passes in the picture."""
    out = [0]
    for i in range(len(eyes) - 1): out.append(out[-1] + max(1e-3, max(apart(eyes[i], eyes[i + 1]), apart(looks[i], looks[i + 1])) / max((apart(eyes[i], looks[i]) + apart(eyes[i + 1], looks[i + 1])) / 2, .3)))
    return [s / out[-1] for s in out]


def spot_at(low, az, wide):
    """Height, distance and lens of the clean low spot in this direction, between the two found next to it. None: there is none."""
    near = sorted(low, key=lambda q: abs(turn(q[0], az)))[:2]
    if not near or abs(turn(near[0][0], az)) > wide / 2 + 1e-6 and (len(near) < 2 or max(abs(turn(q[0], az)) for q in near) > wide + 1e-6): return None
    if len(near) < 2 or abs(turn(near[1][0], az)) > wide + 1e-6: return near[0][1:]
    a, b = (max(1e-6, abs(turn(q[0], az))) for q in near); k = a / (a + b)
    return [near[0][i] + (near[1][i] - near[0][i]) * k for i in (1, 2, 3)]


def filmed(path, film, mid):
    """path: any way in the new form (in, via, out, look), mid: the middle of the sphere, film: one place of film.json, in the same axes. The film version,
    or the same path where the film has nothing for it."""
    if not path or "in" not in path or not film or "lens" in path: return path   # one with a lens of its own is filmed already
    if film["style"] == "room": return {**path, "lens": film["lens"]}
    low = film.get("low")
    if not low: return {**path, "blur": film["blur"]} if film.get("blur") else path
    eyes = [path["in"], *path.get("via", []), path["out"]]; look = path.get("look") or mid; looks = look if isinstance(look[0], list) else [look] * len(eyes); looks = [looks[min(i, len(looks) - 1)] for i in range(len(eyes))]
    if len(eyes) < 3: return path
    out, lens, blur, fog, last, rows = [], [], [], [], len(eyes) - 1, []
    for i, (e, t, s) in enumerate(zip(eyes, looks, shares(eyes, looks))):
        d = [a - b for a, b in zip(e, t)]; far = math.hypot(d[0], d[2]); az = math.atan2(d[0], d[2]); spot = spot_at(low, az, film["step"]) if 0 < i < last and far > .3 else None
        rows.append([smooth(0, .42, s) * (1 - smooth(.58, 1, s)) if spot else 0, spot, az, far])
    # A way that comes closer by itself, as one drawn by hand often does, is better as it is: stepping back for a wide lens would only make the thing small.
    if any(k > .5 and spot and spot[1] * half(spot[2]) > 1.3 * apart(e, t) * half(USUAL) for e, t, (k, spot, _, _) in zip(eyes, looks, rows)): return path
    # Between two low points it is low as well: every direction there needs its spot, and the highest of them counts. Else only one of the two goes down.
    for i in range(1, last - 1):
        a, b = rows[i], rows[i + 1]
        if min(a[0], b[0]) < .25: continue
        n = max(1, math.ceil(abs(turn(a[2], b[2])) / film["step"])); way = [spot_at(low, a[2] + turn(a[2], b[2]) * j / n, film["step"]) for j in range(1, n)]
        if None in way: min(a, b, key=lambda q: q[0])[0] = 0
        elif way: top = max(q[0] for q in way); a[1], b[1] = ([max(q[1][0], top - .1), *q[1][1:]] for q in (a, b))
    # One low dot beside the middle is no low view: the way is down when nothing has begun or all is over. Then it stays as it was, all of it.
    down = [k >= .5 for k, *_ in rows]
    if not (last % 2 == 0 and down[last // 2] or any(a and b for a, b in zip(down, down[1:]))): return path
    for e, t, (k, spot, az, far) in zip(eyes, looks, rows):
        q = list(e)
        if k:
            r = math.exp(math.log(far) + (math.log(spot[1]) - math.log(far)) * k); q = [t[0] + math.sin(az) * r, e[1] + (spot[0] - e[1]) * k, t[2] + math.cos(az) * r]
        # As much of the lens as of the way down, counted as the site does it (film.ts): so the size of the thing goes evenly from that at the ends to that
        # of the low spot, however near the way was before.
        w = math.degrees(2 * math.atan(half(USUAL) * (half(spot[2]) / half(USUAL)) ** k)) if k else USUAL
        out.append([round(v, 3) for v in q]); lens.append(round(w, 1)); blur.append(round(film.get("blur", 0) * k, 2)); fog.append(round(film.get("fog", 0) * k, 2))
    # The fog goes with the low view: seen from above, at both ends and on the walk, it would only be a grey veil over the grass.
    return {**path, "in": out[0], "via": out[1:-1], "out": out[-1], "lens": lens, "blur": blur, **({"fog": fog} if any(fog) else {})}


def lay(scene, film):
    """The same for the parts of a scan. A way without a low view, as an overlook, gets its fog as a whole, where there is none yet."""
    if not film or film.get("sure", 0) < SURE: return scene
    out = {**scene, "path": filmed(scene.get("path"), film, scene.get("sphere", {}).get("c", [0, 2, 0]))}
    if film.get("fog") and not film.get("low"): out["fog"] = max(film["fog"], scene.get("fog") or 0)
    return out
