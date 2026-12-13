# Polis

![Polis from the air at golden hour: the city and its towers along a winding river that runs out to the bay](media/city.jpg)

A world and city simulation made with [Daedala](https://github.com/metavert-io/daedala) and shown live in three.js WebGPU. It is not a game: there are no scores, budgets or goals. A region's land is shaped by geology and water, and a town is founded where the land says it should be and grows into a city over about 900 years, from a village in 1100 to the modern city, with its economy, its transport, a great fire, its ships and its nights. The place is invented.

https://github.com/user-attachments/assets/aeb3cd2e-09cf-483e-9c47-9ad8606ab461

- **Watch it happen:** a tour of about three and a half minutes.
- **Shape a world:** nine sliders and drawing tools (paint land or sea, draw a mountain spine, nudge a river) seed a coast, and millions of years run on the GPU in under a minute while you watch. The address holds the world's short code, so anyone who opens it gets the same world.
- **Explore:** fly from high over the region down to the street, or walk; choose the year and the time of day; overlays show geology, rain, biome, the flood zone and the city's own layers.

## What is simulated

The land:

| What | How |
|---|---|
| Plates and their uplift: belts where they converge, rifts at sea where they part, ridges you draw | `daedala/solvers/tectonics` |
| Deep time: rivers cutting back into rising land, lakes filling, sediment to floodplains, deltas and the shelf, hillslope creep, valley glaciers, the sea falling in an ice age and drowning the valleys after | `daedala/solvers/streampower` (the stream-power law), live in the page |
| Rain from the prevailing wind over the relief, a dry lee, temperature with height, the snowline, biomes | `daedala/solvers/climate` |
| Lakes at their spill level, discharge and stream orders, rivers with their width and depth from their flow | `daedala/solvers/hydrology` |
| Forests, heath, marsh and beaches where the climate puts them | `daedala/solvers/ecoscatter`; trees grown with `conifer`, `colonize`, `treeskeleton`, `sweep` and `needles`, impostors to 3.5 km (`daedala/nodes/impostor`, `daedala/nodes/forest`) |
| The ground from 20 km up to a metre from the camera; the sky's light and haze | `daedala/nodes/terrain`, `daedala/nodes/sky` |
| The ground's look: photo-scanned materials whose tiles never show, blended by their own relief at two scales; the city's land cover and the biomes drawn with clean edges instead of their grid cells; hedges, rows and field edges filtered over the pixel; wet banks and shores | `daedala/nodes/ground` |
| Grass near the camera: blades on lattices fixed in the world, placed on the GPU and rooted on the ground as drawn, where the land is meadow, pasture or lawn, in the ground's own colours | `daedala/nodes/grass` |
| Rivers and lakes: ripples carried downstream at the river's speed, the bed seen through the water and coloured by the depth the light crosses, the banks and buildings reflected near the camera and the sky beyond, white water in the shallows, the rapids and round bridge piers, a soft shoreline | `daedala/nodes/water`, `daedala/solvers/medium` |
| The sea, and ships floating on it | `daedala/solvers/ocean` |
| A 100-year storm flooding the river through the city, with its buildings and walls as obstacles | `daedala/solvers/swe` |

The city:

| What | How |
|---|---|
| Streets, plots and buildings by era, from a walled town to planned grids, railways, a port and a ring road | `daedala/city` (streets, parcels and building typologies); the scenes check that streets never cross, railways keep their gradients and nothing is built on a street |
| The economy, decade by decade: what the land holds decides the trades (mills on fast water, quarries on stone, brickworks on clay, steam works by the railway), sites close when their era or resource ends, jobs pull housing and shops follow footfall | `daedala/city` economy; smoke and steam by shift from `daedala/nodes/plumes` |
| Transport: junction control by era (a constable on point duty, early signals, roundabouts), car-following traffic that obeys it, horse trams to light rail, a canal with working locks, ferries | `daedala/city` junctions, traffic, transit and canals; tram wires sagging by `daedala/solvers/cables`; crowds by `daedala/solvers/crowd` |
| The great fire of about 1690 through the timber old town, the rebuilt quarter in brick, and later fires answered by each era's fire service | `daedala/solvers/urbanfire` (building to building: view factors, flames leaning with the wind, party walls, brands), `daedala/solvers/embers`, `daedala/nodes/fire`, and bells and sirens by era from `daedala/sound` |
| Buildings falling in as they burn | `fracture` and `rigid`, baked into rigid vertex animation textures by `vat`, played by `daedala/nodes/vat` |
| Ships by era, from fishing boats and cogs to steamers and container ships: in along fairways, berthing, working cargo, out again; wakes, funnel smoke and navigation lights | Hulls from their lines (`daedala/kit`), cut and rounded with `boolean` and `bevel`, far levels from `remesh`; sails from `cloth` baked by `vat`; `daedala/solvers/particles` |
| Airfields by era, from a grass field and seaplanes to a jet airport: runways sited by the wind and the obstacles round them, a day of flights kept apart on their approaches and departures, noise contours that keep homes away | `daedala/city` airfields (runway siting from a wind rose and clearance surfaces, approach and departure tracks, noise grids); aircraft from `daedala/kit` |
| The city's walls weathered by years of rain | `facade` and `weather`, baked into tiles |

## Daedala features used

- **Ops in its scenes:** `facade`, `weather`, `fracture`, `rigid`, `vat`, `cloth`, `boolean`, `bevel`, `remesh`, `box`, `conifer`, `colonize`, `treeskeleton`, `sweep`, `needles`, `generate`, `blast`, `transform`, `merge`, `wrangle`, `assert`.
- **Live in the page:** `daedala/solvers/tectonics`, `daedala/solvers/streampower`, `daedala/solvers/climate`, `daedala/solvers/hydrology`, `daedala/solvers/ecoscatter`, `daedala/solvers/ocean`, `daedala/solvers/swe`, `daedala/solvers/urbanfire`, `daedala/solvers/embers`, `daedala/solvers/particles`, `daedala/solvers/cables`, `daedala/solvers/crowd`, `daedala/solvers/boids`, `daedala/solvers/medium`, `daedala/city`, `daedala/sound`.
- **Page nodes:** `daedala/nodes/terrain`, `daedala/nodes/sky`, `daedala/nodes/forest`, `daedala/nodes/impostor`, `daedala/nodes/fire`, `daedala/nodes/plumes`, `daedala/nodes/vat`, `daedala/nodes/ground`, `daedala/nodes/grass`, `daedala/nodes/water`.
- **Modules:** `daedala/kit` (the ships' hulls and the aircraft), `daedala/math/dmath` (the same transcendental functions in Node and in the page, so the city the checks plan is the city the page shows), `daedala/perf` (the dynamic resolution that holds the frame rate).

## Pictures

![The walled town of 1450 on its hill among woods and fields, roads leading out of its gates and the bay beyond](media/walled-town.jpg)

The walled town in 1450.

![The great fire at night: the timber old town burning inside its walls, smoke columns leaning with the wind](media/great-fire.jpg)

The great fire of about 1690.

![The modern city at night along the bay: lit streets and buildings, piers, and a lit ship in the harbour](media/harbour-night.jpg)

The harbour at night in 2020.

## Run it

Requirements:

- Node 22.18 or newer;
- a GPU with WebGPU, for the bake in Node and for the page (Chrome or Edge 113+, Safari 26+);
- ImageMagick (`magick`) and `unzip`, for the textures.

```sh
npm install                       # Daedala comes from github:metavert-io/daedala
npm run assets                    # CC0 ground textures (ambientCG, Poly Haven) into web/public/textures (git-ignored)
npm run daedala -- project trust  # Daedala runs a project's scenes and bakes only once you trust it
npm run bake                      # the default world, the city's tiles, the collapses, the trees and the ships
npm run dev                       # http://127.0.0.1:5173
```

- `npm run assets` downloads about 220 MB of texture archives (kept in `assets-src/`) and packs 15 MB of textures.
- `npm run bake` takes about 100 seconds from scratch and writes 66 MB to `web/public/data`: deep time for the default
  world runs headless on the GPU for about 40 seconds. Each step is skipped when its output is newer than its sources
  (`FORCE=1` redoes them all). Daedala's cache (`.daedala/`) holds about 85 MB.
- `npm test` runs the 123 checks (about four and a half minutes); `npm run build` builds the page into `web/dist`.
- To work against a Daedala checkout instead of the installed copy, set `DAEDALA_DIR=/path/to/daedala` for any of these.

In the page:

- **Watch it happen:** the tour, about three and a half minutes: the seed, deep time as it runs, where people would
  settle, the five eras (village 1100, walled town 1450, planned grid 1830, rail and port 1895, modern city 2020) with
  the city's moments between them (timber and stone, the great fire by night and its firebreak, the quarter rebuilt in
  brick, the canal's locks, the industrial city, trams, after industry), night and the 100-year storm.
- **Shape a world:** nine sliders (land, continent, mountain building, age, sea level, latitude, prevailing wind,
  rainfall, glaciation) and four drawing tools (paint land or sea, draw a mountain spine, nudge a river), then **Make
  this world**. The address holds the world's short code: **Copy link** and anyone who opens it gets the same world.
- **Explore:** drag to look, W A S D to fly, Q and E down and up, Shift for speed, the wheel to dive; **Walk** to go on
  foot. Choose the year and the time of day. Overlays show geology, rain, biome and the flood zone, and the city's own:
  where to settle, land value, traffic and aircraft noise. The panel can start a 100-year storm, start a fire in any
  building in any year, draw a tram or bus line and change a junction's control. Click a ship or an aircraft for its card.
- Address options: `?go=tour|shape|explore` (straight in), `?year=`, `?tod=` (hours), `?overlay=`, `?flood` (start the
  storm), `?shot` (no overlay), `?cam=x,y,z,tx,ty,tz`, `?nobake` (make the default world live instead of loading it),
  `?perf` (the cost of each part), `?scale=` (pixel ratio), `?dynres=0` (no dynamic resolution), `?fps=` (its target),
  `?nograss`, `?nossr` (the rivers reflect the sky only).
- Frame rate: the page draws at a smaller scale while frames run late and back up when there is room (`daedala/perf`,
  60 fps, down to 0.6 scale); the depth buffer is reversed float, so the GPU skips shading what is hidden; the sun's
  shadow map is redrawn every frame near the ground and every second or fourth frame from the air.
- The default world is seed 67, share code `AUMAjJ5rmXMLjFIA`: its main river comes out of the hills and runs through
  the plain and the town to a sheltered bay.

Tools (most need `npx playwright install chromium` once, and the dev server running; `URL=` points them elsewhere):

- `tools/shot.mjs <url> <out.png> [ms]`: a screenshot in headless Chromium.
- `tools/tour.mjs <prefix> [times]` and `tools/tourshots.mjs <dir>`: the tour, shot by shot.
- `tools/views.mjs <prefix> [names]`: named views of the default world (`tools/viewlib.mjs`).
- `tools/perf.mjs views|fly|tour`: the cost pass by pass at 1600 x 900.
- `tools/lookshots.mjs <dir> [names]`: close views of the ground and the water (a field mid and close, the river from
  its bank, a bridge and the air, the street, the city; the views are in `tools/lookshots-views.mjs`);
  `tools/lookperf.mjs <out.json> name=url ...` and `tools/lookfps.mjs name=url ...`: builds side by side at those views,
  their cost and the frame rate the page shows.
- `tools/drawtest.mjs <dir>`: the drawing tools, Make this world and the share link, used as a person would.
- `tools/worldpack.mjs [code] [out]` and `tools/preview.mjs [code] [out.png]`: a world headless, as a pack or a shaded
  relief map (run with `node --import ./tools/register.mjs`).
- `tools/seedsearch.mjs <candidates>` with `tools/worldcheck.mjs`: worlds judged by whether the main river runs through
  the town the city founds.
- `tools/livecheck.mjs`: the page's live deep time against the bake.
- `tools/floodshot.mjs`, `tools/nightshots.mjs`, `tools/shipshots.mjs`, `tools/shiparrival.mjs`, `tools/shipcard.mjs`,
  `tools/harbourmap.mjs`, `tools/airshots.mjs`, `tools/airlook.mjs`: the storm, the night, the harbour and the
  airfields.
- `tools/shipperf.mjs`, `tools/airperf.mjs`, `tools/aircheck.mjs`: the harbour's and the airfields' cost, and the page's
  flights against Node's.

## Credits

Photo-scanned ground materials from [ambientCG](https://ambientcg.com) and [Poly Haven](https://polyhaven.com), all CC0
1.0 (public domain). They are downloaded by `npm run assets`, not stored here; `CREDITS.md` lists each one. Everything
else (the land, the rivers, the sea, the plants, the sky and the city) is generated. Every place, ship, shipping line,
aircraft, maker and airline is invented.

## Licence

MIT, Copyright (c) 2026 Metavert LLC: see `LICENSE`.

Made with Daedala and Claude Code.
