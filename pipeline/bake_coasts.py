"""Real shoreline for every stretch of the walk that runs by the sea or a river, as bake_coast.py does it for one square, in one reading
of the maps: squares of 8 km, 8 m cells, distance to the water's edge squeezed into bytes, packed with deflate.
  python bake_coasts.py <portugal.osm.pbf> <galicia.osm.pbf>      writes site/public/data/coast.json and coast/*.bin"""
import json, sys, zlib
from pathlib import Path
import numpy as np, osmium
from PIL import Image, ImageDraw
from scipy import ndimage
DATA = Path(__file__).parent.parent / 'site/public/data'; N, CELL, SS = 1024, 8, 2; SIZE = N * CELL
T = json.load(open(DATA / 'terrain.json')); OX, OZ = T['origin']; MX, MZ = T['mPerLon'], T['mPerLat']
xz = lambda lon, lat: ((lon - OX) * MX, -(lat - OZ) * MZ)
J = json.load(open(DATA / 'journey.json', encoding='utf8'))
lines, polys = [], []
class H(osmium.SimpleHandler):
    def way(s, w):
        if w.tags.get('natural') == 'coastline':
            try: lines.append([xz(n.lon, n.lat) for n in w.nodes])
            except osmium.InvalidLocationError: pass
    def area(s, a):
        if a.tags.get('natural') != 'water' and a.tags.get('waterway') != 'riverbank': return
        for o in a.outer_rings(): polys.append(([xz(n.lon, n.lat) for n in o], [[xz(n.lon, n.lat) for n in i] for i in a.inner_rings(o)]))
for f in sys.argv[1:]: H().apply_file(f, locations=True, filters=[osmium.filter.KeyFilter('natural', 'waterway')])
print(len(lines), 'coast ways', len(polys), 'waters')
area = lambda p: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:]))) / 2
polys = [q for q in polys if area(q[0]) > 1500]
P = np.array([p for l in lines for p in l] + [p for o, _ in polys if area(o) > 9000 for p in o]); way = np.array([xz(*c[:2]) for s in J['stages'] for c in s['coordinates'][::25]])
from scipy.spatial import cKDTree
by = way[cKDTree(P).query(way)[0] < 900]; tree = cKDTree(by)
old = {s['name']: s for s in json.load(open(DATA / 'coast.json'))['squares']}
# The two squares that are there stay; the rest of the coast is covered in steps, always at the point furthest from any middle.
mid = {k: (s['x'] + SIZE / 2, s['z'] + SIZE / 2) for k, s in old.items()}; left = np.ones(len(by), bool)
for i in ('drone-0098', 'drone-0095', 'drone-0057', 'drone-0009', 'drone-0087'):
    p = next(p for p in J['places'] if p['id'] == i); mid[i[-4:]] = xz(*p['position'][:2])
while True:
    d = np.min([np.abs(by - m).max(1) for m in mid.values()], 0)
    if d.max() < 3200: break
    k = by[d.argmax()]; m = by[np.abs(by - k).max(1) < 3000].mean(0); m = m if np.abs(m - k).max() > 50 or len(mid) > 90 else k; mid[f'c{len(mid):02}'] = tuple(m if np.min([np.abs(m - q).max() for q in mid.values()]) > 1500 else k)
print(len(mid), 'squares')
def bake(name, cx, cz):
    x0, z0 = cx - SIZE / 2, cz - SIZE / 2; S, px = N * SS, CELL / SS; at = lambda l: [((x - x0) / px, (z - z0) / px) for x, z in l]
    near = lambda l: (lambda a: a[:, 0].max() > x0 - 50 and a[:, 0].min() < x0 + SIZE + 50 and a[:, 1].max() > z0 - 50 and a[:, 1].min() < z0 + SIZE + 50)(np.array(l))
    L = [l for l in lines if near(l)]
    im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im)
    for l in L: d.line(at(l), fill=255, width=1)
    lab, n = ndimage.label(~(np.array(im) > 0)); vote = np.zeros((n + 1, 2))
    for l in L:
        for (ax, az), (bx, bz) in zip(l, l[1:]):
            dx, dz = bx - ax, bz - az; h = (dx * dx + dz * dz) ** .5
            if h < 1: continue
            # The land lies to the left of a coastline.
            for side, k in ((1, 0), (-1, 1)):
                i, j = int(((ax + bx) / 2 + side * dz / h * 10 - x0) / px), int(((az + bz) / 2 - side * dx / h * 10 - z0) / px)
                if 0 <= i < S and 0 <= j < S: vote[lab[j, i], k] += 1
    sea = vote[:, 1] > vote[:, 0]; sea[0] = False
    im = Image.fromarray((sea[lab] * 255).astype('uint8')); d = ImageDraw.Draw(im)
    for o, holes in polys:
        if near(o):
            d.polygon(at(o), fill=255)
            for q in holes: d.polygon(at(q), fill=0)
    w = np.array(im) > 0
    sd = ((ndimage.distance_transform_edt(w) - ndimage.distance_transform_edt(~w)) * px).reshape(N, SS, N, SS).mean((1, 3))
    b = np.clip(np.sign(sd) * np.sqrt(np.abs(sd) / 400) * 127 + 128, 0, 255).astype('uint8'); c = zlib.compressobj(9, zlib.DEFLATED, -15); z = c.compress(b.tobytes()) + c.flush()
    (DATA / f'coast/{name}.bin').write_bytes(z); print(name, round(cx), round(cz), 'water', round(float(w.mean()), 2), len(z))
    return dict(name=name, x=round(x0, 1), z=round(z0, 1), size=SIZE, n=N)
out = [old[k] if k in old else bake(k, *m) for k, m in mid.items()]
json.dump(dict(squares=out, attribution='Shoreline: OpenStreetMap contributors.'), open(DATA / 'coast.json', 'w'))
