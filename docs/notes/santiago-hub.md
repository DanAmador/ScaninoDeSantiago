# Santiago as a hub: specification for the builder

Work in `_work/hub-site` (branch hub). Tags: **[measured]** on the real land with the 98 scans (`hub/trial/num.mjs`, `num2.mjs`), **[seen]** in pictures of a
trial in the real page (`scratchpad/hub/design/*.png`), **[judged]** my opinion, **[open]** nobody has tried it. No product code exists yet.

Order on the walk: … Sanatorio (17 Aug, 10:37), title "You have arrived", stairs (17 Aug, 13:33), Cathedral Santiago Side (18 Aug, 09:33), 19 Aug onward as before … Virxe da
Barca (26 Aug, 09:32), **flight**, museum room 1 to 5 (27 Aug, 12:17 to 13:29), Seminario Menor (14:19), rise to the whole route with the numbers.
The 27th goes **by the clock**. Looking at it speaks for that too [seen]: the seminary is filmed from the air, so the rise begins high over the town, not in a room.

## 1. The data

Two new things in `journey.json`, format stays version 1: a list of **hubs**, and in each path its **visits** to them.

```json
"hubs": [{ "id": "santiago", "name": "Santiago de Compostela", "position": [-8.545572, 42.880406] }],
"paths": [{ "id": "the-walk", "type": "guided", "stages": ["stage-01", "…", "stage-19"],
  "stops": ["…", "luma-sanatorio-psiquaitrico", "luma-compostela-stairs", "luma-cathedral-santiago-side", "luma-goal-obelisk", "…", "drone-0098",
            "luma-gallego-boats", "luma-baskets", "luma-galician-spring-costumes", "luma-facistol", "luma-carts", "drone-0103"],
  "visits": [
    { "hub": "santiago", "after": "stage-12", "stops": ["luma-compostela-stairs", "luma-cathedral-santiago-side"] },
    { "hub": "santiago", "after": "stage-19", "id": "back-in-santiago", "name": "Back in Santiago",
      "stops": ["luma-gallego-boats", "luma-baskets", "luma-galician-spring-costumes", "luma-facistol", "luma-carts", "drone-0103"] } ] }]
```

| Field | Meaning |
|---|---|
| `hubs[].id`, `name`, `position` | A town where paths meet. It belongs to no path. Position: where day 12 was recorded to end |
| `visits[].hub`, `after` | The path is in that town after this stage, before the next one. After its last stage: it came back. Nothing says how |
| `visits[].before` | Instead of `after`, first stage only: the path starts there. No `stops`; those belong to the first day |
| `visits[].stops` | In order, all of them also in `path.stops`. Without any: the path only ends there or passes |
| `visits[].id`, `name` | Only for a visit that is a chapter of its own: own row, own mark, own link. The first one has none: it belongs to day 12 |

- Dates are not written down: they are those of the scans. `places[].stage` **stays as it is** (nearest recorded stage).
- Ids of hubs and visits differ from all ids of places, stages and buildings.
- By hand: `pipeline/hubs.json`, the same `hubs`, and `visits: {"the-walk": [...]}`. There a building id may stand for its rooms: `"stops": ["museo-do-pobo-galego", "drone-0103"]`; the
  pipeline puts in the rooms in their order, so an order that Dan drags in the studio wins. A stop that is not shown is left out; a visit left without stops goes, if it has a name.
- `buildings[].when` becomes `"later"` when all rooms are in a visit after the last stage. It is only told; the page goes by `visits`. So rooms move all or none.
- **A second path** brings its own `stages`, `places`, one entry in `paths` with its own `visits` to `santiago`. The cathedral may be a stop of both. Nothing of the first path changes.
- **Old readers** ignore `hubs` and `visits`, go by `stage`, and show everything where it is today (museum on 19 Aug, "Scanned later"). A journey without `visits` gives the same walk as today, number for number.

## 2. From Muxía back, and the end

| | How | For | Against |
|---|---|---|---|
| **A. One arch** | From the last scan straight up, over Galicia, down to the museum | It exists: `across()` does it as soon as the stops stand behind the end of the path. 12,445 of scrolling wide, 12,347 upright, some 18 notches, 15 s by itself; most movement 0.0017 of 0.002 allowed [measured]. At the top all of Fisterra, Muxía and Santiago is seen, both arms of the path meeting there: the hub in one picture [seen] | None found |
| B. Up to the whole route, down again | Today's ending, backwards | Little code | The last picture is spent before the end and comes twice; about 14,000 [judged] |
| C. Fade, or back along the path | | Short | A fade breaks the one continuous world; along the path it looks like walking back, which nobody did |

**Take A.** No line, no marker, no kilometres: the ribbon ends in Muxía, the traveller's light stays there. It does not look like walking: at the top the camera is 67 km off.
- Same both ways: pose depends on `u` alone. Nine pictures forwards and backwards look the same [seen].
- The path has 836 m left after Virxe da Barca [measured]. On this one leg `s` reaches the end of the path at share **0.3** (camera some 8 km off), and goes on to the first stop with the rest. So the walked kilometres are full before
  one is away. The camera does not go by it. `of()` uses the same two pieces backwards.
- Words change at share 0.5, the top: before "Muxía", after "Back in Santiago".
- The museum itself is missing around its rooms (bare ground, `fly-07`): stage 4 of `inside/SPEC.md`, not ours.

**The end.** `End.tsx`, words and numbers stay: "Porto to Muxía", 6 to 26 August 2024, 407 km, 19, 98. These are the walk.
- After the seminary there is no piece of path left, so two things need care [measured]: the camera would stop dead at the last joint (0.0005 to 0), and the rise would be too quick (0.0024, allowed 0.002).
- So: behind the last stop `Way.look` goes on with `at(v, 1 + past(v, u - v.u1))`, without `stop`, `near` 1; and the rise is **7,200** long from where it begins (`brink`), not 6,000 from the end of the path (there it was 6,900 in all).
  A path without a return begins it 900 before its end, as now.

## 3. What each part says

`s` on the walk: end of the stage in `after`, plus 1, 2, 3 … m by order. Behind the last stage that lies beyond `route.length`; `Route.at` gives the end there. So stairs and cathedral stand at
272,023.6 and 272,024.6, the return at 397,666.9 to 397,671.9. Kept apart from it is **`pass`**, where the path passes the scan, which is today's `s`: for height, ground, grass and direction.
No view and no length of any scan changes by this [measured].

| | Stairs, 17 Aug | Cathedral, 18 Aug | Flight, from the top on | Museum, seminary, 27 Aug | Rise |
|---|---|---|---|---|---|
| Date under the name | Saturday 17 August, 13:33 | Sunday 18 August, 09:33 | | Tuesday 27 August, 12:17 | |
| "Scanned later, on" | no | no | | **no**: the day line says the same date | |
| "On the walk" | 279.3 km | 279.3 km | | **line left out** | |
| Height | of the land there (`pass`) | same | | same. With `s` it would say 11 m, that is Muxía [seen] | |
| Day line, bold / below | Day 12 of 19 … 15.4 of 15.4 km / as today | **Sun 18 Aug** / In Santiago de Compostela; no km, no bar | **Tue 27 Aug** / Back in Santiago; no km, no bar | same | same |
| Buttons beside it, N and P | Day 11, Day 13 | Day 12, Day 13 | Day 19, none | Day 19, none | Day 19, none |
| Corner words between scans | as today | as today | "Back in Santiago", Tuesday 27 August, "Walked 406.8 of 407 km" (as today at the end). No clock, height, pace, position | same between its scans | none, as today |
| Address | place id; `#stage-12` between | place id | `#back-in-santiago` | place id | `#back-in-santiago` |
| Strip, spoken | Day 12, 279 of 407 km | In Santiago de Compostela, 279 of 407 km | Back in Santiago, after 407 km | same | same |

The words claim no more than the data: "In Santiago", not "rest day"; nothing about how or when Dan came back.

- **Days are walking days.** "19 days", "Day n of 19" and the row of numbers never change. Rule for the day line: a stop in a visit whose date (there) is not the date of its day shows its own date and the visit.
  N from day 19 leads to "Back in Santiago", P from there to the start of day 19. From the 18th, P leads to the start of day 12.
- **Title of the return**: "Back in Santiago" / "Tuesday 27 August 2024", like the title of a day (5.5 s), when somebody going forwards passes the top of the flight; by N, strip, days page or `#back-in-santiago` the small one
  (2.5 s, `brief`). Backwards none. Not for a link to one of its scans.
- **Arrival title** stays: same words, same spot (where the path first comes to the town), 4.5 s, "17 August 2024, 279 km on foot". From there to the stairs 5,383 of scrolling [measured], 6.3 s by itself; it is
  over before the stairs. Who scrolls wildly sees it over them, as today over the seminary; on phones the name waits (`ui.css` 135). The right picture is now below it: look at it.
- **Strip**: right of day 19 a gap of 4 px and then a piece of its own, 6 % of the width, at least 24 and at most 48 px: a flat quiet line, no height profile, no number. Marks stand evenly in it, by
  order; museum one mark, seminary one (17 px apart at the least, so they never merge). The needle moves on into it. Hover: "Tue 27 Aug" / "Back in Santiago". A press goes to the spot, a tap by finger to the
  first scan. Stairs and cathedral share one mark at the end of day 12, a press goes on to the other. The slider goes to the last stop.
- **Days page**: day 12 gets the cards of the stairs and of the cathedral ("Sun 18 Aug, 09:33": the card does that by itself), day 13 loses them, the museum and the seminary. After day 19 one row more: "Tue 27 Aug" / **Back in Santiago**,
  no profile, no km, no climbing; the museum group and the seminary. Head unchanged: 19 days, 407 km, 98 scans.
- **Links**: `#back-in-santiago` leads to its first scan. All old links go on, `#museo-do-pobo-galego` too; `#stage-13` leads behind the cathedral. `#santiago` is nothing yet, only reserved.
- **Page Up and Down, arrows beside the strip**: scan by scan, over the flight too. After the seminary the whole route. **Play**: goes through everything and stops at the end. "Walk past the other rooms" leads to between carts and seminary.
- **Screen reader** (status line): title of the return "Back in Santiago, Tuesday 27 August"; at a scan as today: "Baskets, inside the Museo do Pobo Galego, room 2 of 5, Tuesday 27 August".
- **Reduced motion**: no flight. One push goes from Virxe da Barca to the first room, one from the seminary to the whole route, as today between any two scans.
- **Without 3D** (`Rest.tsx`): stairs and cathedral under stage 12, after the last stage one entry `id="back-in-santiago"` with name and date, no km, the museum group and the seminary.
- **Light**: turns between the hours of two scans over the leg, as today. **Map names**: unchanged, one for the museum.

## 4. Code

| File | Change |
|---|---|
| `pipeline/hubs.py`, `hubs.json` (new, about 40 lines) | `lay(journey)`: writes `hubs`, `visits`, `when`, and the order of `path.stops`. Says what it left out. Twice is the same |
| `pipeline/build_journey.py`, `progress.py` | Call it right after `buildings.lay` in all three places (`build`, `rooms`, `progress.journey`). `--rooms` thus puts it into a journey that is there; `docs` say so |
| `site/src/journey.ts` | Types `Hub`, `Visit`, `VisitNode` (`places`, `s`, `stage` index, `last`: behind the end of the path). `world.hubs`, `world.visits`, `place.visit`, `place.pass`. Unknown hub, stage or stop: ignored with a warning. `locate()` knows visit ids → `{ place, visit }`. **Only what is on the path is in the world**: scans by `path.stops`, places without a scan by stage. `house()` does not warn about rooms that only another path has |
| `site/src/world/shift.ts` | `moor()`: `pass` = today's `s`; `s` from the visit if there is one, else `pass`. The limit to `route.length` stays for all others. `turned` and `turnPatch` stay untouched, or all light files count as old |
| `site/src/world/way.ts` | Leg over the end of the path: always short, `s` in two pieces (0.3), `of()` likewise. `look()` behind the last stop. `place()`: course and spot on the path from `pass` |
| `site/src/world/rig.ts` | Rise as in 2. `get visit()`: that of `now.stop`, else that of `now.by` once `s > route.length`. `stage`: day of `visit.after`. `day()`, `toVisit()`. `jump` and `scrub` go up to the `s` of the last stop. `resume()`: another visit is another place, however near its `s` |
| `site/src/world/splats.ts` | Only `p.s` → `p.pass` in `survey()` and `lay()` (four spots). Nothing else, the other team works there |
| `site/src/world/scenery.ts` | Ground and grass from `pass`; hand on `rig.s - p.s + p.pass` to `verge` |
| `Scene.tsx`, `store.ts` | `visit?: string` (id or hub) in the store, `title.visit`; the title when a named visit begins, forwards, with the same STRIDE as the arrival |
| `ui/words.ts` | One helper `whereOf(world, stage, visit, stop)` → date, words, buttons, spoken text for `Today`, strip and status line. `dayOf(place)` = `visit.after`, else `stage`, for all that groups by day |
| `ui/{Today,Interface,Days,Rest,address}.tsx/.ts`, `main.tsx`, `style.css` | As in 3. One function strip position ↔ `s` for profile, needle, marks, press |
| `site/scripts/check-public.mjs` | `hubs` and `paths.visits` with their fields among the known ones |
| `docs/journey-format.md` | Section "Hubs and visits" from 1; `end of the walk` corrected |

`scene.come.*` counts in metres of path, which a visit does not have: it is without effect there. Dan has saved none (checked in both copies of the settings), so nothing of theirs is lost; keep it in the data.
Not now: menu, choice of a path, `#santiago` as a page, other colours for another path. The terrain covers only this walk; a second path needs its own baking.

**Tests**
- New `tests/hub.mjs` (numbers, `make()` from `load.mjs`), both shapes of screen: order as at the top; `s` rises strictly; 407 km, 19 days, 98 places; all other stops same `pose`, `long`, `in`, `out` as before; without `visits` the same `Way` as today;
  flight 11,000 to 14,000 long, never above HOP; `of()` and `look()` agree; day, visit, words and buttons at each column of the table in 3; `#back-in-santiago`, old links and marks.
- In it **the second path**, invented in the test: two short stages that end in Santiago, two scans of its own (borrowed files), the cathedral as well, one visit without a name. (a) Added as second entry: the first walk stays the
  same, number for number, still 98 places. (b) Put first: it is walked, ends in Santiago with the cathedral as its last stop, shows only its own places, and rises from there. (c) With a named visit after its last stage it comes back too.
- New `tests/test_hubs.py`: building id → rooms in Dan's order; a scan left out; unknown stage refused; ids unique; `lay` twice; saved settings unchanged.
- To change: `inside.mjs` (rooms stand 1 m apart, by visit), `ending.mjs` (no jump at the last joint, never above HOP), `glance.mjs` (N and P at the two ends). To run: `scroll`, `smooth`, `walk`, `hold`, `flights`, `address`, `check-public`, `test_buildings`,
  `test_rooms`, type check, `compress.py --check` before and after (no light file may become old).
- Pictures at 1440 x 900 and 390 x 844, forwards and backwards: arrival title, stairs, cathedral, leaving on the 19th, nine of the flight, first room, carts to seminary, seminary, four of the rise; strip, days page, no 3D. With a real wheel as well: the trial only
  set the spot. **[open]**: how the flight feels under a hand; if the land of Santiago stands in time on a slow phone; how the strip looks.

Order of work: 1 pipeline and data, 2 `journey`, `shift`, `way`, `rig` with `hub.mjs`, 3 words and strip, 4 pictures, 5 merge `inside`, all tests again. For looks: `hub/trial/serve.mjs` lays `inside/data` over a build (port 5300).

## 5. Only Dan knows (nothing waits for it)

1. Is "Back in Santiago" the right name for the chapter? (Built with it.)
2. Should anything be said about the way back from Muxía, or about the 18th? (Built: nothing.)
3. At the very end "Porto to Muxía, 6 to 26 August": still right, now that Santiago comes last? (Built: yes, it is the walk.)
4. "You have arrived" where the path comes into town, or only at the stairs? (Built: where it comes into town, as today.)
