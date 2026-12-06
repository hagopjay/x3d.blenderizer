# x3d.accret

Ideas from the Blenderizer muse, accreted. Generated from `ideas.jsonl` (schema x3d.accret/1, append-only); do not edit by hand.
Model output: proposals, not facts. 2 ideas, 0 fusions, 0 kept.

### AC-0001 · X_ITE Gaussian Splat Witness with Failing Control  `✓ built` `S`
Add a Loom witness that X_ITE actually renders GaussianSplats (G5, G10, G11) by comparing its canvas pixels against a known-good reference hash. The failing control swaps the splat node for a dummy Box — the witness must fail (hash mismatch), proving it's not just checking node presence. This unlocks roadmap #2 (splat agreement across engines) with a real, automated gate.

- first step: Create kit/witnesses/splat-render-xite.mjs that loads scene G5 in X_ITE headless, captures canvas after 2s settle, computes perceptual hash, compares to checked-in reference hash.
- witness: kit/witnesses/splat-render-xite.mjs passes (hash matches reference for G5, G10, G11).
- failing control: Swap GaussianSplats node for a Box in a temp copy of G5; run witness — it must fail with hash mismatch.
- touches: x3d, loom, xite, referee, splats · proposed 2026-12-06 00:38 on G11 by nvidia/nemotron-3-ultra-550b-a55b
- grew into: AC-0002

### AC-0002 · Babylon Splat Witness with Perturbation Control  `· new` `S`
Builds on AC-0001. Babylon renders G5/G10/G11 splats today but has no Loom witness. Add a witness that snapshots Babylon's canvas and compares a perceptual hash against a golden reference. The failing control injects a 1-pixel UV jitter into the splat vertex shader via a Babylon `onBeforeCompile` hook — the witness must catch the hash shift. This closes the splat-agreement triangle (X_ITE, x3d.wgpu, Babylon) so the referee can grade 15c with three-engine quorum.

- first step: Create `witnesses/babylon_splat_witness.mjs` that loads `page/scenes/G5.x3d` in Babylon, renders one frame, computes pHash of canvas, and asserts equality with `golden/G5_babylon.phash`.
- witness: Run `node witnesses/babylon_splat_witness.mjs --scene G5` — exits 0 only if pHash matches golden reference within Hamming distance ≤ 3.
- failing control: Set `BABYLON_SPLAT_JITTER=1` env var; witness re-runs with vertex shader UV perturbation and must exit non-zero (hash drift ≥ 8).
- touches: x3d, loom, babylon, referee, splats, demo · proposed 2026-12-06 01:04 on G11 by nvidia/nemotron-3-ultra-550b-a55b
