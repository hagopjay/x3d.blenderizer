# M0 — the facts behind the spec (2026-12-04)

Every [U] item in SPEC.md is settled here or explicitly parked. Each line says how it was checked. No API key was used; the NVIDIA key is not on this Mac yet.

## NVIDIA hosted APIs

| Question | Answer | How checked |
|---|---|---|
| Can the browser call `integrate.api.nvidia.com` directly? | **No.** A CORS preflight returns 200, but neither the preflight nor a POST returns `Access-Control-Allow-Origin`, so browsers block the call. **The hub relays** (key still baked into the local-only build; the relay only forwards) | `curl -X OPTIONS` and `curl -X POST` with `Origin: http://localhost:8930` |
| Which models are hosted? | 31 models in `GET /v1/models` (no key needed). Agent candidates: `nvidia/nemotron-3.5-lightning-30b-a3b` (fast MoE, default); `nvidia/nemotron-3-ultra-550b-a55b` (for hard ticks); `nvidia/nemotron-3.5-super-vl-120b-a12b` (vision-language) | `curl …/v1/models`, listing saved in the session scratchpad |
| Cosmos Reason? | **Yes:** `nvidia/cosmos-reason2-8b` is in the chat catalog → critique (§7.1 use 1) is buildable | same listing |
| Cosmos Predict? | **Probably hosted:** `ai.api.nvidia.com/v1/cosmos/nvidia/cosmos-predict1-7b` and `-5b` answer 401 (auth required), while a made-up name answers 404 | `curl -X POST` without key, control = bogus model name |
| Cosmos Transfer (world transfer, §7.1 use 2)? | **Not found as a hosted API.** `cosmos-transfer1-7b` answers **410 Gone**; guessed transfer2 / 2.5 paths answer 404. **Parked:** recheck with the key in M4; otherwise Transfer needs the cloud RTX host (self-hosted NIM) | same |
| Do build.nvidia.com model pages prove anything? | **No:** a made-up model name also returns 200 (single-page app) | control request |

**Consequence for the spec:** Use 2 (depth + segmentation → photoreal video) moves from "live" to "cloud RTX or later". Predict-based "what happens next" from an x3d.wgpu frame is a possible substitute, to test in M4 with the key.

## X3D 4.1 and X_ITE

| Question | Answer | How checked |
|---|---|---|
| Is `InstancedShape` an X3D 4.1 node? | **No.** It is absent from X3DUOM 4.0 and 4.1. It lives in X_ITE's own `X_ITEComponent` → G1 uses `Transform` + `USE`; InstancedShape is an optional, labelled X_ITE extension | `x3d_mcp/src/validation/schemas/X3dUnifiedObjectModel-4.{0,1}.xml`; grep of X_ITE 16.5.1 bundle and components |
| What does 4.1 add? | 7 nodes: **EnvironmentLight, FontLibrary, GaussianSplats, HAnimPose, InlineGeometry, RenderedTexture, Tangent**. This X3DUOM copy counts 260 → 267 concrete nodes; the earlier 259 → 266 came from a different count | diff of `ConcreteNode` names |
| Does X_ITE implement them? | All 7 names are present in X_ITE 16.5.1 (core bundle + HAnim/Text components). Presence of the name only, not tested behaviour. Latest on npm: **16.9.0** → pin 16.9.0 in M1 after a smoke test | grep; `npm view x_ite version` |

**Spec upgrade this enables:**
- G2 gains `EnvironmentLight` (image-based light for PBR agreement) and `Tangent`.
- A G5 candidate, "splat garden", uses `GaussianSplats` from x3d.wgpu S6 and X_ITE.

## x3d.wgpu

| Question | Answer | How checked |
|---|---|---|
| What is on the owner's main? | hagopjay/x3d.wgpu main = `9302d21` (2026-12-04). PRs #1–#14 all **merged**, including #12 (instancing, Extrusion, GPU particles, referee API), #13 (GaussianSplats + GPU gravity + live edits) and #14 (GPU particle mesh + Spatial Glass) | `gh api` PR list |
| Where are the architecture stages? | **Only on hagsmac main** (`e6645d7`): 15 commits ahead of hagopjay main and 4 behind. They are S0 PROTO, Scripts in PROTO, S1/S2 Wasm Script, S3 traits (+ to glTF), S4 compute ROUTEs, S5 smart-asset GLB, S6 splats from real captures/SPZ, S7 perception, S8 replicated edits. **None has a PR into hagopjay** | `gh api compare hagopjay:main...hagsmac:main` |

**Consequence:** tile E's Capabilities tab marks S0–S8 as "on the fork, not yet upstream". Opening that PR is a separate decision (outward; needs the user's yes).

## three.js bridge tracker

| Question | Answer | How checked |
|---|---|---|
| Current totals | **drawn 184, reader 24, reader-checked 48, upstream 4** (= 260; no todo). This is the same on `hagopjay/x3d.loom` main and in two local checkouts | `NODES.md` line 3 via `gh api` and local files |
| The spec's 130/41/34/32/23 | **Stale**: from the `work/polys-demo/loomx` checkout. SPEC.md is corrected | same |

## Endpoints

| Question | Answer | How checked |
|---|---|---|
| Unreal Remote Control ports | HTTP **30010**, WebSocket **30020** (defaults) | grep in `UE_5.6/Engine/Plugins/VirtualProduction/RemoteControl/Source` |
| Unreal USD | `Importers/USDImporter` and `Runtime/USDCore` plugins ship with UE 5.6 | directory listing |
| Unity USD package | `com.unity.formats.usd` latest is **3.0.0-exp.5 (2023-10-19), experimental** → treat as unmaintained. **Unity path is glTF-first** (glTFast **6.21.0**, 2026-11-11, Unity ≥ 6000.0); USD for Unity is parked | `packages.unity.com` registry JSON |
| glTFast and KHR_interactivity | Not checked; the spec already bakes behaviour to clips for Unity | — |
| X3DJSAIL command line | `java -classpath X3DJSAIL.4.0.full.jar org.web3d.x3d.jsail.CommandLine model.x3d -validate`, with `-Schematron`, `-Tidy`, `-toX3DOM`, `-toX_ITE`, `-toJSON`, `-toImage`. Published jar is **4.0** (no 4.1 jar listed) | web3d.org X3DJSAIL page (fetched 2026-12-04) |
| X3D-Edit opening files from the command line | Not checked (no Java; spec only) | — |

`-toX3DOM` gives the x3dom ribbon a second, independent path: X3DJSAIL's own X3DOM page beside our direct load.

## Blender

| Question | Answer | How checked |
|---|---|---|
| Version and Python | **Blender 5.3.0**, Python 3.13; bundled `pxr` and `MaterialX`; **no `websockets`** → plain socket + `bpy.app.timers` as specced | app bundle; headless probe |
| Geometry nodes needed for G1–G4 | All present (292 GeometryNode types): SimulationInput, InstanceOnPoints, DistributePointsOnFaces, CurveSpiral, StoreNamedAttribute, RealizeInstances, CurveToMesh | `Blender -b --factory-startup --python-expr` |
| Port 8931 | Binds on 127.0.0.1 inside Blender's Python | same probe |
| USD round trip in Blender | `wm.usd_import` and `wm.usd_export` exist | same probe |
| MCP link | Blender was not running at check time (MCP: "could not connect"); the headless probe stands in | — |

## Still parked

- Cosmos Transfer hosting: recheck with the key (M4).
- Unity USD: none worth using today.
- X3D-Edit command-line open: at build time, if ever (spec only).
- Cloud RTX cost: comes with the spend request (M5).
