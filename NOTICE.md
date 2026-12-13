# Source and attribution

Forest Tree Lab includes the PGMaps Tree Lab, renderer protocol and native tree generation and shading code. Copyright © 2026 PGMaps contributors, distributed under the MIT terms in LICENSE. The reproducible source snapshot in src/pgmaps comes from PGMaps revision 729814eaec0c438f1727a5b273c470365a3ad420.

The optional generator is compiled locally from [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree) revision be19d12153765c600ffa72443ca9ba1872bb1e0a. Its license, Three.js and fflate notices and field study references accompany the compiled files in treegen/.

Optional worker distributions include licenses under licenses/ and engines/smartimposter/. The workers belong to their respective projects. Check each worker's engine.json for the exact source revision and local modifications. Vite writes third-party dependency notices in the build output.

The shared-mode worker builds are modified for Forest Tree Lab. Worldgen uses the selected mesh and spray texture in its vegetation and impostor pipelines. Nanite uses the same source to construct its tree clusters. The SmartImposter lab wrapper resolves a specific baked atlas slot by digest. The original worker entry points remain available separately. See scripts/worker-adapters.mjs and scripts/connect.mjs for the build steps.
