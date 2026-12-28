# Studio: reviewing splats inside the Camino site

One app. The studio is a second build of the same site, with one extra lazily loaded module. It uses the same world, Spark renderer, `Splats` class, rig and place data. The public build does not contain it. When it can do everything `viewer.html` does, `/view` redirects to it.

Base source: `polish/all/site` merged with the published site (`_work/publish`, commit 84776c3; see section 9). The server half already exists as `studio/progress.patch` and `studio/build_journey.patch` (contract: `studio/docs/scene-settings.md`, 'the contract' below). This design uses its addresses and field names, and asks for one more addition (`/ground`, section 3).

Reviewed on 24 December against the source; what changed is listed in section 12.

Edits below are given by the text they attach to, because line numbers will move.

**Step 0 is done** (section 13): the merged source is in `studio/site`, the types of section 8 exist, the hook is in place.

## 0. What was checked, and what was not

Checked for this design (scripts in `studio/check`, processor only):

| Question | Result |
|---|---|
| Does `__STUDIO__ ? import('./studio') : undefined` vanish from a public build? | Yes, in a small model of `main.tsx` built with the project's own vite. Public: one script, no studio text, no studio css. Studio: extra script and css. |
| Can Spark 2.4.0's vertex shader take the fog text and use the site's own `sky()`? | Yes. It compiled in Chrome on SwiftShader (software drawing). With fog off, a near and a far red splat were unchanged. With fog on, the far one took the sky colour and the near one stayed. |
| How long does measuring a raw splat's ground take? | 3.0 s and 3.6 s, about 260 MB, with the existing `survey()` on two 1M-point splats, during training. |
| Do the photo cameras stand where the drone was, once the scan is seated? (`check/seat/seat.py`) | Yes, for all 9 finished places. drone-0062: 401 cameras, median 0.0 m from the drone's own GPS, spread 0.4 m; after the map fit the whole set moves 7.3 m with the scan. drone-0084: 387 cameras, 0.1 m, spread 0.7 m. Scale 1, no mirrored axis. |
| Do all versions of a place share one set of axes? (`check/seat/versions.py`) | Yes. Four versions of drone-0062, four of drone-0084 and the published drone-0062 agree within 0.01 m. |
| Do photo positions convert to the rig's view and back? | Yes, for all 387 photos of drone-0084 (error far below a millimetre). Lens bend and unbend agree. Its lens is 41.9 degrees tall, the site's is 42. Greatest roll 1.8 degrees. |

Read in the source and important to builders:

- `lod: true` **throws the original points away**. Raw mode needs `nonLod: true` as well.
- `load()` looks for `<place id>.rad` before anything else. An unpublished version of an already published place (drone-0062) would show the old file. It needs the `source` test in section 3.
- A place with a certain `transform` but no ground patch takes half of the metric path and half of the other. **Never give such a place a splat before its ground has been measured.**
- Published drone-0062 has another `position` and `offset` than the new runs, but the same axes; seated, both stand on the same spot within 0.2 m. Photos and pins fit it too, as long as the carrier is placed with the numbers of the version on screen.
- The server's `journey.json` lists unpublished versions without measured ground, and the published `.rad` has the same id. Both cases are handled in `prepare`.
- `OrbitControls` reads `camera.position` at every update, and the rig writes that position every frame. The free camera needs a camera object of its own (section 6).
- Scene listens for `wheel` and `keydown` on the window. It cancels every wheel outside `dialog, details`, and the space bar outside `input` and buttons. Without a stop, the panel would not scroll and a comment could not contain a space (section 2).
- The rig lifts the eye to at least 3.5 % of the distance above the land (`floor`). 23 of 120 photos of drone-0098 lie below that; none of those tested in seven other places (drone-0052 gave no answer).
- On the walk a scan has fully risen only when `radius / hypot(distance, 1.5 * aside)` reaches 0.48. A wide or off-centre arrival view would show it half risen.
- `Splats.plan()` keeps the ground plan for the towns by place id. A changed version needs `plans` cleared, or houses keep the old hole.
- For all-round drone scans the rig ignores `view.azimuth` and arrives in walking direction. A chosen arrival view needs the `fixed` flag in section 5.

Not checked: the whole studio, anything on the graphics card, a real MacBook or iPhone, and the new lines in `emergence()`.

## 1. Entry and exclusion

- `vite.config.ts` gets `define: { __STUDIO__: 'false' }`.
- New `vite.studio.config.ts` merges that config and overrides `define: { __STUDIO__: 'true' }`, `base: './'` and `build.outDir: '.studio'` (with the public folder, 11 MB, because the server reads `data/` from there).
- Script `build:studio` = `vite build --config vite.studio.config.ts`; builders add `--watch`. There is no separate development server: the page is always seen through progress.py, so addresses are the same everywhere. `.studio` goes into `site/.gitignore`.
- There is no switch inside the public site: no address parameter, no key. The studio build is always the studio.
- progress.py serves it at `http://<laptop>:5230/camino/` with `CAMINO_SITE=<site>/.studio`, under the same home-network rule as today. Testing uses `python tests/serve.py 5251` with the same variable. The client reaches the server with `const API = '../'`.
- `/camino/?id=drone-0084&way=long` opens one version. On start the studio turns `id` into the site's own `#drone-0084`. `way` stays in the address, so a reload or a shared link shows the same version; address.ts keeps the query as it is. The studio changes it with `history.replaceState(history.state, …)`, because address.ts stores its own state there, and removes it on the map and on the board.

**Proof, on every public build.** New `scripts/check-public.mjs`, added to the end of `build` (so `build:pages` runs it too). It fails if any file in `dist` has "studio" in its name or contains `camino-studio`. It also fails on `/splat?`, `C:/Users` or `C:\Users` in any js, css, html or json file, and on a `studio` field or a full `http` address of a scan in `data/journey.json`: that would mean the server's private copy was saved over the public one. (Today's `dist` has none of these.) That is the class the module puts on `<body>`, so it cannot be renamed away. Called with `--studio`, the same script must *find* the marker in `.studio`; otherwise the search itself is broken. `.studio` is never inside `dist`.

## 2. Every edit to an existing file

| File | Edit |
|---|---|
| `vite.config.ts` | the `define` line |
| `package.json`, `.gitignore` | scripts; `.studio` |
| `src/config.ts` | `declare global { const __STUDIO__: boolean }` |
| `src/main.tsx` | three places, below |
| `src/journey.ts` | types only |
| `src/world/Scene.tsx` | one hook line, one line for rooms |
| `src/world/splats.ts` | source test, patch address, `nonLod`, `renew()`, `relay()`, `trimmed()`, full height for fixed views, settings, fog text |
| `src/world/shared.ts` | `uMurk`, `uRoom`, `murk()`, one line each in `haze()` and `sky()` |
| `src/world/terrain.ts` | colour settings of a patch |
| `src/world/rig.ts` | limits, fixed arrival, camera path |
| `scripts/bake-splat-info.mjs` | `survey()` and its helpers move to `scripts/ground.mjs`, unchanged, which returns `{ info, file }` |
| `pipeline/build_journey.py`, `pipeline/progress.py` | the two existing patches, plus `/ground` (section 3). The files have Windows line ends: `patch --binary -p2` |

New files in the public build: `src/world/setup.ts` (types, defaults, grading) and `src/world/pose.ts` (view and path geometry). Everything else is in `src/studio/`.

```tsx
// main.tsx
const studio = __STUDIO__ ? import('./studio') : undefined
const Studio = __STUDIO__ ? lazy(() => studio!) : undefined        // default export of ./studio
// in the effect:
loadWorld().then(async (w) => { if (studio) await (await studio).prepare(w); /* the rest as today */ })   // in the published version: inside its retry loop. prepare() never throws.
// As merged: in load(), directly after `const w = await loadWorld()` and before locate(), so that a link finds what prepare() changed.
// after <Interface/>:
{Studio && <Suspense><Studio world={world} /></Suspense>}

// Scene.tsx, beside rigRef
export type Stage = { terrain: Terrain; towns: Towns; ribbon: PathRibbon; markers: Markers; splats: Splats; rig: Rig; sky: THREE.Mesh; origin: { x: number; z: number } }
export const onView: { current?: (w: Stage, camera: THREE.PerspectiveCamera, dt: number, gl: THREE.WebGLRenderer) => void } = {}
// in useFrame, directly after rig.update(...) and BEFORE the sky's uInv line:
if (__STUDIO__) onView.current?.(w, camera as THREE.PerspectiveCamera, dt, gl)
// after U.uInside:
U.uRoom.value = act && world.byId.get(act)!.scene?.setting === 'indoor' ? rig.inside : 0

// journey.ts: Place gains scene?: Setup and studio?: StudioInfo;  Asset gains way?, at?;  View gains fixed?: boolean;  SplatInfo.patch gains url?
```

The hook sits there because everything after it (sky, light, scans) reads the camera. One hook is enough: raw mode hides `mesh.visible` and the world's groups, which no other code touches each frame.

**Pointer and keys need no edit.** When the studio holds the camera, a transparent `<div class="glass">` lies over the canvas and takes pointer and wheel events (it stops the wheel from bubbling to the window). Keys are caught by a window listener in the capture phase that stops them. The Scene never notices.

**The studio's own element** (bar, board, panel) stops `wheel` and `keydown` from bubbling to the window with two plain listeners, in every camera state. Otherwise the site walks on while you scroll the panel or type a comment. It lies above the opening picture (`#still`) of the published site, and `labels` are hidden on the board and in a place.

In Visitor there is no glass. A press that is not a drag marks a spot there too: the studio listens on the canvas as well, and Scene's own `pick` does nothing inside a scan.

## 3. Unpublished splats in the real world

### What the server gives

Already built and tested by the server step: `GET /camino/data/journey.json` contains every finished drone splat at its fitted position, one asset per version (recommended first, `url` = full address of the raw `.spz`), `studio: { state, stale, way, published, moved? }`, the saved settings merged in, and the walk's stops. `GET` and `POST /scenes` read and save. `/splats`, `/cameras`, `/photo`, `/about`, `/comment` and `/state` are unchanged. `loadWorld()` therefore needs no change.

Added in the review and tested (155 checks pass): `scene.clean`, `view.fixed`, `studio.base` on every place (the place before saved settings, for "Reset"), and `scene` inside `studio.published`.

**Still to add**: `GET /ground?id&way` gives the `SplatInfo` of that version, measured first if needed (about 4 s); `GET /ground.bin?id&way&v` gives its patch. `GET /splats` lists `ground: true` for versions already measured. It runs `node site/scripts/ground.mjs <spz> <place.json> <out folder>`, one at a time at idle priority, with the place exactly as `journey()` returns it, because the ground depends on the fit. Cache: `_work/cache/ground/<id>-<way>-<time of the .spz>-<hash of transform>`. Recommended versions are measured in the background, others when opened. Nothing is written to `prep`. The script must run on Node 18. Both addresses take only ids and ways that `/splat` accepts.

### In the client

`prepare(world)` runs before Scene and Rig exist:

1. Fetch `/splats` and `/state`. If the server does not answer, the site is shown with one line: "The laptop does not answer. Showing what is online."
2. For each place with `studio.published` or versions, choose: the version in the address, else the recommended one if its ground is measured, else the published one, else none. **On phones** only the place being opened gets a trained version; all others keep the published file or none. The site keeps up to two scans at once, and two raw ones are too much for a phone.
3. A **version**: `node.splat = { ...asset, source: 'run' }`, `world.info[asset.url] = { ...ground, patch: { ...ground.patch, url: absolute(API + 'ground.bin?…') } }`.
   **On the site now**: `position`, `transform`, `assets`, `view` and `scene` of `studio.published` (not the saved ones: this is what visitors see), `x` and `z` recalculated with `world.terrain.origin`, `mPerLon`, `mPerLat`, and the entry already in `splat-info.json`. It loads `/camino/splats/<id>.rad` like the public site.
   **None**: `node.splat = undefined`. It stays a dot, "Measuring its ground", and leaves `world.stops` until the next reload.
4. Settings come merged from the server. The draft starts as a copy of `node.view` and `node.scene`. On the site now has no draft: its Look tab says "Choose a version to change how it looks."

```ts
// splats.ts, in load()
const own = p.splat!.source === 'run'                       // an unpublished version, given by its address
const streams = !own && (await pieces.exists(l.abort.signal))
// patch address:  patch.url ?? `${DATA_BASE}patches/${encodeURIComponent(p.id)}.bin`
// original():     new SplatMesh({ …, lod: !(own && PHONE), nonLod: own && !PHONE, … })   // phones: plain points, as /view does today
// after inflate:  data = trimmed(data, patch, p.scene?.clean?.reach)   (section 5)
/** The place was given another scan: forget the old one and fetch again. */
renew(id: string) { this.feet.delete(id); this.plans = []; const l = this.live.get(id); if (l) this.drop(l) }
```

**Version switch**: `show(id, way)` in `studio/world.ts` asks for the ground if it is missing, changes the node as in step 3, clears `failed[id]` and calls `splats.renew(id)`. The camera stays: it is kept in metres from the place, and the last known ground height is used until the new patch is there, or the view would jump. On phones the new version is fetched only after the old one has been cleared (`drop` waits 5 s), with the words "Making room". For the open place the hook sets `live.form = live.land = 1` as soon as it is ready, so versions change without the four-second rise. "On the site now" is offered for every published place, with photos and pins.

A splat that finishes while the page is open appears on the board and can be opened at once (`rig.enter` needs no stop on the walk). It joins the walk at the next reload.

### Raw splat

| | As on the site | Raw splat |
|---|---|---|
| Land, towns, path, markers, sky | shown | `group.visible = false`; `scene.background = #2a2d3f` |
| Other scans | shown | `mesh.visible = false` |
| `mesh.objectModifiers` | `[live.fx.modifier]` | `[]`, then `updateGenerator()` |
| `mesh.enableLod` | default | `false` for source `run`: every trained point. On phones they are always all there. |
| `spark.maxStdDev` | sqrt(6.5) | sqrt(8) |
| Fog, settings | on | off (`splats.fog = false`) |
| Camera | visitor or free | free |

Phone scans have no raw file. There "Raw splat" shows the published file without land and settings, and says so. Only change a value when it differs: every `updateGenerator()` costs a new shader.

**"As on the site" is not yet the published file.** A version shows its own points through levels of detail made in the browser; the public file is thinned to fewer points by compress.py. Colours, fog, camera and land are the same code. The panel says so in one line: "The online version will have fewer points."

Set `splats.spark.lodRaycast = 0` in the first hook call, or clicks would test only a coarse tenth of the points.

## 4. Screens

Warm dark style of the site (its fonts, `--ink`, `--amber`, `--night`), panel `#262939`, 44 px targets, visible focus, nothing by colour alone.

States: **To look at** amber, **To redo** coral, **Kept** green, **Left out** grey, **Not trained yet** hollow, **Phone scans** pale. A ring means "on the site now". Same rules as `splats()` today; a verdict belongs to a version.

### Map (start screen)

The site itself, with its own title, timeline, zoom and days. Above it a bar: `Map | All splats (3 to look at)`, and the states with counts as buttons that show or hide their dots. Dots are HTML, placed with `api.screen(place)` in the frame loop: 14 px, 28 px to hit, name on hover or focus, state in the label. A click opens the place. Walking and flying work as on the site; in a scan the bar offers "Open <name>". On phones the state buttons scroll sideways, and the board is the way to pick among crowded dots.

### All splats (board)

A full page over the world. While it is open the hook hides the world's groups and scans, so nothing expensive is drawn. Tabs: To look at, To redo, Kept, Left out, Not trained yet, Phone scans. Cards as today: picture, name, one line why, open comments, "Changed, not saved" where it applies.

### Place

Desktop: picture left, panel 360 px right. The canvas box really becomes narrower (css on the first child of `#root`), so the picture is composed as the visitor's would be. Phone: the picture stays full size and the panel is a sheet over its lower 45 %. Cutting the picture to 55dvh would make it 390 by 464, wider than the 0.8 at which the rig changes to its upright view, so a phone would show and save the wrong one. The rig already moves the subject up on upright screens. The site's own interface is hidden.

Panel, always visible at the top: "Back to the map", name, state, version buttons (recommended first, others folded), **Keep / Redo / Leave out**, "Next to look at: …". Beside it **Previous** and **Next** through the current group, as today. While a scan loads, its share done; if it fails, "This splat could not be loaded" and **Try again** (clears `failed[id]`, then `renew`). Under it four tabs:

- **Look**: section 5.
- **Photos**: Photo of this view, Show cameras, See all cameras. (The previous and next buttons are on the picture, as today; no list, a place has up to 660 photos.)
- **Comments**: text field, marked spot, Open and Solved lists as today. A dot on the tab shows how many are open.
- **Facts**: `/about` as today, plus points, size, training time, fit to the map ("Fitted to the map, within 1.1 m") and whether it is on the site. Inside a photo: the facts of that photo, as today.

On the picture:
- `As on the site | Raw splat`
- `Visitor | Move freely` (Visitor is the rig, with its limits), and `Reset view`: in Visitor the arrival view, in Move freely the photo that sees most of the place (`start` in viewer.html)
- `Phone shape` on computers: narrows the canvas to 46 % of its height, so the upright view can be judged and set
- `Hide panel`: only the site and its own words, as a visitor sees it. Esc or the small button brings the panel back.

Zooming out of a scan in Visitor returns to the map, as on the site. Unsaved changes are kept for each place (also in `sessionStorage`), so nothing is lost by it.

## 5. Settings

**Since December 2026 a scan has five settings**: Sphere, Path, Where I was, Water, Fog (`docs/scene-settings.md`). The panel is `handles/Five.tsx`; `parts.ts` knows what each says, whose it is (yours, automatic, not sure) and how a change is written; `partKinds.ts` and `water.ts` hold their handles, `veil.ts` the soft ball, `ride.ts` Play and the slider. Only the open part has handles. The rest of this section is what lies folded under "More". The step-by-step check of suggestions and "Show all settings" are gone: the board leads to the next scan with something only guessed.

Only values that differ from the default are stored. A missing value means exactly today's picture.

```ts
// src/world/setup.ts, the part of the contract that the site draws
export interface Setup {
  setting?: 'outdoor' | 'indoor' | 'covered'
  move?: 'orbit' | 'path'
  look?: { exposure?: number; warmth?: number; saturation?: number; contrast?: number; haze?: number }
  /** metres; share; metres */
  clean?: { reach?: number; haze?: number; largest?: number }
  limits?: { yaw?: [number, number]; pitch?: [number, number]; distance?: [number, number] }
  path?: { seconds: number; loop?: 'none' | 'repeat' | 'pingpong'; keys: { t: number; eye: Vec3; look: Vec3 }[] }
}
```

The arrival view stays in the existing `view` (`azimuth`, `pitch`, `distance`, `focus`, `portrait`), plus `fixed: true`. All points are metres east, up and south of the place, like `view.focus`.

| Field | Words in the panel | Unit, range | Default (today) | In the renderer now |
|---|---|---|---|---|
| `setting` | Outdoors / Indoors | | outdoor | no |
| `look.exposure` | Brightness | stops, -3 to 3 | 0 | no |
| `look.warmth` | Warmth | -1 to 1 | 0 | no |
| `look.saturation` | Colour | 0 to 2 | 1 | no |
| `look.contrast` | Contrast | 0.5 to 2 | 1 | no |
| `look.haze` | Soft fog | 0 to 1 | 0 | no |
| `clean.reach` | Show only up to | metres from the middle, 10 to 400; the slider ends at the scan's own radius times 1.5 | the edge of the covered ground (drone); as today (phone) | the patch has it |
| `clean.haze` | Remove grey haze | 0 to 1 | 0 (the built-in rim rule stays) | partly |
| `clean.largest` | Hide blurs larger than | metres, 0.3 to 3.6 | 3.6, drone scans only | the shader has the number |
| `view` + `fixed` | Arrival view | | today's | all but `fixed` |
| `limits.yaw` | Turn at most | radians, `[middle, half]`; shown in degrees | free; 1 either way for "window" places | a constant |
| `limits.pitch` | Look from / to | radians; shown in degrees | -0.12 to 1.35 | a constant |
| `limits.distance` | Nearest / farthest | metres | 0.18 and 2.6 times the arrival distance | a constant |
| `move`, `path` | Camera path | 2 to 12 views, 1 to 600 s | none: a slow turn | no |

The contract also accepts `covered` (drawn like outdoor), `look.vignette`, `notes`, and `fov` in a path. The studio neither offers nor draws them yet. If one is present it is kept, because only changed fields are sent.

Slider ranges stand once in `Look.tsx`; the server checks its own and answers in plain words, which the panel shows.

### What draws them

**Colour** (in `emergence()`; the uniform `look` is a vec4, `x = 2^(exposure / 2.2)` because the colours are screen colours). The same formula exists once in GLSL and once in TypeScript in `setup.ts`:

```glsl
vec3 graded(vec3 c, vec4 g) {
  c *= g.x * vec3(1.0 + 0.18 * g.y, 1.0, 1.0 - 0.18 * g.y);
  c = mix(vec3(dot(c, vec3(0.30, 0.55, 0.15))), c, g.z);
  return max((c - 0.5) * g.w + 0.5, 0.0);
}
```
`vec3 c = graded(gsplat.rgba.rgb, look)`. The clean-up rules keep reading the raw colour, so today's one `lum` becomes two: `lum0` of the raw colour for the rim rule and `clean.haze`, `lum` of `c` for everything else.

The ground a scan lends to the land goes through the **same function**, not through a tone: `graded()` stands in the shared `GLSL` text, terrain.ts gets a uniform `uPatchLook` (one per patch, neutral in the materials of the plain land; `setPatch(id, form, look)`), and both places read `graded(own.rgb, look) * tint`. So strong contrast leaves no seam. `foot.color`, where it goes into `uGround`, `uPlaceColor`, `landColour` and `beside.ground`, uses the TypeScript copy. With neutral values `graded` is skipped, so today's picture stays as it is.

This cannot bring back detail that was never trained in dark areas. It makes them lighter, not sharper.

**Clean-up** (in `emergence()`):
- `reach`, drone scans: `trimmed()` lowers the cover in a copy of the patch (soft edge over the outer 15 %) before it becomes the mask, the terrain patch and the town plan. Points, ground and houses then end together. Cutting only the points would leave a ring of blurred ground without houses. When the slider is let go, the studio calls `splats.relay(id)`, which makes the three again from the kept original; no new download.
- `reach`, phone scans: `crop = min(today, reach / foot.radius)`.
- `largest`: `1.0 - smoothstep(1.6, 3.6, big)` becomes `1.0 - smoothstep(0.444 * largest, largest, big)`.
- `clean.haze`, for metric scans only, after the rim rule. It follows the medium filter of the fog study and leaves small solid points alone:
```glsl
alpha *= 1.0 - wash * grey * smoothstep(0.35, 0.7, big) * (1.0 - smoothstep(0.35, 0.5, gsplat.rgba.a)) * smoothstep(0.12, 0.2, lum0) * smoothstep(3.0, 7.0, above * seat.x);
```
  Marks and pins still find points that these rules hide, because Spark's `raycast` does not run the shader.

All of these uniforms must be part of the `state` text in `update()`, or a resting picture does not change.

**Fog**, in Spark's own vertex shader, so it matches the land exactly, follows any camera and needs no new sorting:

```ts
// shared.ts:  uMurk: { value: new THREE.Vector3(0, 1, 1) }  amount, start, depth in metres;   uRoom: { value: 0 }
```
```glsl
uniform vec3 uMurk; uniform float uRoom;
float murk(float d) { return uMurk.x <= 0.0 ? 0.0 : uMurk.x * (1.0 - exp(-2.3 * max(0.0, d - uMurk.y) / uMurk.z)); }
// haze(): keep the result in f, then
if (uMurk.x > 0.0 || uRoom > 0.0) f = max(1.0 - (1.0 - f) * (1.0 - murk(d)), uRoom);
// sky(): last line
if (uRoom > 0.0) c = mix(c, uGround * 0.22, uRoom);
```
```ts
// splats.ts, after new SparkRenderer({ …, extraUniforms: U }), on spark.material.vertexShader:
// before 'void main() {'   insert GLSL
// before 'vRgba = rgba;'   insert:
if (uMurk.x > 0.0) { vec3 ray = transpose(mat3(viewMatrix)) * viewCenter; float far_ = length(ray); rgba.rgb = mix(rgba.rgb, sky(ray / max(far_, 1e-4)), murk(far_)); }
```
- Each of the two texts occurs once in Spark 2.4.0. If one is missing, warn and go without fog on scans; `scripts/check-studio.mjs` fails, so it is noticed before publishing. The phone patch already pins Spark to 2.4.0.
- `murk` is not called `veil`, because towns.ts has a variable of that name.
- At the end of `Splats.update`, for the strongest of the live scans: amount `look.haze * form * (1 - smooth(700, 2600, metres from the place)) * (1 - smooth(5000, 14000, dist))`, start `0.75 * v.dist`, depth `2 * v.dist` (`v.dist` at least 20 m). Being relative to the viewing distance, the subject stays nearly clear and the far side goes soft. One slider is enough; start and depth can become settings if the owner misses them.
- The automatic mist from the photos stays as it is.

**Indoors**: no fog, no land and no sky around the room, only a dark tone of its own floor.

**Rig**

```ts
// at():     const round = f.metric && p.display !== 'window' && !view?.fixed
//           limits.yaw: the arrival direction and the slow turn are kept inside it
//           with scene.move === 'path': pose from follow(keys, run) comes first; the focus is moved along the ray so that
//           dist <= 1.5 * f.entry, or the land around would come back (inside depends on dist)
// along():  run = clamp((t - 0.37) / 0.32, 0, 1), the stretch in which the camera is fully in the scan. With today's step the
//           first and last quarter of the path would be mixed with the way in and out and never be seen.
//           with view.fixed the step is (t - 0.5) / 0.34, so that visit() stops exactly at the saved view
// stroll(): with a path, 0.32 / seconds instead of 0.032 while calm, so that playing takes about as long as approved
// orbit():  scene.limits ?? today's constants; yaw = middle + clamp(turn(middle, az), -half, half)
// zoom():   nearest = limits.distance?.[0] ?? f.entry * 0.18
//           farthest = Math.max(limits.distance?.[1] ?? f.entry * 2.6, 1.15 * arrival distance on this screen); beyond it: leave
// update(): inside with view.fixed: Math.max(entry * 1.7, 1.05 * arrival distance on this screen) instead of entry * 1.7
// enter():  with a path, run goes from 0 to 1 in path.seconds (loop as given) until the visitor touches; REDUCED_MOTION stays at the first view
```
```ts
// pose.ts (reference and test: studio/check/pose.mjs)
export function toView(eye: THREE.Vector3, look: THREE.Vector3): { azimuth: number; pitch: number; distance: number; focus: Vec3 }
export function eyeOf(v: Required<Pick<View, 'azimuth' | 'pitch' | 'distance' | 'focus'>>): THREE.Vector3
export function follow(keys: Key[], t: number): { eye: THREE.Vector3; look: THREE.Vector3 }   // smooth curve through the views, at their t
```
Also in `Splats.update`, for the active place with `view.fixed` or a path: `rise = Math.max(rise, smooth(2.2, 1.6, v.dist / Math.max(foot.entry, arrival distance on this screen)))` (corrected: with 1.2, a view at 1.5 times the arrival distance would be only four fifths risen). A wide or off-centre view then shows the whole scan on the walk too, not only in the studio.

On the walk, scrolling moves along the path while inside the scan; playing takes about `seconds`.

### Editing

- **Use this view on arrival.** From Visitor: the rig's pose. From Move freely: camera and its target. From a photo: the photo's camera, looking at the splat point in the middle of the picture, with the distance changed by `tan(photo lens / 2) / tan(site lens / 2)`; if the ray finds nothing, the place's middle height is used. The roll of a photo (under 2 degrees in the set tested) is dropped. Saves `azimuth, pitch, distance, focus, fixed: true`. If the canvas is upright (aspect under 0.8), those four go to `view.portrait`, with `distance / 1.12` because the rig adds that, and the button reads "Use this view on phones"; `fixed` stays on `view`. The site's lens is 42 degrees, but **56 on upright screens**, with the picture moved up by 17 %. Therefore Move freely keeps the rig's lens and shift, and the photo formula uses the lens in force.
- The rig may show a saved view differently in two cases: pitch outside the limits, and an eye lower than 3.5 % of the distance above the land. Pitch is held to the limits when saving. For a low eye, the focus is brought nearer along the same line until it fits (same picture); if that takes it under a fifth of the distance, the panel says: "The site keeps the camera a little higher here." After saving a view, the picture flies to it, so what is seen is what will be shown.
- **Look here on arrival** flies to it again. After a change, set `splats.foot(p).entry`, which is cached.
- **Camera path**: "Add this view" works in the same three states. Views are listed and can be opened, moved up or down, or removed. `t` is spread evenly over the views. "Play" calls `rig.enter` and so shows what a visitor gets. One field, "Seconds", 20 at first; `loop` is left out, so it stops at the end. A path may lead all the way round and further: the rig counts its directions on (section 16), so nothing has to be refused.
- **Turn at most** takes the direction you are looking in as its middle.
- Each changed field has a small "Reset", which shows the value of `studio.base` or the default. The tab has "Undo changes" (back to saved) and **Save**. While something differs: "Changed, not saved". After saving: "Saved. It goes online the next time the site is published."
- Save sends only the fields that changed, `null` for a reset one. Two devices changing different fields do not disturb each other; for the same field the later one wins. The server's sentence is shown if it refuses. If it does not answer: "Not saved. Is the laptop still on?"
- `studio.moved` shows: "This splat was placed again after its view was saved. Please look at it once more." Saving the view again clears it.

Live preview needs no second path: the studio puts the draft into `node.scene` and `node.view`, the same objects the public code reads.

## 6. Photos and pins

`studio/geo.ts` holds the mathematics from viewer.html, readable and without drawing: `straight(lens, u, v)`, `sheet(lens, depth, n)`, `fit(lens, aspect)`, `frame(shot, lens, depth)`, `nearest(...)`. Server data stays the same (`/cameras`, `/photo`).

**One carrier for everything.** A `THREE.Group` with the splat's own axes. The hook sets it every frame from the same numbers the scan uses, so it is right before the scan has loaded and in raw mode:

```
position (p.x - origin.x, splats.base(p) * uExag, p.z - origin.z), scale enlarge(foot, rig.pose.dist)
  times foot.offset, foot.rotation, foot.scale
```

- Frames, flight line, small pictures and the large photo are children of the carrier, drawn over everything (`depthTest: false`, render order 5 to 10; Spark is 4), in both modes.
- `spot` of a comment is already in these axes: no change.
- `view.from / to` of comments are in the **old page's** frame (`row.transform`). Reading: inverse of `row.transform`, then carrier. Saving: the other way round. So old comments open correctly here, and new ones in `/view` as long as it exists. No change in `comments.json`.
- `place frame <-> world` uses the group without offset, rotation and scale. That is where `view.focus` and `path` live.

**Camera states** (`studio/camera.ts`): `visitor` (rig), `free` (OrbitControls on the glass **with a camera of its own**, kept in metres from the place; the hook copies it to the real camera each frame, with the rig's lens and shift, and near and far planes from its own distance), `photo` (lens and position of the photo, zoom and shift by the projection matrix as today). In both the hook writes position and direction after the rig, in `photo` also lens and projection (there it first clears the rig's `setViewOffset`), then `updateMatrixWorld` and `projectionMatrixInverse`, which the sky reads. The rig stays parked in the scan, so light, land and colours are those of an arrived visitor.

Inside a photo: fade slider Splat to Photo, arrows, Esc, wheel or pinch to zoom, press to mark. The photo fade works over "As on the site" as well as "Raw splat"; raw is the fair comparison with the training photo, and a line says so.

A press marks a spot as today: rays through `live.mesh.raycast`, nearest surface with two others within 2 %, looking a little around the press. Pins are HTML in a layer of their own above the picture, so they work in Visitor too. Comments can be solved, reopened and deleted, and the frame under the pointer lights up, as today. "Open this comment" switches to its version if it still exists, then to its photo or view.

If another place becomes active (browser back, a link), the camera returns to `visitor` first, because the world's origin moves.

## 7. Saving and publishing

- `pipeline/scenes.json`, format and safety as in the contract. `build_journey.py` merges it after anchors and overrides: what the owner approved by eye wins. Settings of a published place go online with the next build.
- `docs/journey-format.md`: describe `scene` and `view.fixed`, and correct "hand edits always win".
- Saving changes no public file. Publishing stays a separate act. A new splat still has to be thinned to `.rad` first; look at it once more afterwards, because `haze` and `largest` act on merged points there.

## 8. Modules and what they promise each other

```ts
// studio/api.ts     types of all answers, get/post, polling every 15 s while the page is visible
export type Group = 'look' | 'redo' | 'keep' | 'out' | 'later' | 'phone'
// studio/state.ts   one zustand store
interface Studio {
  rows: Row[]; later: Later[]; tab: Group; screen: 'map' | 'board' | 'place'
  id?: string; way?: string; raw: boolean; camera: 'visitor' | 'free' | 'photo'; shape: 'wide' | 'phone'; bare: boolean
  shots: Shot[]; lenses: Record<number, Lens>; shot: number; fade: number; frames: boolean
  mark?: { spot?: Vec3; photo?: { name: string; x: number; y: number } }
  saved: Record<string, Entry>; drafts: Record<string, Entry>       // Entry = { view?: Place['view']; scene?: Setup }
}
// studio/world.ts   prepare(world), open(id, way?), show(way), setRaw(on), draft(id, change), save(id), dots(root)
// studio/camera.ts  toFree(), toVisitor(), capture(): { eye, look } in the place frame, lookFrom(eye, look), glass(el)
// studio/photos.ts  hang(id), enter(i), leave(), hop(d), nearest(), everyCamera(), press(e), openComment(c)
// studio/index.tsx  export { prepare }; export default Studio; adds the class camino-studio
```
Components: `Studio.tsx` (map bar, dots, board, layout), `Place.tsx` (head, versions, verdict, tabs, photos, comments, facts), `Look.tsx`, `studio.css`. Only `world.ts`, `camera.ts` and `photos.ts` touch three.js; components use the store and those functions. `world.ts` registers the single `onView` and calls the other two from it.

## 9. Order

1. Merge `polish/all/site` with the **published** site (`_work/publish`, 84776c3), not only with `polish/phone/changes.patch`. The published one also has the visit counter (`count.ts`), the description and share picture, and texts in `main.tsx`. The patch alone does not apply cleanly: 13 of its hunks fail in `main.tsx`, `store.ts`, `Interface.tsx`, `Scene.tsx`, `terrain.ts` and `rig.ts`. None conflicts in meaning, but they have to be placed by hand. In `Scene.tsx` its `splats.rebase()` stays before the hook. The counter only counts on `camino.drevolan.com`, so the studio is never counted; the rule on the host name must stay.
2. The integrator then writes the shared types of section 8 (`setup.ts` types, `journey.ts`, `Stage` and `onView`, `api.ts`, `state.ts`). After that three builders work at once, each in files nobody else touches:
   - **A, public drawing**: `src/world/*`, `src/journey.ts`.
   - **B, laptop and 3D side of the studio**: `ground.mjs`, `bake-splat-info.mjs`, `progress.py`, `studio/world.ts`, `camera.ts`, `photos.ts`, `geo.ts`, `check-studio.mjs`.
   - **C, entry and screens**: `main.tsx`, `config.ts`, both vite files, `package.json`, `.gitignore`, `check-public.mjs`, `studio/index.tsx`, `Studio.tsx`, `Place.tsx`, `Look.tsx`, `studio.css`.
3. The integrator joins, tests, lets the owner compare with `/view`, then redirects `/view?id&way` to `/camino/?id&way`. Remove viewer.html after a week of use.

Build in this order, so that something useful works early: board, place, versions, verdicts, comments and photos first; then colour, fog and arrival view; then clean-up and limits; the camera path last.

Work happens in `studio/site`, the merged source. progress.py is restarted by the owner, not by a builder.

## 10. Tests while the graphics card is busy

Processor only, any time:
1. `tsc`; public build with `check-public.mjs`; the same script must find the marker in the studio build.
2. `scripts/check-studio.mjs`: geometry (`check/pose.mjs` as reference: view round trip, lens, path end points, old comment frame there and back) and grading (GLSL formula against TypeScript at 20 colours). Also `Setup` empty gives today's uniforms, exactly.
3. Shader page on SwiftShader (`check/fog-test.mjs` as pattern, check that the reported renderer is SwiftShader): the real `emergence()` with a tiny scan of 2,000 points, defaults against the old source, pixel difference at most 1 of 255; then each setting changes what it should.
4. Server: `tests/check.py` still passes, plus: measured ground identical to `bake-splat-info.mjs` for the same file and place, second request from the cache, `clean` and `fixed` accepted and refused, `studio.base` right for a place with and without saved settings. `tests/serve.py 5251` only, never 5230.
5. `build_journey.py` with no settings gives the same journey.json as before; with one entry only that place changes (already in `check.py`).
6. Clicking through the screens in Chrome on SwiftShader at 1440x900 and 390x844 with the 2,000-point scan served in place of the real one: board, verdict, version, raw, photo and back, mark, comment, setting, reset, save, reload, server gone.

On the graphics card, only when training is idle or the owner agrees: `polish/gpu.sh`, one browser, at most 90 s per turn.
7. drone-0084 raw against `/view` from the same camera; drone-0062 "On the site now" against the public site at arrival; a saved fixed view reached by walking, by a link and from the studio (three equal pictures); one photo faded over the splat; fog and haze on drone-0062; two version switches in a row, watching memory.

By the owner on the MacBook and iPhone: open from the board, turn, photo, comment, one slider, save. Phones in the studio show a version without detail levels, as `/view` does today; whether an iPhone carries that together with the land is the first thing to try. If not, phones open places in "Raw splat".

## 11. Left out on purpose

Groups that can be searched, depth of field and other post effects, vignette, visitor notes, speed curves, undo history, editing or deleting points, filling dark patches by image generation, starting training or publishing from the page. `scene` can take further fields later; readers ignore what they do not know.

## 12. Changed in the review

Wrong: photos do fit the published drone-0062; the phone patch does not merge by itself, and the published site has more than that patch; portrait views were computed with the wrong lens; the phone layout switched the rig to its wide view; the free camera would have been overwritten by the rig.

Would have looked different on the site: camera paths lost their first and last quarter on the walk; fixed views were 1 degree and 1 % off on the walk; wide views showed a half-risen scan; "Show only up to" left a ring without houses; "On the site now" used the saved settings instead of the published ones; the ground colour followed only roughly.

Missing: panel scrolling and typing against the site's window listeners, town plan on a version switch, previous and next, reset view, loading and retry, facts of a photo, one raw scan at a time on phones, the version in the address, private data in the public check.

Smaller: list of photos and `toneOf` dropped, five builders became three and an integrator.

## 13. The merge (step 0)

`studio/taken/` holds exactly what was copied from `polish/all` (site and pipeline, 24 December 20:37). To bring later fixes over: `git diff --no-index taken/site ../polish/all/site`, apply that to `site/`, then copy the new state to `taken/`.

Published version: 84776c3 against `backup/before-polish`. The pipeline is that of `polish/all`; `progress.py` comes from the running one and `make_place_lut.py`, `regrade.py` too, because they are newer there. `studio/public` and `site/node_modules` are links to the project folder: never delete them recursively.

Where both sides had changed the same thing:

- **A link to one stop and the opening picture.** The page starts dark instead of with the picture of the whole route, and the camera waits before the scan until everything is ready (`rig.update`: a flight stands still until `ready`). Otherwise the way in would have happened unseen behind the cover.
- **A lost picture, on any device** (`recover.ts`). The page loads again and goes on where it was, unless the address leads somewhere else (`rig.resume(at, spot)`), and draws less for half an hour (in the studio only from the second fall on). After three falls in three minutes, or while the browser refuses 3D, `ui/Rest.tsx` shows a still of that place instead: it goes on by a press, or by itself once 3D is given again. Chrome refuses for two minutes after its graphics part crashed twice; only the browser's own reload shortens that, a reload by the page does not.
- **"Target crashed" in a test** is mostly the test: when `gpu.sh` or `timeout` ends a run, the browser's page dies first and Playwright says it crashed, also for an empty page. `tests/lost.mjs` therefore ends by itself after 78 s.
- **Title of the page.** Over the whole route and between scans it stays the one in `index.html`; in a scan it is "name, Camino de Santiago".
- **"or sit back and watch"** counts as a start as well, and waits like "Start walking" until the land is ready.
- `loadWorld()` can run more than once: it is inside the published retry loop.
- `calm()` stays in `terrain.ts`, `inflate()` is in `inflate.ts`, the ground colours of the polish version go to `cover.worker.ts`.
- `palette.json` is fetched with the patient `file()` like everything else.
- `api.ts` and `state.ts` are types and the empty store. `Change` is what `POST /scenes` takes. `Studio.way` missing means "On the site now".
- `Setup` in `setup.ts` also names `covered`, `vignette`, `notes` and `fov`, so that they are kept.

Tests: `tests/look.mjs` (graphics card, through `gpu.sh`), `tests/address.mjs` (software drawing). `tests/check.py` passes with `CAMINO_SITE=<studio>/site/dist` and `CAMINO_FITS=<studio>/pipeline`; without them it still looks at `polish/all`.

## 14. What the screens ask of world.ts, camera.ts and photos.ts (builder C to builder B)

The names of section 8 are used exactly. Where section 8 left something open, the screens count on this:

- **world.ts.** `open(id, way?)` sets `screen: 'place'`, `id`, `way`, `camera: 'visitor'`, `raw: false`, `shot: -1`, `mark: undefined`. `show(way?: string)`: no `way` means "On the site now"; calling it again with the same version is "Try again" (clears `failed`, then `renew`). `draft(id, change: Loose<Entry>)` is called on every step of a slider, `null` takes a value away; `relay()` waits until the slider has been still for a moment. `save(id): Promise<string>` gives `''` when saved, else the sentence to show. Leaving a place and opening the board happen by `tell({ screen })` alone: world.ts watches the store, lets go of the scan and tidies `?id&way`.
- **dots(root)** and **photos.pins(root)** place the *children* that Studio.tsx puts there, every frame, by `transform` and `hidden`. Dots carry `data-id`, pins `data-n` (number of the comment, `new` for the fresh mark). Both take `null` to stop. The child's own box is centred on the point by the css.
- **camera.ts.** `glass(el | null)` attaches the listeners. `home()` is "Reset view": in Visitor the arrival (`rig.enter`, so a camera path plays), in Move freely the photo that sees most. `capture()` gives `{ eye, look, high }`; `high` is the eye's metres above the land, `look` already has the distance for the lens in force. Escape and arrows inside a photo are caught there.
- **photos.ts.** `here()` gives what a new comment needs besides its text: `{ view, spot?, photo? }`, with `view` in the frame of `Row.transform`.
- **desk.ts** (builder C) asks the laptop: `refresh()` for `/splats`, `/state` and `/scenes` into the store, every 15 s, and `note()` for `/comment`. prepare() may use `refresh()`.

## 15. What world.ts, camera.ts and photos.ts give the screens (builder B to builder C)

Section 14 is followed as written. What it left open:

- **`saved` and `drafts` hold only what differs from `studio.base`.** `saved[id]` is the entry as `/scenes` gives it (without `seat` and the date). `drafts[id]` is a copy of it with the changes in, and is missing when nothing was changed. `differs(saved[id], drafts[id])` is therefore right. If `saved` changes under a draft (another device), the draft keeps only its own changes.
- **What is drawn now**: `entry(id): Entry`, base with draft or saved on top, for the sliders. `base(id): Entry` for "Reset". Both are also what stands in `node.view` and `node.scene`.
- `undo(id)` goes back to what is saved. `editable(id)` is false for "On the site now" of a place with versions; phone scans can always be changed.
- `useWork` (zustand): `line`, what is being done besides loading ("Measuring its ground", "Making room"), empty otherwise; `trouble`, a sentence when it failed; `moved`, ids whose view should be looked at again. The share loaded and `failed` are in the site's own store, as always.
- **Comments on "On the site now"** are written with the version `on-the-site` (`ONLINE`), because the laptop wants a name. `openComment` knows it, and so does the old page.
- `camera.toFree()`, `toVisitor()`, `lookFrom(eye, look)`; `photos.enter(i)`, `leave()` (back to where you came from), `hop(d)`, `nearest()` (an index for `enter`), `everyCamera()`, `openComment(c)`, `photos.useShots` is not needed: `shots`, `shot`, `lenses` are in the store.
- Entering a photo from outside sets `fade` to 1, as the old page does. The slider then keeps its value from photo to photo.
- **Files besides those of section 8**: `frame.ts` (the two frames of the open place, distance along a ray), `settings.ts` (laying changes over settings, and what has to be sent). `scripts/check-studio.mjs` checks the numbers without a browser.
- **Photos on phones** are lifted into the free half above the panel.
- **Keys**: a mark puts the cursor into the comment, so Escape first leaves the field and only then the photo.
- **Leaving a photo** goes on turning around what is in its middle. **Back to the map** from a place reached by a link, the board or another place shows the map from 9 km above that place.
- **Without a splat** (nothing measured yet, nothing online) a place is a dot but no stop on the walk until the page is loaded again.
- **Raw** takes land, towns, path and sky out of the scene instead of hiding them, because the towns still draw their own group.
- `window.studio` holds the parts for the tests. It exists only in the studio build.

Tests: `tests/space.mjs` (software drawing, thinned splat from `tests/thin.mjs`), `tests/space-card.mjs` (real splat, one short run through `gpu.sh`).

## 16. How the public drawing turned out (builder A)

Built as in section 5. What is different, or was left open:

- **setup.ts** exports `GRADED` (the GLSL text), `gradeOf(scene)`, `graded(rgb, grade)`, `largest(scene)` and `pathOf(scene)` (the path, if one is to be followed). **pose.ts** exports `toView`, `eyeOf`, `follow(keys, t)` and `along(keys, t)`: the last gives a view whose azimuth never jumps. It remembers the directions of a list of keys, so **changed keys must come as a new list**, never changed in place.
- **Path.** A link or click leads to its first view (0.37 of the visit), not to its middle; `neighbour()` allows for that. While playing, the calm stretch covers the whole path, so it takes the seconds given (10.0 s measured for 10). For a low camera the looked-at point is brought nearer along the same line by the rig itself. On phone scans that point is never further than the arrival distance, because they grow beyond it. `loop` counts only after `enter()`.
- **Indoors** waits for the scan: `uRoom = inside * smoothstep(0.2, 0.7, form)`. Before that the land stays, or one would stand in the dark while it loads. Sun disc and stars go with it (`path.ts`), and so do the line of the walk and its marks. The shade at the foot of houses fades with the soft fog (`towns.ts`), or it would stay as dark dashes.
- **Limits.** Nearest never lies beyond the arrival distance. The arrival distance on this screen widens the farthest only where `limits.distance` or `view.fixed` is set. `limits.yaw` counts for a fixed view as well: the limit wins. A camera path is not held to the limits.
- **`clean.largest`** keeps exactly 1.6 and 3.6 when it is missing; 0.444 * 3.6 would not be 1.6.
- **`reach`** without a patch of ground (phone scans, or a drone scan not measured) uses the round trim. `relay(id)` does nothing there, the value is read in every frame.
- `renew(id)` remembers the ground height under a joined scan until its new ground is there, so `splats.base(p)` does not jump. `splats.fog = false` turns the soft fog off.
- `rig.arrival(p)` is the arrival distance on this screen.

Tests, all in `tests/`: `settings.mjs` (numbers only: the camera of old and new source over the whole walk and 400 random actions; views, limits, path), `draw.mjs` (SwiftShader: old and new picture of a tiny drone and phone scan, then each setting), `real.mjs` (graphics card, through `gpu.sh`). The first two need the source before this step: `git archive 62797a4 site/src | tar -x -C <folder>`.

## 17. The screens (builder C)

- **Files.** `desk.ts` (questions to the laptop, groups, names of versions), `arrive.ts` (a camera becomes an arrival view), `Mark.tsx` (sign of a state: colour and shape), besides those of section 8. `Look.tsx` asks `entry()` and `base()`, a reset sends `null`.
- **The ring "on the site now"** is not drawn around phone scans on the map: all 61 have one, and it only made noise. Versions start folded, or the sliders would begin below the fold; once opened they stay open.
- **On the map** wheel and keys go through to the site also over the studio's bar, so walking never stops. On the board and in a place they are held back.
- **Back to the map** after a link shows the whole route, because the walk itself stands in that scan.
- **A camera path with one view** lives only in the panel; it becomes a setting with the second.
- **Check.** `npm run build` ends with `check-public.mjs`; `npm run build:studio` with the counter-check. `tests/check-public.mjs` plants eight faults. The check also refuses `comments*.json` and `scenes*.json`.
- **Tests.** `tests/run-c.sh [phone]` builds the screens with stand-ins for the 3D side (`tests/stand-in`) and clicks through them without the graphics card, `tests/trouble.mjs` does the same for what can go wrong; `tests/together.mjs` is the real thing in one short run through `gpu.sh`.

## 18. Joined (step Z)

- **Taken over from `polish/all`** (state of 24 December, 21:24, now in `taken/`): `older()` for earlier line-ups, turns set by hand (`TURNS`), journey, ground and opening pictures, the shade behind captions on phones, the days panel that opens again after a reload, `rig.look()`. Kept from here where both had solved the same thing: a link to a stop starts dark, an address that wins over the place of the last fall, and "or sit back and watch" that counts and waits. `build_journey.patch` now applies to the file in `polish/all`.
- **A view set before the ground was there.** Entering a place fixes the height of the camera when the flight ends. If the ground of the scan came later, the picture stayed some metres off, in the studio after every reload and on the site when a place is clicked. `rig.follow()` now moves it along. Only for places with a chosen point to look at; without one nothing changes (`tests/settings.mjs`: difference 0).
- **The board** shows everything that was trained while "To look at" is empty, each with the sign of its state.
- **Dots on the map** lie on their place (`api.screen(p, 0)`); names still float above. The title is smaller in the studio, so that it does not lie under them.
- **Comments** are shown whole. A photo that does not come says "Photo missing", as in the old page.
- `tooRound()` is gone, as section 16 allows.
- **The progress page** (`/`) opens finished splats in the studio when `CAMINO_SITE` is set. `/view` stays as it was; it does not redirect yet.
- **Against viewer.html:** everything it can do is here. Different on purpose: photos open with the frames hidden until "Show cameras" is pressed, and a place opens as a visitor sees it, not at the photo that sees most (that is "Move freely", then "Reset view").
- **Tests:** `tests/owner.mjs` does by clicks what the owner does, `tests/public.mjs` lays the saved settings into the public build with `build_journey.py` and compares the pictures. Both through `gpu.sh`, with `tests/serve.py 5251 tests/data/z` running. The pictures in `pictures/` are not in the repository, because comments can be read on them.
- How to install: `INSTALL.md`.

## 19. After the review

Where this differs from the sections above, this counts.

- **Leave out** reaches the published site: `build_journey.py` reads the decisions (`left_out()`), and only those, from the comments. Before, only the studio's server did.
- **`fixed` per shape** (replaces "`fixed` stays on `view`" in section 5). `portrait` may have its own; `rig.view(p)` gives the view for the screen in use, and everything asks that. A phone view leaves computers alone. A computer view takes a phone view along that nobody chose (`arrival()`), and says so if one was chosen.
- **Arrival from a photo** is also in the Photos tab. Both places call `keepView()` in `Look.tsx`.
- **Decisions.** Pressing the same button again does nothing; "Take back" undoes it. While the online version is on screen there is nothing to decide. A press while another is being saved is ignored.
- **Comments.** One is sent at a time, with a key (see `docs/scene-settings.md`). Only what was sent is cleared. Unsent words are kept for the window. `note()` gives `''` or the sentence to show.
- **Files of the laptop** are all written by `put_down()`, which waits while somebody is reading.
- **Map.** Title and start buttons of the site are hidden in the studio; the button beside the timeline starts the walk.
- **Board.** "Open comments" lists every place with one, and Previous and Next go through that list (`Tab` in `state.ts`).
- **Phones.** Name and arrows share a line. A pressed tab, or a marked spot, moves the panel so that its tabs are at the top. On low screens "Next to look at" and the first heading are hidden.
- **`check-public.mjs`** knows every field `journey.json` may have. A new one has to be added to its list, or the build stops.
- **Tests:** `tests/review.mjs` (stand-ins, software drawing) and `tests/review-card.mjs` (real splats) repeat the findings.
- `polish/all` had no new source since 24 December, 21:24.

## 20. Comparing versions

Where this differs from the sections above, this counts.

- **Both stay.** `versions.ts` keeps several versions of the open place in the scene, in one group with one ground, one modifier (light, fog, colours, cut) and one transform. `splats.renew()` is only used for the first one. The ground, its height and the cut come from one version for all of them (the pick, else the recommended one), so nothing but the points changes.
- **The change happens while drawing.** Each version has a share, and all shares add up to one. The shader draws a point of opacity `a` with share `s` as `1 - (1 - a)^s`, so what lies behind shines through exactly as much as before. No sorting, no loading. A new version gets a share only once its points are in the picture Spark has sorted (`spark.display.mapping`). A press on the way starts from the shares of that moment. `tests/morph.mjs` compares this with plain fading, a random dissolve and shrinking points: those blur, mottle or roughen the middle.
- **No "show differences".** Subtracting two pictures lights up every roof tile and leaf and says nothing about which is better. "Blink" and the line do that job.
- **How many are kept.** Computer: six or 5 million points, fewer with little memory; phone: two, and at rest only one is drawn. Versions over 20 MB on the site are fetched only when pressed. Limits in `ROOM`.
- **Cut files.** `/cut?id=&way=` gives a version with only the points inside the square of 512 m (`pipeline/cut.py`, nothing merged). "As on the site" always shows that one, "Raw splat" every trained point. Kept in `cache/cut`; made in the background after the start.
- **The published one** is laid in with the axes of its own line-up if these differ from the versions' (`apart()` in `world.ts`), so it can lie some decimetres off.
- **Camera.** `views.ts` keeps the view of every place for the window: after a reload and on coming back it is the same. "Reset view" is the visitor's arrival.
- **Order.** Only answers are stored, under the place in `comments.json`: `trial: {log: [{key, when, order | a, b, win, blind}], words: {way: remark}}`, by `POST /rank`. `order.ts` works the order out, so undoing is removing an answer (always by its key, or one device would remove another's). Damaged entries are left out by the server and stay in the file. The decision is still Keep, Redo or Leave out, as before.
- **Few questions.** First the favourite of at most five (`first` in `picks.json`, else the pick and the newest four): one question each against the best so far. Then "Your favourite" with "Keep it". Only who wants to goes on: the other versions, one question each, then second and third place. One version often stays from question to question, because that needs one download and not two; the new one is shown first. No names until the end.
- **Keep** names the version on screen and waits while another one is on its way. It is green only for the version that was kept. A place opens with the kept version, else the favourite, else the pick.
- **Numbers.** The oldest version is 1, whatever the order; the number is also its key. Shrunk copies have none.
- **Phones.** While versions are compared the panel is low (`up` in `state.ts`), and `--rise` holds its height for what lies above it. Without the panel the slider and the strip stay and the site's own words go.
- **Small pictures** of versions that are loaded already are drawn at rest, alone, between two frames (`taken()` in `versions.ts`), so nothing shows on screen (`tests/sitting.mjs`). Not on phones. They are kept in the browser for next time.
- **A connection that hangs** is given up after 25 seconds without data (60 before the first), tried once more, and then says so. Pressing a version that has been silent for 8 seconds starts it afresh.
- **Which versions.** `pipeline/picks.json` names Claude's pick and its reason, what is only there as `reference`, those to look `first` for the favourite among, and plain `names` for new versions. It is read each time, so no new build is needed. A version without a name is "New version, 25 December". Versions ending in `-as-on-site` are hidden behind "Show all". 
- **Judging without names** takes the place of the panel; the address says nothing meanwhile. A press on the left or right half of the picture shows A or B, so spots cannot be marked then.
- **Tests:** `order.mjs` (no browser), `rank.mjs` and `damage.py` (server), `sitting.mjs` (small pictures), `morph.mjs` and `compare.mjs wide|blind|slow|online|phone` (graphics card).

## 21. Moving around a splat (`src/studio/move`)

Replaces OrbitControls in "Move freely". `camera.ts` keeps its functions and only hands over; everything else is in new files.

| File | What it does |
|---|---|
| `body.ts` | The movements, only numbers: turn around a spot, drag a spot, zoom towards a spot, run out, fly. Limits: ground, walls, near, far, upright. |
| `cloud.ts`, `cloud.worker.ts` | The points sorted for picking, ground heights and a coarse grid of walls. Made in a worker, about a second for a million points. |
| `scan.ts` | What lies under the pointer: splat, else land, else nothing. Points visitors do not see do not count, except in "Raw splat". |
| `grip.ts`, `wheel.ts` | Mouse, trackpad, Safari's gesture events, touch, keys. Tells a wheel from two fingers; the owner can overrule it under "How to move". |
| `handover.ts` | From the visitor's camera to the free one and back without a jump. |
| `move.ts`, `Views.tsx` | Views to fly to, "Last view", and the small list of buttons. |

- **The hand always takes over.** A place opens with the site's arrival; the first touch goes on from that picture. Only after "As a visitor" (`guest` in state.ts) does the picture move with the site's own camera and its limits.
- **`body`, `holding().spot`, `useViews`** in `move.ts` are what handles in the scene need. A handle that is being dragged has to stop its pointer events before the glass gets them.
- **Limits:** nearest 3 % of the size of the place (0.35 to 5 m), farthest 9 times its size, above the ground by 1 % of the size (0.15 to 1.6 m). Turning never goes through a wall. Only walking with the keys goes through after a while, on purpose: otherwise nobody would get out of a room.
- **Joining with the version comparing** (`_work/compare`): there the left and right arrow change the version, here they turn. Both listen on the window. Suggestion: versions keep 1 to 9, arrows turn. Its "From above / Close up / The edge / Trees" and the views here belong in one list. Its new `views.ts` uses `seen()` and `lookFrom()`, which are kept; not tried together yet. A trial merge has conflicts only in two test stand-ins (photos.ts, world.ts).
- **`progress.py`** accepted names of versions only up to 40 letters; one from tonight has 43, so that version could not be opened. Now 80.
- **Tests:** `body.mjs` and `cloud.mjs` without a browser; `move.mjs` with real events on the graphics card, one part a run.

## 22. Settings as handles in the scene (`src/studio/handles`)

Replaces the fields of the Look tab. The list of every setting, its default and its handle is `docs/handles.md`.

| File | What it does |
|---|---|
| `table.ts` | One entry a setting: name, group, where it is kept, default and where that comes from, sliders. Panel and scene both read it, so names cannot differ. |
| `kinds.ts` | How each is drawn and dragged. Further kinds (water, clean-up shapes): `add()` here and in `table.ts`. |
| `stage.ts` | Draws lines, names and buttons, and handles dragging. Lines are made anew only when something changed. |
| `history.ts`, `store.ts` | Undo and redo; what is chosen, open or hidden. |
| `ready.ts` | The only place that knows what the files of the night look like. Works without them. |
| `run.ts` | The way in and out: the walk past the place worked out ahead with the site's own `rig.ts`, then played or scrubbed. |
| `Settings.tsx`, `Hands.tsx` | The panel; the bar over the picture, the film's bar, the preview. |

- **A setting must be chosen before anything can be dragged.** A press beside it only lets go. Escape: first the drag, then the preview, the film, what was chosen.
- **Nothing is saved but by "Save".** "Looks right" and the copied mood are changes like any other.
- **Limits** always leave room for the closer view (`limit()` in `table.ts`).
- **The film** starts where the visit before ends. At places close together the scan already stands by then, and the bar says so. Phone scans are only shown through the visitor's eyes: seen from the path they are drawn enlarged.
- **Phone preview on a computer** uses the site's own rules for narrow screens, taken from its style sheet while it is open.
- **Without choices nothing changed for visitors:** `tests/settings.mjs` compares the old engine with the new one, picture by picture.
- **Tests:** `handles-numbers.mjs` and `handles-table.mjs` without a browser; `handles.mjs` with real events, one part a run (`look chosen drag drag2 film steps speed mood`), also as `phone`.
- Not done here: water. Joining with the version comparing: see `INSTALL-HANDLES.md`.

## 23. Clean-up shapes (`src/studio/clean`)

| File | What it does |
|---|---|
| `cut.js` | The rule: which points go. Plain JavaScript, used by the page and by the build step alike. Also reads and writes `.spz`, and holds the measured rules of "Find floaters". |
| `live.ts` | The same rule on the graphics card, wrapped round the site's own modifier. Red or gone. Also asks the worker. |
| `cut.worker.ts` | Reads the file a second time beside the page: counts, scores, and how large the loose group at a spot is. |
| `shapes.ts` | Lines and handles for the registry, placing by a press, copy, remove. |
| `Clean.tsx`, `clean.css` | The group in the panel and the bar "Press on what should go". |
| `scripts/clean.mjs` | The build step: a copy without the points. Called by `pipeline/compress.py`, which then thins that copy. |

- **A point goes** when a shape removes it, or when there are shapes that keep and it is in none of them, or when "Find floaters" marks it. So the order cannot matter.
- **Metres of the place, before `shift`.** Moving, turning or enlarging the scan takes the shapes along, and they fit every version of it.
- **Own modifier instead of Spark's SDF edits:** the rule has to give the same answer as the build step for every point, and "keep only" needs all shapes at once. Both decide on positions of 16 bits, as Spark keeps them, with the same small tolerance (`EDGE`).
- **Find floaters needs every original point.** For it a phone scan is drawn from its original instead of the light file. The same happens when the light file was cleaned already (`studio.cleaned`), else a shape could never be taken back.
- **Rules:** the scan is laid out in boxes of a fortieth of its middle distance. Lonely: not joined to the large body. Large: many boxes wide, see-through, little around it. Far: beyond several times the middle distance, unless so much lies there that it is sky or a horizon.
- **It takes reflections in water and puffs that close a hole for floaters** (Brunnen). Hence: off by default, red first, and never suggested.
- **The light file gets smaller** by the share of points that go; what stays is thinned as before. Ground and captures are still measured from the original.
- **The public check** refuses `shapes` and `loose` in `journey.json`.
- **Tests:** `clean-numbers.mjs` without a browser; `handles.mjs` with the parts `same` (point by point against the build step's rule), `tidy`, `finger`, `floaters`, `shapes`, `visitor`, `quick`, `anew`; `clean-build.py` and `clean-0103.py` for the build step, on copies.
- **Names and points over the picture let a pull through** (`lets()` in `handles/stage.ts`): a press chooses, pulling turns the picture below. Before, a finger that began on one of them did nothing.

## 24. After the reviews of the handles

- **Two devices.** "Save" first fetches what is stored and joins it with one's own changes (`rejoin` in `settings.ts`). Lists (shapes, notes, what was looked at) are joined item by item. Only a camera path that changed on both sides asks. Undo works the same way.
- **Limits and views fit each other.** `limit`, `room` and `fit` in `handles/table.ts`; `tests/handles-ends.mjs` moves every slider and handle of every place to its ends and asks the server's rules.
- **Names.** Only those of the open group, or all with "Show all settings in the picture". What lies outside the picture waits at its edge with an arrow.
- **The film seen from outside** steps back to show the whole way, and returns to the view one had.
- **Lines:** dots are a suggestion, dashes the default.
- **Suggestions** move the walker or a view. When taking one changes other settings too, the card says how many. "Use my view now" asks first when one stands far away.
- **Fingers:** a pinch always means the picture, never the page.
- **Older tests** find the camera buttons in the menu "Picture". `review.mjs` and `trouble.mjs` need the real scan (`CARD=1`), because the panel is measured on it.

## 25. Reviewing every scan (`src/studio/review`)

| Part | What it does |
|---|---|
| `Review` | The bar in the lower right corner (on phones along the lower edge): Keep, Redo, Leave out, "Point out a problem", Undo, next. Its height is `--review`, and panel and strip end above it. |
| `Pointing`, `Box` | While `pointing` is on, `photos.press()` asks nobody else, and everything over the picture steps aside (`data-pointing`). The box stands beside the spot. |
| `Say` | Reasons and words. The same unfinished comment in the box and under "Comments". |
| `phones()` in `progress.py` | `/phones`: a row for every phone scan, as `/splats` has for the drone ones, but without versions. The older list stays as it was, for old pages. |

- **Phone scans** know one version, `on-the-site`. Redo means: to be cleaned or made again. A newer file in `public/splats` puts a scan that was kept or to be redone back under "To look at".
- **Views and spots of a phone scan** are kept in the scan's own axes, so a later size, direction or place takes them along.
- **Reasons** are a list of the names in `REASONS` (`progress.py`, `desk.ts`): both have to know a new one. The server refuses others. A comment needs words or a reason.
- **Leave out** is decided in `left_out()` of `build_journey.py` for every id alike. The studio shows a scan that was left out all the same, or it could never be taken back.
- **A press at a hole** gets a spot too, as far away as what is looked at.
- **Unfinished** words, reasons and spots are kept for each place until the tab is closed.
- **Undo** goes back to the decision before, not to none.
- **A touch** is followed by a click, which would land on the box: `Pointing` stops it.
- **With the box open** another press moves its spot. Closed with words in it, the bar says "not saved yet" and "Go on" opens it again.
- **A phone held sideways:** the box takes the place of the panel, or the left side if the spot is on the right. Reasons and words can be pushed, Save stays.
- **Decisions of one scan are sent one after the other** (`going` in `desk.ts`), shown at once, and laid over every list that comes meanwhile. What could not be saved is kept in `lost` with the name of its scan, because another one may be on screen by then.
- **Comments:** the list comes first. The form is there once a spot is pressed, words are begun, or "Write a comment" is chosen.
- **Numbers** of comments about another version than the one on screen are dashed and faded.
- **Stop** in "Help me decide" brings back the version that was open; the end of the questions shows the favourite.
- **Which version is online** is not known to the page, so it only says that visitors see the one published last.
- **Tests:** `reasons.py` for the server; `reviewing.mjs` with real presses, parts `wide`, `more`, `phone`, `slow`, `versions`, `small`.

## The walk as one path (branch simple-world)

- `way.ts` turns scrolling into a picture and nothing else: no time, no state. `rig.ts` moves the scroll position after the hand and asks for the picture. The height of the land and the houses on the way are read every 160 of scrolling and joined by a curve, so that neither makes the camera jerk.
- **Houses make way before the camera is there.** `sights()` in `rig.ts` tells the town where the eye is about to be and has just been; `part()` in `towns.ts` clears the drawn houses beside and before it. It follows from the walk itself, so another order of the stops needs nothing. At most 96 houses at once (`ASIDE`); those nearest to the walk come first.
- **A room is entered without its wall:** what stands between the eye and the room is not drawn until the eye is inside (`wall` in `splats.ts`).
- `node tests/flights.mjs` walks the whole route both ways, as on a computer and on a phone: no drawn house before the camera, no endless stretch without a scan, every scan stands for three seconds. `-v` lists the length of every stretch, `ONLY=<ids>` looks at some.
- Exploring is its own small module of numbers (`explore.ts`); `Scene.tsx` turns fingers, mouse and keys into it. The studio's closer view (`rig.enter`) goes through it as well.
- `sight.ts` finds the point of the scan under the pointer. It reads all points once, so it is asked only as a movement begins.
- Tests without a browser: `node tests/scroll.mjs` (the whole route on the real land with its houses: no jump of place, direction or speed, never under the ground or in a drawn house, the same back and forth), `tests/explore.mjs`, `tests/walk.mjs`, `tests/hold.mjs`. `JOURNEY=<file>` tries other settings.

## The five parts, joined (branch simple)

- **One movement.** `track.ts` (`laid`) lays the camera's way through the points of a path. `way.ts` uses it for the visitors' walk, `ride()` in `five.ts` for Play in the studio; both step back a little on an upright phone (`stepBack`). Change it there, nowhere else.
- **One reading.** `five.ts` turns saved values into the five parts, old ones as well; `parts.py` does the same for the server and for the published file. `tests/five.mjs` compares the two. New parts are kept as measured, before a scan was turned or resized by hand; the old words count after it.
- **A sphere cuts only when Dan chose it.** A worked-out one says where exploring stays and what the camera looks at.
- **Paths are chosen by rough pictures.** For phone scans `simple.py` draws a small picture (32 by 18) from five points of each promising way: how much stands in front, is a blur, hides the subject, or shows nothing. That decides, not only the geometry. Rooms and alleys may look along the way instead of at the middle.
- **A drone scan steps aside** for a phone scan that stands in it (`houses()` in `splats.ts`), outdoors too: from a few metres its trees are a blur. Where the camera is decides it, not a clock (`handed()`), and the change is over while the camera is still high.
- **Scans that are looked at from inside** (`shut()` in `splats.ts`: a room without a thing of its own, `stand.wide.core`, or a path that runs through the scan) are gone from a little further off, so nobody sees the torn back of a wall. Things in a museum have `stand.wide.r` in `pipeline/stands.json`: on the way only the thing stands there, at the stop its room opens round it.
- **The light is right on landing** (`rig.landingIn`): a flight to another day goes through the day, never through the night.
- **Splats trained anew from the phone recordings** stand in the axes of Luma's, so `phone_splats.py` only changes the file. Everything saved stays right.
- **Trying the whole walk without a browser:** `DATA=<folder of preview.py>` for the tests, for example `DATA=out/preview/data node tests/scroll.mjs`.
