# Inside and outside: specification for the builder

Source: `_work/studio` (main at 86cc1ca). Trials: `inside/light`, `inside/open-house`, `inside/doorway`. Tags: **[measured]** by one of the trials
or by me, **[guess]** to be proven while building.

## 1. Decision

**Build "The open room" (`light`), standing in the building of "Open house", with the full rooms found by "Doorway".**

A scan made indoors is a room of a building. The building stands on the map in its real outline. On the way down its roof lifts and one looks
over a low wall into the room, with street and land around it. Scrolling on leads down into the room along the way the scan already has, and
back up over the wall. Nothing outside is blurred. The rooms of one building are visited in one go, in the order Dan scanned them.

| 1 to 5 | Dan's new wish | Earlier wishes | Beauty with these scans | Phone | Data | Risk (5 = low) | Sum |
|---|---|---|---|---|---|---|---|
| Open house | 5 | 4 | 3 | 3 | 4 | 2 | 21 |
| Doorway | 4 | 2 | 5 | 4 | 4 | 2 | 21 |
| Open room (light) | 3 | 4 | 4 | 5 | 5 | 4 | **25** |

What the pictures show:
- **Open house**: `museum-open.jpg` is the clearest answer to "one single building". From above, though, one sees what the phone never filmed: smeared floors
  (`boats.jpg`, `villa.jpg`), walls full of black shreds, grey empty poché. The church fails. It needs nine new ways and drops the good ones.
- **Doorway**: `hero-vila.png` and `hero-museum.png` are the best single pictures of all, because the camera stands where Dan stood. But the map is gone for the whole
  visit, which is what Dan said they do not like, and the passage would be an invented place.
- **Light**: runs in the real site, about 105 lines. The lectern without blue sky and the boats without a black wall are plain gains (`shots/museum.jpg`). Weak outside: a box with
  blurred walls on bare ground, and cream fog halfway between rooms (`shots/walk-through.jpg`, pictures 7 and 9).

Taken over:
- from Open house: house in its real outline, roof that lifts with the scroll, low walls towards the camera, floor in the room's colour, amber dots, `r207169`;
- from Doorway: stop cutting the rooms to circles, never show a room from a side nobody filmed, limit on point size, one live room at a time, clock times, "skip on";
- from Light: colours baked from the scan, land taken out by stencil, ways unchanged, existing `shift` and `come` fields.

Not taken: door frames, passage, cloister walk with columns, one dark inside world, cropping the lectern hall to 9 x 10 m.

**Checked for this decision [measured]:** the five rooms with their full boxes (22.5 x 8.4, 18.5 x 5.4, 5 x 5, 18.5 x 18, 24.7 x 7.1 m, walls included) fit together into the real outline of the
convent, beside its cloister, without cropping (`judge/fit.py`, `judge/fit.png`). So "rooms in the real building" and "whole rooms" do not exclude each other.

## 2. What is certain, and what only Dan knows

| | Certain | To ask |
|---|---|---|
| Five rooms, Tue 27 Aug, 12:17, 12:33, 12:46, 13:17, 13:29 | Indoors, Santiago, within 72 minutes. GPS lies around the convent of San Domingos de Bonaval, where the Museo do Pobo Galego is | All five there? Dan wrote "mostly from the Museo de Gallego or something like that" |

Nobody knows which room lies where in the museum. Never write or draw anything that claims it (no room numbers of the museum, no doors with names).

**Rule for the words: no name of a building is shown until Dan has confirmed it.** Before: "Indoors, <village>", with the village from `names.json`. The museum rooms may be put
together before that, as "Indoors, Santiago de Compostela": that they are one visit is certain enough, and Dan asked for it.

## 3. Data

Journey format stays version 1; readers that do not know the fields go on as today.

```json
"buildings": [{
  "id": "museo-do-pobo-galego",
  "name": "Museo do Pobo Galego", "the": true, "named": false,
  "town": "Santiago de Compostela",
  "position": [-8.53907, 42.88301],
  "footprint": { "source": "osm:r207169", "outline": [[-8.5392, 42.8827]], "courts": [[[-8.5390, 42.8829]]] },
  "door": null,
  "eaves": 7.5, "look": "stone",
  "stops": ["luma-gallego-boats", "luma-baskets", "luma-galician-spring-costumes", "luma-facistol", "luma-carts"],
  "outside": [],
  "layout": "arranged",
  "when": "passing"
}]
```
(The coordinates above only show the shape. The pipeline computes them.)

| Field | Meaning |
|---|---|
| `id` | Used in links; never changes. Unique among places, stages **and** buildings |
| `name`, `the`, `named` | `the`: "Inside **the** Museo". `named: false`: Dan has not confirmed it. **Then `build_journey.py` leaves `name` out of the public file** and prints a line; so it cannot slip out |
| `town` | From `names.json`; for the words without a name |
| `position` | One for the whole building: a point **under its roof** (`representative_point`, not the centroid: that lies in the cloister). With it `towns.ts` finds which house to open, so the towns need not be baked again |
| `footprint` | Copied out of OpenStreetMap by the pipeline, simplified to 0.2 m. Missing: the building is the room itself plus walls (Vila Chã until Dan answers, other routes without a map) |
| `door` | `{at: [lon, lat], faces}` or null. Kept only where Dan or the map says it. Not used by the first version |
| `stops` | Ids of its rooms, in order of the visit |
| `outside` | Ids of scans of the same building from outside: `drone-0084` for the church, `luma-as-eiras-pilgrim-statue` for the pensión. Only after confirmation |
| `layout` | `arranged` (put together by us) or `known` |
| `when` | `passing`: it comes where the walk passes. `later`: it belongs to the chapter after Muxía. See 5 |

On a place:

```json
"inside": "museo-do-pobo-galego",
"room": {
  "outline": [[-10.2, -3.7], [11.6, -3.7], [11.6, 4.0], [-10.2, 4.0]], "turn": 0.279,
  "floor": -0.2, "top": 5.9, "cut": 3.0, "blur": 3,
  "colours": "shells/luma-gallego-boats.webp",
  "over": true, "low": [2]
}
```

| Field | Meaning |
|---|---|
| `outline` | 3 to 8 corners in metres [east, south], after turning back by `turn`, as the scan was **measured** (before `shift`), like all points of `scene` |
| `floor`, `top`, `cut` | Metres: floor, ceiling, and the height of the walls while one looks in from above |
| `blur` | Points larger than this are not drawn in this room |
| `over` | May one look in from above? `false`: church, costumes, lectern. They are entered from the side that was filmed |
| `low` | Numbers of the sides that go down to 0.3 m for the look from above. Left out: the sides that face the camera at that moment |

`scene.setting` stays the switch: `indoor` = inside, everything else (also `covered`) = outside. An indoor place without `inside` gets a building of its own, built from its room, without a name.
So "every scan is either outside or inside, and inside is always inside of something" holds everywhere.

**Position of the rooms.** No new field: the pipeline writes `scene.shift` (east, south, turn, up) from the arrangement, before Dan's own settings. A saved `shift` wins.
All five museum places keep their recorded GPS in `position`; only `shift` moves them. The words show the position of the building.

**Files**
- `pipeline/buildings.json` (new, by hand): id, name, the, osm, places inside and outside, arrangement. Nothing in it that can be computed.
- `pipeline/scenes.json`: Dan's answers. New top level `buildings: {id: {name?, the?, named?, order?, osm?, at?}}` and `places[id].scene.inside`. Dan's answers win over `buildings.json`.
- `pipeline/rooms.py` (new): fits outline, turn, floor, top from the scan; bakes the colours; reports the share that is missing. From `light/work/{box,shell}.py`; `rooms.json` there holds nine boxes fitted by eye, start with those.
- `pipeline/arrange.py` (new, small): places rooms in the footprint (from `judge/fit.py`), with a fixed seed, and writes the result into `buildings.json`, where it can be corrected by hand. Start for the museum, as box corners in metres east/south of (-8.5388, 42.88287): boats [-13.1, -17.6, 9.4, -9.2]; baskets [-31.1, -23.6, -12.6, -18.2]; costumes [-24.1, -10.6, -19.1, -5.6], turned 90°; lectern [-32.1, -4.6, -14.1, 13.9], turned 90°; carts [-20.1, 24.4, -13.0, 49.1], turned 90°. One gap (lectern to cloister) is only 0.4 m: that is one shared wall. Turn by 180° where the filmed side otherwise looks away from the previous room.

Order of the rooms: by `date`, unless Dan dragged them. Never by GPS (today: Carts, Facistol, Baskets, Costumes, Boats, just about backwards).

## 4. What visitors see

### Museum
1. From afar: the convent stands in Santiago like the other houses, with its cloister. **One** name over it instead of five.
2. Coming down, about 60 to 30 m off: the roof lifts by up to 6 m and dissolves in dots, and is gone. The walls sink to 3 m, those towards the camera to 0.3 m. In the plan lie five rooms; the first is the real scan, the others are their floor pictures (a small picture from above on the drawn floor) with walls in their colours. Everything between the rooms is one calm, pale floor.
3. Look from above into the boat hall for about two notches of the wheel, at 35 to 40 degrees, over the low wall. House, church and city stay sharp around it. The words come: "Inside the Museo do Pobo Galego" / **Gallego Boats** / "Room 1 of 5".
4. Down over the low wall to the first point of the existing way. Once the eye is below the cut height, walls and ceiling close to full height, so that no sky shows through the gaps. Then the way as it is: same points, same lens, same target.
5. At the end of the way up again, to about 1.5 m above the walls, across the neighbouring wall, down into the baskets. Then costumes, lectern, carts. Between rooms no climb over the city, and no second look from above unless the room is more than 12 m away.
6. After the carts out over the wall, walls grow, roof comes down, the walk goes on. Scrolling back shows the same pictures in reverse.

### Single room (Vila Chã, bar, shower)
The same with one room: house beside the path, roof lifts, look from above, down, along the way, up, roof closes. Until the house is known, a small house of its own stands there with walls 0.35 m thick; it does not replace a real one. The shower is a small room in the large pensión: only the roof within 6 m of it opens, the rest of the house stays.

### Church of Padrón
Not opened from above. Order: the drone scan of the convent from outside (once it is online), then the church. The camera comes down in front of the walls, which make way as a whole while the eye is outside; the scan shows only from where Dan stood. Drawn side walls and vault in the baked colours close the gaps: only 43 % of the walls exist [measured].

### Costumes and lectern
`over: false`. Costumes: a glass case seen from a corridor, 13 % of the walls exist [measured]; enter from the front, about 15 degrees from above, and keep the narrow limits for exploring. Lectern: from above it is a cloud [seen in both trials], so go in low between two pillars.

### All others
Outside scans do not change at all. No label "outside": it would say nothing.

## 5. Order on the walk

- All rooms of a building get the `s` of the building (nearest point of the path in the stage of its first room), plus 0, 0.5, 1 … m through the existing `scene.come.stop`. So `way.ts` joins them by its short leg.
- `when: "later"` is the one switch for "Back in Santiago, 27 August". Whoever builds that chapter asks one function, `spotOf(building)`, for the place on the walk; rooms never get it one by one. **The first version supports only `passing`** and needs no answer from Dan about it. The words "Scanned later, on Tuesday 27 August" already tell the truth.
- An outside scan keeps its own place. If building and outside scan are within 150 m, the outside one comes first, except where the clock says otherwise and Dan confirms (shower on the evening of 24 August, statue the morning after: shower first).

## 6. Words

| Where | Text |
|---|---|
| Line above the name, name confirmed | Inside the Museo do Pobo Galego |
| not confirmed | Indoors, Vila Chã |
| Under the name, several rooms | Room 2 of 5 |
| Date line | as today: "Scanned later, on Tuesday 27 August, 12:33" |
| Note, room of an arranged building | Scanned by phone. The rooms stand in the order I scanned them, not where they really are. Size and direction are estimated. |
| Note, single room | Scanned by phone. Size and direction are estimated. (Add "Its place on the map is a guess." where `positionCertain` is false) |
| Link, only with `outside` | "See it from outside" / "Go inside" |

- "Room" means a scan here. Do not say "hall 2" or the like.
- Titles stay Dan's ("Villa Cha", "Padron Church"); offer the correct spelling (Vila Chã, Padrón) as a question, do not change it silently.
- Phone: "Inside the …" is shown in one line, cut with an ellipsis; "Room 2 of 5" stands behind the date. The trial left it out on phones; it belongs there.
- For screen readers: "Baskets, inside the Museo do Pobo Galego, room 2 of 5, Tuesday 27 August".

## 7. Strip, days, whole route, links, keys

- **Strip**: one mark for each building, however wide the screen. Tip: name of the building, then the rooms, the present one marked. A press goes to the first room, again to the next (as `Marks` does today). Other places closer than 13 px may still share the mark; the building stays one group inside the tip.
- **Days**: in the row of scans a building is one framed group with its name as a heading, "5 rooms, Tue 27 Aug", and its cards in order. A building with one room is a normal card with the line "Inside the …". The number of scans in the head does not change.
- **Whole route**: one name for each building; none of its rooms.
- **Links**: `#luma-baskets` goes on working and lands **in** the room at its best view, walls closed. New: `#museo-do-pobo-galego` lands on the look from above. In `locate()` ids of places win. While scrolling the address names the room. Page title and shared title: "Baskets, Museo do Pobo Galego, Camino de Santiago" (only with a confirmed name).
- **Keys**: no new ones. Page Up and Down and the two arrows on the strip go room by room, N and P by day, Escape leaves exploring. **Skipping**: "Walk past the other rooms" beside Share, from room 1 to the second last, leads to the look back from above after the last room.
- **Play**: as today; the look from above rests 2 seconds.
- **Explore freely**: the eye stays in the room, 0.25 m from the walls and below the ceiling. Costumes, church and shower keep `limits.yaw`. "Back to the walk" as today.

## 8. Reduced motion, and without 3D

- Reduced motion: no roof that travels and no walls that grow. At one fixed spot of the scroll the house changes from closed to open with a 200 ms cross-fade, and in the middle between two rooms the picture changes to the next one, also with a fade. `way.still` keeps the picture at a scan still, as today. The look from above and the best view stay, two still pictures.
- Without 3D (`Rest.tsx`): today only the stages are listed. New: under each stage its scans with still picture, name, date; rooms in one group under the building. Pictures load only when they come into view. The page for one scan also gets the line "Inside the …".

## 9. Code

| File | Change |
|---|---|
| `site/src/journey.ts` | Types `Building`, `Room`. `loadWorld()`: `buildings`, `place.of` (building), `place.nth`. Unknown ids are ignored with a warning. `locate()` knows buildings. One helper `insideOf(place)` for **all** words |
| `site/src/world/rooms.ts` (new, start: `light/site/src/world/rooms.ts`) | Walls, floor, ceiling of a room from `outline` (`THREE.ShapeUtils` for the floor). Walls have a height each. Takes the land out of the picture (stencil, as in the trial) |
| `site/src/world/house.ts` (new) | Outer walls, roof, floor between the rooms, amber dots. Material and roof shape of `towns.ts`; the roof dissolves in dots like the towns, no transparency to sort |
| `site/src/world/inside.ts` (new, pure numbers, no three.js) | `stateOf(building, room, pose)` → `{roof, walls[], ceiling, full}`. Everything depends on the pose alone, thus on the scroll. Here lie the thresholds and the tests |
| `site/src/world/way.ts` | See 10 |
| `site/src/world/splats.ts` | `shut()` false for places with a room. Cut to outline, height and point size, next to `ball.ts`. A room appears from the look-from-above distance times 1.6. Budget see 11 |
| `site/src/world/towns.ts` | `open(position, k)`: the house at that point goes by exactly `k`, **not** by time as `gone` does, or forward and backward would differ. Heights for camera and shadows follow |
| `site/src/world/Scene.tsx` | Adds the two. One label for each building. Land, houses, grass are not drawn while the eye is in a closed room |
| `site/src/world/rig.ts` | `bounds()` for rooms; the height of the land does not count in a room: the floor of the building does |
| `site/src/ui/{Interface,Days,Rest,address,words}` | Words and groups of 6 to 8 |
| `pipeline/{rooms,arrange}.py`, `buildings.json` | See 3 |
| `pipeline/build_journey.py` | Writes `buildings`, `inside`, `room`, order. Keeps `--parts` and `--stands` working: add `--rooms`, which changes only these |
| `pipeline/compress.py` | Rooms keep everything within outline + 0.6 m; today the surroundings are thinned to 200,000 points and cut to a circle. `room` belongs to what makes a light file out of date |
| `pipeline/progress.py` | `RULES["scene"]["inside"]`, `POST /building` |

**Height.** A building has one floor: the median height of the land under its footprint. The outer walls go down into the slope as a plinth. In Santiago the land differs by about 5 m under the rooms [measured]; the trial lifted rooms by hand.

**Cutting the scan.** Drawn walls stand 0.6 m outside of the fitted ones, so window niches stay (in the trial the boat hall lost its panes). Points beyond are dropped. Only while the eye is above `cut`: points higher than `cut` and those within 0.5 m of a low wall are dropped as well; that takes away the torn inner faces.

## 10. The camera

The ways along the scans are **not touched**; in the newest copy of the settings I found (27 Dec, 17:05) none of the nine has a saved one; check the live settings again. If Dan has saved or saves one, it wins and is used unchanged.

New in `Stop`: `over?: Pose` for rooms with `over: true`, computed from the outline: looks at the middle of the room, 38 degrees down, so far off that the outline fills 80 % of the free picture, from the side (long side first; on upright screens the short end) whose azimuth is nearest to `track.at(0)`.

- The leg ends at `over` instead of at `track.at(0)`.
- New piece `down`: a rest of 1,400 at `over`, then `mix(over, track.at(0))`, at least 1,800 long, by the same speed limits (`stir`, `HOP`). `up` is the same backwards.
- `stay` keeps meaning only the way along the scan, so best view, `Mark` and links stay as they are. `Mark` gets `part: 'down' | 'up'`; old marks go on being read.
- Room to room: `across()` with a lowest height, walls + 1.5 m in the middle. Never through a wall higher than the eye. Look point stays on the floor.
- `over: false`: leg and `across` end in front of the open side at 15 degrees.
- Never zoom: distance changes only because the camera travels; the lens goes from the usual one to that of the way during `down`.
- Total for the museum: at most 45,000 of scrolling. If it is more, shorten the ways to `STAY.least`, never the pieces between, and never a way saved by Dan.

## 11. Phone

- 400,000 points in total stay. One live room; the next one starts loading at 60 % of the present way and gets points only on the way across (then half each). All others are floor pictures: 512 px WebP, less than 40 kB each. If the next one is late, its floor picture stays and scrolling waits for nothing.
- Colours of the walls: 192 x 32 px, less than 10 kB a room.
- Upright: look along the length of the room. Boats, baskets, carts gain from that (`open-house/phone.jpg`).
- Trial: 61 pictures a second at 390 x 844 **on this computer** [measured], with the full original files. That says nothing about an iPhone.
- **Gate after stage 2**: Vila Chã and boats on Dan's iPhone, with the light files. Must hold: 30 pictures a second, no reload by the browser, subject not visibly softer than today. If the stencil buffer is a problem: lower the land under the room by 0.5 m through the existing ground patch instead.

## 12. Review page

In the Place tab, instead of "Kind of place":
1. **"Where was this?"** Outside / Inside / Under a roof. (`covered` cannot be chosen today, only read.)
2. With Inside: **"Which building?"** Order of the list: suggestion, buildings used already, named houses of the map within 100 m, "Another one" (type a name or press a house), "I don't know". Suggestions carry "Is this right?" with Yes and No; a suggestion is never saved without Yes.
3. For the museum one question for all five: small pictures, "All in the Museo do Pobo Galego?" Yes / each on its own.
4. **"See it"**: plays roof, look from above and the first metres with today's "Play the way in and out" (`visit.ts` has to know the new pieces).
5. Card of the building: name, "the" yes or no, order by dragging, plan from above in which rooms can be moved and turned; those that overlap turn red. Under "More": corners of the room, `cut`, "May be seen from above".

Every value is saved whole, with undo and Reset like the five parts. Changes to a building get their own `rev`. Nothing is public before the next build.

## 13. Tests

Numbers, without a browser (`tests/inside.mjs`, `tests/test_rooms.py`):
- every indoor place has exactly one building; `inside` and `stops` agree; ids unique; a building without its rooms does not exist;
- `named: false` → the name is nowhere in the public `journey.json` (search the whole text);
- order of the museum rooms by time; Dan's order wins; a saved `shift`, `path`, `lens` arrives unchanged;
- without `buildings` the site gives the same `Way` as today, number for number; all outside stops keep scroll length and pose;
- same `u` from below and above → same pose, roof, walls (extend `scroll.mjs`); no jump over `HOP` in `down`, `up`, between rooms (`smooth.mjs`);
- eye never within 0.2 m of a wall that is higher than the eye; along the way always inside the outline; between rooms above the walls (`walk.mjs`);
- rooms of one building do not overlap and lie in the footprint; `when` moves all or none;
- links to each room, to the building, old marks.

In the browser, at 1440 x 900 and 390 x 844, one picture each: afar, half roof, from above, first, best and last point of the way, between two rooms, leaving. For all nine. **Look at them**; compare with `light/shots/walk-through.jpg`. Also: explore and turn round, reduced motion, no WebGL, scan that does not load (the room stands with floor picture and the words say so).

## 14. Stages

Each can go online alone.

1. **Say where it was.** `buildings`, `inside`, order by time, words, one mark, one name, group on the days page, links, "Where was this?" with name in the review page. No change to the picture. This answers most of Dan's wish and nothing in it is lost later.
2. **Whole rooms.** `rooms.py`, new light files, `rooms.ts`, cut to the outline. First Vila Chã and boats, then the **gate on the iPhone**, then the other seven. Largest gain in the pictures.
3. **Look from above.** `over`, `down`, `up`, low walls, for Vila Chã, bar, shower.
4. **The museum as a building.** `house.ts`, `towns.open`, arrangement, floor pictures, room to room. The largest and riskiest piece. If it gets stuck, 1 to 3 remain a finished state: rooms beside each other on the ground of the convent.
5. **Church with the convent, no-3D list, plan in the review page.** The church's outside waits for the drone scan.

Stop and show Dan pictures after 2 and before 4.

## 15. Risks

- The building with a roof and the look from above have only been drawn on the processor, never in the site; the pieces `down` and `up` have not been tried at all.
- The arrangement looks like a plan of the museum. That is why the sentence in 6 may not be dropped.
- Between rooms the picture may turn milky (trial, lectern). Cut and low walls should help [guess]; if not, a floor picture instead of the scan until the eye is below the cut.
- Nine new light files change what is loaded; size today and afterwards has to be compared.
- `way.ts` is finely tuned. No stage may change numbers of outside stops; the test in 13 guards that.
- The hall of the lectern may belong to the church of the convent (stone arches). Ask, do not guess.
