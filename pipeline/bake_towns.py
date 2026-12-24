"""Bake towns along the route from OpenStreetMap extracts, as a small architect's model.

  python pipeline/bake_towns.py extract <file.osm.pbf> <out.pickle>
  python pipeline/bake_towns.py bake <extract.pickle> [...]

Run with the Python in _work/tools/osmvenv (needs osmium, shapely, numpy, scipy).
Writes site/public/data/towns.json and towns/t_<x>_<z>.bin, on the same 4 km
blocks and projection as the terrain. Data (c) OpenStreetMap contributors, ODbL.

Footprints and recorded heights are OpenStreetMap's. Roofs are guessed unless recorded:
pitched where a house would have one, flat on tall or very large buildings. Churches get a
nave roof and a bell tower (small chapels a bell gable) unless their real parts are mapped.

Block file version 2, raw-deflated, little endian: uint32 count, then per solid
  uint8 roof    0 flat with parapet, 1 gable and 2 hip over four corners, 3 roof with its own
                ridges (below), 4 pyramid, 5 dome, 6 plain flat
  uint8 kind    0 house, 1 landmark with a clay roof, 2 landmark all of stone, 3 large and
                modern, 4 granary
  uint8 flags   1 recorded height, 2 belongs to the building before it (same seat on the
                ground), 4 has a base, 8 has courtyards
  uint8 rise    height of the roof, 0.1 m
  uint16 eaves  height of the walls, 0.1 m
  [uint16 base  where the walls start, 0.1 m]
  uint8 points of the outline, [uint8 courtyards, uint8 points of each]
  points x uint16 x, z   0.125 m from the block corner, less the pad
  [roof 3: uint8 nodes, nodes x (uint16 x, z, uint8 share of the rise / 255), then per wall
   in order uint8 k and k node numbers: the roof plane over that wall runs from its second
   corner through those nodes back to its first]
Outlines run with the inside on the left (x right, z up), courtyards the other way.
A building belongs to the block that holds its centre; coordinates start 1024 m before the
corner so outlines may cross edges.
"""
import json, math, pickle, re, struct, sys, time, zlib
from collections import defaultdict
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site/public/data"
BLOCK, PAD, NEAR, FAR = 4096, 1024, 500, 3000
CELL = 50
# The two cities the walk starts and ends in reach further out, thinning towards their limit, so that
# they do not stop at a line: middle (longitude, latitude), how far along the route it counts, and reach.
CITIES = [(-8.6124, 41.1424, 3000, 1500), (-8.5448, 42.8806, 2500, 1300)]
LANDMARK = {"church", "cathedral", "chapel", "basilica", "monastery", "castle"}
AREAS = {("landuse", "residential"): "town", ("landuse", "commercial"): "town", ("landuse", "retail"): "town",
         ("natural", "water"): "water", ("waterway", "riverbank"): "water",
         ("leisure", "park"): "park", ("landuse", "forest"): "wood", ("natural", "wood"): "wood"}

T = json.loads((DATA / "terrain.json").read_text(encoding="utf8"))
ORIGIN, MX, MZ = T["origin"], T["mPerLon"], T["mPerLat"]
xz = lambda lon, lat: ((lon - ORIGIN[0]) * MX, -(lat - ORIGIN[1]) * MZ)


def corridor():
    j = json.loads((DATA / "journey.json").read_text(encoding="utf8"))
    lines = [np.array([xz(c[0], c[1]) for c in s["coordinates"]]) for s in j["stages"]]
    lines += [np.array([xz(*p["position"][:2])] * 2) for p in j["places"] if p.get("position")]
    pts = []
    for l in lines:
        for a, b in zip(l, l[1:]):
            n = max(1, int(np.hypot(*(b - a)) // 40))
            pts.append(a + (b - a) * np.linspace(0, 1, n, endpoint=False)[:, None])
    return np.unique(np.floor(np.vstack(pts) / CELL).astype(int), axis=0)


def disc(cells, radius):
    r = radius // CELL
    out = set()
    for dx in range(-r, r + 1):
        h = int(math.sqrt(r * r - dx * dx))
        for dz in range(-h, h + 1):
            out.update(map(tuple, cells + (dx, dz)))
    return out


def city_cells(cells):
    """Cells beside the route in the two cities, with the wider reach."""
    out = set()
    for lon, lat, along, reach in CITIES:
        near = cells[np.hypot(*((cells + .5) * CELL - xz(lon, lat)).T) < along]
        out |= disc(near[::2], reach)
    return out


def thinned(houses):
    """Beyond NEAR of the route only larger buildings stay, fewer and fewer of them towards the limit."""
    from scipy.spatial import cKDTree
    cells = corridor()
    tree = cKDTree((cells + .5) * CELL)
    away = tree.query([b[3] for b in houses])[0]
    out = []
    for b, d in zip(houses, away):
        if d > NEAR + 35:
            reach = next((r for lon, lat, along, r in CITIES if math.dist(b[3], xz(lon, lat)) < along + r), NEAR)
            f = (d - NEAR) / max(1, reach - NEAR)
            sacred = b[1].get("building") in LANDMARK
            if f > 1 or not sacred and (b[0].area < 70 + 160 * f or noise(*b[3], 5) > 1.12 - f ** 1.5): continue
        out.append(b)
    return out


def number(v):
    m = re.match(r"\s*(\d+(?:\.\d+)?)", v or "")
    return float(m[1]) if m else 0


KEEP = ("building", "building:part", "height", "min_height", "building:levels", "building:min_level", "roof:shape", "roof:height",
        "roof:levels", "roof:direction", "roof:orientation", "amenity", "historic", "name", "building:material")


def extract(src, dst):
    import osmium
    cells = corridor()
    near, far = disc(cells, NEAR) | city_cells(cells), disc(cells[::4], FAR)
    keys = osmium.filter.KeyFilter("building", "building:part", "landuse", "natural", "leisure", "waterway")
    out, seen, t0 = [], 0, time.time()
    for o in osmium.FileProcessor(src).with_areas(keys).with_filter(osmium.filter.EntityFilter(osmium.osm.AREA)).with_filter(keys):
        seen += 1
        t = o.tags
        kind = "part" if t.get("building:part", "no") != "no" else "building" if t.get("building", "no") != "no" else next((k for (a, b), k in AREAS.items() if t.get(a) == b), None)
        if not kind:
            continue
        solid = kind in ("building", "part")
        for ring in o.outer_rings():
            nodes = list(ring)
            grid = near if solid else far
            some = nodes[:1] if solid else nodes[::10]
            if not any(tuple(int(v // CELL) for v in xz(n.lon, n.lat)) in grid for n in some):
                continue
            holes = [[xz(n.lon, n.lat) for n in r] for r in o.inner_rings(ring)] if solid else []
            out.append((kind, [xz(n.lon, n.lat) for n in nodes], holes, {k: t[k] for k in KEEP if k in t} if solid else {}))
    pickle.dump(out, open(dst, "wb"))
    print(f"{Path(src).name}: {len(out)} shapes kept of {seen}, {time.time() - t0:.0f} s", flush=True)


def skeleton(rings):
    """Straight skeleton of a polygon with holes: the ridges and valleys of a roof that rises
    evenly from every wall. Rings hold their inside on the left. Returns (nodes [(x, z, t)],
    faces [node numbers per wall]) or None when the result does not cover the outline."""
    P, loops, D, N, C = [], [], [], [], []
    rnd = np.random.default_rng(7)
    for ring in rings:
        first = len(P)
        # A hair of noise, so that no two things happen at exactly the same moment.
        P += [(x + rnd.uniform(-.012, .012), z + rnd.uniform(-.012, .012)) for x, z in ring]
        loops.append(list(range(first, len(P))))
    follow = {i: r[(k + 1) % len(r)] for r in loops for k, i in enumerate(r)}
    for i in range(len(P)):
        (ax, az), (bx, bz) = P[i], P[follow[i]]
        l = math.hypot(bx - ax, bz - az)
        if l < .05: return None
        d = ((bx - ax) / l, (bz - az) / l)
        D.append(d); N.append((-d[1], d[0])); C.append(-d[1] * ax + d[0] * az)
    nodes = [(x, z, 0.) for x, z in P]
    arcs = [[] for _ in P]

    def vertex(p, t, a, b, node):
        n, m = N[a], N[b]
        k = max(1 + n[0] * m[0] + n[1] * m[1], 1e-7)
        turn = D[a][0] * D[b][1] - D[a][1] * D[b][0]
        return (p[0], p[1], t, (n[0] + m[0]) / k, (n[1] + m[1]) / k, a, b, node, turn < -1e-9)

    def die(v, node):
        if v[7] != node:
            arcs[v[5]].append((v[7], node)); arcs[v[6]].append((v[7], node))

    at = lambda v, t: (v[0] + (t - v[2]) * v[3], v[1] + (t - v[2]) * v[4])
    before = {j: i for i, j in follow.items()}
    loops = [[vertex(P[i], 0., before[i], i, i) for i in r] for r in loops]
    now = 0.
    for _ in range(12 * len(P)):
        best = None
        for li, L in enumerate(loops):
            for i, u in enumerate(L):
                v = L[(i + 1) % len(L)]
                d = D[u[6]]
                rate = d[0] * (v[3] - u[3]) + d[1] * (v[4] - u[4])
                if rate < -1e-12:
                    t = -(d[0] * (v[0] - v[2] * v[3] - u[0] + u[2] * u[3]) + d[1] * (v[1] - v[2] * v[4] - u[1] + u[2] * u[4])) / rate
                    if t > now - 1e-7 and (best is None or t < best[0]): best = (t, 0, li, i)
                if not u[8]: continue
                for lj, M in enumerate(loops):
                    for j, a in enumerate(M):
                        e = a[6]
                        if e in (u[5], u[6]): continue
                        n = N[e]
                        q = 1 - n[0] * u[3] - n[1] * u[4]
                        if q < 1e-9: continue
                        t = (n[0] * (u[0] - u[2] * u[3]) + n[1] * (u[1] - u[2] * u[4]) - C[e]) / q
                        if t < now - 1e-7 or best is not None and t >= best[0]: continue
                        b = M[(j + 1) % len(M)]
                        p, pa, pb, d = at(u, t), at(a, t), at(b, t), D[e]
                        if (p[0] - pa[0]) * d[0] + (p[1] - pa[1]) * d[1] > -1e-6 and (pb[0] - p[0]) * d[0] + (pb[1] - p[1]) * d[1] > -1e-6:
                            best = (t, 1, li, i, lj, j)
        if best is None: return None
        t = now = max(now, best[0])
        L = loops[best[2]]
        i = best[3]
        u = L[i]
        p = at(u, t)
        node = len(nodes); nodes.append((p[0], p[1], t))
        if best[1] == 0:
            v = L[(i + 1) % len(L)]
            if len(L) <= 3:
                for w in L: die(w, node)
                loops.pop(best[2])
            else:
                die(u, node); die(v, node)
                L[i] = vertex(p, t, u[5], v[6], node)
                L.pop((i + 1) % len(L))
        else:
            lj, j = best[4:]
            M = loops[lj]
            e = M[j][6]
            die(u, node)
            A, B = vertex(p, t, u[5], e, node), vertex(p, t, e, u[6], node)
            if lj == best[2]:
                R = L[i + 1:] + L[:i]  # after u, round to before u
                k = next(x for x, w in enumerate(R) if w[6] == e)
                new = [[B] + R[:k + 1], [A] + R[k + 1:]]
                loops[lj] = None
            else:
                new = [L[:i] + [A] + M[j + 1:] + M[:j + 1] + [B] + L[i + 1:]]
                loops[best[2]] = loops[lj] = None
            loops = [q for q in loops if q]
            for q in new:
                if len(q) > 2: loops.append(q)
                elif len(q) == 2:
                    for w in q: die(w, node)
        if not loops: break
    else: return None
    # Things that meet within half a metre are one point.
    n0, same = len(P), list(range(len(nodes)))
    for i in range(n0, len(nodes)):
        for j in range(n0, i):
            if same[j] == j and math.dist(nodes[i][:2], nodes[j][:2]) < .5: same[i] = j; break
    faces, area = [], 0
    for e in range(n0):
        links = defaultdict(list)
        for a, b in arcs[e]: links[a].append(b); links[b].append(a)
        path, last, here = [follow[e]], None, follow[e]
        while here != e and len(path) < 90:
            step = [x for x in links[here] if x != last]
            if not step: return None
            last, here = here, step[0]
            path.append(here)
        if here != e: return None
        ids = []
        for x in path[1:-1]:
            if not ids or ids[-1] != same[x]: ids.append(same[x])
        if not ids: return None
        ring = [nodes[e], nodes[follow[e]]] + [nodes[x] for x in ids]
        a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(ring, ring[1:] + ring[:1])) / 2
        if a < -.5: return None
        area += a
        faces.append(ids)
    want = sum(p[0] * P[follow[i]][1] - P[follow[i]][0] * p[1] for i, p in enumerate(P)) / 2
    if abs(area - want) > .03 * want + .5: return None
    used = sorted({x for f in faces for x in f})
    number = {x: k for k, x in enumerate(used)}
    return [nodes[x] for x in used], [[number[x] for x in f] for f in faces]


def corners(g, tol):
    """Outline and courtyards, inside on the left, without the small jogs."""
    from shapely.geometry.polygon import orient
    s = g.simplify(tol)
    if s.is_empty or s.geom_type != "Polygon": s = g
    s = orient(s)
    return [list(s.exterior.coords)[:-1]] + [list(r.coords)[:-1] for r in s.interiors]


FLAT_TAGS = {"garages", "roof", "greenhouse", "carport", "parking", "service", "transformer_tower"}
SHED_TAGS = {"industrial", "warehouse", "barn", "farm_auxiliary", "retail", "supermarket", "sports_hall", "hangar", "shed", "garage"}
STONE = {"pyramidal": 4, "dome": 5, "onion": 5, "cone": 4}


def solid(g, eaves, kind, shape, pitch, cap, total=False, base=0, part=False, known=False, rise=0, gable=True):
    """One record: a footprint with walls and a roof. `total` means that the height includes the roof."""
    holes = [r for r in g.interiors if abs(_area(r.coords)) > 25]
    from shapely.geometry import Polygon
    g = Polygon(g.exterior, holes)
    roof, skel = 0, None
    if shape in STONE: roof = STONE[shape]
    elif shape == "plain": roof = 6
    elif shape != "flat": roof = 3
    rings = corners(g, .9)
    if sum(map(len, rings)) > 44: rings = corners(g, 2.2)
    if roof == 3 and len(rings) == 1 and len(rings[0]) == 4:
        r = rings[0]
        e = [math.dist(r[i], r[(i + 1) % 4]) for i in range(4)]
        width = min(e[0] + e[2], e[1] + e[3]) / 2
        bend = [_cross(r[i - 1], r[i], r[(i + 1) % 4]) for i in range(4)]
        if min(bend) > 0:
            roof, rise = (1 if gable else 2), rise or min(cap, pitch * width / 2)
    if roof == 3:
        skel = skeleton(rings) if sum(map(len, rings)) <= 60 else None
        if skel is None: roof = 0
        else:
            nodes, faces = skel
            top = max(n[2] for n in nodes)
            rise = rise or min(cap, pitch * top)
            if gable:
                share = defaultdict(int)
                for f in faces:
                    if len(f) == 1: share[f[0]] += 1
                flat = [p for r in rings for p in r]
                nxt = [q for r in rings for q in r[1:] + r[:1]]
                for i, f in enumerate(faces):
                    if len(f) == 1 and share[f[0]] == 1 and math.dist(flat[i], nxt[i]) < 16:
                        n = nodes[f[0]]
                        nodes[f[0]] = ((flat[i][0] + nxt[i][0]) / 2, (flat[i][1] + nxt[i][1]) / 2, n[2])
    if roof in (0, 6): rise = 0
    if total: eaves = max(base + .3, eaves - rise)
    return dict(roof=roof, kind=kind, known=known, part=part, base=base, eaves=eaves, rise=rise, rings=rings, skel=skel)


_cross = lambda a, b, c: (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
_area = lambda r: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(r, r[1:])) / 2


def pack(d, bx, bz):
    q = lambda x, z: (round((x - bx * BLOCK + PAD) * 8), round((z - bz * BLOCK + PAD) * 8))
    pts = [q(*p) for r in d["rings"] for p in r]
    dm = lambda v, top: max(0, min(top, round(v * 10)))
    out = struct.pack("<4BH", d["roof"], d["kind"], d["known"] | d["part"] << 1 | (d["base"] > 0) << 2 | (len(d["rings"]) > 1) << 3, dm(d["rise"], 255), dm(d["eaves"], 65535))
    if d["base"] > 0: out += struct.pack("<H", dm(d["base"], 65535))
    out += bytes([len(d["rings"][0])])
    if len(d["rings"]) > 1: out += bytes([len(d["rings"]) - 1] + [len(r) for r in d["rings"][1:]])
    out += b"".join(struct.pack("<2H", *p) for p in pts)
    if d["roof"] == 3:
        nodes, faces = d["skel"]
        top = max(n[2] for n in nodes)
        out += bytes([len(nodes)]) + b"".join(struct.pack("<2HB", *q(n[0], n[1]), round(255 * n[2] / top)) for n in nodes)
        out += b"".join(bytes([len(f)] + f) for f in faces)
    return out


def rect(c, u, w, d):
    """A rectangle w along u and d across it."""
    from shapely.geometry import Polygon
    v = (-u[1], u[0])
    return Polygon([(c[0] + a * w / 2 * u[0] + b * d / 2 * v[0], c[1] + a * w / 2 * u[1] + b * d / 2 * v[1]) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def noise(x, z, k=0):
    return (math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453) % 1


def church(g, h, known, total):
    """Nave with a steep roof, and a bell tower at the front corner. Churches face west."""
    m = list(g.minimum_rotated_rectangle.exterior.coords)
    a, b = math.dist(m[0], m[1]), math.dist(m[1], m[2])
    u = ((m[1][0] - m[0][0]) / a, (m[1][1] - m[0][1]) / a) if a > b else ((m[2][0] - m[1][0]) / b, (m[2][1] - m[1][1]) / b)
    if u[0] > 0 or u[0] == 0 and u[1] < 0: u = (-u[0], -u[1])
    L, W = max(a, b), min(a, b)
    mid = g.minimum_rotated_rectangle.centroid
    v = (-u[1], u[0])
    spot = lambda along, across: (mid.x + u[0] * along + v[0] * across, mid.y + u[1] * along + v[1] * across)
    A, r = g.area, noise(round(mid.x), round(mid.y))
    eaves = h or (4.2 if A < 60 else 5 if A < 130 else 8 if A < 350 else 11 if A < 800 else 15)
    nave = solid(g, eaves, 1, "gabled", .6, 7, total=total, known=known)
    out, top = [nave], nave["eaves"] + nave["rise"]
    if A < 130:  # chapel: a bell gable over the door
        w = min(2.6, W * .45)
        if g.buffer(.3).contains(rect(spot(L / 2 - .7, 0), u, .8, w)):
            c = spot(L / 2 - .55, 0)
            out.append(solid(rect(c, u, .9, w), top + 1.5, 2, "gabled", 0, 0, rise=.8, part=True, base=max(.5, nave["eaves"] - 1)))
        return out
    s = min(7.5, max(3.4, .3 * W))
    spots = [(L / 2 - s / 2 - .1, side * (W / 2 - s / 2 - .1)) for side in ((1, -1) if r < .5 else (-1, 1))] + [(L / 2 - s / 2 - .1, 0)]
    held = [(g.intersection(rect(spot(*p), u, s, s)).area / s / s, -i, p) for i, p in enumerate(spots)]
    good = [p for q, _, p in held if q > .75] or [max(held)[2]]
    for p in good[:2 if A > 1100 and W > 20 else 1]:
        c = spot(*p)
        body = top + s * .55
        out.append(solid(rect(c, u, s, s), body, 1, "plain", 0, 0, part=True))
        bell = body + s * .85
        out.append(solid(rect(c, u, s * .84, s * .84), bell, 2, "dome" if r > .55 else "pyramidal", 0, 0, rise=s * (.62 if r > .55 else .95), part=True, base=body - .2))
    return out


def guess(area, tag, x, z):
    r = noise(x, z)
    if tag in ("shed", "garage", "garages", "hut", "greenhouse", "roof", "carport"): return 2.8
    if tag in ("industrial", "warehouse", "farm_auxiliary", "barn"): return 6
    if tag == "apartments": return 12 + 6 * r
    return (3 if area < 45 else 5.2) + 3 * r


def shapes_of(job):
    """All solids of one building: [record dict]. `parts` are its mapped 3D parts."""
    g, tags, parts, c = job
    tag, A = tags.get("building", ""), g.area
    sacred = tag in LANDMARK or tags.get("amenity") == "place_of_worship" or tags.get("historic") in LANDMARK
    tall, levels = number(tags.get("height")), number(tags.get("building:levels"))
    h = tall or levels * 3.1
    if parts:
        out, stone = [], 2 if tags.get("building:material") == "stone" or A > 5000 else 1
        for p, t in sorted(parts, key=lambda q: -q[0].area):
            top = number(t.get("height"))
            eaves = top or number(t.get("building:levels")) * 3.1 or h or 10
            low = number(t.get("min_height")) or number(t.get("building:min_level")) * 3.1
            shape = t.get("roof:shape", "plain")
            # Towers and domes are all of stone; long roofs are clay.
            kind = 2 if shape in ("plain", "flat", "dome") or p.area < 180 else 1
            roof = number(t.get("roof:height"))
            if p.area < 130 and low > 30 and shape == "pyramidal": shape, roof = "dome", max(roof, 4)
            out.append(solid(p, eaves, kind, shape, .45, 6, total=bool(top), base=low, part=bool(out), known=bool(top), rise=roof, gable=shape != "hipped"))
            if tag == "cathedral" and stone == 2 and 60 < p.area < 100 and eaves > 38:  # pinnacles where a tower steps back
                m = list(p.minimum_rotated_rectangle.exterior.coords)[:4]
                for x, z in m:
                    k = 1 - 1.1 / max(1, math.dist((x, z), p.centroid.coords[0]))
                    o = (p.centroid.x + (x - p.centroid.x) * k, p.centroid.y + (z - p.centroid.y) * k)
                    out.append(solid(rect(o, (1, 0), 1.5, 1.5), eaves + 2.2, 2, "pyramidal", 0, 0, rise=2.6, part=True, base=eaves - .2))
        return out
    if tag == "granary" and A < 60:  # a Galician horreo stands on legs, clear of the mice
        inner = g.buffer(-.45)
        if inner.geom_type != "Polygon" or inner.area < 1: inner = g
        return [solid(inner, 1., 4, "plain", 0, 0), solid(g, 2.7, 4, "gabled", .6, 1.4, base=.9, part=True)]
    if sacred and (tag not in ("monastery", "castle") and tags.get("historic") not in ("castle", "monastery")) and A < 6000 and not g.interiors:
        return church(g, h, h > 0, tall > 0)
    r, r2 = noise(*c), noise(*c, 1)
    eaves = h or (12 if sacred else guess(A, tag, *c))
    shape, kind, pitch = tags.get("roof:shape"), 1 if sacred else 0, .36 + .12 * r2
    if tag in FLAT_TAGS and shape is None: shape = "plain"
    elif tag in SHED_TAGS and A > 300: kind, pitch = 3, .14
    elif not sacred and shape is None and tags.get("building:material") != "stone" and (eaves > 28 or not g.interiors and A > 900 or A > 9000 or r < (.45 if eaves > 21 else .2 if eaves > 14 else .05)): shape, kind = "flat", 3 if A > 900 or eaves > 21 else 0
    if shape == "skillion": shape = None
    gable = shape == "gabled" or shape != "hipped" and (r2 < .55 or A < 60)
    return [solid(g, eaves, kind, shape, pitch, 4.6 if not sacred else 6, total=tall > 0, known=h > 0, gable=gable)]


def bake(files):
    from multiprocessing import Pool
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    from shapely.strtree import STRtree
    blocks, shapes, done = defaultdict(list), defaultdict(list), set()
    stat = defaultdict(int)
    houses, parts = [], []
    for f in files:
        for kind, p, holes, tags in pickle.load(open(f, "rb")):
            g = Polygon(p, [r for r in holes if len(r) > 3]).buffer(0) if len(p) > 3 else None
            if g is None or g.is_empty: continue
            if g.geom_type != "Polygon": g = max(g.geoms, key=lambda q: q.area)
            if kind == "part": parts.append((g, tags)); continue
            if kind != "building": shapes[kind].append(g); continue
            c = (round(g.centroid.x), round(g.centroid.y), round(g.area))
            if g.area < (6 if tags["building"] == "granary" else 20) or c in done: continue
            done.add(c)
            houses.append([g, tags, [], c[:2]])
    houses = thinned(houses)
    # Mapped 3D parts replace a building only where they are a real model of it.
    tree = STRtree([p[0] for p in parts])
    for b in houses:
        own = [parts[i] for i in tree.query(b[0].buffer(1)) if parts[i][0].area > 5 and b[0].buffer(1).contains(parts[i][0].representative_point())]
        if sum("roof:shape" in t or "height" in t for _, t in own) < 4: continue
        if unary_union([p for p, _ in own]).intersection(b[0]).area > .7 * b[0].area:
            b[2] = own
            stat["modelled from parts"] += 1
    with Pool(6) as pool:
        for b, made in zip(houses, pool.imap(shapes_of, houses, 200)):
            bx, bz = math.floor(b[3][0] / BLOCK), math.floor(b[3][1] / BLOCK)
            try: raw = [pack(d, bx, bz) for d in made]
            except (struct.error, ValueError): stat["too large"] += 1; continue
            blocks[bx, bz] += raw
            stat["buildings"] += 1; stat["solids"] += len(made); stat["recorded heights"] += made[0]["known"]
            for d in made: stat[("flat", "gable", "hip", "ridges", "pyramid", "dome", "plain")[d["roof"]]] += 1; stat["corners"] += sum(map(len, d["rings"]))
    out = DATA / "towns"; out.mkdir(exist_ok=True)
    for f in out.glob("t_*.bin"): f.unlink()
    total = 0
    for (bx, bz), b in blocks.items():
        c = zlib.compressobj(9, zlib.DEFLATED, -15)
        z = c.compress(struct.pack("<I", len(b)) + b"".join(b)) + c.flush()
        (out / f"t_{bx}_{bz}.bin").write_bytes(z); total += len(z)
    areas = []
    for kind, gs in shapes.items():
        join, tol, least = (60, 25, 15000) if kind == "town" else (10, 12, 8000)
        u = unary_union([g.buffer(join) for g in gs]).buffer(-join).simplify(tol)
        for g in getattr(u, "geoms", [u]):
            if g.area >= least:
                areas.append({"kind": kind, "ring": [[round(x), round(z)] for x, z in g.exterior.coords[:-1]]})
        stat[kind + " areas"] = sum(a["kind"] == kind for a in areas)
    meta = {"version": 2, "attribution": "© OpenStreetMap contributors, ODbL", "block": BLOCK, "pad": PAD, "unit": 0.125,
            "blocks": [[x, z, len(b)] for (x, z), b in sorted(blocks.items())], "areas": areas}
    s = json.dumps(meta, separators=(",", ":"), ensure_ascii=False)
    (DATA / "towns.json").write_text(s, encoding="utf8")
    print(dict(stat), f"blocks {len(blocks)}, {total / 1e6:.2f} MB, towns.json {len(s) / 1e6:.2f} MB")


if __name__ == "__main__":
    if sys.argv[1] == "extract": extract(*sys.argv[2:4])
    else: bake(sys.argv[2:])
