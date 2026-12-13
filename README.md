# Forest Tree Lab

Compare tree rendering across PGMaps, Worldgen, Nanite and SmartImposter. Build species-labelled meshes and depth impostors for reuse by renderer teams. The native viewer and model bank run from this repository alone. The lab uses synthetic stands and a fixed solar date and site.

## Try all four renderers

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

Open http://127.0.0.1:4310/ and select a British Columbia drawing. Compare the mesh and card, switch from 8 to 16 views, or sweep 24 bearings. **Test depth** compares a flat side view with a single-depth reconstruction at five elevations. Hidden surfaces are unavailable to this test.

Run `npm run build` to create a static site in `dist/`. Serve that directory at the HTTP root with `npm run preview`. Stop the dev server first. The build includes whichever optional integrations are present at build time. Generated assets, reports, workers and third-party source checkouts are excluded from Git.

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

The worker adapters were tested against Worldgen `54c4419` with the projected LOD patch, Nanite `4164c73` and SmartImposter `1fd5b57`. Find exact commits in the worker manifests. Changes to upstream source hooks can require an adapter update.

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
