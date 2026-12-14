# Compiling BC trees from the original meshes

The compiler saved 16,744 triangles across 12 conifer prototypes, a 25.1% reduction from the first TreeGen trial. The selected meshes retain 87.0% mean silhouette overlap with those reference meshes. The least similar individual view scored 79.7%. These numbers describe the supplied [profile](../scripts/treegen-profile.json). They depend on the seeds and the generator revision.

![Lodgepole pine at 45 degrees with the PGMaps drawing, TreeGen trial reference and compiled candidate](lodgepole-reference.png)

## Sources and candidates

The table shows seed 734 followed by seed 735. Counts describe one tree. The last column gives the mean silhouette intersection over union across 16 horizontal views per seed.

| Drawing | Original triangles | Selected triangles | Mean overlap |
| --- | --- | --- | --- |
| Lodgepole pine | 4,908 / 4,936 | 3,422 / 3,438 | 88.1% / 88.2% |
| Interior spruce, white spruce parent | 6,032 / 6,072 | 4,206 / 3,562 | 88.2% / 82.5% |
| Subalpine fir | 6,092 / 6,072 | 4,426 / 4,414 | 85.6% / 87.7% |
| Douglas-fir | 5,064 / 5,056 | 3,718 / 3,714 | 83.2% / 83.2% |
| Western hemlock | 5,228 / 5,220 | 4,448 / 4,444 | 85.3% / 85.3% |
| Western redcedar | 5,980 / 5,968 | 5,052 / 5,040 | 94.6% / 91.6% |

The thirteenth prototype is illustrative common snowberry. It retains the original 2,868 triangles. The PGMaps lodgepole control has 2,288 triangles, so the selected pine still costs more than that control. The original TreeGen trial used detail 0.012 and the same PGMaps palette and needle sheet as the candidate.

## What changes in a stand

![Before and after crops of the matching 495-tree far stand in the four renderers](four-renderers.png)

The left images come from the previous TreeGen trial. Every new renderer report confirmed mesh SHA-256 `88212f676be1c5d27891d4f1c862a70b8363280efb45385fd258ce0aafb5d852`. The comparison includes changes in how the workers filter foliage. It cannot isolate the effect of geometry alone. At 280 m Nanite still shows a thinner crown and Worldgen shows a brighter canopy. SmartImposter came closest to the native card brightness in this view.

The 24-bearing native comparison measures a different property from the table. It compares a rendered mesh with the nearest billboard. The eight-view score fell from 82.9% to 76.0% and the sixteen-view score fell from 84.0% to 77.6%. On the distant stand, the optional **Preserve distant needles** setting raised the candidate's canopy-strip overlap from 17.8% to 95.7%. It also kept the mesh above half of the card's area at all nine sampled distances from 36 to 280 m. Potential shimmer in motion and GPU timings still need hardware testing.

## Reproduce

Follow the [worker, catalogue and trial build steps](../README.md#compare-the-optional-treegen-trial). Run `npm test` with both banks present to verify the original sources, hashes, selection scores and every colour and surface frame against the CPU rasterizer. Then run `npm run probe:cards` and the four [renderer probes](../README.md#test-and-measure) using the built viewer. The observations above used Chromium and SwiftShader. The calibrated PGMaps road inputs stay on the v0.1.0 bank.
