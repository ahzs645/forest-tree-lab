# Forest Tree Lab

Compare tree rendering across PGMaps, Worldgen, Nanite and SmartImposter. Build species-labelled meshes and depth impostors for reuse by renderer teams. The native viewer and model bank run from this repository alone. The lab uses synthetic stands and a fixed solar date and site.

## Try all four renderers

The v0.1.0 release supplies the original viewer and model bank. For the BC landscapes and independent lighting, build this branch with workers from the current PGMaps checkout. The [fixed-camera comparison](https://github.com/ahzs645/PGMaps/blob/main/docs/forestry-tree-lighting.md#bc-forest-floor-and-independent-lighting) shows the changes.

Download `Forest-Tree-Lab-viewer.zip` from the [latest release](https://github.com/ahzs645/forest-tree-lab/releases/latest). Extract the archive and run this command in the folder containing `index.html`.

```sh
python3 -m http.server 4310 --bind 127.0.0.1
```

Open http://127.0.0.1:4310/ in a WebGPU browser. Enable **Shared geometry**, choose **Far stand** and switch between renderers. The viewer includes the workers, native model bank and optional TreeGen catalogue.

The same release provides `Shared-tree-assets.zip` for reuse in other projects and `Renderer-checks.zip` for reviewing the comparison images and measurements. Use `SHA256SUMS` to verify the downloads.

## Run from source

Use Node 22.12 or newer and a WebGL2 browser.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:4310/ and select a British Columbia drawing. Compare the mesh and card, switch from 8 to 16 views, or sweep 24 bearings. Use **Test depth** to compare side and elevated captures at five viewing angles.

Run `npm run build` to create a static site in `dist/`. Serve that directory at the HTTP root with `npm run preview`. Stop the dev server first. The build includes whichever optional integrations are present at build time. Generated assets, reports, workers and third-party source checkouts are excluded from Git.

## Compare BC mixed stands

Choose **Tabor Mountain** or **Purden Lake** under **Scene**. Both use a synthetic flat hectare, the same Prince George sun, and an initial camera distance of 110 m. Each profile represents one rank 1 inventory polygon at a sample point. Source heights, age, closure and species percentages come from the 2025 BC Vegetation Resources Inventory, projected to 31 December 2025. See [data attribution](NOTICE.md).

| Site and VRI feature | BEC variant | Drawing weights (%) | Recorded stems/ha | Near trial |
| --- | --- | --- | ---: | ---: |
| Tabor Mountain 17419194 | SBSwk1 | Interior Douglas-fir 40, interior spruce 25, subalpine fir 15, paper birch 10, trembling aspen 10 | 1,351 | 1,351 |
| Purden Lake 15934143 | ICHwk4 | Interior spruce 35, interior Douglas-fir 30, western hemlock 25, paper birch 10 | 1,647 | 1,504 |

Species shares approximate the drawing mix. They describe basal area here, so they cannot determine exact stem counts by species. Locations, height variation and crown widths are simulated. Secondary heights use the second recorded value where available. The remaining species use the leading height.

- **Adaptive density** increases the fixed 588 stems from 220 m to 120 m of camera distance to the plot centre. The upper limit is the smaller of the inventory total and 1,504. Existing positions, species and heights stay fixed. Widths change with stem count to approximate the same canopy closure. Each stem's expansion factor preserves the inventory total. Releasing the distance slider reloads a worker scene. Use these static trials to assess appearance and workload. Streaming and transitions need separate testing.
- **Crown competition** tests live crown height at the selected density. Each stem starts with its species' drawing. A neighbour within 6 m adds pressure in proportion to its relative height and inverse distance. The plot wraps at the edges. Above-average pressure raises the crown base by up to 30% of the crown length. Below-average pressure lowers it by up to 30% of the clear bole. These are experimental limits. The trial leaves stem width, position and height unchanged. It uses the near population to keep competition stable as the camera moves.
- The native comparison uses a fixed eight-view reference against the selected density and view count. When competition is on, the reference keeps the same density and original crowns. The worker comparison uses the same inventory in both panes. Use **Pin right as reference** for a fixed worker baseline. The native pane restores one checked bank model per species when installed, or generates the corresponding drawings locally. The **Shared geometry** switch applies a single model to everything and is only available outside mixed scenes.
- Expand **species substitutions** for actual stem counts and the full 17-species compatibility check. **Export run** records the source profile, native bank rows when used, and requested and sent species in `stats.routes`. The report measures label changes at the protocol boundary. Workers can still choose different meshes or simplified shapes. **Scene** exports the original inventory.

With the server running, repeat the first command for each of `native`, `worldgen`, `nanite` and `smartimposter`. Optionally append a site and density, for example `tabor adaptive`. The separate cedar check verifies the labels in a posted 495-tree stand without waiting for a rendered worker frame.

```sh
npm run probe:stands -- native
npm run probe:stands -- worldgen cedar
```

The probes save scene files, reports and measured PNGs in `artifacts/stands/`. They assert the current worker capabilities, stem counts, frame content and a changed image between densities. The native adaptive checks also export both sets of crowns. Actual browser screenshots of a worker canvas can miss a frame, so use its exported PNG.

## Test a BC landscape

Select a mixed stand, then **Try all layers**. This enables three independent trials at a distance of 132 m and elevation of 26°. **Clear layers** keeps this camera. To compare just one change, enable **Forest floor**, then toggle individual layers. In native mode the left pane keeps the original inventory with the same density and crown settings, a bare floor, clear air and neutral exposure. With a worker selected the left pane renders the same landscape as the worker using the native models. Both panes use the same camera unless the reference is pinned.

- **LiDAR canopy** omits simulated mature stems where the highest measured return in a 1 m square is below 4 m. This includes low vegetation. It scales remaining heights against the local 5 m square's 90th percentile, preserving some seeded variation. Crown width follows the square root of the height change. **Explore the LiDAR sample** shows the north-up measurements. The viewer uses the original flat ground, seeded positions and fixed sun. It does not locate individual trees or estimate field canopy closure. The Purden sample crosses a VRI boundary. Feature 15934143 occupies 59.3% and feature 15935138 occupies 40.7%. We hold the centre profile constant across the hectare to isolate the canopy effect.
- **Shrubs & regeneration** adds seeded shrub patches and young spruce and Douglas-fir to the shared tree table. Tabor reports 10% shrub cover at 1 m and 5% herb cover. Purden lacks these measurements. Its trial uses 6% shrubs at 1 m and a 3% herb parameter. These targets control placement probabilities. The native ground adds illustrative moss and herb tufts. The shrub form uses the protocol's aspen placeholder. Inspect **species substitutions** to see which drawing labels reach each worker. Worker shading, meshes and ground treatments can differ.
- **Harvest & windthrow** simulates a cut with an irregular edge, a retained island, stumps, short logs, windfalls and snags. It exports the opening, terrain cover and treated wood tables. The 2, 8 and 15 year options vary the native ground and, with understorey enabled, the regeneration. Wood stays fixed. These are hypothetical scenarios, with no claim of a historical harvest, predicted recovery or decay.
- **Canopy** controls native tree-layer exposure, including shrubs and seedlings. **Ground** controls the soil, herbs and wood. The native pass tags surfaces in the depth-tested frame and applies gain in approximate display gamma. **Visibility** varies atmospheric haze using depth. The three updated workers accept separate canopy and ground stops, shared floor colours and overall **Worker exposure**. Pin a frame to keep the left view fixed while changing the candidate. With older workers, check the note below the controls to see which pane responds. Landscapes request photographic mode because Nanite starts haze at 8 km in its standard VIA mode. Clear uses the protocol's 1,000 km setting. In landscape mode a tree silhouette score is undefined against the solid floor.

With the viewer running, use the following probes. Append `tabor` or `purden` to limit a run to one site. The worker probes need the installed worker builds and WebGPU.

```sh
npm run probe:landscape -- native
npm run probe:landscape -- worldgen
npm run probe:landscape -- nanite
npm run probe:landscape -- smartimposter
```

Each probe writes neutral, canopy +1 EV, ground +1 EV, reset and 2 km frames, scene packages, route counts and measurements to `artifacts/landscapes/`. Worker exposure checks require `forest-light-v1`. They wait for the applied settings, including all 16 stationary SmartImposter samples, and compare each pixel against its reset drift. The native probe also compares the canopy and ground pixel sets, checks reset, and exports the layer sequence and a 15-year treatment. These probes verify scene delivery and a visible response. They cannot prove species accuracy or count every rendered piece of wood.

### Rebuild the canopy samples

Download the original LAZ files in [NOTICE.md](NOTICE.md) to one directory, preserving filenames. Use Python 3.11 or newer in an isolated environment.

```sh
python3 -m pip install 'laspy[lazrs]' numpy pyproj scipy
python3 scripts/canopy.py /path/to/laz
npm test
```

The script checks both SHA-256 digests, crops in UTM zone 10N and transforms points to BC Albers (EPSG 3153). Sample centres are (1228890, 992198) and (1266552, 999241) metres. It omits withheld and noise returns. It interpolates mean class 2 ground elevations from a buffered grid, rejecting pixels outside the interpolation hull or over 4 m from ground data. For each 1 m cell it saves a low-return mask. For each 5 m square with at least 20 measured cells it saves P90 height in decimetres, the count reaching 4 m, and the measured count. Rows run south to north. Unknowns leave the seeded inventory unchanged. Both samples have 10,000 measured cells.

## Compare multi-elevation cards

Select one drawing and **Test depth**. The lab bakes 58 × 192 pixel orthographic cards at 0°, 25° and 55° elevation. Each test compares coverage against a direct mesh bake at 15°, 30°, 45°, 60° or 75° at a fixed +X bearing. Scores are silhouette intersection over union at 45% alpha. Compare a flat or depth-warped side view, a flat or depth-warped nearest capture, and the depth-warped capture immediately below the target elevation. Elevated captures widen the depth range to ±0.6 tree heights. A single surface cannot reveal hidden branches.

Run `npm run bank` then `npm run probe:depth` to score every verified model, or pass an existing bank directory after `--`. See `artifacts/depth-bank.json` for individual samples and means. The three captures triple uncompressed card storage at the same bearing count and resolution. This CPU trial measures silhouettes only. It omits colour, motion and GPU cost.

## Add renderer workers

Use the extracted directory of a trusted Forest Tree Lab distribution with `engines/` and `licenses/`, or a PGMaps checkout with its dependencies and workers built. Choose one command.

```sh
npm run workers -- /path/to/unpacked-site
npm run workers -- ../PGMaps
```

The command checks the three manifests and imports the worker files and notices. Restart the dev server or rebuild the site. For the source route, PGMaps builds workers with `npm run engines:build` from its root. WebGPU support is required for the worker tabs. One worker runs at a time. Each receives the same inventory and camera through the PGMaps protocol. It still chooses its own geometry, variants, sky and ground. Inspect species and age fallbacks in the status line.

**Far stand** places 495 trees at a viewing distance of 280 m. Pin the right-hand native card as a reference, switch engines, then use **Canopy strip** or drag a patch covering corresponding crowns. Compare luma in the darker quartile and try a local exposure correction. The estimate depends on the view, sky coverage and tone mapping. Export a run to preserve the settings and telemetry.

The Worldgen trial requires a worker supporting `treePixels=100`. The trial changes the final mesh distance using projected tree height while retaining the earlier levels. The supplied site includes the modified worker and its patch under `licenses/`. Use `/?smallPreview` for reduced Worldgen sky and shadow resolution. Compare performance only at matching settings.

## Compare shared geometry

Turn on **Shared geometry** to render one native drawing and variant throughout the synthetic stand. The native pane reads the normalized mesh from the model bank. Each worker confirms the drawing's SHA-256 before the viewer labels its work as shared. Look for `stats.sharedModel` in an exported run. The switch is available in the supplied viewer and in builds with the lab adapters installed.

To install the adapters, import the supplied viewer with `npm run workers -- /path/to/unpacked-site`. To build them from a PGMaps checkout that has its workers and dependencies installed, run these commands in Forest Tree Lab.

```sh
npm run bank
npm run workers -- ../PGMaps
npm run connect -- ../PGMaps
npm run dev
```

The adapter build uses the installed Vite configurations and transforms only the lab build. It leaves the engine repositories and their normal worker files intact. Re-importing ordinary workers removes older adapters so a changed worker cannot silently reuse them.

| Renderer      | How it uses a shared drawing                                                                                                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PGMaps        | Restores the original indexed mesh and bakes the native 8- or 16-view card.                                                                                                                                              |
| Worldgen      | Uses the same geometry for all three mesh distances to isolate the transition to its own baked impostor. Keeps its own weather and lighting.                                                                             |
| Nanite        | Converts wood and sprays into a cluster hierarchy. Sends dimensions through the basic stem table to avoid replacing the mesh with an envelope. The probe requires all 495 stems on the mesh path.                        |
| SmartImposter | Verifies that baking the bank inputs yields the installed worker's model-input hash. Uses the selected atlas slot. The supplied atlas has 29 primary and 9 second variants. Unsupported slots produce an explicit error. |

The lab compares geometry while allowing renderer-specific materials, culling, wind and lighting. The shared bank uses native PGMaps drawings. TreeGen remains a separate botanical reference and export format. The adapters do not inject arbitrary TreeGen GLBs into production scenes.

The adapter build also writes SmartImposter JSON overrides to `artifacts/smartimposter/`. If the baked atlas is out of date, set `PGMAPS_SMARTIMPOSTER_MODELS_DIR` to that absolute path while running `npm run engines:build -- --engine=smartimposter` in PGMaps, then import and connect again. Repeat after a model change.

The worker adapters were tested against Worldgen `b56d57f`, Nanite `a9f99c5` and SmartImposter `9014477`. Find exact commits in the worker manifests. Changes to upstream source hooks can require an adapter update.

## Comparing forest materials

Choose a BC plot, then **Try all layers**. Each engine receives the same stand and 24-bit sRGB colours for litter (`#67523a`), moss (`#49582e`) and recent harvest (`#835f3d`). These are visual choices. Each material still uses the engine’s cover masks, variations, shadows and weather. The same albedo can look different in each renderer. The EV controls send gains before atmospheric haze. Level and exposure changes leave the trees and camera in place.

Nanite draws measured stems with six families of instanced branch tiers and clumps. Its procedural shapes preserve live crown base, height, width and stem diameter. They are illustrative. A mixed stand above 2,500 component records uses lower detail. Generated stems without individual dimensions keep the binned mesh path.

Run `node scripts/compare-landscapes.mjs BEFORE AFTER REPORT tabor` with two probe output directories to create a matched comparison, exposure sheet and measurements. The baseline must use the earlier landscape scene without the floor palette. Wait for 16 stationary samples in the baseline SmartImposter capture. The comparison checks the exported scene packages, camera, lighting and input inventory and rejects mismatched frames.

## Generate assets

### Native model bank

```sh
npm run bank
```

Read `artifacts/native/index.json` to select among 29 drawings with two variants each. The v1 manifest records file sizes and SHA-256 digests. Scale normalized XY by crown width and Z by stem height. Transform normals by inverse scale and normalize. Meshes include bark weights, palette, UVs and triangle indices. The spray sheet uses RGBA8.

### Optional TreeGen catalogue

Build the clean, pinned [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree) revision with its own dependencies. Set `TREEGEN_DIR` to reuse an existing checkout.

```sh
git clone https://github.com/SamG-Coder/ProcThreeTree.git .cache/ProcThreeTree
git -C .cache/ProcThreeTree checkout --detach be19d12153765c600ffa72443ca9ba1872bb1e0a
npm ci --prefix .cache/ProcThreeTree
npm run treegen
```

This writes 975 presets, scientific names, drawing links and a local generator to `public/treegen/`. Restart the viewer for the TreeGen tab. Keep the license files and field study notices with the catalogue. For browser exports and probes install Chromium with `npx playwright install chromium` or set `CHROMIUM_PATH` to an existing executable.

| Command                                              | Output                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------ |
| `npm run bake`                                       | Lodgepole pine, seed 734                                     |
| `npm run bake -- --species "White Spruce" --seed 42` | One requested tree, also accepts a key such as `treegen/786` |
| `npm run bake -- --references`                       | All 16 regional reference trees and a shared lookup index    |
| `npm run treegen -- --glb`                           | Single-resolution regional GLBs in `artifacts/models/`       |
| `npm run treegen -- --glb --conifers`                | 49 pine and 10 spruce GLBs in `artifacts/conifers/`          |

## Consume a tree package

1. Look up a drawing in `artifacts/packs/references-734.json`. The `species` relation matches scientific names. The `parent` relation identifies white and Engelmann spruce as references for the interior spruce complex. Form describes the PGMaps drawing. A botanical match alone cannot establish the generated tree's age.
2. Resolve each package index relative to the lookup file. Read `version`, `key`, `revision`, `recipe` and the file digests. A single bake writes `artifacts/packs/<catalogue-id>/<seed>/index.json`. Keep the generator revision alongside the key when caching.
3. Read `lod.json` for Y-up glTF bounds, triangles, percent-of-screen-height thresholds and hysteresis. Fetch only the appropriate mesh or atlas. The three GLBs are independently usable. A PGMaps importer must account for the Z-up native coordinate system.
4. For the distant level, load `atlas.json`, `colour.rgba` and `surface.rgba`. The 5 × 5 upper-hemisphere views use 128 px tiles and bottom-left origin. Read the raw RGBA8 bytes directly. RGB stores square-root encoded colour with coverage in A. The surface channels encode octahedral normals in RG, depth in B and roughness in A. Account for coverage in both maps as in TreeGen's `loadAtlas` and shaders. The preview PNGs omit the original alpha channel.

## Test and measure

```sh
npm test
npm run typecheck
npm run build
```

With the dev or preview site running, use a second terminal for visual checks. Run only the probes for installed integrations.

```sh
npm run probe
npm run probe -- treegen
npm run probe -- smartimposter --tiles
npm run probe -- smartimposter --calibrate
npm run probe -- worldgen --projected
npm run probe -- nanite --calibrate
npm run probe -- native --shared
npm run probe -- smartimposter --shared --tiles
npm run probe -- worldgen --shared --projected --calibrate
npm run probe -- nanite --shared
```

The tile probe adds and removes an eastern tile while the western tile stays resident. It checks three acknowledgements, a single scene load and localized pixel changes. Reports and PNGs go to `artifacts/runs/` for default workers and `artifacts/shared-runs/` for shared geometry. Set `PGMAPS_TREE_PROBE_OUT` for separate baselines, `TREE_LAB_URL` for a different host and `PGMAPS_CHROME_ARGS` for a JSON array of browser flags. Native sweep timing includes synchronous readback. Measure production frame rates separately on the target hardware.

## Maintain the source snapshot

`npm run sync:pgmaps -- /path/to/PGMaps` regenerates `src/pgmaps/` from the Git objects pinned in `scripts/sync-pgmaps.mjs`. This optional maintainer command overwrites the snapshot. Review changes to the protocol and drawing IDs before updating the pin. Run type checking, the tests, the bank build and the visual probes after an update.

See [NOTICE.md](NOTICE.md) and [LICENSE](LICENSE).
