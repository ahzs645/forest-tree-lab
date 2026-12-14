# Source and attribution

Forest Tree Lab includes the PGMaps Tree Lab, renderer protocol and native tree generation and shading code. Copyright © 2026 PGMaps contributors, distributed under the MIT terms in LICENSE. The reproducible source snapshot in src/pgmaps comes from PGMaps revision 729814eaec0c438f1727a5b273c470365a3ad420.

The optional generator is compiled locally from [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree) revision 853b3780c6585df8fe5e91f49d39dac7dafa399c. Its license, Three.js and fflate notices and field study references accompany the compiled files in treegen/.

Optional worker distributions include licenses under licenses/ and engines/smartimposter/. The workers belong to their respective projects. Check each worker's engine.json for the exact source revision and local modifications. Vite writes third-party dependency notices in the build output.

The shared-mode worker builds are modified for Forest Tree Lab. Worldgen uses the selected mesh and spray texture in its vegetation and impostor pipelines. Nanite uses the same source to construct its tree clusters. The SmartImposter lab wrapper resolves a specific baked atlas slot by digest. The original worker entry points remain available separately. See scripts/worker-adapters.mjs and scripts/connect.mjs for the build steps.

The two mixed-stand profiles use the Province of British Columbia [2025 Vegetation Resources Inventory, rank 1](https://catalogue.data.gov.bc.ca/dataset/2ebb35d8-c82f-4a17-9c96-612ac3532d55) and [biogeoclimatic ecosystem classification map](https://catalogue.data.gov.bc.ca/dataset/f358a53b-ffde-4830-a325-a5a03ff672c3), accessed 13 December 2026. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc). Tree locations and rendered views are simulated.

The canopy samples in `src/canopy.json` are derived from Province of British Columbia LidarBC point clouds, retrieved 13 December 2026. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc). The VRI profiles also supply understorey observations and the Purden inventory boundary. The live viewer uses only the small derived samples.

- [Tabor Mountain, 10 July 2024, LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/pointcloud/bc_093g088_3_4_2_xyes_8_utm10_20240710_20240710.laz)
- [Purden Lake, 25–28 May 2025, LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093h/2025/pointcloud/bc_093h091_1_4_1_xyes_8_utm10_20250525_20250528.laz)
