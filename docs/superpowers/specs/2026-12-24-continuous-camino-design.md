# Camino: one continuous world

Status: approved by Dan on 2026-12-24 with the changes listed next. Items marked **(call)** are Claude's proposals, not things Dan asked for.

## Changes Dan made on approval

- **Open format:** the data can be extended later. See `docs/journey-format.md`.
- **One guided path for now.** More paths may come later.
- **Zoom and direct interaction** with the world, from the whole route down to a place.
- **Not a map.** It is a landscape with depth that shows the land he walked through and blends seamlessly into the splats and drone scenes. No streets, labels or map tiles.
- **Start now:** test extraction with Spirula and build a first website in parallel. Both are trials; keeping their code needs his go-ahead.

## Intent

A site for Dan to relive the Camino he walked in August 2024. It joins his Luma captures, drone footage and recorded GPS route into one place. It is a rebuild from scratch of the existing repository.

What Dan asked for:

- Splats shown in a programmable way, preferably with three.js.
- Free hosting on GitHub Pages.
- The whole preprocessing pipeline, which he called the most important part.
- Coordinates recovered from the Luma export and the drone telemetry, and the Komoot routes included.
- Drone footage graded with a lookup table, then turned into splats with a stronger reconstruction.
- Better quality from the Luma splats where possible.
- As little drone footage wasted as possible.
- One continuous world (chosen over the alternatives below).

## Goals

1. You can travel the whole route, from Porto to Muxía, in one 3D scene.
2. Places appear as you approach. You can enter one without a page change.
3. Every trip capture is reachable, as a splat or as graded video.
4. One documented set of commands rebuilds all site data from the source files.

## Non-goals (call)

- User accounts, comments, a backend or an online editor.
- Captures from outside the trip.
- True-to-life terrain at walking height. Terrain is context; splats and video are the detail.
- VR.

## This would be a failure if

- It feels like a list of files with a map attached.
- AI invents scenery Dan never filmed.
- The world stutters or needs a huge download before anything appears.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A, picked** | One three.js world: terrain, route and splats in a single scene | Most work; closest to walking it again |
| B | 3D map with pins opening a separate viewer | Faster and sturdier; feels like a catalogue |
| C | Scrolling story, one chapter per stage | Strong on phones; little room to explore |

Dan picked A on 2026-12-24.

## What exists (measured 2026-12-24)

- **Route:** 19 public Komoot stages, 407 km, 36,679 points with time and altitude. Bounds: 41.14 to 43.11 N, 9.28 to 8.53 W. Highest point about 474 m. There are short gaps between some stages.
- **Luma:** 98 finished captures; 61 fall in the trip window (6 to 27 August 2024) and 59 of those have coordinates. `Villa Cha` and `Albergue Pontevedra` do not, and need placing by hand near the ends of stages 1 and 8.
- **Luma quality data:** the splats contain almost no view-dependent colour, so dropping it saves only about 1%. The export lists no source photos or videos, only results made from them. Orientation relative to north is unknown. Luma's `scale_to_world` values run from 0.17 to 210, so they are not trusted as metric scale.
- **Drone:** 88 clips, 114 minutes, 82 GB with sidecars. All are D-Log M. The two clips checked came from a DJI Mini 4 Pro. Each clip has an SRT file with per-frame telemetry; clip 0043 has no GPS fix, and 0071, 0083 and 0086 have partial fixes.
- **Drone clock:** clips dated May 2024 were filmed in August. The error changes several times between clips. Clips from 13 August on read about two hours ahead of UTC.
- **Drone places:** the clips form 44 places when flights within 30 m are joined. By flight path, 31 have strong all-round coverage (69 clips, 98 minutes). Image quality has not been checked.
- **Hosting:** Pages allows 1 GB per published site and has a soft limit of 100 GB of traffic a month. It answered a byte-range request correctly. The 61 trip splats currently total 1.05 GB.

## The experience

```
 far:    whole route glowing over the hills, 19 stages marked
           | scroll / pick a stage
 travel: camera follows the path; time, date and distance shown
           | approach a place
 near:   place marker opens into a small preview of the splat
           | click or tap
 inside: terrain fades, splat fills the view, free look within limits
           | back
 travel: return to the same point on the route
```

- **Travel:** scrolling, dragging a timeline or pressing play moves the camera along the route. A stage list allows jumping. (call)
- **Entering:** the camera flies down while the splat grows from points into full form and the terrain fades out. There is no loading page; the points stay sparse until enough detail has arrived. (call)
- **Size and height:** the travel camera flies high enough to see the shape of the land. Places appear there as enlarged miniatures standing on the exaggerated terrain. On entry the miniature eases to true scale while the terrain fades. This is meant to read as diving in, not to be hidden. (call; tested in the world prototype)
- **Camera limits:** each splat has a permitted viewing region. A `splat` place allows a full circle. A `window` place is a splat with weaker coverage, seen only from the side that was filmed. A `video` place has no splat.
- **Drone video:** a place without a usable splat shows its graded clip as a screen standing in the world. A place with a drone splat offers the clip as an extra. The site carries excerpts of about 20 seconds per place, not all 114 minutes. (call)
- **Off-route captures** sit at their true position with a thin line to the route. (call)
- **Look:** stylised dusk terrain with a warm glowing path, so that the splats carry the realism. (call; Dan reviews this in the first visual prototype)
- **Phones:** supported with fewer points and simpler terrain. (call)
- **Weak devices:** if WebGL2 is unavailable, show the stage list with stills. (call)

## How scale works

The route covers about 220 km north to south, while a splat may be 10 m wide. One set of coordinates cannot show both without visible jitter.

- The world uses metres east and north of a fixed origin, with exaggerated height. (call)
- Each place has its own local origin in real metres.
- Entering a place moves the rendering origin there during the camera flight. The world and the splat share one renderer and one camera, so changing the origin causes no jump.
- At most one full splat and two previews are loaded at once. (call)

## Parts

### 1. Pipeline (`pipeline/`)

Python for data and reconstruction, Node for splat conversion. (call) Each step reads files, writes files and can be rerun alone. Raw footage is read-only and stays outside the repository. Its location is set in a local config file that is not committed.

| Step | Does | Produces |
|---|---|---|
| `backup` | Downloads Luma originals, poses and previews, about 24 GB, outside the repo | Local archive |
| `route` | Fetches the 19 Komoot stages, cleans and simplifies them | `route.json` |
| `telemetry` | Parses every SRT file | Per-clip flight paths |
| `places` | Joins clips within 30 m, matches captures and clips to the route, corrects clip dates | `places.json` |
| `grade` | Applies the DJI Mini 4 Pro D-Log M to Rec.709 table and one exposure offset per place | Graded clips and frames |
| `frames` | Picks the sharpest frame per distance step, 150 to 400 per place, with GPS attached | Training images |
| `reconstruct` | Aligns cameras using GPS, masks moving things, trains a splat | Splat plus real-world transform |
| `clean` | Removes haze and floaters, crops, caps point count | Cleaned splat |
| `terrain` | Bakes elevation around the route from the free AWS Terrain Tiles | Terrain tiles |
| `pack` | Converts splats to Spark's streaming format and compresses web video | Site assets |
| `check` | Verifies sizes, links and required fields | Pass or fail report |

Details:

- **Clip dates** come from GPS and file order: neighbouring clips share a clock offset, estimated from when Dan's track passed each position. Uncertain dates are flagged for review, not guessed.
- **Manual edits** live in a separate committed file, `overrides.json`, and always win over generated values. Reruns never overwrite them.
- **Lookup table** is applied to the original 10-bit footage before training. No sharpening, denoising or creative look before training. The table is DJI's file, so the repo documents where to get it and does not include it.
- **Luma splats** get cleanup only. If Dan finds the original phone videos, those captures can go through `frames` and `reconstruct` instead.
- **AI repair** is not used to add unfilmed areas.

### 2. Alignment tool (`/align`, development only)

Shows one splat on its terrain with the route. Dan can move, rotate and scale it, set its viewing region and entry view, and choose splat, window or video. It saves to `overrides.json`. This replaces the old Leva panel and Express server.

### 3. Site (`site/`)

Vite, TypeScript, React with React Three Fiber, and Spark 2. (call: this keeps the parts of the current stack that worked)

- `world`: terrain, route, sky and place markers.
- `journey`: position along the route, camera path and timeline.
- `places`: loading, previews, entering and leaving.
- `media`: drone video screens.
- `interface`: stage list, date and distance, controls.

These parts share only the generated data files and one state store.

### 4. Hosting

- GitHub Actions builds and publishes to Pages. This replaces the current setup, which serves unbuilt source.
- Large assets are stored in GitHub Releases, and the workflow copies them into the published site. The repository stays small. (call)
- **Two Pages sites from the start:** the main site holds the app and splats, and a second repository holds the video. Asset addresses come from config, so more can be split off later. (call)
- **Main site budget:** about 700 MB. That is roughly 7.5 MB each for the 61 captures and 31 strong drone places at 500,000 points, using the current format. The streaming format's size is measured in the pilot. (call)
- **Video budget:** about 450 MB, from 44 excerpts of 20 seconds at about 4 Mbit/s. (call)
- `check` fails either site above 950 MB. (call)
- **If space runs out:** keep every place, then keep quality by moving splats to another Pages repository. Lower the point cap last. (call)

## Data shape

Each entry in `places.json` has: id, name, stage, date and whether the date is certain, position, source (`luma` or `drone`), display mode (`splat`, `window` or `video`), asset paths, transform, viewing region and entry view.

## Privacy

- Only trip captures are published.
- Drone footage may show passers-by. People are masked from training where possible. Before anything is published, Dan checks a contact sheet of every new place and can exclude it in `overrides.json`. (call)
- `rawRequest.json` contains street addresses in Germany and is dropped from the new site. It remains in the public git history until that is rewritten, which is Dan's decision and is not part of this work.

## Order of work

1. **Pilot, a decision point.** Reconstruct three places: 0062 (strong), the seven Porto clips (combined) and 0015 to 0021 (weak). Compare Spirula Studio and LichtFeld Studio locally, and DroneSplatter's free jobs only if Dan agrees to upload the footage. Dan picks the winner by eye. Record time, memory use and file size.
2. **Data:** `backup`, `route`, `telemetry`, `places`.
3. **World prototype:** terrain, route and three existing Luma splats, published to Pages. This tests the scale change, streaming and phone performance, and Dan reviews the look.
4. **Alignment tool,** then place the Luma captures.
5. **Batch the drone places** with the winning tool.
6. **Finish:** video, interface, phones and size checks.

Steps 2 and 3 do not depend on the pilot result.

## Risks

| Risk | Response |
|---|---|
| 8 GB of graphics memory is too small | Lower image size and point cap, then consider renting a GPU for the best few places |
| Motion blur ruins some scenes | Sharp-frame selection, then graded video |
| Clips from different days do not blend | Train them separately |
| The streaming format is larger than expected | Measure in the pilot; lower the point cap or use SPZ |
| Luma's files disappear | Run `backup` early |

## Success checks

- The first view is usable within 5 seconds on a 50 Mbit/s connection. (call)
- 60 frames per second on Dan's laptop, and 30 on a recent phone. (call)
- All 61 trip captures and all 44 drone places are reachable. Places Dan excludes, and clips too short to be useful, may be left out if listed in the `check` report.
- Clip dates, distance matching and `overrides.json` precedence have automated tests.
- A fresh checkout plus the source files can rebuild the site data by following the README.

## Left to the builder

Library versions, terrain mesh method, animation details, file naming, and test tooling.

## Added on 2026-12-24, after approval

- **Real sun:** light follows the sun's actual position for the date, time and place, along the route and at each place. This replaces the fixed dusk look.
- **Real topography:** terrain uses real elevation, shown at true vertical scale on the path and near places. This replaces exaggerated height there.
- **Drone clocks:** corrected in blocks from where clips meet the recorded route. The table is `CLOCK` in `pipeline/build_journey.py`.
