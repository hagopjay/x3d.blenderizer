# x3d.accret

Ideas from the Blenderizer muse, accreted. Generated from `ideas.jsonl` (schema x3d.accret/1, append-only); do not edit by hand.
Model output: proposals, not facts. 1 ideas, 0 fusions, 0 kept.

### AC-0001 · X_ITE Gaussian Splat Witness with Failing Control  `· new` `S`
Add a Loom witness that X_ITE actually renders GaussianSplats (G5, G10, G11) by comparing its canvas pixels against a known-good reference hash. The failing control swaps the splat node for a dummy Box — the witness must fail (hash mismatch), proving it's not just checking node presence. This unlocks roadmap #2 (splat agreement across engines) with a real, automated gate.

- first step: Create kit/witnesses/splat-render-xite.mjs that loads scene G5 in X_ITE headless, captures canvas after 2s settle, computes perceptual hash, compares to checked-in reference hash.
- witness: kit/witnesses/splat-render-xite.mjs passes (hash matches reference for G5, G10, G11).
- failing control: Swap GaussianSplats node for a Box in a temp copy of G5; run witness — it must fail with hash mismatch.
- touches: x3d, loom, xite, referee, splats · proposed 2026-12-06 00:38 on G11 by nvidia/nemotron-3-ultra-550b-a55b
