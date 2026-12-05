# Blenderizer — replay of a recorded tour

**Open it:** https://hagsmac.github.io/x3d.blenderizer/

Blenderizer drives a real Blender 5.3 through six geometry-node scenes (G1–G6). It exports each one to X3D with [X3D Blender I/O](https://github.com/hagopjay/x3d-blender-io), and has a referee check that independent engines draw and play the same thing.

This page is a **recording** of one such tour, taken on 2026-12-04 with Blender running. Blender is not running when you open it.

## What is recorded and what runs live

| | Recorded on 2026-12-04 | Runs live in your browser |
|---|---|---|
| Each scene's exported X3D | ✓ | |
| Blender's own flat render of each scene | ✓ | |
| The scoreboard: every witness and failing control on G1–G6 | ✓ | |
| X_ITE 16.9 drawing the recorded X3D | | ✓ |
| **Witness 1** (Blender's render vs X_ITE's unlit draw: mask IoU, 95th-percentile pixel difference, share of pixels off by more than 48/255) | the recorded verdict is shown | ✓ graded again on your machine |
| **Control 1c** (one colour swapped in your copy of the X3D; witness 1 must then read FAR) | the recorded verdict is shown | ✓ |

## The recorded tour, in numbers

- Live Blender 5.3.0, six scenes.
- **35/35** witness verdicts agree.
- **41/41** planted faults caught by their failing controls.
- 3 rows are shown but not counted:
  - G5 witness 1 and 6c are skipped: G5 holds Gaussian splats, which Blender can't render, and it has no mesh to corrupt.
  - G6 12L is logged by design: it compares a second physics solver, not graded.
- The tour took 36 s because the hub served exports and shots from its cache where an earlier run had made them. A cold tour takes longer.

Engines graded in the recording: X_ITE, the x3d.threejs bridge, Babylon (through glTF from that bridge), and x3d.wgpu (Rust + WebGPU). Also graded: an OpenUSD round trip through Blender's USD importer. Hover any scoreboard cell for that witness's own numbers.

## What is not here

- **G5's splat captures (SPZ).** They are third-party sample files whose licence wasn't checked, so they aren't shipped; that scene's X3D points at `not-shipped.spz`.
- **The source** of the hub, the Blender link and the live page. It isn't published.
- **Witness 8's details.** It is about the recording machine's key handling, so only its verdict is shown.

## Not checked

- Whether witness 1 re-grades the same on every GPU and browser. The recording was checked in a Chromium-based browser on Apple silicon.
- Integrity (SRI) hashes on the CDN script tag. X_ITE 16.9.0 loads from jsDelivr without one.

## Licence

MIT (see `LICENSE`), covering everything in this repository. X_ITE is not included: the page loads it from jsDelivr under its own licence.
