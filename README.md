# Blenderizer — replay of a recorded tour

**Open it:** https://hagsmac.github.io/x3d.blenderizer/

Blenderizer drives a real Blender 5.3 through six geometry-node scenes (G1–G6). It exports each one to X3D with [X3D Blender I/O](https://github.com/hagopjay/x3d-blender-io), and has a referee check that independent engines draw and play the same thing.

This page is a **recording** of one such tour, taken on 2026-12-05 with Blender running. Blender is not running when you open it.

## What is recorded and what runs live

| | Recorded on 2026-12-05 | Runs live in your browser |
|---|---|---|
| Each scene's exported X3D | ✓ | |
| Blender's own flat render of each scene | ✓ | |
| The scoreboard: every witness and failing control on G1–G6 | ✓ | |
| X_ITE 16.9 drawing the recorded X3D | | ✓ |
| **Witness 1** (Blender's render vs X_ITE's unlit draw: mask IoU, 95th-percentile pixel difference, share of pixels off by more than 48/255) | the recorded verdict is shown | ✓ graded again on your machine |
| **Control 1c** (one colour swapped in your copy of the X3D; witness 1 must then read FAR) | the recorded verdict is shown | ✓ |

## The recorded tour, in numbers

- Live Blender 5.3.0, six scenes.
- **36/36** witness verdicts agree.
- **42/42** planted faults caught by their failing controls.
- New since the first recording: witness **12b** (Babylon replays G6's Bullet rockfall through the bridge's glTF, held to the same 1e-4 m / 0.05° tolerance as x3d.wgpu) and its control **12bc**.
- 3 rows are shown but not counted:
  - G5 witness 1 and 6c are skipped: G5 holds Gaussian splats, which Blender can't render, and it has no mesh to corrupt.
  - G6 12L is logged by design: it compares a second physics solver, not graded.
- The tour was fast because the hub served exports and shots from its cache where an earlier run had made them. A cold tour takes longer.

Engines graded in the recording: X_ITE, the x3d.threejs bridge, Babylon (through glTF from that bridge), and x3d.wgpu (Rust + WebGPU). Also graded: an OpenUSD round trip through Blender's USD importer. Hover any scoreboard cell for that witness's own numbers.

## The source

`source/` holds the live system as of 2026-12-05, as one snapshot: the hub (`source/hub`, Node), the Blender link add-on
(`source/addon`), the live page with its four engines, referee, agent tile and look panels (`source/page`), the scenes'
bakes (`source/scenes`) and the replay builder (`source/tools`). Start with `source/README.md` (how to run it) and
`source/SPEC.md`. It needs a local Blender 5.3 with X3D Blender I/O, and sibling checkouts named in `source/hub/hub.mjs`
(x3d.loom for the three.js bridge, an x3d.wgpu web build). The NVIDIA key is never in the repository: the hub reads it from a
gitignored `config.local.json` (see `config.local.example.json`); without one the agent runs scripted.

Since the first snapshot (same day, later):

- **Tile F as an OpenUSD stage.** The scene is shown as a stage composed and read with pxr (`source/tools/usd_stage.py`): the layer stack, a prim tree with applied schemas and where each opinion comes from, an X3D ⇄ USD concept map with the scene's counts on both sides, and each layer's text.
- **RigidBodyPhysics → UsdPhysics.** x3d.nVidia refuses a scene with a RigidBodyCollection, so the hub writes the physics back as its own USD layer. Witness 18 reads it back against the X3D; control 18c swaps two masses and must be caught. Tile H compares Blender (Bullet), X3D and UsdPhysics row by row, with live energy figures measured from the baked keys.
- **Library.** 84 authored scenes (`source/library`), from the public [x3d.director](https://github.com/hagsmac/x3d.director) suite and Large set, can be routed through Blender. Plus three node-graph showcases, G7–G9.
- **G10, the Pantheon interior.** A 500,000-splat World Labs Marble capture (the file itself is not shipped) is routed through Blender. Witness 19 writes X3D GaussianSplats into OpenUSD 26.08's own splat schema (ParticleField3DGaussianSplat) and reads it back exactly.
- **Splats in all four engines, and G11.** X_ITE (arrays from a JS SPZ decoder), Babylon (its own SPZ loader), three.js (the page's own EWA splat renderer) and x3d.wgpu draw G5, G10 and G11; the Pantheon shows whole after a far-plane fix in x3d.wgpu (hagopjay/x3d.wgpu#16). G11 puts a geometry-node bloom inside the captured Pantheon, and the referee grades both halves. Tile E has a live info layer (hud); X_ITE draws at native density and high quality. The ROADMAP opens with ranked launch points; SPEC §8.1 logs X3D-Edit ingress through x3d.xray as future work.
- **Packages that open alone, a stage you can take apart, and a muse.** Witness 20 opens each endpoint package from its own folder with pxr and checks it composes the hub's stage (control: drop the base layer); tile H draws the measured chain and a local preflight board; tile F adds an opinions matrix and per-layer mute what-ifs; tile J is a second agent whose ideas accrete in `source/accret/` (x3d.accret, append-only, model proposals). G11: 9/9 witnesses, 12/12 controls caught.
- **Bridges** (`source/bridges`). These are prototypes that have not been run: Unreal (editor Python, a Remote Control pusher, a C++ editor plugin) and X3D-Edit (Kotlin on X3DJSAIL). Both read the hub's `/api/bridge/manifest`.

The recorded tour above predates these and does not include them.

## What is not here

- **G5's splat captures (SPZ).** They are third-party sample files whose licence wasn't checked, so they aren't shipped; that scene's X3D points at `not-shipped.spz`.
- **Witness 8's details.** It is about the recording machine's key handling, so only its verdict is shown.

## Not checked

- Whether witness 1 re-grades the same on every GPU and browser. The recording was checked in a Chromium-based browser on Apple silicon.
- Integrity (SRI) hashes on the CDN script tag. X_ITE 16.9.0 loads from jsDelivr without one.

## Licence

MIT (see `LICENSE`), covering everything in this repository. X_ITE is not included: the page loads it from jsDelivr under its own licence.
