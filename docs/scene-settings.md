# How each place is shown

The studio saves how a place is shown in `pipeline/scenes.json`. `build_journey.py` lays it over everything else, after `anchors.json` and `overrides.json`, so the site is given what was approved. The site reads `place.scene` and `place.view` from `journey.json`; it never asks for `scenes.json`.

Every field may be missing. **A missing field means: as the site does it today.** The site must work with none of them.

```json
{ "places": { "drone-0084": {
  "scene": { "setting": "outdoor", "move": "orbit", "look": { "haze": 0.3 } },
  "view": { "azimuth": 0.34, "distance": 90, "portrait": { "distance": 118 } },
  "seat": { "position": [-8.66, 42.73], "offset": [4.46, 77.68, 12.97] },
  "saved": "2026-12-24 20:40"
} } }
```

Points are metres **east, up, south** of the place (`position`), as in `view.focus`. Angles are radians, except `fov`. At azimuth 0 the camera stands south of the point it looks at; the azimuth grows as the camera moves east.

## place.scene

| Field | Allowed | Meaning |
|---|---|---|
| `setting` | `outdoor`, `indoor`, `covered` | What kind of place. `covered`: a roof but open sides |
| `move` | `orbit`, `path` | Turn around freely, or follow `path` after pressing the place. `path` can only be saved when there is one |
| `limits.yaw` | `[centre, half]`, centre ±6.2832, half 0 to 3.1416 | The camera stays within `half` either side of `centre`, on the walk and close to the scan. 17 phone scans filmed from one side bring one along (`turn` in `pipeline/stands.json`); a chosen one wins |
| `limits.pitch` | `[low, high]`, ±1.5 | Lowest and highest angle close to the scan; low must be smaller. Missing: 0.04 to 1.35 |
| `limits.distance` | `[near, far]`, 0.1 to 5000 m | How close and how far after pressing the place; near must be smaller. Beyond `far` one is back on the walk |
| `path.seconds` | 1 to 600 | Time for one run. Needed with a path |
| `path.loop` | `none`, `repeat`, `pingpong` | Stop at the end, start again, or go back. Missing: `none` |
| `path.keys[]` | 2 to 200 of `{t, eye, look, fov?}` | Needed with a path. `t` is the share of the run, 0 to 1, always rising. `eye` and `look` are points within ±5000 m, not the same one. `fov` is the upright angle in **degrees**, 10 to 120 |
| `look.exposure` | -3 to 3, neutral 0 | In stops: 1 is twice as bright |
| `look.warmth` | -1 to 1, neutral 0 | Bluer to yellower |
| `look.saturation` | 0 to 2, neutral 1 | |
| `look.contrast` | 0.5 to 2, neutral 1 | |
| `look.haze` | 0 to 1, neutral 0 | |
| `look.vignette` | 0 to 1, neutral 0 | Darker corners |
| `shift.east`, `south`, `up` | ±300, ±300, ±100 m | Moves the scan against the map, on top of what was measured |
| `shift.turn`, `shift.size` | ±3.1416, 0.2 to 5 | Turns it round its middle (positive: to the left); size only for phone scans |
| `come.from`, `whole`, `gone` | 5 to 5000 m, 0 to 5000, 5 to 5000 | Metres of path before and after the place: begins to appear, stands whole, is gone. None of the three: the walk decides |
| `come.style`, `seconds`, `stop` | `wave` or `fade`, 0.2 to 20 s, ±3000 m | How it appears, the least time it takes, and how much further along the path the walk stops for it |
| `walk` | `azimuth, pitch, distance, focus`, and the same in `portrait` | The arrival view of the walk. It always stays outside of the shown circle. Without it, the walk stands where `stand` and the size of the scan put it |
| `dan` | `{at, yaw?}` | Where Dan stands or sits, drawn true to size while the walk is here. Without it, beside the scan, or where the drone saw Dan (`seats.ts`) |
| `find` | true or false | Drone scans only. Can Dan be found here by pressing on them (`site/src/world/hidden.ts`)? Then `dan` is the spot to press, and the drawn figure stands beside the scan instead. Without it, the list in `hidden.ts` decides |
| `about.name`, `about.text` | 80 and 600 letters | Another name; a text, which is kept but not shown yet |
| `checked[]` | up to 60 names | What the owner has looked at. Taken out by `build_journey.py` |
| `look.sight` | 5 to 5000 m | How far one sees in soft fog |
| `look.hour` | 0 to 24 | The hour whose light falls on the land |
| `clean.middle`, `clean.soft` | ±400 m east and south, 0 to 0.9 | Middle of the shown circle, and the share of it that fades out |
| `clean.reach` | 2 to 400 | Metres from the middle beyond which nothing of the scan is shown. The walk stands outside of it. Without it: the thing itself with a piece of ground (phone scans), or as far as the scan is good (drone scans) |
| `clean.haze` | 0 to 1, neutral 0 | How much of the large, faint grey points in the air is taken away |
| `clean.largest` | 0.3 to 3.6 m, today 3.6 | Points larger than this are hidden (drone scans) |
| `clean.shapes[]` | up to 40 of `{kind, at, size?, turn?, keep?, off?}` | Clean-up shapes. `kind`: `ball`, `box`, `cylinder`, `plane`. `at`: metres east, up and south of the place, before `shift`. `size`: half of its width, height and depth in metres, not for a plane. `turn`: radians round the upright, leaning south, leaning west. A shape removes what is inside, a plane what is below; with `keep` only what is inside stays, or a plane removes what is above. `off`: counts for nothing |
| `clean.loose` | 0 to 1, neutral 0 | "Find floaters": how strictly lonely, large see-through and far-off points are removed |
| `notes[]` | up to 50 of `{at, title, text?, view?}` | Text for visitors, pinned to a point. Title up to 60 letters, text up to 1000. `view` as below, without `portrait` |
| `water[]` | up to 6, see below | Clear water instead of the blurred water of the scan |

`water[]` replaces what `data/water.json` measured for the place; `[]` means no water. Points are `[east, south]`, `level` is metres up, all before `shift`, like the clean-up shapes: a scan that is moved, turned or made larger by hand takes its water along. Only the sea keeps the height of the map, and there the scan goes up or down.

| Field | Allowed | Meaning |
|---|---|---|
| `kind` | `basin`, `spout`, `river`, `sea` | `spout`: a basin with something falling in. `sea`: its shore is drawn into the sea of the map, so there is only one sea. The scan is set down so that both have the same height |
| `outline` | 3 to 200 points | The edge. It may run a little under rims and stones |
| `holes` | up to 20 rings of points | Rocks or piers in the water |
| `open` | numbers of sides | Sides that are only the end of the scan (counted by their first corner). The water of the map goes on there |
| `level` | ±200 | Height of the surface |
| `flow` | `[0 to 5, ±6.2832]` | Metres a second, and where to: 0 is south, growing towards east |
| `colour` | `#rrggbb` | Looking straight down into deep water, without the shine of the sky |
| `clearness` | 0.02 to 60 | Metres one can see into it |
| `waves` | 0 to 3, usual 1 | |
| `spouts` | up to 3 of `[east, south, strength]` | Where something falls in |
| `on` | yes or no | |
| `zones` | up to 12 of `{is, at, much}`, `at` 3 to 80 points, `much` 0 to 1 | Sea only. `sand`: shallow water over sand, and pale sand where the zone is dry. `surf`: white water, and dark rock behind it |

`clean.shapes` and `clean.loose` are **not** in the public `journey.json`: `pipeline/compress.py` takes those points out of the light file for good. After a change `build_journey.py` names the scans to convert again. The originals are never changed.

Notes are **published**. The comments of the review page are private and stay in `comments.json`.

## place.view

| Field | Allowed |
|---|---|
| `azimuth` | ±6.2832 |
| `pitch` | ±1.5 |
| `distance` | 0.1 to 5000 m |
| `focus` | `[east, up, south]`, each ±5000 m |
| `turn` | ±3.1416 |
| `fixed` | true or false. True: the camera arrives exactly here, not in walking direction. Inside `portrait` it counts for upright screens only; without one there, that of the view counts for both |
| `portrait` | the same fields; replaces what differs on upright phone screens |

Today's site ignores `view.azimuth` for drone places filmed all the way round (`display: "splat"`): it enters those in walking direction (`rig.ts`, `at()`). `fixed: true` changes that.

"Use my view now" for the closer view on phones saves only `portrait`, with its own `fixed`, so computers arrive as before. For computers it saves the view itself. If the place has a phone view of its own that nobody chose (no `fixed` in it), that one is saved along: same direction and same point, further away by the same share as before.

## Saving

`GET /scenes` returns the whole file. `POST /scenes`, `Content-Type: application/json`, less than 200 kB, saves one place:

```json
{ "id": "drone-0084", "scene": { "look": { "haze": 0.4, "warmth": null } }, "view": { "portrait": null } }
```

- Only the fields that are sent change. `null` removes a field or a whole group; `"scene": null` removes all of it.
- Lists (`keys`, `notes`, `focus`, limits) are replaced whole. An empty `notes` list removes them.
- Answer 200: `{id, scene, view, seat, saved}` as now stored. Answer 400 or 500: `{"error": "scene.look.haze must be a number from 0 to 1"}`, and nothing was changed.
- Unknown fields are refused, so a typing mistake cannot be lost in silence.
- The save before is kept in `scenes.json.bak`. A damaged `scenes.json` is reported and never written over.
- Removing a field brings back what `overrides.json` or the scan itself says. One exception: a view already built into the site's `journey.json` stays until `build_journey.py` runs again, for phone scans and for drone places without a newer splat.

`seat` is written by the server: where the scan stood when a view, limits, a path or notes were last saved. A new training or map fit can shift a place by some metres. Then the studio's `journey.json` has `studio.moved: true`, and `build_journey.py` prints a line. Everything counted in metres (water, path, notes, views, shapes, where Dan stood) is moved along by the difference of `offset`, in the studio as for visitors (`along` in `build_journey.py`); `moved` only asks to look at it once more.

`rev` counts what is saved: whoever sends a change names the `rev` it was made on. If somebody else saved in between, the server refuses and the page joins both and sends again.

## What the studio reads

`/camino/` is the built site in `CAMINO_SITE`. `/camino/data/journey.json` is that site's file with every finished drone splat put in, made fresh each time and written nowhere. For a place with a finished splat:

- `position`, `transform`, `view`, `fitted`: from its newest result, moved by the map fit, as `build_journey.py` does it.
- `assets[]`: one per version, the recommended one first: `{type, source, way, at, url}`. `url` is a full address of the raw `.spz` at `/splat`, on the host the page was asked from.
- `studio`: `{state, stale, way, published, moved?}`. `state` is the group on the board: `look`, `redo`, `keep` or `out`. `published` is what the site itself has now (`position, transform, view, scene, assets, fitted`), or `null`.
- `studio.base`, on every place: `{view, scene}` before the saved settings were laid over them, for "Reset". On places without a finished splat, `base` and perhaps `moved` are all that `studio` holds.
- The place becomes a stop on the walk unless it was left out. `display` is never `none`, so it can always be looked at.

**Choose the file yourself.** `splats.ts` asks for `/camino/splats/<id>.rad` first. That file belongs to `studio.published`, so a place with both (now `drone-0062`) would show the old splat, not the new one. Its axes are the same as those of the new versions (point clouds agree within 0.01 m, the seated scans within 0.2 m), so photos and comments fit both. "As on the site" should use the `.rad` with `studio.published`; a version should use its own `url` with the place's own numbers.

A new place has no entry in `splat-info.json` and no ground patch until `npm run captures` has run for it. Without them the site assumes a radius of 40 m and does not blend the land into the scan. The studio asks the laptop to measure instead, see below.

## Ground of a version

`GET /ground?id=drone-0084&way=long` measures one trained version the way `npm run captures` does (`site/scripts/ground.mjs`), and answers with the same fields as an entry in `splat-info.json`. `patch.url` leads to `ground.bin?...`, relative to the server's root. The first time takes a few seconds, later answers come from the cache. A place or version that does not exist: 404 with `error`; one that cannot be measured: 500 with `error`. `/splats` says in `ways[].ground` whether it has been measured. If `CAMINO_SITE` is set, the server measures new versions by itself, at idle priority.

The cache is `_work/cache/ground`. It can be deleted at any time and is made again.

## Comments and decisions

`POST /comment` answers 200 `saved`, or 400 or 500 and a sentence that says why not. A new comment may carry a `key` (8 to 40 letters, digits, `-`, `_`); the same key for the same place is stored once, so a comment can safely be sent again when the answer was lost. Up to 100 open comments a place; solved ones do not count. Numbers must be finite, spots have three.

`build_journey.py` reads only the decisions from the same file (`PROGRESS_NOTES`, else `<footage>/_work/prep/comments.json`): places marked `out` get no scan, `display: "none"` and no stop, and their names are printed.

All other addresses (`/splats`, `/cameras`, `/photo`, `/about`, `/comment`, `/state`) work as before. `/splats` also gives `position`, and files now answer Range requests.

## Settings of the server

| Variable | Default |
|---|---|
| `CAMINO_SITE` | none; `/camino/` is then empty. The `dist` folder of a build |
| `CAMINO_FITS` | the pipeline folder: where `anchors.json` and `overrides.json` are read |
| `CAMINO_GROUND` | `site/scripts/ground.mjs` next to the pipeline folder; needs Node and the site's `node_modules` |
| `CAMINO_CACHE` | `_work/cache`; the measured ground lies in `ground` inside it |
| `CAMINO_SCENES` | `pipeline/scenes.json`; `build_journey.py` reads the same variable |
| `CAMINO_SPLATS` | folders for `/camino/splats/`, separated by `;`. Default: `public/splats`, `_work/prep/splats`, `_work/splats`, `_work/web/splats`, in the order of the site's own preview |

Try it without installing: `python tests/serve.py 5251` (copies of the notes, never the real ones). `python tests/check.py` runs all checks.

## Suggestions

`GET /ready?id=drone-0084` gives `{view, align, details}` as the night left them in `CAMINO_READY` (default `_work/night/ready`), or `null` for each that is missing. Nothing is taken over by itself: `handles/ready.ts` turns them into lines the owner accepts or not.
