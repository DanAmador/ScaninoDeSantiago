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

## The five simple parts

Every scan is described by five parts of `place.scene`. Everything else in this file goes on working, is worked out by itself where nobody chose it, and is only shown under "More" in the studio. All points are `[east, up, south]` in metres of the place, as the scan was measured: `shift` turns and enlarges them with it. Each part is **one value**: it is saved, replaced, undone and taken away (`null`) whole.

| Field | Shape | Meaning |
|---|---|---|
| `sphere` | `{c: [x,y,z], r}`, r 0.2 to 5000 m | What is shown, and what free exploring stays around. Always there |
| `path` | `{in, via, out, look, lens?, blur?, fog?, seconds?, metres?}` | The way of the camera along the scan while scrolling. `in`, `out`: points. `via`: 0 to 8 points between them. `look`: one point, or a list with one for each point (`in`, every `via`, `out`); equal points in it are one target, see "Several things to look at". Missing `look`: the middle of the sphere. `lens`, `blur`, `fog`: the film camera, see "Lens and focus". `seconds` or `metres` of scrolling may be missing. Always there |
| `me` | `{at: [x,y,z], from, sure}` | Where Dan was while recording: the feet. `from`: `recording` (the phone was in their hand), `seen` (in the drone's pictures, or on record), `guess`. `sure`: 0 to 1. **Never drawn as a figure** |
| `water` | list | As below, only where there is some |
| `fog` | 0 to 1 | One number. 0 for most scans |

A place without them works as before.

**Where they come from.** `pipeline/simple.py` works them out from the recording and writes `pipeline/simple.json`: for each scan the parts, and the seat (`rotation`, `scale`, `offset`) they were read in. `pipeline/parts.py` lays them under what was saved: `build_journey.py` for the public site, `preview.py` for `/walk/`, `progress.py` for the studio. If a scan has been moved, turned or made larger since, the points go along. Splats of the first line-ups (`fitted.lineup` is not 2) lie in other axes and get none.

**Which one counts.** First what the owner saved as one of the five parts, then what they saved in the old way, then what was worked out. The old way is read like this; nothing is changed or removed in `scenes.json`:

| Saved | Read as |
|---|---|
| `clean.middle`, `clean.reach` | `sphere`; its height is the one worked out |
| `path.keys` | `path`: first view, up to three between, last view, each with its own look point. The keys stay in the file |
| `walk` | `path` whose middle is the chosen view; in and out lie half a radian to its sides and 1.3 times as far away (not if there are `path.keys`) |
| `dan` | `me`, sure |
| `look.haze` | `fog` |
| `come` | stays what it is: when the scan appears and goes on the walk |

- **A sphere cuts the scan only when Dan chose it.** Then it is also given as `clean.reach` and `clean.middle` (`parts.py` for visitors, `cut()` in `five.ts` for the studio), with `clean.ball: true` beside them. The shader then cuts a real ball, also above and below (`world/ball.ts`); large points at its edge are made smaller until they fit. The land takes over where the ball meets the ground (`met()`). `clean.ball` is only written into what is shown, never saved. In the studio "Only inside the sphere" (key B) looks at a worked-out sphere in the same way without changing anything, and "Cut to this sphere" saves it as Dan's. One that was only worked out cuts nothing: `stand` goes on doing that, for phone scans in every direction by itself. Exploring stays around it either way.
- Old values were chosen where the scan lay on the map, so a hand-made `shift` is taken out of them when they are read. `five.ts` (studio) and `parts.py` (visitors) read them alike; `tests/five.mjs` compares the two.
- Old words leave the file only when Dan presses Reset for that part.
- `checked` may hold the names of the five parts: Dan looked at the worked-out value and found it right. Studio only, never published.
- `path` may hold `keys` beside `in` and `out`; then `in` and `out` count.
- **One movement.** `laid()` in `site/src/world/track.ts` turns the points into the way of the camera. The walk (`way.ts`), the line, Play and the slider in the studio (`ride()` in `five.ts`) all go through it.
- The way is made for wide screens. On an upright phone the camera stands 1.12 times as far away in the same direction, except indoors (`stepBack()`).
- `data/water.json` stays the source of measured water. `scene.water` is only filled if the owner saved some, because `[]` or a list there replaces what was measured.

**All the way round.** `pipeline/orbit.py` works out the path. Nearly every scan was filmed by walking or flying round something, so the path does the same: far in, close and at the height of the phone past the front, round it, far out, always looking at the middle of the thing. It turns as far as the recording is good, at the most 320 degrees for a phone and 270 for a drone. It asks for each spot: how far beside a recorded picture is it, is there room (points of the scan, ground, houses of the map; in a room only where the phone really went), and what would the picture show (things in front, blurs, how much of the subject is hidden). Then it takes the arc along which all this is best, and moves its points until the whole curve is good, not only the points. In and out lie on the side the walk comes from.

- **Three points between are enough**, also for 320 degrees: the curve through five points then runs at most 13 % nearer than a true circle, and what is judged is that very curve. `node tests/orbit.mjs` measures it.
- Where there is no way round (alleys, one side of a wall, a church) the path goes calmly along where the phone was carried, or it was chosen by looking.
- **The top stays in the picture.** The camera looks down at what it goes round, and the nearer it is, the sooner a head leaves the picture. `high_up()` in `orbit.py` measures how far up the top comes; a way that cuts it off costs so much that the camera stays further away, and it looks up to a seventh of the height higher where that is needed.
- **`pipeline/by_eye.json` holds the ways that were chosen by looking at the pictures**, where the numbers do not see what is wrong: a blurred side, a pole or a railing in front, a middle that is not the thing itself. Each has the path, the seat it was read in (so it moves along with the scan), `sure` and `why`, and `middle` if the middle of the sphere was wrong too. The path may carry its own `lens`, `blur` and `fog`: then `filmed.py` leaves it as it is. A wider lens is also the way to get a wide thing into an upright screen. `simple.py` takes them instead of its own; to let it work one out again, take its line away. What is saved in the studio wins over them.
- `simple.json` keeps beside each scene what there is to say of its path: `way: {kind, degrees, sure, why}`. `kind` is `round` (half round or more), `part`, or `along`; `sure` is 0 to 1; `why` one plain sentence for people. Only for the studio, never published.
- `simple.py --ways --all` works out only the paths again. `way_sheets.py <folder> <old simple.json>` draws them: six pictures along each path, two as on a phone, and a map with the recorded positions, the old path and the new one.
- **Exploring allows whatever the path shows**: `bounds()` in `rig.ts` widens the limits by it, also those a person set.

**Again after a training.** `preview.py` runs `simple.py` by itself before it builds, for whatever is new or has changed. By hand, with the Python of the map tools (`_work/tools/osmvenv/Scripts/python.exe -B`):

```
pipeline/simple.py                 what is new or trained again
pipeline/simple.py drone-0084      one scan
pipeline/simple.py --all           every scan
pipeline/simple.py --watch         waits, and does each scan when _work/night/ready is done with it
python pipeline/build_journey.py --parts   puts them into the public journey.json, nothing else changes there
```

It draws every scan from above and from the side, and writes `overview.json` with where each value came from, how sure it is and what is doubtful (into `_work/simple-parts`, or `CAMINO_SIMPLE_WORK`; not in git). `python -B tests/test_parts.py` checks the rules above.

## place.scene

| Field | Allowed | Meaning |
|---|---|---|
| `setting` | `outdoor`, `indoor`, `covered` | What kind of place. `covered`: a roof but open sides |
| `inside` | short name of a building | In which building it was made, if not the one of `buildings.json`. Only in `scenes.json`; the journey has it as `places[].inside` |
| `move` | `orbit`, `path` | Old; kept for data that has it. `path` can only be saved when there are `path.keys` |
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
| `come.style`, `seconds`, `stop` | `wave` or `fade`, 0.2 to 20 s, ±3000 m | How it appears (a room always fades in, because its walls would rise right past the eye), the least time it takes, and how much further along the path the walk stops for it |
| `walk` | `azimuth, pitch, distance, focus`, and the same in `portrait` | The arrival view of the walk. It always stays outside of the shown circle, at a phone scan outside of the thing itself. Without it, the walk stands where `stand` and the size of the scan put it |
| `dan` (old, now `me`) | `{at, yaw?}` | Where Dan stands or sits, drawn true to size while the walk is here. Without it, beside the scan, or where the drone saw Dan (`seats.ts`) |
| `find` | true or false | Drone scans only. Can Dan be found here by pressing on them (`site/src/world/hidden.ts`)? Then `dan` is the spot to press, and the drawn figure stands beside the scan instead. Without it, the list in `hidden.ts` decides |
| `about.name`, `about.text` | 80 and 600 letters | Another name; a text, which is kept but not shown yet |
| `checked[]` | up to 60 names | What the owner has looked at. Taken out by `build_journey.py` |
| `look.sight` | 5 to 5000 m | How far one sees in soft fog |
| `look.hour` | 0 to 24 | The hour whose light falls on the land |
| `clean.middle`, `clean.soft` | ±400 m east and south, 0 to 0.9 | Middle of the shown circle, and the share of it that fades out |
| `clean.reach` | 2 to 400 | Metres from the middle beyond which nothing of the scan is shown. The walk stands outside of it; at a phone scan only outside of the thing itself (`stand.edge`), so there the circle can be wider. Without it: the thing itself with a piece of ground, or as far as `stand.wide` says (phone scans), or as far as the scan is good (drone scans) |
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

`clean.shapes` and `clean.loose` are **not** in the public `journey.json`: `pipeline/compress.py` takes those points out of the light file for good. After a change `build_journey.py` names the scans to convert again, and `compress.py --cuts pipeline/cuts.json` writes them down for GitHub. The originals are never changed.

Notes are **published**. The comments of the review page are private and stay in `comments.json`.

## Lens and focus

Three more numbers of `path`, each **one value for the whole way or a list with one for each point** (`in`, every `via`, `out`), like `look`. Missing: as ever, and nothing about the picture is different.

| Field | Range | Meaning |
|---|---|---|
| `path.lens` | 20 to 90, usual 42 | Upright angle of the lens in **degrees, as on a wide screen**. Upright phones make as much more of it as they do of the usual one (42 is 50 there, 72 is 83) |
| `path.blur` | 0 to 1, usual 0 | How soft the picture gets before and behind the subject. 1 is the most the site ever does, about 3 pixels far behind it on a laptop |
| `path.fog` | 0 to 1, usual 0 | The fog of a low view. Only beside a `lens` or a `blur`, and only where nothing is said of `fog` or `look.haze`: a fog that Dan chose counts alone, also none at all |

- **For a statue:** `in` and `out` as usual, and between them low, near and wide. Low and far away with a wide lens only makes it small.
- **The size changes evenly.** The lens is counted by how much smaller it draws, as distances are (`site/src/world/film.ts`), rests at both ends, and never goes past what a point asks for. The way is measured by both, so a lens that opens takes its share of the scrolling.
- **Only close by, and never the world.** The subject and a fifth of the way before and behind it stay sharp. The blur comes in with the scan and is gone where the eye is further off than about 40 m. It softens points of the scan only. The land of the map always stays sharp.
- **On phones and light devices nothing gets soft**: large points cost them the most.
- Points right before the lens (nearer than about a tenth of the way to the subject) fade away on a way with a `lens`, on every device.
- `path.fog` begins behind the subject and is full at the rim of the scan, in the colour of the air over the land, so that torn edges go into it. It belongs to the low view, which has the sky behind it: `in` and `out` have none, for seen from above it is a grey veil over the grass. The scene's own `fog` always lies where it lay.
- The point may lie as low as 0.2 m over the ground, or 3.5 % of the way to the subject if that is more.
- Exploring keeps the lens it began with, or the scan would change its size under the hand; blur and fog go.

**Where they come from.** `pipeline/film.py` looks for each scan how it is best filmed and writes `pipeline/film.json`: a `style` (`statue low and wide`, `room`, `wall or detail`, `overlook`), what goes with it, `why` and how `sure`. It holds no way, only clean low spots in each direction. `filmed(path, film, mid)` in `pipeline/filmed.py` makes the film version of any way from it (one that comes closer by itself stays as it is, and so does one with a single low dot beside its middle), so `film.json` stays right when the ways are worked out anew. `parts.py` does that when it lays the parts under what was saved, from `sure` 0.6 on. A way that Dan drew, chose or found right (`checked`) is never touched.

```
pipeline/film.py                   what is new, trained again, or has another way
pipeline/film.py luma-vakner       one scan
pipeline/film.py --all             every scan
```

A low spot counts where the phone recorded near it (`sfm_poses.json`), the air is free in the scan and on the land, and a drawing of it (`draw_splat.mjs`) shows the subject with nothing large before it. It never looks up by more than 16 degrees, and smeared ground may not cover the foot. The size of today's way counts for it, so **run it again whenever the ways have changed** (`simple.json`): about ten minutes for all scans with `--jobs 8`. Scans that only looking at the site rules out are in `BY_EYE` in `film.py`. The drawings, and today's way over the film version, lie in `_work/film/pictures`.

## The five simple parts on the visitors' page

Metres `[east, up, south]` from the place, before `shift`: when a scan is turned or made larger by hand, all these points go with it.

| Part | What the page does with it |
|---|---|
| `sphere` `{c, r}` | Exploring stays around it, and a path without `look` looks at `c`. It cuts nothing by itself: that it does is said by `clean.ball`, with `clean.reach` and `clean.middle` for the camera, which whoever lays a sphere of the owner over a place writes as well. Missing: a ball round what stands there |
| `path` `{in, via, out, look, lens, blur, fog, seconds, metres}` | The way of the camera while scrolling. Missing: a small turn round the arrival view (`walk`, else worked out from `stand`) |
| `me` `{at, from, sure}` | Kept, never drawn |
| `water`, `fog` | `water` as below. `fog` counts before `look.haze`; without either there is none |

**The way along a scan** (`site/src/world/track.ts`, `way.ts`). `in`, up to eight `via` and `out` are joined by one smooth curve at an even pace. Before `in` and after `out` the camera glides down from the walk and up to it again; where two scans are close it goes across in an arc, high enough to see the town from above, and the scrolling this takes is what passes in the picture on the whole of it, not its quickest moment. The pace is even in the picture, measured along the curve itself, so that a wide turn does not hurry between two dots. Scrolling takes as much as passes in the picture, 2,800 to 11,500 of scrolling (a notch of the wheel is about 700, or 20 degrees on the widest ways); with a hundred scans on the walk, more would be work. However wildly somebody scrolls, the picture turns by some 45 degrees in a second, and by some 62 for a hand that goes on pushing for more than a second. A scan stands for about three seconds at the least (`STAND` in `way.ts`), also where hardly anything turns; `seconds` or `metres` of a saved path go before that. Its name fades as soon as the scan is out of the picture (`shows()` in `rig.ts`). Whoever comes by a link, by "Next" or by a click stands in the middle of the way, or, where that shows the back of the thing, at the spot that shows its best side (`stand.azimuth`, `view.azimuth`, `walk`); the pictures on the page with all days are taken there too. `metres` says it directly, `seconds` for the walk by itself. A way straight through what it looks at is led round it, and one that cannot be used is left out, with a warning in the console. On upright screens the eye stands 12 % further from what it looks at, but not indoors. The eye never comes below the ground: where a point lies too low, the camera looks down more steeply instead.

**Several things to look at.** Equal points in `path.look` (to 0.02 m) are one target: the studio calls them A, B, C and so on and keeps each letter in the browser (`localStorage`, `camino-studio-letters`), also over a reload. Nothing of that is saved, and a path with one target is still written with one point. A target is given to a dot, placed by a press on the scan, dragged or removed in `studio/handles/targets.ts`, `parts.ts` and `partKinds.ts`; no dot may be nearer to its target than 0.2 m. On the walk:

- Where dots share targets that lie apart, the camera does not slide its look point through the air between them. It turns its head from the one to the other (`turning()` in `track.ts`), and the turn counts in the pace: the eye slows down for it. A list in which every point is another one moves as it always did, unless that leads close by a target.
- The best side, from which exploring begins, is a moment at which it looks at one of them (`bestOf()` in `way.ts`), and the free view turns round that one.
- What stands between the eye and the thing looked at steps aside, for the thing of that moment and not for the middle of the scan, and no target ever steps aside for another (`several()` and `aim()` in `splats.ts`). The room of each is a quarter of the distance to the next, 0.4 to 2 m, and what lies in the middle part of the scan stays whole as before. Above 1.2 m the room gets narrower, so that the crown of a tree beside a statue steps aside. A single target further from the middle than the scan's `edge` is treated in the same way.
- Such a way may be up to 20000 long in scrolling (`WEAVE` in `way.ts`; all others stop at 11500), and its turning counts the whole picture, also when it rolls. On the way in the picture turns to what `in` looks at from further away, on the way out it stays with what `out` looks at, and the scan opens earlier where that lies outside of its middle part (`early`, `opened()`).
- The way must not come nearer than 0.15 m to any target, also to one that is not looked at just then; otherwise visitors get the usual way. The studio says so before that, when the line between two dots leads through a target (`crossing()`).
- A target that the walk never shows is marked "Not seen by visitors", in the picture and in the card (`visible()` in `studio/path/around.ts`). The small picture, and the big one after "Swap", have the lens, blur and fog of the path and show as much of the scan as the walk does.
- Who starts exploring between two targets is turned to the nearer one in the picture (`face()` in `rig.ts` and `explore.ts`).
- `node tests/targets.mjs` measures the movement, `tests/targets-page.mjs` works the page.

The older `path.keys` is read as such a way: its ends and up to three views between them. It no longer plays by itself.

**The same spot of the walk is always the same picture**, in both directions and at any speed. Only what somebody did not cause by scrolling (land that came late, another shape of the screen, a saved setting) is made up for gently.

**Exploring** (`explore.ts`): the button "Explore freely", dragging with the mouse, or two fingers at a scan. `limits` count there as before; without them the eye comes as near as 0.12 and goes as far as 2.6 of the sphere's radius, or 1.6 of the distance on the walk. What it looks at stays in the sphere. The walk waits, and "Back to the walk", Escape or the back button of the browser glide to exactly the picture one came from. The wheel zooms while exploring, so it does not lead back.

**The drawn figure** is switched off with `FIGURE` in `site/src/config.ts`. Finding Dan in the drone scans does not need it.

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

### Where was this?

`scenes.json` also has `buildings: {id: {name, the, named, osm, at, order, rev, saved}}`: what was answered about a building. `POST /building` with `{id, rev, set: {…}, homes: {place: building}}` saves both together or nothing; `null` takes an answer away, an old `rev` gives 409. The answer has `answers`, `buildings`, `inside`, `base` and `places` as they are now.
`GET /houses?id=<place>` gives what is round a scan on the map, and suggestions with a reason. Nothing of it is saved before somebody says Yes in the panel. Both come from private files (`CAMINO_NEAR`, `CAMINO_SUGGESTED`, by default in `_work/inside`); without them the list is empty and a name can still be typed.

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

A comment needs no `view`: without `view`, `spot` and `photo` it is about the whole scan, or with `part` (`sphere`, `path`, `me`, `water`, `fog`) about that part. Comments from before have no `part` and mean what they always meant.

`GET /found` tells how the five parts were worked out: `{id: {from: {part: words}, sure: {part: 0 to 1}, doubts, ask}}`, read from `overview.json` of `simple.py` (`CAMINO_SIMPLE_WORK`, else `_work/simple-parts`). `status/known.ts` puts the words of `simple.py` into plain sentences; one it does not know is shown as it is. Without the file the board shows only what the journey says.

**Keep saves too.** With changed settings the button says "Keep and save": the decision and `POST /scenes` go together, and whichever of the two fails is said in the bar. The other decisions leave the changes unsaved, as the save bar says. "Undo" puts back the settings from before as well, also after a reload of the page on the same device; what was changed is then on screen again, not saved.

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

## Seeing the path in the studio

- **How a scan opens** (`studio/path/opening.ts`, the numbers in `overlook.ts`): from where the whole path, what it looks at, the sphere and the scan are in the part of the picture that no panel, bar or small picture covers, clear of trees and walls. "Reset view" goes there again. Rooms, and scans the path leads through (`shut` in `world/splats.ts`), open from close behind the path instead, where they are sharp. Whoever moves meanwhile is left alone; only a reload brings back the last view. All handles are there from the start, the path strongest; a press on one opens its card, a press on the line moves the slider there and offers "+ Dot here". What lies outside of the picture of the sphere's size, You and Fog stands at its rim with an arrow, and a press goes there. A handle only moves once the hand is 4 pixels away (7 for a finger), so a press never changes anything.
- **Keys**: H hides all handles and the small picture and brings them back, I closes and opens the small picture, X swaps it with the big one, Escape swaps back. What was chosen is kept for the next scans and after a reload. Both step back in the raw view, behind a photo, in the blind comparison, and under Versions as soon as another version is asked for (`inWay` in `studio/state.ts`).
- **What visitors see** (`studio/path/second.ts`, the window in `Peek.tsx`): a small second picture that plays the whole visit in a loop: way in, path, way out (`visit.ts`; the slider runs from -0.35 to 1.28, 0 and 1 are In and Out), unsaved changes included. With "reduce motion" it waits for Play. It measures what it costs: on a slow device it is drawn less often, then less sharp, and stands still while the big picture is being moved. It has a `SparkRenderer` of its own that shares the loaded points and their levels of detail with the big one and is asked only when something has changed. It is drawn into a corner of the canvas right before the big picture and copied out in the same task. Which points are loaded is still chosen for the big picture, so what lies behind its camera can be coarser in the small one. "Move freely" opens a phone scan further than the walk does, so `studio/path/around.ts` puts the scan, its ground, the drawn trees (a second table, planted for this eye), the houses and the fog as the walk has them for the moment of sorting and drawing, and back. The heights of the camera are those of the walk's own land (`walked`), and the scan is always cut as for visitors, whatever "Everything" shows in the big picture. Only the tufts of grass stand where they were planted for the big picture.
- **Play the way in and out** (key V, `studio/path/Watch.tsx`): the film of `handles/run.ts` in full size with the site's own words. The wheel or a finger scrolls it as on the walk; space, arrows, Home, End; Escape goes back to the same spot. The film says when things happen; the height of the camera is asked for anew at every moment, because the land rises and sinks with a scan next to it. A scan next to it is the one of the studio, which may not be online yet: then the bar says so.
- **Circle it, Half circle, Pass by** (`studio/path/whole.ts`): write an ordinary `path` of at most five dots round what the path looks at now. The dots stand a little outside of the asked distance, because the curve between them runs inside; a full circle stays within 11 % of it (`tests/whole-paths.mjs`). In a room (`setting: indoor`) no dot lies behind a wall or outside the sphere, and "Pass by" is about three quarters as long as the distance.
