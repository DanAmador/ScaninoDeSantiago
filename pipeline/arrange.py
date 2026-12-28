"""Finds how the rooms of one building could lie beside each other in its real outline.

    python -X utf8 pipeline/arrange.py [building] [--keep] [--picture <file.png>]     (Python from _work/tools/osmvenv)

Nobody knows which room lies where: this is a drawing, and the site says so. It has to fit into the outline (footprints.json, houses.py),
no room may lie in another, and the ways from room to room should be short. Always the same answer for the same rooms.
Reads and writes `arranged` of buildings.json, where all of it can be put right by hand:
  from             the point that metres are counted from, [lon, lat]
  rooms.<scan>     lies: radians that the scan has to turn to lie straight; middle: of the room, metres east and south of the scan's own point,
                   before that; size: metres east and south after that, walls included. These three are measured (from the points of the scan).
                   turned: degrees it is turned further; at: where its middle lies, metres east and south of `from`. These two are found here.
--keep: the places stay, only which way round each room lies is looked for again.
"""
import argparse, itertools, json, math, os, random
from buildings import FOOTPRINTS, HAND, homes, read, small, spun

GAP, TRIES = .4, 60000  # metres between two rooms (one shared wall); how often it is tried


def written(hand):
    """One line for each building, and one for each room that has its place, so that it can be read and changed by hand."""
    line = lambda v: json.dumps(v, ensure_ascii=False); out = []
    for b in hand["buildings"]:
        a = b.get("arranged"); head = line({k: v for k, v in b.items() if k != "arranged"})
        if a: head = head[:-1] + ',\n     "arranged": {"from": ' + line(a["from"]) + ', "rooms": {\n' + ",\n".join(f"       {line(k)}: {line(v)}" for k, v in a["rooms"].items()) + "\n     }}}"
        out.append("    " + head)
    return '{\n  "buildings": [\n' + ",\n".join(out) + "\n  ]\n}\n"


def main():
    from shapely.geometry import Polygon, box
    a = argparse.ArgumentParser(); a.add_argument("id", nargs="?", default="museo-do-pobo-galego"); a.add_argument("--keep", action="store_true"); a.add_argument("--picture"); a.add_argument("--journey", default=os.environ.get("CAMINO_JOURNEY") or os.path.join(os.path.dirname(HAND), "..", "site", "public", "data", "journey.json"))
    a = a.parse_args(); hand = read(HAND); b = next(q for q in hand["buildings"] if q["id"] == a.id); R = b["arranged"]["rooms"]; lon, lat = b["arranged"]["from"]
    journey = json.load(open(a.journey, encoding="utf8")); P = {p["id"]: p for p in journey["places"]}
    order = [r for r in homes(journey["places"], {}, hand["buildings"])[a.id] if r in R]
    k = 111320 * math.cos(math.radians(lat)); flat = lambda ring: [((x - lon) * k, -(y - lat) * 111132) for x, y in ring]
    house = read(FOOTPRINTS)[b["osm"]]; whole = Polygon(flat(house["outline"]), [flat(c) for c in house["courts"]]); inner = whole.buffer(-.4, join_style=2)
    size = lambda r, t: R[r]["size"] if t % 180 == 0 else R[r]["size"][::-1]
    lying = lambda r, t, at: box(at[0] - size(r, t)[0] / 2, at[1] - size(r, t)[1] / 2, at[0] + size(r, t)[0] / 2, at[1] + size(r, t)[1] / 2)
    far = lambda way: sum(math.dist(way[p][1], way[q][1]) for p, q in zip(order, order[1:]))
    best = {r: (R[r]["turned"] % 180, R[r]["at"]) for r in order} if all("at" in R[r] for r in order) else None
    if best and not all(inner.buffer(.05).contains(lying(r, *best[r])) for r in order): print("what stands there does not fit"); best = None
    if not a.keep:
        random.seed(1); x0, z0, x1, z1 = inner.bounds; spots = {}
        for r in order:
            spots[r] = []
            for t in (0, 90):
                w, d = size(r, t)
                for i, j in itertools.product(range(int(x1 - x0 - w) + 1), range(int(z1 - z0 - d) + 1)):
                    at = [round(x0 + w / 2 + i, 2), round(z0 + d / 2 + j, 2)]
                    if inner.contains(lying(r, t, at)): spots[r].append((t, at, lying(r, t, at).bounds))
        apart = lambda p, q: p[0] >= q[2] + GAP or q[0] >= p[2] + GAP or p[1] >= q[3] + GAP or q[1] >= p[3] + GAP
        for _ in range(TRIES):
            used, way = [], {}
            for r in sorted(order, key=lambda r: -R[r]["size"][0] * R[r]["size"][1]):  # the big ones first
                free = [s for s in random.sample(spots[r], min(40, len(spots[r]))) if all(apart(s[2], u) for u in used)]
                if not free: break
                t, at, q = random.choice(free); used.append(q); way[r] = (t, at)
            if len(way) == len(order) and (best is None or far(way) < far(best) - .01): best = way
    if not best: raise SystemExit("no way found in which they all fit")
    # Which way round: so that one comes out of a room near where the next begins, and has to turn little.
    def eyes(r, t):
        p, turn = P[r], R[r]["lies"] + math.radians(t); m = spun(R[r]["middle"], turn); path = p["scene"]["path"]; out = []
        look = path["look"] if isinstance(path["look"][0], list) else [path["look"]] * 2
        for e, l in ((path["in"], look[0]), (path["out"], look[-1])):
            q, l = spun([e[0], e[2]], turn), spun([l[0], l[2]], turn); out.append(([best[r][1][i] + q[i] - m[i] for i in (0, 1)], math.atan2(q[0] - l[0], q[1] - l[1])))
        return out
    cost = lambda turns: sum(math.dist(p[1][0], q[0][0]) + 6 * abs(small(p[1][1] - q[0][1])) for p, q in itertools.pairwise(eyes(r, t) for r, t in zip(order, turns)))
    turns = min(itertools.product(*[(best[r][0], best[r][0] + 180) for r in order]), key=cost)
    for r, t in zip(order, turns): R[r].update(turned=t, at=[round(v, 2) for v in best[r][1]]); print(r, t, R[r]["at"])
    print(f"metres between the middles {far(best):.0f}; from way to way {[round(math.dist(p[1][0], q[0][0]), 1) for p, q in itertools.pairwise(eyes(r, t) for r, t in zip(order, turns))]}")
    open(HAND, "w", encoding="utf8", newline="\n").write(written(hand))
    if a.picture:
        from PIL import Image, ImageDraw
        x0, z0, x1, z1 = whole.bounds; s = 10; im = Image.new("RGB", (int((x1 - x0 + 6) * s), int((z1 - z0 + 6) * s)), "white"); d = ImageDraw.Draw(im); q = lambda c: [((x - x0 + 3) * s, (z - z0 + 3) * s) for x, z in c]
        d.polygon(q(whole.exterior.coords), fill="#eadfce", outline="black")
        for c in whole.interiors: d.polygon(q(c.coords), fill="#9c6", outline="black")
        for i, (r, t) in enumerate(zip(order, turns), 1):
            d.polygon(q(lying(r, t, best[r][1]).exterior.coords), outline="black", fill="#c96"); d.text(q([best[r][1]])[0], f"{i} {r[5:]}", fill="black", anchor="mm"); e = eyes(r, t)
            for (at, _), c in zip(e, ("blue", "red")): x, z = q([at])[0]; d.ellipse([x - 4, z - 4, x + 4, z + 4], fill=c)
        im.save(a.picture)


if __name__ == "__main__": main()
