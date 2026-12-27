# Every setting and its handle

Made by `node tests/handles-table.mjs` from `site/src/studio/handles/table.ts`. The names are the same in the panel and in the scene.

| Group | Name | Kept in | Default | In the scene |
|---|---|---|---|---|
| Where it stands | Middle | `scene.shift.east`, `scene.shift.south` | where it was measured | a cross with four arrows on the ground at the middle; drag it |
| Where it stands | Direction | `scene.shift.turn` | 0 | a ring with north and the direction of the path; drag its knob |
| Where it stands | Height | `scene.shift.up` | 0 m, its ground laid on the land | an arrow upwards in the middle; drag it up or down |
| Where it stands | Size | `scene.shift.size` | 1, its real size (phone scans) | a figure of 1.75 m beside the middle, to compare with |
| How it is shown | Soft edge | `scene.clean.soft` | 15 % of the circle | the inner ring; drag it |
| How it is shown | Kind of place | `scene.setting` | outdoor; indoor for the phone scans taken inside | nothing to place in space; the sky and land around it change |
| How it is shown | Hide blurs larger than | `scene.clean.largest` | 3.6 m | a ball of that size in the middle; drag its edge |
| How it is shown | Remove grey haze | `scene.clean.haze` | 0 | no place in space; seen in the splat itself |
| Closer view | Closer view, computer | `view.azimuth`, `view.pitch`, `view.distance`, `view.focus`, `view.fixed` | from the directions that were filmed | a small camera with a picture frame; drag the camera, its height, or what it looks at; press the eye to look through |
| Closer view | Closer view, phone | `view.portrait` | that of the computer, further away | a small camera with a picture frame; drag the camera, its height, or what it looks at; press the eye to look through |
| Closer view | How far one can turn | `scene.limits.yaw` | all the way round | a fan on the ground around the middle; drag either side |
| Closer view | How low and high | `scene.limits.pitch` | 2° to 77° down | an upright arc beside the middle; drag either end |
| Closer view | How near and far | `scene.limits.distance` | from the edge of the thing itself to half as far again as the walk stands | two marks on the line from the middle to the camera; drag them |
| Way in and out | Begins to appear | `scene.come.from` | the walk decides, from how near its camera is | the first mark on the path; drag it along |
| Way in and out | Stands whole | `scene.come.whole` | the walk decides | the second mark on the path; drag it along |
| Way in and out | The walker stops here | `scene.come.stop` | the spot of the path nearest to it | the mark on the path nearest to the place; drag it along |
| Way in and out | Is gone | `scene.come.gone` | the walk decides | the last mark on the path; drag it along |
| Way in and out | How it appears | `scene.come.style` | like a wave | seen when the way is played |
| Way in and out | Time to appear | `scene.come.seconds` | as fast as one walks | the time line under the picture |
| Way in and out | Turn while passing | `view.turn` | 9° to each side | the curve of the camera bends around the scan; seen when the way is played |
| Mood | Brightness | `scene.look.exposure` | 0 | no place in space; the strip of colours in the panel, before and after |
| Mood | Warmth | `scene.look.warmth` | 0 | no place in space; the strip of colours in the panel, before and after |
| Mood | Colour | `scene.look.saturation` | 1 | no place in space; the strip of colours in the panel, before and after |
| Mood | Contrast | `scene.look.contrast` | 1 | no place in space; the strip of colours in the panel, before and after |
| Mood | How far one sees | `scene.look.sight` | 2.75 times the distance of the closer view | two rings around the camera of the closer view; drag the outer one |
| Mood | Sun | `scene.look.hour` | when it was filmed, else when Dan walked past | the sun on its way over the sky of that day; drag it |
| About this place | Name | `scene.about.name` | from the list of places | the name at the middle |
| About this place | Text | `scene.about.text` | none | words only |
| About this place | Spot to press | `scene.dan` | where the photos show Dan | a figure; drag it, or the arrow for where it looks |
| About this place | Find me | `scene.find` | in the game where Dan can be made out in the scan | the figure of "Spot to press"; "Try it" plays the surprise there |
| About this place | Photos | measured | as measured | yellow frames where each was taken |
| Clean up | Loose pieces | `scene.clean.shapes` | none found | the shapes around the pieces |
| How it is shown | Water found | `scene.water` | none found | the outline of the water |
| How it is shown | Edge of the water | `scene.water` | measured | the outline with a grip at each corner |
| How it is shown | Flow | `scene.water` | measured | an arrow; drag its tip |
| How it is shown | Waves | `scene.water` | by the kind of water | the water itself |
| How it is shown | Clearness | `scene.water` | by the kind of water | the water itself |
| The five | Sphere | `scene.sphere`, `scene.clean.reach`, `scene.clean.middle` | as large as the scan is good, round its middle | a soft ball with its ring on the ground; drag its middle, its height or its edge. "Only inside the sphere" / "Everything" (key B) shows what it keeps, in every picture; "Cut to this sphere" makes the worked-out one yours |
| The five | Path | `scene.path`, `scene.move`, `scene.walk` | past the scan, looking at the middle of the sphere | a line with a dot for In, up to eight between, and Out, and a lettered diamond for each thing they look at, with a thin line from every dot to its own; drag them, press the line for a new dot, press a letter beside a dot to have it look there |
| The five | Where I was | `scene.me`, `scene.dan` | not known | a pin, with a wider ring the less sure it is; drag it |
| The five | Water | `scene.water` | the water that was measured (data/water.json) | the outline of each water; drag it, its height or its edge |
| The five | Fog | `scene.fog`, `scene.look.haze` | none | no place in space; the picture changes at once |
| Clean up | Find floaters | `scene.clean.loose` | off | the points themselves, red while the line is chosen |
| Clean up | Ball, Box, Cylinder, Level (up to 40) | `scene.clean.shapes` | none | a ball, box, cylinder or level; drag its middle, sides, height, turn and lean. What it takes is red |

## Without a handle

| Kept in | Default | Where it shows | Handle |
|---|---|---|---|
| scene.look.vignette | 0 | nowhere | none: the site does not draw it yet |
| scene.notes | none | nowhere | none: the site does not show them yet |
| scene.path.keys.fov | 42° for all | nowhere | none: the site does not use it yet |
| scene.path.seconds, keys, loop | none | after pressing the place | none: the older camera path goes on working where one was saved |
| scene.path.metres | the walk decides | the walk | none: how many metres of scrolling the path takes |
| scene.checked | none | which of the five were found right | none: only for the studio, never published |
| position, transform, fitted | measured | the scan itself | Middle, Direction, Height and Size are laid on top; the measured numbers are never changed |
| display, assets, status | from the list of versions | the scan itself | none: the list of versions and Keep / Redo / Leave out decide |
| date, captured | from the photos | Facts | Sun changes the light only, not the date |
| scene.water: holes, open sides, colour, spouts, sand and surf | measured | the water itself | none: from the suggestions or data/water.json |
