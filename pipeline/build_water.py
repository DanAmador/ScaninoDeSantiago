"""site/public/data/water.json from what was measured in the scans (_work/water-where.json) and the choices made here by eye."""
import json, sys
from pathlib import Path
DATA = Path(__file__).parent.parent / 'site/public/data'; src = json.load(open(sys.argv[1], encoding='utf8'))
# What each water looks like. Colours are those of the water itself: the shine of the sky is added when it is drawn.
LOOK = {
 ('luma-brunnen', 'long basin'): dict(kind='basin', colour='#222e25', clearness=.3, waves=.8, spouts=[[-.4, 1.0, .35]]),
 ('luma-brunnen', 'spring basin'): dict(kind='spout', colour='#25301f', clearness=.35, spouts=[[.64, 2.63, 1]]),
 ('luma-fountain-roundabout', 'upper bowl'): dict(kind='spout', colour='#56624f', clearness=.3, waves=.6, on=False),
 ('luma-albergue-pontevedra', 'upper bowl'): dict(kind='basin', colour='#696157', clearness=.1, on=False),
 ('luma-albergue-pontevedra', 'lower bowl'): dict(kind='basin', colour='#645a4a', clearness=.1, on=False),
 ('luma-heavy-water-stone-bridge', 'under the arch'): dict(kind='river', colour='#1a2422', clearness=.4, flow=[.25, 0], on=False),
 ('drone-0092', 'sea'): dict(kind='sea', colour='#133f60', clearness=6, waves=1.1),
 ('drone-0095', 'bay'): dict(kind='sea', colour='#1c4c68', clearness=7, waves=.8),
 ('drone-0097', 'estuary'): dict(kind='sea', colour='#1b2428', clearness=2, waves=.6),
 ('drone-0098', 'sea'): dict(kind='sea', colour='#184a74', clearness=6, waves=1.15),
}
# The bay of Lires, read again from a flat picture of many photos that reaches further north and up the river (1.5 m a dot, see at()).
flat = lambda *p: [[round(x * 1.5 - 768.4, 1), round(y * 1.5 - 1018.4, 1)] for x, y in p]
NORTH = [(225, 0), (262, 60), (290, 120), (312, 190), (335, 240), (355, 290), (378, 345), (400, 395), (425, 450), (447, 515), (470, 545), (500, 570), (525, 592), (550, 601), (572, 590), (581, 568), (577, 560), (600, 545), (640, 520), (690, 535), (740, 512), (790, 495), (820, 490), (870, 470), (933, 458)]
SOUTH = [(933, 487), (880, 505), (845, 535), (820, 555), (790, 580), (760, 582), (720, 572), (660, 566)]
DUNES = [(820, 480), (790, 488), (740, 503), (690, 503), (640, 493), (600, 508), (560, 523), (520, 518), (475, 484), (447, 448), (430, 398), (415, 348), (395, 288), (375, 238), (352, 178), (330, 108), (285, 48), (248, 0)]
near = lambda e, s, *p: [[round(x * .4 + e, 1), round(y * .4 + s, 1)] for x, y in p]
# The rocks towards the open sea, and those of Muxia, from flat pictures at the height of the water, 0.4 m a dot.
# The gully behind the headland is hidden from above; it was read from photo 166.
HEAD = [[-258, -14], [-250, 2.8], [-247.4, 8.8], [-243.9, 13.7], [-237.3, 18.8], [-227.7, 30.1], [-232.1, 31.5], [-238, 32.6], [-241.3, 39.3], [-240.1, 47.5], [-242.6, 55.5], [-251.5, 56]] + near(-430, -60, (400, 308), (385, 280), (330, 290), (285, 310), (285, 345), (318, 357), (300, 385), (290, 420), (318, 430), (290, 460), (258, 480), (258, 520), (280, 550), (290, 600), (300, 640), (285, 700), (285, 725))
MUXIA = [[-274.6, -285.6], [164.9, -282.5], [163.2, -55.0], [144.1, -100.1], [118.2, -115.3]] + near(-190, -290, (735, 350), (700, 288), (678, 285), (655, 245), (638, 226), (600, 230), (575, 218), (530, 220), (500, 192), (470, 182), (450, 196), (437, 165), (425, 197), (400, 215), (385, 165), (362, 185), (360, 262), (352, 312), (330, 332), (302, 330), (280, 306), (255, 296), (232, 308), (205, 335), (215, 362), (190, 370), (203, 400), (190, 395), (165, 380), (138, 388), (147, 430), (168, 462), (197, 493), (222, 500), (230, 530), (236, 600), (270, 620), (272, 640), (226, 652), (197, 660), (195, 690), (206, 722), (226, 758), (255, 775), (268, 830), (270, 880), (250, 884), (225, 900), (222, 930), (246, 946), (266, 965), (292, 1012), (294, 1040)) + [[-75.4, 165.3], [-277.8, 163.9]]
# Corners read from single photos: the reed channels of the estuary (430), the cove west of the lighthouse of Fisterra (347).
def instead(outline, a, b, new):
    i, j = (next(k for k, p in enumerate(outline) if p == q) for q in (a, b)); return outline[:i] + new + outline[j + 1:]
REEDS = [[-88.3, -73.8], [-53.5, -73.9], [[-90, -74], [-91.8, -42], [-94, -17], [-90, -4], [-84, 4], [-74, 3], [-70, -7], [-60, -13.5], [-53.5, -22], [-50, -42], [-53.5, -73.9]]]
COVE = [[-202.0, -114.4], [-199.3, -60.4], [[-205, -140], [-186, -127], [-168, -127], [-173, -111], [-190, -101], [-199, -84], [-192, -66], [-189, -48]]]
def lires(outline):
    # From the south bank of the river on, the shore that was drawn from the scan stays.
    k = next(i for i, p in enumerate(outline) if p[1] > -180 and p[0] > 130 and i > 12)
    rest = [p for p in outline[k:] if p[0] > -260] + HEAD
    ring = flat((0, 0), *NORTH, *SOUTH) + rest + [[-768.4, 230]]
    return ring, [0, len(NORTH), len(ring) - 2, len(ring) - 1]
ZONES = {
 'drone-0095': [
  dict(**{'is': 'sand'}, much=.5, at=flat((300, 60), (400, 390), (450, 510), (550, 596), (590, 575), (600, 590), (520, 640), (490, 690), (460, 722), (410, 724), (385, 690), (345, 645), (330, 480), (318, 300), (265, 90))),
  dict(**{'is': 'sand'}, much=.95, at=flat((322, 215), (352, 300), (380, 370), (398, 430), (404, 520), (396, 582), (376, 580), (350, 520), (338, 440), (322, 330), (305, 250))),
  dict(**{'is': 'sand'}, much=.86, at=flat((470, 560), (500, 578), (548, 606), (520, 628), (494, 668), (468, 706), (425, 714), (440, 660), (455, 610))),
  dict(**{'is': 'sand'}, much=1, at=flat(*NORTH[:23], *DUNES)),
  dict(**{'is': 'surf'}, much=.95, at=flat((200, 40), (235, 150), (278, 290), (296, 400), (306, 500), (308, 640), (340, 655), (346, 590), (334, 480), (326, 400), (312, 300), (268, 180), (232, 80))),
  dict(**{'is': 'surf'}, much=.8, at=[[-300, -20], [-255, -8], [-240, 15], [-225, 30], [-240, 60], [-300, 90], [-310, 230], [-365, 230], [-360, 120], [-345, 60], [-300, 40]])],
 'drone-0098': [dict(**{'is': 'surf'}, much=.8, at=[[-170, -215], [-65, -275], [70, -300], [135, -270], [125, -150], [0, -150], [-60, -60], [-95, 60], [-140, 70], [-150, -30], [-172, -110]])],
 'drone-0092': [dict(**{'is': 'surf'}, much=.45, at=[[-60, 300], [-185, 255], [-185, 100], [-110, 120], [-100, 210], [-20, 230], [90, 200], [180, 110], [210, 30], [275, 30], [225, 190], [125, 275]]), dict(**{'is': 'surf'}, much=.8, at=[[-250, -175], [-150, -160], [-140, -90], [-160, -20], [-215, -20], [-245, -80]])],
}
# The numbers of the sea places were measured in the splats with this transform.offset. Every training gives another one, and the site
# moves them along (world/water/rebase.ts). Never take them from a result.json: that changes with the next training.
FRAMES = {'drone-0092': [27.47, 136.45, 41.59], 'drone-0095': [-68.4, 76.49, -18.43], 'drone-0097': [-18.16, 56.88, 0.05], 'drone-0098': [-16.67, 33.99, -63.63]}
# Read again from the points of the line-up at the shore (_work/join-heights/HEIGHTS.md).
LEVELS = {'drone-0092': -26.1}
# Scans that see the sea but have no water drawn yet: how high the origin of their photos lies above it, measured the same way.
# drone-0009 is left out on purpose: 30.3 by its sea, but one survey mark disagrees by 2.4 m. The relief decides there.
ZERO = {'drone-0008': 33.0, 'drone-0057': 44.0}
PROBES = {'luma-brunnen': dict(at=[-.45, 2.35, 0.1])}
places, at, T = {}, {}, json.load(open(DATA / 'terrain.json'))
for w in src['water']:
    k = LOOK.get((w['id'], w['part']))
    if not k: continue
    e = dict(k, outline=w['outline'], level=LEVELS.get(w['id'], w['level']))
    if w.get('holes'): e['holes'] = w['holes']
    if w.get('openEdges'): e['open'] = w['openEdges']
    if w['id'] == 'drone-0095': e['outline'], e['open'] = lires(w['outline'])
    if w['id'] == 'drone-0098': e['outline'], e['open'] = MUXIA, [0, 1, len(MUXIA) - 2, len(MUXIA) - 1]; e.pop('holes', 0)
    for i, c in (('drone-0097', REEDS), ('drone-0092', COVE)):
        if w['id'] == i: n = len(e['outline']); e['outline'] = instead(e['outline'], *c); e['open'] = [k + len(e['outline']) - n if k else 0 for k in e['open']]
    if w['id'] in ZONES: e['zones'] = ZONES[w['id']]
    if e['kind'] == 'sea': at[w['id']] = [round((w['frameOriginLonLat'][0] - T['origin'][0]) * T['mPerLon'], 1), round(-(w['frameOriginLonLat'][1] - T['origin'][1]) * T['mPerLat'], 1)]
    places.setdefault(w['id'], []).append(e)
json.dump(dict(places=places, probes=PROBES, at=at, frames=FRAMES, zero=ZERO), open(DATA / 'water.json', 'w'), separators=(',', ':')); print({k: [q['kind'] for q in v] for k, v in places.items()}, (DATA / 'water.json').stat().st_size)
