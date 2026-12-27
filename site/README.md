# Site prototype

    npm install
    npm run dev        # needs the captures, see below
    npm run build      # type check + dist/

- `npm run terrain` bakes `public/data/terrain*` again (cached tiles in `.cache/`). Run it if the route changes.
- `node scripts/bake-splat-info.mjs` measures the captures named in `journey.json` (size, ground, best viewpoint). Run it when captures are added. `UP` in that file fixes two captures stored on their side or upside down.
- `VITE_SPLAT_BASE` sets where the captures are served from (default: `splats/` next to the site, see `src/config.ts`); `SITE_BASE` sets the Vite base (relative by default).
- For each capture the site first asks for `<place id>.rad`, made by `python ../pipeline/compress.py` in `<footage>/_work/web/splats`: 8 to 9 MB, read in blocks, coarse ones first. That needs a host with Range requests; without them the whole file is fetched first. If there is no `.rad` file, the original named in `journey.json` (`.spz` or `.sog`) is loaded whole, which is slower.
- To publish: push to `main`. GitHub runs `npm run build:pages`, which makes the light files of the scans in `../public/splats` that changed and reuses the others from the last time. Locally, `SPLAT_READY=<footage>/_work/web` reuses the ones already made, as far as they are right.
- `src/world/splats.ts` has the land-to-capture blend, `rig.ts` the camera, `terrain.ts` the land.

- `npm run captures` is the second script above; `npm run check` tests the sun and compares the terrain with Komoot's altitudes.
- `npm run stills` makes one small picture per scan for the days page. Run it after `npm run captures` when scans were added or replaced; it only makes what is missing or older than its scan. After changes to views or light, run `node scripts/bake-stills.mjs --all` once. Needs Chrome.
- `node scripts/bake-opening.mjs <address>` takes the still picture shown while the world loads. Run it when the look of the whole route changes.
- `python ../pipeline/bake_palette.py` measures the colours and mist of each stop for `public/data/palette.json`. Run it after `build_journey.py` when places are added.
- When a capture is replaced (a drone scene trained again), run in this order: `python ../pipeline/build_journey.py`, `python ../pipeline/compress.py --only <place id>`, `npm run captures`, `npm run stills`. The first one stops with a message while the `.rad` file is still made from the old points.
- Where the camera stands in a capture is `view` in `journey.json`; set it by hand in `../pipeline/overrides.json`. `view.portrait` holds what differs on upright phone screens.
- Splats outside the repository: put `SPLAT_DIRS=<footage>/_work/prep/splats;<footage>/_work/splats;<footage>/_work/web/splats` in `site/.env.local` (git-ignored). Dev server, preview and `captures` look in `../public/splats` first, then there, in that order.
- Captures with a `transform` are drawn at true size and position. `captures` also writes `public/data/patches/<place>.bin` for them: ground height, colour and cover every 4 m, which joins the land to the capture. **Run it after a new drone place appears in journey.json**, or that place will lack its blended edge.
- `src/world/sun.ts` is the real sun (NOAA). `light.ts` holds the colours for each sun height.
- `src/world/towns.ts` draws `public/data/towns.json` and `towns/*.bin` (made by `pipeline/bake_towns.py`, © OpenStreetMap contributors, ODbL). Without those files the site simply has no towns.
