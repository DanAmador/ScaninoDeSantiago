# The studio and the new map view, joined

This clone (`_work/join`, branch `main`) holds the studio (95159c7) and the new map view with water (49406fe) as one.
Nothing outside this folder was changed, and nothing was pushed.

**The rule everywhere:** the new map view decides how visitors walk, stop, go closer, and at what size scans stand. The studio's
handles, clean-up, limits, marks and comparison sit on top. Without settings, the walk is the same as before the joining:
252 stops and shapes compared, 0 differ.

## What clashed

| File | Chosen |
|---|---|
| `world/rig.ts` | The new walk. Added: `berth` (where the walk comes down, also for a setting only being tried), `bounds` (the one place for near, far, low, high) and `replan` (keeps your place on the path) |
| `world/splats.ts` | Both. The new way of appearing, with the studio's circle, clean-up, marks and colours on top. New water also hides the old water while clean-up shapes are at work |
| `world/terrain.ts` | The new land with one sea, plus "moved up by hand" |
| `world/Scene.tsx` | The new one |
| `studio/frame.ts` | The studio's, without the old enlarging of small scans |
| `scripts/check-public.mjs` | Both lists |

## What git did not show, and is repaired

- **Sizes would have been applied twice.** Settings saved on a phone scan at its real size would have been enlarged again at the next
  build. `build_journey.py` now sets the real size itself, before the settings (`pipeline/sizes.json`, `stands.json`).
  `site/scripts/take-sizes.mjs` is gone. All 104 places come out as before.
- **"Indoor"** of nine phone scans got lost in the studio. The server now takes it from `sizes.json`.
- **"No water here"** (an empty list) was thrown away when saving. It is kept now.
- **Water of a scan that was turned, enlarged or raised** stayed behind. It goes along now; only the sea keeps the height of the map.
- **A place at the very start of the path** (Porto Cathedral) gave a broken number for its spot on the scroll.
- The studio's arrival view, limits, marks and "Way in and out" were still worked out with the old walk.

## Settings that mean something else now

| Setting | Before | Now |
|---|---|---|
| Arrival view | the closer view, unless chosen | beside the scan. It never goes inside the shown circle; a view drawn nearer is kept at its edge |
| Closer view | where the walk ended | only after pressing the place |
| Circle that is shown | all of it | phone scans: the thing and the ground around it. Drone scans: as far as the scan is good (Porto 80 m, Lanhelas 50 m), else 90 % of the covered ground. The walk stands outside of it, so a smaller circle also brings the arrival nearer |
| How near and far | 0.18 to 2.6 times the closer view | from the edge of the thing itself to half as far again as the walk stands |
| How low and high | from 7° below | from 2° above the ground |
| Size, phone scans | an estimate, shown larger from afar | real size, always |
| Camera path | played on the walk | only after pressing the place |
| Turn while passing | 13° each side, not for all | 9° each side, for all |
| Begins to appear, stands whole, is gone | from the old walk | worked out from the new one. Chosen marks work as before |
| Where Dan stands | kept, not drawn | drawn there, true to size. By itself: beside the scan, or where the drone saw Dan |
| Indoor | dark at once | dark only after going closer |
| Way in and out | one glide into the scan | path, arrival, press, closer view, back to the path, gone. Compared with the real walk at 4 places: no difference |

All settings: `docs/handles.md`. Allowed values: `docs/scene-settings.md`.

## Water in the studio

Under "How it is shown": Water, Water level, Edge, Flow, Waves, Clearness, with handles in the picture, for up to 3 waters a place.
"Water found" is back for the two rivers of the night (drone-0084, drone-0071). Taken over, they stay off until switched on.
Holes, open sides, colour, spouts, sand and surf have no handle.

## Still to know

- **Lires Beach**: without a chosen arrival view the walk of today's public data looks from the south, and the hill hides the restaurant. The studio and `preview.py` open it from the suggested view.
  Large scans not on the site yet are also seen from far off (Lires Beach 432 m, Seminario Menor 406 m).
  "Go through them" suggests a nearer view for both; taking it is the repair.
- In a phone's narrow picture the closer view of Brunnen is mostly wall. It was the same before the joining.
- Dan's feet can sink a little into soft ground (Porto ángel, Brunnen). Also as before.
- A scan moved by hand settles on the land at its new spot, and the eye settles with it (0.7 m in the test at Padrón).
- A place whose ground has not been measured when the page opens has no "Way in and out" until the page is loaded again. As before.

## Bringing it to the studio

See `INSTALL-JOIN.md`: every step and the way back, tried on copies.

## Repaired after the reviews

- **A room inside a house** (Padrón): the phone scan of the church's inside is not drawn on the walk while the drone scan of the convent covers the spot. Its stop
  shows the house from outside; "Look closer" shows the room and puts the house away (`houses()` in `splats.ts`).
- **Pieces of sky**: large blue points from 5 m above the ground, and large pale ones from 18 m, are never drawn (shader in `splats.ts`), in every scan and without a setting.
  Fog scans keep their mist. Counted over 13 scans: at most a few hundred to a thousand points a scan.
- **Trees** have real leaves at every distance, fewer and larger ones further off. The soft dabs are gone. Time per frame the same as before.
- **Zooming out** of the closer view ends at the scan; the next push of the wheel walks on.
- **Drawn Dan** stays away where there is no free spot (`alone` in `stands.json`: "all", or "tall" for phones only).
- **Turning** beside 17 phone scans filmed from one side stops where the scan ends (`turn` in `stands.json`).
- **Studio**: "Go through them" asks about light from the arrival view, shows the reasons only behind "How?" or "Why?", asks nothing about water outside the circle and
  ends where you stood. "Show all settings" frames the scan and leads back. "Play the way in and out" plays. A place without a view opens with the suggested one and says so.
- **Saving**: two devices never undo each other's change; see `rev` in `docs/scene-settings.md`.
- "Next scan" takes at most 4.6 s to fly, and a second press goes on to the one after. A weak connection says so in plain words with "Try now".

Tests for these: `tests/join-fixes.mjs`, `join-studio-go.mjs`, `join-studio-all.mjs`, `carry.mjs`, `damage.py`, `check-public.mjs`, `smooth.mjs`.

## Finding Dan

Whoever presses on Dan in a drone scan gets a short surprise: the points they are made of there fly up, are a scallop shell for a moment
and drift off (3 seconds). Then a small line, "You found me, 2 of 6", and at that place "You found me here". Kept in this browser only. Nothing hints at it before.

- **Where**: `world/hidden.ts`, six places: 0001, 0009, 0062, 0090, 0095, 0097. Only those whose scan is on the page count, so today's public scans make it two (0001, 0062).
  Left out after looking: 0071 is a blur there, 0092 and 0098 end before the spot. Places still to be trained: look at `tests/find.mjs ... views`, then add a line.
- **What counts** (`world/finder.ts`): 22 px around Dan for a finger, 11 for a mouse; not when they are smaller than 5.5 px, further than 350 m, or something of the scan, the land or a house is in front.
- **The surprise** (`world/reward.ts`): a class with `group`, `play`, `update` and `dispose`. A drawn character would be another one of these; `reward()` gives it out.
- **Changed**: at these places the drawn figure no longer sits on Dan's spot (0001 and 0062) but stands beside the scan, so that the real one can be seen. "Leave it out" in the studio brings the old way back.
- **Keyboard**: after "Share" comes a button "Is Dan here?" that is only drawn while the keyboard is on it. Every scan has it, so it gives nothing away.
- **Studio**: "About this place", "Find me" (`scene.find`): in the game or not, and "Try it". The spot is that of "Where Dan stood".
- Lires Village (0097) on an upright phone: Dan lies outside of what the closer view can turn to; one has to leave the path to see them.

## Heights, light files, lost pictures

**Heights.** The height of a scan comes from the ground of the whole scan, not only from the shown circle. Beside the sea the land takes its
shape from the scan as well, where its ground is even; spikes at the thin outer edge are left out. `water.json` says for which
`transform.offset` its numbers were written (`frames`), and the page moves them along (`world/water/rebase.ts`), so a new training no longer
breaks the sea. Water you draw yourself, the path, notes, views and shapes move along too, in the studio as for visitors (`tests/carry.mjs`). In the browser the zero of the scans stands at 162.55 (Fisterra),
77.79 (Lires Beach), 58.98 (Lires Village) and 39.49 m (Muxia); right are 162.5, 77.8, 59.0, 39.5. Also fixed for when they are trained: 0008 (33.0) and
0057 (44.0). Not applied, only suggested: 0009 (30.3, one survey mark disagrees) and Porto (118, good to about 4 m; the relief gives 117.7).

**Where Dan stood** at 0001 and 0062 is now written in the axes of the scan (`seats.ts`), so it follows every new position by itself.

**Sharper points.** `blurAmount` 0.1 instead of 0.3. Against photos kept out of the training: Porto the same error, sharpness 0.56 to 0.72 of the photo;
Seminario Menor 0.2 dB better, 0.52 to 0.81. Sliding the picture by quarter pixels (Seminario Menor): less flicker, not more (1.25 instead of 2.31 of 255);
0.05 and 0 are restless. 0.2 is in between.

**Loading** (`blocksAt` in `splats.ts`). Header and first block come in one request. A scan that has not begun to stand gets the first block, then a few
more as it grows in the picture, and all of it once somebody has been beside it for half a second. Fetched from five times the
usual distance: 2.6 to 4.3 MB instead of 8.3 to 8.6. Beside a scan it is complete as fast as before (3.6 to 4.8 s at 20 Mbit/s, before 3.7 to 5.9).
A steady walk past ten scans, stopping nowhere, still loads all of them: there is nothing to save there.

**Light files.** `compress.py` first takes out what the page can never draw (`scripts/shown.mjs`, the same rule as the page, `world/shown.ts`), and thins only what is
still above 720,000 points (phone scans 600,000).

| | before | now |
|---|---|---|
| Porto, night | 8.8 MB, 357,000 points can be seen | 5.7 MB, 391,000 |
| Seminario Menor, night | 8.4 MB, 369,000 | 5.4 MB, 369,000 |
| Lanhelas, night | 8.7 MB, 446,000 | 7.4 MB, 519,000 |
| Monte Aro, kept | 8.7 MB, 201,000 | 6.6 MB, 468,000 |
| Fisterra, kept | 8.8 MB, 79,000 | 3.0 MB, 208,000 |

Changing the shown circle, the turn or the size of a scan now makes its file old; `build_journey.py` says so.

**A look at finished scans:** `python pipeline/preview.py`, then `python pipeline/preview.py --show 5291`. It takes the version you kept, else the one of the night, puts everything
in `_work/preview`, lists the sizes and publishes nothing. `--list` only says what it would take. What waits for a yes is in `waiting.json` there.
Lanhelas (0062): `night/ready` found no clear seat with the new splat, so the one of `anchors.json` stays.

**Lost pictures** (`recover.ts`, `ui/Rest.tsx`): the page comes back at the same place, in the studio with the same version, camera and unsaved changes. Tests: `tests/lost.mjs`, `tests/lost-studio.mjs`.

**One splat without `result.json`** emptied the studio's whole list for as long as it took to write that file (a number json cannot hold). Fixed in `progress.py`.

The server of a test cuts versions with `cut.py`, and the night run waits up to ten minutes when it sees that name. Copy `_work/cache/cut` into the test's
`cache` folder first.

## Checked

- Type check, both builds, `check-public` for both.
- Without a browser, all good: walk, hold, water, settings, handles-numbers, handles-ends (17,666 changes against the server's rules),
  handles-table, clean-numbers, body, cloud, order, spz, check.py.
- In Chrome on the graphics card, all good:
  studio `look steps film drag drag2 tidy fixes visitor speed river` (drone-0084), `basin` (Brunnen), `look film` as phone, `look film` (Porto ángel), `compare` wide and phone, `together`;
  visitors: `route` parts 0, 7 and 3 (phone), `look` walk and link, `address`.
- Pictures looked at. Visitors, computer and phone: Porto Cathedral, Brunnen, Porto ángel. Studio, computer and phone: these three, Lires Beach and
  Seminario Menor. Muxia stands at 39.5 m, measured from the sea (the 5.5 m noted here before was the zero of the older splat).

`drag` allows 1 m for the settling described above (0.6 m before).

Not good or not run:

- `shapes`: stops. Its fixed spots lie outside the new, smaller circle of Porto, and Seminario Menor opens with its versions.
- `review` stops half way, at the same line as in the studio before the joining. `screens` stops too; that one was not compared with before.
- `route`: all eight parts were run after the reviews. 0, 2, 3, 5 and 6 are fine. 1, 4 and 7 (Che Gue-bar-a, Baskets, the shower) report that the
  camera is inside a drawn house for 23 to 38 pictures (about a quarter of a second at most) until that house has stepped aside. The version before the repairs says the same (19 to 42).
- Not run: `rank`; a real iPhone; Safari.
