# Abzu ranges: art direction and verification
Background: Sin1 main at `d5af21e`. This work does not port the scene to ARAI and does not change level stations, navigation, boats, water simulation, or story. M1's finished walls, reliefs, falls and play geometry remain in place.

## What the reference actually establishes

| Primary source | Confirmed technique | Abzu adaptation |
|---|---|---|
| [Nick Vigna, Vanaheim Crater rock sculpts](https://www.nickvigna.com/projects/mzxb8v) | The artist identifies ZBrush rock sculpts and Substance 3D Painter work; Corbett Sachter is credited for the shipped materials. | Compose grouped scanned shapes that expose fractured shelves and ledges; bake/form large shapes in geometry instead of painting fake grooves. |
| [Melissa Treharne, Vanaheim Vistas](https://www.melissa-treharne.com/god-of-war-ragnarok-vanaheim-vistas) | Dedicated vista models and reusable kit; Maya models, ZBrush sculpting, texturing/baking in Marmoset. | Separate the reachable terrain shell, close ledges, and the distant silhouette. Coarse horizon mesh shares the terrain palette, not the scan draw budget. |
| [Aaron Contreras, Vanaheim jungle](https://aaron3dart.artstation.com/projects/Rn8XVD) and [material work](https://aaron3dart.artstation.com/resume) | Environment assembly with props/materials and optimization; the artist documents physically based layered materials with tiled textures and masks across the project. | Use actual photographed layer inputs, masks dependent on rock inclination and location, and place forest cover in grounded pockets. |
| [Kat Tamburello, Grotto Falls](https://tamburello.artstation.com/projects/qQ8rWz) | Artist's published Grotto Falls work, including day/night views. | Keep independent wet channels and high shelves readable from the path and from a distance. |

The exposed ridge, wet seam and vegetated shoulder pattern is a visual interpretation. The exact Vanaheim erosion algorithm, cliff texture IDs, mesh data, materials and shader implementation are not public and are not claimed. No God of War asset or texture has been reused.

## Geometry, materials and vegetation

- The mountain pass uses 28 fixed cross sections across the existing landscape. Excluded walk, reserved/collision, water, A1 landmark bowl and A6 falls sites. Photogrammetry shells are placed in groups against the actual sampled facades, with scale, yaw, contact samples and distinct LOD ranges. World geography, path heights, boat clearance and gameplay collision still read the original grid, not the visual relief.
- Terrain appearance uses the existing Abzu A1 rock photographs and the approved photographic grass layer from `خامه1..6.PNG` (processed into `assets/abzu/m1/ground-albedo.jpg`). Inclination, crevice and height masks select coverage; no new generated albedo or height-normal textures are used. Most stable slopes carry green vegetation; steep fractured faces and drainage cuts retain their rock.
- Three **CC0 Poly Haven** scan assets are reused in-place: [Namaqualand Cliff 1](https://polyhaven.com/a/namaqualand_cliff_01), [Mountainside](https://polyhaven.com/a/mountainside), [Rock Face 02](https://polyhaven.com/a/rock_face_02). The project's existing Meshopt/KTX2 runtime derivatives and provenance are listed in `assets/irkalla/u2/kit/kit.json`; no duplicate binaries. Abzu owns its loader instances and changes no Irkalla art.
- Ridge trees use existing `m1-trees.glb` from the approved `شجرة محملة.zip`; understory uses `m1-pachira.glb` from the user-provided Pachira pack. Retained positions and colliders for the existing valley foliage while replacing its visible cones with models, where the required packs loaded. Distant foliage draws use existing LODs and are triangle-budgeted.
- **Palm Tree Realistic**, by [00amza](https://sketchfab.com/00amza), [original model](https://sketchfab.com/3d-models/palm-tree-realistic-ced3b31f14f940d0b7480a83e6f8c9c0), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Existing `assets/palm.glb` re-used verbatim. Runtime use normalizes its base point and adjusts roughness to fit Abzu; the source file and original credit metadata are unchanged. No unlicensed Quixel packs are loaded.
- The M1 waterfall impact shader had a GLSL-reserved variable name (`patch`); renamed it after seeing the actual program compile failure in Chromium. Scope is the existing visual foam, not water simulation.

## Camera regression
`sin-camera.js`: an occluder invalidating line of sight could make the old solver copy a valid but distant candidate instantly, even when the chord across the gap crossed an obstacle. Use bounded, swept local orbit movement; do not force an immediate side swap for temporary occlusion. Bound presentation orientation separately from movement input and check safe exits from the close-up pocket. Boat and cinematics still own their existing poses.
- Deterministic occluder cases (30/60/120 Hz): near-pillar peak at 60 Hz decreased from 177.8° to 12.4°/frame; tight bend from 171.0° to 12.4°/frame.
- R3 Developer Hub: 54 orbit samples, no detected penetration or emergency fallback; actual CDP touch and moving turns also exercised R3-01 and R3-02. R3-02 max recorded camera change was 6.88° for that route. Default live route did not reproduce the extreme old one-frame snap; the controlled occluder scenario did.
- The stand-alone camera suite had 9 passes; broad camera comparison had 459 passing vs 458 baseline, the same 12 pre-existing failures and nine skips. These are test-run counts, not real-device refresh claims.

## Launch
Open the branch locally using the normal staged build. Start via Developer Hub (`index.html?dev=1&level=<id>`). Inspect the current IDs with `node tools/list-areas.cjs --md`; this repository's area registry is the only source of truth. Test from the normal camera and from elevated views. Local Chromium software rendering, mobile policy emulation and the process memory estimator do **not** establish performance on an actual iPhone.

## Verification of the branch
- 26/26 focused tests passed (camera, terrain, scan/provenance checks, route/softlock, and delivery).
- Nine Developer Hub direct entries rendered in Chromium with the mobile quality policy. All nine spawn checks and the recorded photograph/scan/foliage requests passed; no renderer errors in those final sample runs. See [the captured dependency trace](../tools/release/data/traces/abzu-green-mountains.json). Memory estimator across those frames: 364.3–374.7 MiB (software runtime estimate, not device RAM telemetry).
- GitHub Pages staging verification and Cloudflare packaging passed locally; 946.4 MB shipped content, 24 MiB largest Cloudflare file, manifest hashes verified. No branch preview was published and production is untouched.
- Example direct entries: `index.html?dev=1&level=A3_PalmBeach`, `index.html?dev=1&level=A6_WaterfallValley`, `index.html?dev=1&level=L67_RidgeTrail`.
- Existing graybox buildings outside M1 were not part of this cliff pass. No claim of proprietary Vanaheim asset fidelity or real iPhone measurements.
