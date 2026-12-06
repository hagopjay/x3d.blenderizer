# Blenderizer v2 — M5 and beyond

Written 2026-12-04, after M4. This extends `SPEC.md` §11 and follows its rules:

- **Witnesses.** Every new peer is graded by a witness, and each witness has a failing control.
- **Instruments.** Every number names the instrument that produced it.
- **Simulations.** Simulated results are labelled as simulated.
- **Yes-gates.** Anything that costs money, downloads software or leaves this Mac waits for the user's typed yes. **[YES]** marks those steps.
- **Facts.** [V] marks verified facts, [U] unverified ones, and [K] facts from earlier sessions.

The order recommended at the end puts the free, local work first and the cloud spend last.

---

## Launch points (finalization pass, 2026-12-05)

Where future work can start cold. Each names its first file, its first witness and control, and its gate. Ranked by
value for cost: free and local first.

| # | Launch point | Start in | First witness / control | Gate |
|---|---|---|---|---|
| 1 | **Loom procedure, done properly.** One `loom.receipt/1` per graded scene, x3d_mcp as the Grammar and Meaning witness (today it is not called at all), a debrief, and fold-back patches (LOOM-v1 steps 7–9 + POST) | `~/Projects/x3d/loom/v1/kit` (`loom receipt`, `loom foldback`); a hub op that runs x3d_mcp `validate_x3d` + `validate_semantic` on each export | witness 20: x3d_mcp verdict names its commit; control: an out-of-profile node must fail | free, local |
| 2 | **Splat agreement across engines (15c).** X_ITE, Babylon and x3d.wgpu all draw G5 and G10 now, so their pixels can be compared | `page/honesty.mjs` `compare`/`grade`, the referee's `splats()` in `page/app.mjs` | 15c: p95 and >48 gate, tolerance written before the run (sorting differs, so NEAR is expected); control: opacities halved | free |
| 3 | **Done 2026-12-05: three.js splats** (`page/splats3.mjs`), **and the meshes-only baseline for 15g/15gc in mixed scenes** (G11: splats add 52.9 points; the control shrinks the capture to 1%). Next: SH degree 1–3 in the three.js renderer | `page/splats3.mjs`; the referee's `splats()` | 15gc's baseline: the same scene without splats, measured before the control | free |
| 4 | **The Pantheon mesh.** Atlas `splats2Mesh` on the `.spz` gives a mesh, which makes witness 1 (Blender vs X_ITE) gradeable for a splat world; a new witness compares the mesh silhouette with the splat render | `tools/atlas_mesh.py` (the runner; the review it came from is kept private) | silhouette IoU; control: mesh shifted | **[YES: WLT key + credit spend]** |
| 5 | **Half-precision SH in the USD splat layer.** The lizard's layer is 175 MB as float32 | `tools/usd_stage.py` splat writer | witness 19 tolerances restated for half; control 19c unchanged | free |
| 6 | **Library sweep debts.** 12 Large-scene errors from one cause (build timeout), ROUTEs growing in 7 scenes (6,533 → 7,188), witness 1 FAR on 5 scenes | `hub/hub.mjs` sweep and build timeout; x3d-blender-io exporter for ROUTEs | rerun the sweep; a ROUTE-count witness with a duplicated-ROUTE control | free |
| 7 | **Exporter finding: G6's ramp collider has 0 triangles** | x3d-blender-io `_bake_rigid` / collider export | witness 18 adds collider triangle count; control: empty collider must fail | free; PR needs a yes |
| 8 | **Unreal bridge, first run.** UE 5.6 is installed, so no spend | `bridges/unreal/python/blenderizer_unreal.py` (`load()`), then `remote_push.py --once` | Unreal capture graded against X_ITE; control: swapped material | free, local |
| 9 | **X3D-Edit, ingressed through x3d.xray in real time** (future development; SPEC §8.1) | `bridges/x3d-edit` prototype; xray as the authoring ledger | ingress witness: an X3D-Edit edit reaches Blender and the next export; controls: unknown DEF refused, whitespace-only save = 0 edits | **[YES: JDK, jar, X3D-Edit downloads]** |
| 10 | **Upstream returns.** x3d.wgpu `e0c0abc` (splat-aware camera framing) and PR hagopjay/x3d.wgpu#15; the public replay repo has no hagopjay copy yet | `work/wgpu-coordinterp` | the wgpu tests; a golden for a splats-only scene | **[YES: each push or PR]** |
| 11 | **M7 interaction, M8 red team, M5a–c cloud** | sections below | as written below | M5a–c **[YES: spend]** |

| 12 | **The muse and x3d.accret (tile J), new 2026-12-05.** A second agent proposes one idea, or fuses two, every 20–30 min while the page is open; `accret/ideas.jsonl` is append-only and committed, `accret/ACCRET.md` is generated. Next: let a kept idea open a Loom card (step 0), so the outer loop reaches the Loom without a hand | `hub/muse.mjs`, `page/muse.mjs` | validator tests (repeat refused, unknown parent refused, fusion must name its parents); control: a reply that repeats a ledger idea must be refused | same NVIDIA key and 300/day budget; muse cap 3/hour |

| 13 | **Done 2026-12-06: physics graded by law, and played.** Witness 21 (g, drag, system energy, dissipation, rotation sampling) found two real defects, both fixed: six G6 stones spawned interpenetrating (Bullet's depenetration injected ~248 J), and the every-2nd-frame bake let a stone turn 130° between keys. Witness 22 drives a dynamic paddle through a PD Script mixing a keyframed sweep with the mouse. **Done the same night: witness 23, the compute-shader vortex** (Stokes 1.4e-7, Kelvin 1.2e-8, Liouville 8.5e-6; forward Euler and a compressible field caught). Next: a field that is not an exact Euler solution (Burgers vortex, viscous) where Kelvin must fail by the predicted amount | `page/laws.mjs`, `page/paddle.mjs` | 21a–d / 22, controls 21ac/bc/dc, 22c | free |
| 14 | **Done 2026-12-06: a second physics engine, and the Physics lab (tile P).** Witness 24 runs the same X3D in MuJoCo: flights agree to 0.01 mm before contact, MuJoCo's keys pass the laws (g 9.8061), and the piles end 54 cm apart against 7 cm of chaos (λ ≈ 10.5 /s): MuJoCo matches Bullet's pile at friction 0.254, not the document's 0.3025, so engines read `frictionCoefficients` differently. Next: (1) the PhysX 5 WASM bridge (work/x3d-physx-bridge) as a third column; (2) a physics bench with analytic answers (incline μ, restitution e from bounce heights, a torque-free T-handle for the Dzhanibekov flip and \|L\| conservation, Newton's cradle); (3) joints (BallJoint, Hinge) into MJCF and UsdPhysics; (4) Isaac Sim / Omniverse PhysX on the UsdPhysics layer, graded by the same laws: the digital-twin question is how long two simulators can be compared stone by stone, and λ answers it | `tools/x3d_mujoco.py`, `page/xengine.mjs`, `page/plab.mjs` | 24a–c, control 24c | free (local); Omniverse needs cloud |
| 15 | **Done 2026-12-06: x3d.nVidia refusals healed (0/84 → 84/84 library scenes) and tile F renders with Hydra Storm.** The library's large scenes used the Polys Director's shorthand (`<Repeat>`, `<Bake>`, `<InstancedShapes>`), which no engine knew, so their pieces were never drawn (megacity: 11,710); the Director's own expanders now run in the hub. Healers answer each refusal (primitives → triangles, exact or within 0.86 % of r; general Extrusion swept per ISO 19775-1 13.3.5; sensors moved to a sidecar; comma lists). Storm (UsdAppUtils.FrameRecorder, Metal, headless) draws three views of every stage into `cache/storm`. Known loss: megacity's per-face Color arrives grey in Storm. Next: send the healers upstream to x3d.nVidia as native UsdGeom Cube/Sphere/Cylinder/Cone (exact, no tessellation) | `hub/usd.mjs`, `tools/usd_render.py`, `vendor/director` | heal kinds labelled; the Storm images are the check | free |
| 17 | **Done 2026-12-06: the bench in tile P, one knob, three worlds.** Sliders for friction, gravity and bounce rewrite the X3D, MuJoCo runs it (quick mode, ~1.2 s round trip) and X_ITE replays MuJoCo's keys; the same three numbers are shown as X3D, MJCF and UsdPhysics (PhysicsScene, PhysicsMaterialAPI). **The UsdPhysics hook is real (same day):** every slider move also has pxr write the values into the stage's UsdPhysics layer (PhysicsScene, PhysicsMaterialAPI), read them back from the composed stage, run OpenUSD's 28 validators (0 errors) and check that the package opens alone (witness 20's check): the file Isaac Sim / Omniverse PhysX would receive. Next: run that layer in Isaac Sim / Omniverse PhysX (cloud) and grade its keys with the same laws | `page/plab.mjs`, `tools/x3d_mujoco.py` (quick) | laws on every run (g recovered, energy never above release) | free (local) |
| 18 | **Done 2026-12-06: QC round 4, five physics/maths demos (galton-board, domino-galaxy, wave-pendulum, chaos-fan, hopf-fibration).** Polish (lights, cameras, star fields, a dark table and board). USD: per-face Color (the Director's `<Bake>`) split into one Shape per colour before x3d.nVidia, which read only the material (exact; galton, wave-pendulum and chaos-fan had come out white); PointSets healed to the sidecar (the star fields had made five polished scenes refuse); a Storm frame part-way through the clip shows the keyframes play as timeSamples. Witness 25 grades each scene's own physical claim from its keys, with MuJoCo re-running the pendulums. Findings: wave-pendulum's drawn lengths cannot swing at its rates (MuJoCo never realigns them; physical lengths realign at 60.9 s, the 27.5° amplitude); chaos-fan is equal masses at g ≈ 5.96 and MuJoCo follows it for 12 s, as long as chaos allows; the domino front runs at ≈ 3 √(gh). Next: write UsdPhysics revolute joints for the pendulums, so Isaac Sim can run the same check. |
| 19 | **Done 2026-12-06: pendulum joints in UsdPhysics (witness 26).** wave-pendulum (60 bodies, 60 revolute joints) and chaos-fan (96, 96: chains of two) written as a UsdPhysics twin layer by pxr, read back by OpenUSD 26.08's own physics parser, run in MuJoCo built from the parse alone: wave periods match witness 25 to 4e-8; chaos follows the keys to 12.0 s exactly as witness 25 did, λ 0.464 vs 0.466; 28 validators, 0 errors. A moved pivot is caught. Next: run the twin layer in PhysX (Isaac Sim, cloud) and compare with the same numbers. |
| 20 | **Done 2026-12-06: QC round 5 (life-on-a-torus, rubik-engine, kinetic-ocean, seven-shell-firework, fourier-scribe).** Polish: cameras, lights, stars; kinetic-ocean a night sea with moonlight and haze; the firework now loops (it showed an empty sky until clicked). All five through x3d.nVidia and Storm, animated. Witness 25 extended to their claims, all pass, every control caught. Findings: kinetic-ocean is two travelling waves (ω and 2ω, fronts not locked), not one; the sparks fall at g ≈ 4.1 m/s² with drag 1.4 /s, while the shells rise at constant speed. lorenz-butterfly was set aside: its keys are too coarse to recover the equations. |
| 21 | **Done 2026-12-06: round 6, five geometry-node scenes (G15, G19, G20, G16, G21).** G15 Chladni plate now animates: a Simulation Zone hops each grain by the plate's local amplitude, and the sand gathers on the nodal lines (13 % → 94 % in 4 s, an even spread is 12 %). G19 tesseract turns in 4D (one double rotation per 10 s, baked as a CoordinateInterpolator; hubs merged, four per corner had been drawn). G20 is Fuller twice over: the 4-frequency geodesic dome as a truss, every strut coloured by its axial force under self-weight (ribs compressed, low hoops in tension), and inside it the six-strut tensegrity icosahedron, written as a UsdPhysics twin (rigid half-struts, prismatic drive gauges, distance-joint cables) that OpenUSD's parser reads back and MuJoCo holds (√6 to 5 ppm) and drops. Witness 25 covers the five G scenes from Blender's live export; witness 27 is the tensegrity twin. Fixed on the way: the export cache ignored gn_more.py (stale exports); the bake's point match rounded to 4 decimals (now a KD-tree within 0.1 mm). Findings: the truss's hoops turn to tension between 29° and 44° from the crown, the membrane at 51.8° (cos φ = 1/golden ratio): unexplained; at impact some tensegrity cables go fully slack and it still lands whole. Open: Babylon and three.js colour G15's plate as a rainbow (the glTF bridge's morph path); keys are about 5 MB per animated G scene. Next: run the tensegrity twin in PhysX / Isaac Sim (cloud) and compare the √6 gauge and the drop. |
| 16 | **Done 2026-12-06: twelve more geometry-node showcases (G12–G23).** Gyroid, seashell, torus knot, Chladni plate, ripple tank, Lorenz (Repeat Zone, RK2), Klein bottle, tesseract (103 nodes), geodesic dome, harmonograph, supershape, orbital Y₄ᵐ (92 nodes). Each formula is written once and compiled into Math nodes by `gn_more.Expr`, so the source and the tall tree in Blender are the same object | `addon/blenderizer_link/gn_more.py` | witnesses 1/2/6 per scene | free |

Known blind spots: Babylon's and X_ITE's splats are drawn, not graded; Blender shows a point proxy for splats, so
witness 1 cannot grade a splat scene; the bridges have never run against Unreal or X3D-Edit.

---

## Where M4 leaves things

| Done | Open |
|---|---|
| 4 engines graded against real Blender 5.3, G1–G4 | **Key:** no NVIDIA call has been made yet |
| USD hinge: x3d.nVidia translation, Blender round trip | **Exporter fix:** committed (`0aa07f0`), not yet installed or pushed |
| Agent (scripted), witnesses 7 and 8 | **G4 in Babylon:** has no animation, because the bridge's glTF carries no CoordinateInterpolator |
| x3dom ribbon and census | **x3d.wgpu:** behaviour isn't graded (no vertex readback) |
| Witness 1 hardened by the agent's own finding | **G1 in USD:** 0 instanceable prims, so it is 5× the X3D's size |
| | **Endpoints:** Unreal, Unity and X3D-Edit are spec only; Omniverse, Isaac and Cosmos Transfer need a cloud GPU |

---

## M4.5 — close-out (needs only the key and the exporter install, both already agreed)

These are small, local items, and each closes a gap M4 left open.

1. **Key goes live.** `config.local.json` holds the key.
   - The first real tick uses `nemotron-3.5-lightning`; every 3rd tick adds a `cosmos-reason2-8b` critique.
   - Recheck Cosmos Transfer / Predict hosting with the key (M0 parked it).
   - **Witness 7 extension:** the *model's* refusal rate is logged per model and graded over 24 h. Below 90 % valid replies, the next tick escalates to `nemotron-3-ultra` and the switch is shown.
2. **Exporter fix installed and rebaked.**
   - Expected: G2's colour witness (1b) and witness 1 on G3 and G4 turn AGREE.
   - Instrument: the existing witnesses. No new code is needed to prove it.
3. **`x3d_patch` replies.** The agent may add or change ROUTEs and interpolator keys, within a whitelist:
   - node types: TimeSensor, the Interpolators, ROUTE;
   - fields: `key`, `keyValue`, `cycleInterval`, `loop`.

   The hub applies a patch to the exported document, never to Blender, and the patched document is labelled "agent-patched X3D".
   - **Witness 4b:** behaviour agrees across engines after a patch.
   - **Control:** a patch that ROUTEs `SFTime` into an `SFVec3f` field must be refused by the schema, and must not reach an engine.
4. **G4 in Babylon.** Teach the x3d.threejs bridge to bake CoordinateInterpolator into glTF morph targets plus a weights animation. This is standard glTF, so Babylon, three and Unity all read it.
   - **Witness 4:** grows from 2/4 to 3/4 engines graded.
   - **Control:** keys shifted by one frame (already exists) must go FAR in Babylon too.
5. **x3d.wgpu vertex readback.** Add `Viewer.read_coords(def)` to x3d-web so witness 4 can grade the fourth engine. It's a Rust change on the hagsmac fork, so the "fork only" label stays.
6. **Census on all four scenes.** Then x3dom's patch list is ranked across all of them, not just G1.
7. **Escalate button** next to fire now.

**Done means:**

- a 24 h run with the key, inside the budget cap;
- witness 4 grading at least 3 engines;
- G2 1b, and witness 1 on G3 and G4, at AGREE;
- the patch-list file covering G1–G4.

---

## M5 — outward

M5 splits into six parts with separate gates. Each can ship alone.

### M5a — cloud RTX host: Kit headless, OmniGraph, USD validator **[YES: spend]**

**Host.**

- A rented NVIDIA RTX instance (L40S-class or better), running Omniverse Kit headless with the WebRTC streaming extension.
- Provider candidates: NVIDIA Brev, AWS (g6e family), others [U, prices and quotas checked at spend-request time, never quoted from memory].
- The spend request will state:
  - hourly price;
  - a hard daily cap;
  - **auto-shutdown after 20 min idle**;
  - a teardown script that is tested first.
- Licensing: Kit's terms for cloud use are checked before renting [U].

**What runs there.**

1. **Render peer.** Kit loads the same `.usda` the hub makes (tile F) and returns a capture from the shared camera.
   - It becomes the **sixth graded engine**: witness 1-style mask IoU and p95 against X_ITE, on the scene's flat-colour probe.
   - **Control:** a capture of a USD with one material's displayColor swapped must grade FAR.
2. **USD validator.** `omni.asset_validator` (or the OpenUSD `usdchecker` that ships with pxr, which runs locally and free, so start there) runs on every `.usda`.
   - **Witness 10:** no errors.
   - **Control:** a stage with a deliberately broken `upAxis` or a dangling reference must fail.
   - Note: `usdchecker` needs no GPU, so witness 10 can land in M4.5.
3. **OmniGraph from ROUTEs.** The hub's `omnigraph.json` mapping (SPEC §7.2) is built into a real action graph in Kit:
   - TimeSensor becomes OnTick plus time math;
   - each Interpolator becomes a keyframe node.
   - **Witness 11:** G4's sheet at t = 0.5 inside Kit matches Blender's frame 49 (same tolerance as witness 4).
   - **Control:** a graph with the interpolator disconnected must fail.
   - Unmapped nodes are listed, never dropped.

**Done means:** the Kit stream appears in the dock card, witnesses 10 and 11 pass with their controls caught, and the host has shut itself down at least once by idle timeout.

### M5b — Isaac Sim physics **[YES: same host]**

- G3's rocks go out as USD with PhysX schemas: RigidBodyAPI, CollisionAPI, and the terrain as a static collider.
- Start from `work/x3d-physx-bridge` [V: exists; not reviewed].
- **Witness 12 (logged, not gating; the user's tolerance rule):**
  - drop the rocks in Isaac and in X_ITE's or x3d.wgpu's own physics;
  - compare resting positions;
  - report the median and worst displacement in metres, with the solver and step size named.
- **Control:** a rock with its mass set to 0 or its collider removed must show up as an outlier.
- **Potential:** this is the start of a Blender → X3D → USD → Isaac path for **robotics digital twins**. With the web standard in the middle, the same scene is inspectable in any browser.

### M5c — Cosmos Transfer: X3D as a controllable world-model simulator **[YES: same host + NIM licence]**

This is the headline NVIDIA story from SPEC §7.1.

1. **x3d.wgpu render passes.** Depth, segmentation (one flat colour per DEF) and normals for each frame of a short orbit or of G4's drape.
   - Needs a pass switch in x3d.wgpu: a new stage on the hagsmac fork.
2. **Transfer.** These passes are the control inputs of a self-hosted Cosmos Transfer NIM on the M5a host. Hosted Transfer answered 410 at M0; recheck in M4.5 first.
3. **What comes back:** photoreal video of *our* scene, conditioned on geometry the referee already knows exactly.
4. **Witness 13 (ground-truth survival).**
   - Re-segment the Transfer output, and compare its boundaries with our segmentation pass: mean IoU per object.
   - The re-segmenter is itself a model, so the result is labelled **model-assisted**.
   - **Control:** feed a segmentation pass with two objects' labels swapped; the IoU on those objects must drop.
5. **Potential — a synthetic-data engine.** Every frame has exact depth, instance masks, the camera pose and the scene graph, because X3D *is* the ground truth.
   - Varying a geometry-node input (count, slope, seed) yields labelled training video with known causes.
   - The agent can steer it: "make 50 terrains where the slope rule selects 10–20 rocks".
   - This is where Blenderizer stops being a demo and becomes a data tool.

### M5d — Unreal Engine 5.6 live link (prototype bridge written in `bridges/unreal`, not yet run in Unreal)

As SPEC §7.4:

- the USD Stage Actor reloads the hub's layer;
- Remote Control (ports 30010 and 30020) takes the shared camera;
- a viewport capture comes back.

UE 5.6 is installed locally [K], so there is **no spend**.

- **Witness:** Unreal's capture graded against X_ITE, the same way as Kit.
- **Control:** a swapped material must go FAR.
- Interaction ROUTEs become generated Blueprint stubs, listed and not graded.

### M5e — Unity 6000.2 live link (spec-only today; build on a yes)

As SPEC §7.5:

- glTFast import;
- an editor `HttpListener` script;
- capture graded.

The M4.5 morph-target work makes G4 animate here too, honestly labelled "baked clip". Unity is installed locally [K], so no spend. It lands in `hagopjay/x3d.unity_io` (push needs a yes).

### M5f — X3D-Edit and X3DJSAIL **[YES: JDK download]** (prototype Kotlin bridge in `bridges/x3d-edit`, not compiled)

- No Java runtime is on this Mac [K, M0].
- With a yes, install JDK 21 (Temurin) and the X3DJSAIL 4.0 jar, giving filename, source and size first.
- **Witness 14:** X3DJSAIL `-validate -Schematron` passes on every scene's export.
- **Control:** a document with an out-of-range field must fail.
- **Second, independent x3dom path:** X3DJSAIL's `-toX3DOM` page goes into the ribbon beside our direct load.
- Then the visual egress for x3d.xray (SPEC §8): validator disagreements become a ranked list. Any message to the X3D-Edit maintainers needs a yes.

---

## M6 — G5 splat world (largely done 2026-12-05: G5 + G10 graded, splats into USD; 15c, provenance and three.js still open)

**Input.** The user's Atlas API work with World Labs, dropped in as files.

- Treat them as untrusted downloads: they go in their own folder, any Python over them runs with `-I`, and nothing runs from inside that folder.
- Splat files with World Labs-style names already sit in `~/Downloads` [K].

**Chain.**

1. `.spz` → X3D 4.1 `GaussianSplats`.
2. X_ITE draws it (GaussianSplats component), and x3d.wgpu draws it (S6 SPZ, SH degree 3 [K]).
3. USD: OpenUSD added a Gaussian-splat particle schema in 2025 [U: confirm the name and version in the pxr build Blender 5.3 bundles]. If it isn't there, the USD lane says "not carried" rather than inventing a carrier.

**Witnesses.**

- **15a — splat count:** file header vs X_ITE vs x3d.wgpu.
  - Control: one splat dropped.
- **15b — SH degree and bounds agree.**
  - Control: SH truncated to degree 0 must be caught.
- **15c — pixel agreement between X_ITE and x3d.wgpu** on the same camera, graded with witness 1's p95 and >48 gate.
  - Splat sorting differs by engine, so the expected grade is NEAR. The tolerance is stated before the run, not tuned after it.
  - Control: opacities halved.

**Compliance** (the user's "compliance-seeking" framing).

- Each splat world carries a provenance record:
  - source tool, World Labs generation id if present, the user's prompt or capture source, date, licence;
  - the hashes of every derived file.
- C2PA-style manifests are a candidate format [U: tool choice].
- The records ride along into USD as `customLayerData`, and the witness checks they survive the round trip.
  - Control: strip them; that must be caught.

**Potential.**

- Splats (captured reality) and geometry nodes (procedural) can share one X3D scene and one graded pipeline. A G3 terrain can hold a captured World Labs environment as its backdrop.
- Cosmos Transfer (M5c) can then restyle the procedural parts to match the captured parts.

---

## M7 — behaviour depth: interaction, not just animation

Today only time-driven behaviour (G4) is graded. M7 grades **events**.

- **G6 — a small interactive scene:**
  - a TouchSensor toggles a Switch;
  - a ProximitySensor drives a light;
  - a Script-free ROUTE chain.
- **Event-trace witness.** Inject the same synthetic pointer events into X_ITE, the three.js bridge and Babylon (KHR_interactivity, where the bridge emits it). Record the output event sequence (field, value, time) and compare the traces.
  - Control: one ROUTE reversed must change the trace.
- **OmniGraph and Unreal:** the same trace is replayed through M5a's action graph and M5d's Blueprint stubs, where they exist, and listed where they don't.
- **The agent** may propose interaction patches, through M4.5's whitelist extended to sensors.

---

## M8 — the agent as a red team

M4 showed something worth formalising: the agent's first random ticks found a witness blind spot.

- **Objective switch.** Besides "make one interesting change", the agent gets a red-team mode: "find inputs where a failing control is MISSED or two engines disagree".
- **Loop.**
  1. The agent proposes a change.
  2. Witnesses and controls run.
  3. Any MISSED control or new disagreement is **minimised**: the hub bisects each input back toward its default while the finding still reproduces.
  4. The finding is saved as a regression preset and baked into `scenes/<id>/bake/`.
- **Scoring:** findings per 100 ticks, deduplicated by which witness, which engine and the minimised input. The budget caps apply unchanged.
- **Potential:** an autonomous conformance fuzzer for the whole X3D toolchain (exporter, bridge, engines, USD translator), where every finding comes with a reproducible preset and a named witness. Findings become upstream issues, filed only with a yes.

---

## M9 — public build and replay **[YES: publish]**

- **`dist/`.** Keyless and scripted only, which SPEC §9 already allows. It replays a recorded session (`agent-log.jsonl` plus the baked documents), so viewers see real Blender-driven ticks without Blender or a key.
- **Before publishing:**
  - leak sweep: the tripwire, plus a sweep of the built `dist/`;
  - the hagsmac noreply identity on every commit;
  - no private or session links.
- **Target:** GitHub Pages on a hagsmac repo, like the storage repos.

---

## M10 — upstream returns **[YES: each push or PR]**

What the referee found, sent back to where it belongs:

| Finding | Where | State |
|---|---|---|
| Geometry-node materials and colour attributes dropped | x3d-blender-io | Fixed on `fix/gn-evaluated-materials-colours` (0aa07f0), local |
| No geometry-node simulation sampling (G4 is baked by the link) | x3d-blender-io | Open: an export option to sample a frame range into CoordinateInterpolator |
| x3dom `PhysicalMaterial` takes glTF field names, not X3D 4.0's | hagopjay x3dom fork (1.8.4-dev) | Open: alias `baseColor`/`metallic`/`roughness` |
| Bridge glTF carries no CoordinateInterpolator | x3d.threejs bridge | M4.5 item 4 |
| G1 has 0 instanceable prims in USD (geometry-level USE) | x3d.nVidia | Open: map shared geometry to instanceable prims or a PointInstancer |
| `x3d-view info` doesn't follow ROUTEs | x3d.wgpu | Open |
| Witness-1 blind spot | Blenderizer itself | Fixed in M4 |

---

## Recommended order

1. **M4.5** — the key, the exporter install, morph targets, `usdchecker` as witness 10. Free and local.
2. **M6 remainder** — 15c splat agreement and three.js splats (launch points 2–3). Free and local. The Loom procedure (launch point 1) comes before both.
3. **M8 red team** — cheap, and it makes everything after it more trustworthy.
4. **M7 interaction.**
5. **M5f X3D-Edit** (download yes). **M5d / M5e** Unreal and Unity only if the user lifts "spec only"; both are installed, so no spend.
6. **M5a → M5b → M5c** on one cloud RTX host, one spend request covering all three, with auto-shutdown.
7. **M9 publish** and **M10 upstream**, each on its own yes.

## Unknowns to settle before the steps that need them

- Kit cloud licensing, and Cosmos Transfer NIM licensing (M5a, M5c).
- The OpenUSD Gaussian-splat schema in the pxr build Blender 5.3 bundles (M6).
- The format of the user's Atlas / World Labs files (M6).
- GPU host price and quota (M5a). Asked at spend time; never estimated from memory.
- Whether X3D-Edit 4 opens files passed on the command line (M5f).
