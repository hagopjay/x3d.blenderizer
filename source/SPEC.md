# Blenderizer v2 — specification

Status: **design, 2026-12-04; M0 done (see M0-FACTS.md).** Nothing is built yet.
Claim tags: **[V]** checked on this Mac today; **[K]** known from earlier work or docs, not rechecked; **[U]** unverified, and settled by the milestone named next to it.

---

## 1. What it is

Blenderizer v2 is a **standalone proof of concept**, not a claude.ai artifact: one browser tab, served from localhost.

- **Real Blender** builds geometry-node scenes and streams them out as X3D 4.x. X3D stays the single source of truth.
- **Every web engine draws the same scene side by side**: X_ITE, Babylon (via glTF + KHR_interactivity), three.js and x3d.wgpu. A referee grades whether they agree.
- **The same scene is translated to OpenUSD.** USD is the bridge to the endpoints that matter outside the browser: NVIDIA Omniverse, OmniGraph, Isaac and Cosmos, plus Unreal and Unity.
- **A live NVIDIA-hosted agent** wakes every 5–10 minutes. It changes the world, and the referee says whether every engine still agrees.

v1 ([[blenderizer-live]]) showed four peers kept in sync, with a *simulated* Blender. v2 changes three things:

1. **Blender is real.**
2. **The geometry is non-trivial**: node trees, instancing, fields and simulation.
3. **The scene leaves the browser**, through USD towards the NVIDIA stack and the two big game engines.

Its thesis is one sentence: **X3D is the typed, testable source; everything else is a compile target, and the page proves it live.**

---

## 2. Fixed decisions (from the user, 2026-12-04)

| Topic | Decision |
|---|---|
| Delivery | Standalone PoC served from localhost; not an artifact |
| NVIDIA key | **Baked into a local-only build.** It is never committed or published (guard rails in §9) |
| Agent | A live NVIDIA-hosted model that fires once every 5–10 min (jittered) |
| Blender | **Real Blender + simulated fallback.** Real Blender drives when it's running; otherwise baked results replay |
| Omniverse / OmniGraph / Isaac | Specified against a **cloud RTX host**. Building it needs the user's spend yes |
| Cosmos | Via build.nvidia.com, using the same key |
| Unreal, Unity | **Spec only** (§7.4, §7.5). Installed here: UE 5.6 [V], Unity 6000.2.10f1 [V] |
| X3D-Edit | **Full spec only** (§8). No Java runtime on this Mac [V]; nothing gets installed |
| x3dom | Acknowledged and brought up to date. Not lockstep; doesn't need its own window |

---

## 3. The page: "the Loom Room"

The page is laid out as one mission-control screen, 16:9 first, tiles reflowing on narrower widths.

```
┌───────────────────────────── header: scene · agent countdown · referee verdict ─────────────────────────────┐
│ ┌──────────── A  BLENDER (real) ────────────┐ ┌──── B  X_ITE ────┐ ┌──── C  Babylon ────┐                    │
│ │ node graph (read-only mirror) │ viewport  │ │  X3D reference   │ │ glTF+KHR_interact. │                    │
│ │ live params → re-evaluate      │ capture  │ └──────────────────┘ └────────────────────┘                    │
│ └────────────────────────────────────────────┘ ┌──── D  three.js ─┐ ┌──── E  x3d.wgpu ───┐                    │
│ ┌──────── F  USD ────────┐ ┌─ G  referee ─┐   │ coverage + walk  │ │ magnum opus pane   │                    │
│ │ .usda live · stage tree│ │ per-engine Δ │   └──────────────────┘ └────────────────────┘                    │
│ └────────────────────────┘ └──────────────┘                                                                 │
│ ═══ H  endpoint dock: Unreal · Unity · Omniverse · OmniGraph · Isaac · Cosmos · X3D-Edit ═══  x3dom ribbon ═│
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Behaviour shared by all tiles:

- Every tile can be maximised.
- Every tile has a status dot: green (agrees), amber (waiting) or red (far).
- Every tile has a "why" drawer that lists its witnesses and their failing controls.

The four engines (B–E) share **one camera**:

- Drag in any engine tile and the others follow.
- Blender's viewport follows too, through the bridge.

---

## 4. Tiles

### A. Blender (real, with fallback)

**Live link.** A Blender add-on, `blenderizer_link`, runs a localhost WebSocket on port 8931.

- Blender's bundled Python has no websockets library. The add-on therefore uses a plain socket server polled from a `bpy.app.timers` callback, with no blocking calls on the UI thread.
- It reuses the export path of x3d-blender-io, the exporter with the 194-case suite [K].

**Protocol** (JSON frames):

| Frame | Direction | Purpose |
|---|---|---|
| `hello` | out | versions, scene hash |
| `graph` | out | node tree as JSON: nodes, sockets, links, values |
| `set` | in | change a node input by path, e.g. `GN_Tower/Nodes/Spiral/Turns = 7` |
| `x3d` | out | full X3D 4.x document after each re-evaluation, content-hashed |
| `delta` | out | when only transforms or materials changed: the same buffers v1 sends to `set_trs` / `set_materials` |
| `shot` | out | viewport capture (PNG) so Blender itself can be graded |

**Visible Blender.** The real Blender window stays on screen while it is being driven, per the user's standing preference [K].

**Fallback.** When no Blender answers within 2 s, the tile switches to *simulated* mode:

- a pre-baked `graph` / `x3d` / `shot` set for each showcase and each preset parameter value;
- labelled **SIMULATED** in the tile header, never silently.

**Read-only graph mirror.** The node tree is drawn as a 2D graph:

- Sliders on exposed inputs send `set`.
- Nodes the exporter can't express yet are drawn hatched, with the reason, e.g. "volume grid → no X3D target".

### B. X_ITE — the X3D reference

X_ITE draws the X3D exactly as exported; it is the referee's baseline.

- Version is pinned, as in v1.
- CSS is injected into its shadow root (v1 gotcha [K]).

### C. Babylon — glTF + KHR_interactivity

X3D is converted live in the page (x3d.export + bridge + three's GLTFExporter, as in Director [K]), then loaded into Babylon.

- Known issue: interpolator keys > 1 loop on the wrong period [K]. This is shown as a known-FAR badge, not hidden.

### D. three.js — bridge coverage in, engine walk out

**Input: coverage.** The live tracker from `x3d.threejs/bridge/NODES.json`.

- Totals on hagopjay/x3d.loom main: drawn 184, reader 24, reader-checked 48, upstream 4, i.e. all 260 nodes, none todo [V, M0].
- Drawn as a component × node heatmap. Clicking a cell opens that node's receipt JSON.

**Output: engine walk.** A step-through of the *current* scene's graph. Each node is coloured by the path it actually took through the bridge:

- drawn natively;
- read then baked;
- reader-checked;
- dropped (red).

Each ROUTE is coloured by the KHR_interactivity construct it became, or "lost". The walk is generated from the scene on screen, never from the tracker, so the two can disagree visibly. That disagreement is a witness.

### E. x3d.wgpu — the magnum opus

The tile has three tabs:

1. **Now.** The same scene drawn by x3d.wgpu (WebGPU, wasm).
   - It uses the v1 live-edit API (`set_field`, `set_trs`, `set_materials`, `set_camera`) [K].
   - Overlay: frame time from GPU timestamps where the adapter allows them.
2. **Capabilities.** One live mini-scene per merged stage, each with its witness:
   - PROTO expansion (S0);
   - Wasm Script, boids running in the sandbox (S1);
   - snapshots (S2);
   - traits / smart GLB (S3–S5);
   - Gaussian splats + SPZ (S6);
   - GPU particle-mesh gravity;
   - Spatial Glass panels (PR #14).

   [V, M0] PRs #1–#14 are merged on hagopjay main (including GaussianSplats #13 and GPU particle mesh + Spatial Glass #14). S0–S8 live only on hagsmac main, with no upstream PR, and are labelled "on the fork".
3. **Vision.** The roadmap as a navigable 3D timeline (S0–S9), each stage linked to its witness.
   - "Imminent" items (JIT Wasm path, P³M, CI on lavapipe) are marked as not built.

### F. USD — the hinge

Every `x3d` frame is translated by **x3d.nVidia** (Python, pxr 26.08 from Blender 5.3's site-packages [K]) into `.usda`, run inside the local hub (§6). The tile shows:

- **Live `.usda`**, syntax-highlighted. Each prim links back to its X3D node.
- **A stage tree** with bake status per ROUTE:
  - baked to timeSamples;
  - class prim (PROTO, from Phase 3 D2);
  - Coordinate/Normal interpolator (D3);
  - not expressible (the 7.9 % interaction gap: X3D ROUTEs with no USD equivalent) [K].
- **The round trip.** USD → Blender's native USD importer → X3D export → diff against the original X3D. This is graded like any engine.
- **Conformance counter** from the x3d.nVidia pack: 34/34 on PR #8 [K, per that session's report].

### G. Referee

Same grading as v1/Director: per-engine pixel and behaviour agreement against X_ITE, with AGREE / NEAR / FAR. v2 adds two graded peers:

- **Blender's own viewport shot.** Exporter honesty: does what Blender shows match what it exported?
- **The USD round trip.** Translator honesty.

### H. Endpoint dock

One card per endpoint (§7). Each card shows:

- the **package** it would receive (files, sizes, content hash);
- the **mode**: `spec` / `file hand-off` / `live`;
- the **last result**.

In this PoC, Unreal, Unity and X3D-Edit are `spec`. Cosmos is `live` through the key. Omniverse / OmniGraph / Isaac are `file hand-off` until a cloud RTX host is approved.

### x3dom ribbon (not a window)

x3dom is acknowledged and brought forward without being forced into lockstep.

- **Heritage ribbon.** A thin strip along the dock. Every N agent ticks it loads the current scene into x3dom 1.8.4-dev (the hagopjay fork [V]), takes one frame, and pins it as a thumbnail next to X_ITE's frame from the same moment.
  - The difference is shown, not graded.
- **Bring-up-to-date census** (M4). The current scene's nodes and fields checked against what x3dom handles, written to `x3dom-census.json`, with three priorities:
  - X3D 4.0 PhysicalMaterial;
  - HAnim 2;
  - Sound.

  The output is a short, ranked upstream patch list for the fork. Not lockstep; it is a roadmap.

---

## 5. Showcase geometry: geometry nodes into X3D 4.x

There are four scenes, each harder than the last. Each one is chosen to strain a different part of the chain.

| # | Scene | Geometry nodes used | X3D 4.x target | USD target | What it proves |
|---|---|---|---|---|---|
| G1 | **Phyllotaxis bloom** — 600 florets on the golden angle, scaled by a field | Points, Instance on Points, Realize off, Random Value, Math (golden angle) | `Transform` + `USE` per floret; optionally `InstancedShape`, labelled **X_ITE extension** (not in X3DUOM 4.1 [V, M0]) | `PointInstancer` | Instancing survives every engine; the count is a witness |
| G2 | **Spiral tower** — parametric staircase with per-step colour from a field | Curve Spiral, Curve to Mesh, Resample, Set Position, Store Named Attribute | `IndexedFaceSet` + `Color` per vertex + `PhysicalMaterial` | `Mesh` + `primvars:displayColor` | Attributes → per-vertex colour, PBR consistency |
| G3 | **Terrain + scatter** — noise field displaces a grid; rocks are scattered by slope | Grid, Noise Texture, Set Position, Distribute Points on Faces, Compare (slope) | `ElevationGrid` (heights) + scatter as instanced `Transform`s | `Mesh` + `PointInstancer` | Field evaluation baked exactly; slope rule recomputed in-page as a witness |
| G4 | **Simulation zone** — a cloth-like sheet settling under gravity, 120 frames | Simulation Input/Output, Set Position, gravity step | `CoordinateInterpolator` + `TimeSensor` + ROUTEs | `points` timeSamples (D3, x3d.nVidia Phase 3 [K]) | Behaviour through every engine: the hardest ROUTE path |

**G5 — splat world (added 2026-12-04, user decision).** A World Labs world (.spz) loaded as X3D 4.1 `GaussianSplats`, drawn by X_ITE (GaussianSplats component) and x3d.wgpu (S6 SPZ, SH degree 3), graded, then carried to USD. Its input is the user's **Atlas API work with World Labs**, which the user will drop in as files. Merge it downstream into G5 after M2's G2–G4. Splat files with World Labs-style names are already in `~/Downloads` (they are untrusted downloads: read only, in their own folder).

**The "Rust bindings" angle.** For each scene, x3d.wgpu's `x3d-scene` crate parses the same X3D and reports a node/field census. The Rust side is a second, independent reader of what Blender wrote. A failing control feeds it a document with one field corrupted and expects a refusal.

**4.0 / 4.1 honesty.**

- The spec targets X3D 4.0 nodes by default.
- X3D 4.1 adds 7 nodes: EnvironmentLight, FontLibrary, GaussianSplats, HAnimPose, InlineGeometry, RenderedTexture, Tangent [V, M0: X3DUOM diff]. All 7 names are present in X_ITE 16.5.1; the page pins 16.9.0 after a smoke test. G2 uses EnvironmentLight + Tangent; candidate G5 "splat garden" uses GaussianSplats.
- A scene uses a 4.1-only node only when the X_ITE version on the page implements it, and the tile says so.

---

## 6. Processes on this Mac

| Process | Port | Role |
|---|---|---|
| `hub` (Node, no dependencies beyond `ws` if needed) | 8930 | Serves the page. Brokers Blender ↔ page. Runs the x3d.nVidia translator (spawned Python). Caches everything by content hash |
| Blender + `blenderizer_link` | 8931 | Live geometry source |
| page | (browser) | All tiles, referee, agent scheduler |

**Caching** (standing rule [K]). Every derived artefact is keyed by the sha256 of its inputs and kept on disk under `cache/`, so a repeated tick costs nothing. Cached artefacts include X3D, glTF, USD, shots and census.

---

## 7. Endpoints

### 7.1 NVIDIA Cosmos — live

- **Route.** build.nvidia.com hosted APIs, called with the user's key.
  - [V, M0] The API sends no `Access-Control-Allow-Origin`, so **the hub relays** every call. The key still lives only in the local build (§9); the relay adds no new storage.
- **Use 1: critique.** `nvidia/cosmos-reason2-8b` [V, M0: in the hosted catalog] receives a short x3d.wgpu render sequence of the current scene and the agent's stated intent. It answers: "does the motion look physically plausible, and what's off?"
  - The answer is shown verbatim in the agent ticker, labelled as the model's opinion, never as a witness.
- **Use 2: world transfer** (stretch). x3d.wgpu can render **depth and segmentation passes** of the same frames.
  - Those are the control inputs a Cosmos *transfer*-class model takes to produce photoreal video. [V, M0] `cosmos-transfer1-7b` is **410 Gone** as a hosted API and no transfer2 endpoint was found, so this needs the cloud RTX host (self-hosted NIM) unless a hosted one turns up with the key in M4. `cosmos-predict1` endpoints do exist (401 without key) as a fallback experiment.
  - X3D then becomes a **controllable simulator for a world model**: the scene is the ground truth, Cosmos supplies the look, and the referee can check that segmentation boundaries survived.
  - This is the headline NVIDIA story.

### 7.2 Omniverse Kit + OmniGraph — cloud RTX (spec, then build on approval)

- **Package.** The `.usda` from tile F, plus `omnigraph.json`: X3D ROUTE graphs mapped to OmniGraph action graphs. Proposed mapping:

| X3D | OmniGraph |
|---|---|
| `TimeSensor` | `OnTick` + time math |
| `*Interpolator` | keyframe nodes, or a script node |
| `TouchSensor` | `OnClick` / picking |
| ROUTE | connection |

  Unmapped nodes are listed, never dropped.
- **Host.** A rented RTX instance running Kit headless + WebRTC streaming. Its stream appears in the dock card when live.
  - Needs the user's spend yes before anything is rented.
- **Validator.** NVIDIA's USD asset validator runs on the package. Its report is shown beside our own conformance counter, so two independent judges are visible.

### 7.3 Isaac Sim — cloud RTX (spec)

- G4 and any `CollidableShape` / `RigidBody` content goes out as USD + PhysX schemas.
- The existing `work/x3d-physx-bridge` is the starting point [V: folder exists; contents not reviewed for this spec].
- **Witness.** Drop the G3 rocks in Isaac and in x3d.wgpu/X_ITE physics. Compare resting positions within a stated tolerance, and log rather than gate (the user's error-tolerance rule).

### 7.4 Unreal Engine 5.6 — spec only

**Ingest.**

- The USD Stage Actor loads the live `.usda` as a layer. On every hub write, Unreal reloads that layer, so edits flow in without re-import.
- For a baked hand-off, Interchange imports glTF or USD.

**Live link** (when built).

- Unreal's **Remote Control API** (HTTP / WebSocket, ports 30010 / 30020 [V, M0: UE 5.6 plugin source]) exposes the camera and a parameter preset.
- The hub pushes the shared camera and the agent's edits. Unreal returns a viewport capture to the referee as a sixth graded peer.

**Behaviour.**

- ROUTE-driven animation arrives as USD timeSamples.
- Interaction ROUTEs (the 7.9 % gap) map to a generated Blueprint stub per sensor; they are listed and not graded.

**Packaging.** `endpoints/unreal/` holds:

- a Python editor script (`import_blenderizer.py`) that creates the stage actor and binds the preset;
- a README with exact click-paths for UE 5.6.

**Repo.** Fits `hagopjay/unreal-engine-skills-for-claude-code-plugin` for the agent-side tooling [V: repo exists].

**Done means:** G1–G4 visible in Unreal, live camera sync, and Unreal's capture graded against X_ITE.

### 7.5 Unity 6000.2 — spec only

**Ingest.**

- glTF through **glTFast** (KHR_interactivity is not supported there, so behaviour arrives baked to Animation clips).
- USD for Unity is parked: `com.unity.formats.usd` last shipped 3.0.0-exp.5 in 2023 (experimental) [V, M0]. glTFast is current (6.21.0, 2026-11-11) [V, M0].

**Live link.** An editor script (`BlenderizerLink.cs`):

- `HttpListener` on localhost;
- receives `x3d`/glTF deltas and camera from the hub;
- returns a capture.

**Repo.** Lands in **hagopjay/x3d.unity_io** [V: repo exists].

**Done means:** G1–G3 visible and graded; G4 behaviour as a baked clip, labelled baked.

---

## 8. X3D-Edit as the visual egress of x3d.xray — full spec, not built

**Why.** x3d.xray produces evidence-carrying X3D worlds (Kaggle lane, bridge lab) [V: README]. Don Brutzman's X3D-Edit is the community's reference authoring and validation tool. Making it xray's *egress* puts every xray world in front of the reference tooling a standards person already trusts.

**Shape.**

1. **Export.** `x3dray egress --to x3d-edit <world>` writes:
   - the X3D (XML encoding, X3D 4.0 profile declared);
   - `egress.json`: provenance, witness list, expected validator outcomes.
2. **Validate headless** with X3DJSAIL (the Java X3D library behind X3D-Edit's validators). Its command line is `java -classpath X3DJSAIL.4.0.full.jar org.web3d.x3d.jsail.CommandLine model.x3d -validate`, with `-Schematron`, `-Tidy` and `-toX3DOM` [V, M0: web3d.org]. The published jar is 4.0. The results — schema, X3D Schematron, and the Java-side model checks — go into `egress.result.json`.
3. **Open visually.** Launch X3D-Edit with the file. It is NetBeans-based, so it opens files passed on the command line [U, verify at build]. The user inspects the scene tree, the node palette and the validator panel.
4. **Mirror back.** The hub reads `egress.result.json`. The X3D-Edit dock card shows:
   - pass/fail per validator;
   - a link to open the same file in X3D-Edit.

**Revival.**

- **Install.** JDK 21 (Temurin) plus X3D-Edit 4 from its official distribution. This is a download, and needs the user's yes with the filename, source and size.
- **First check.** Do X3D-Edit's validators agree with x3d.xray's own checks on the 6 held demos? Every disagreement becomes a ranked list. That list is useful to both projects and gives a reason to write to the X3D-Edit maintainers (outreach needs the user's yes).

**Done means:** one xray world round-trips through X3DJSAIL validation with results in the dock, and opens in X3D-Edit.

### 8.1 X3D-Edit ingressed through x3d.xray, in real time (future development, logged 2026-12-05)

The user's direction: X3D-Edit should be **heavily ingressed via x3d.xray, ideally in real time**. Egress (above)
sends worlds out to X3D-Edit; ingress brings what an author does in X3D-Edit back in, live, through xray, so an edit
there reaches Blender and every engine tile. Future work: nothing here is built.

**What exists.** `bridges/x3d-edit/src/main/kotlin/Bridge.kt` (Kotlin, prototype, not compiled):

- `pull`: the hub's manifest into an X3D-Edit workspace, plus a `<scene>.hub.x3d` baseline.
- `check`: X3DJSAIL validate, a RigidBodyPhysics summary, and Java source export.
- `watch`: diffs saves DEF by DEF and field by field. It prints the diff and sends nothing.

The XML parser refuses external entities and DTD fetches.

**Shape of the ingress** (designed in this session, then stopped by the user in favour of routing it through xray):

1. **Watch, then normalise.**
   - X3D-Edit saves; the watcher diffs against the baseline.
   - Whitespace-only reformatting (X3D-Edit re-indents and re-spaces numbers) is not an edit.
   - `containerField` is ignored.
   - Each edit is `{kind: added|removed|changed, tag, def, field, before, after}`.
2. **xray in the middle.** The edits go to x3d.xray first, not straight to the hub. xray records each batch as evidence: author, time, file sha256 before and after, and X3DJSAIL validate on the saved file. It then forwards the accepted edits. This makes xray the ledger of authoring, the mirror of its egress role.
3. **Hub op `x3d-edit-return`.**
   - Local only, no Origin header.
   - Every DEF must exist in the current scene.
   - Field names are refused unless they match `[A-Za-z][A-Za-z0-9_]*`.
   - Each value is capped at 4 KiB, and a batch at a fixed number of edits.
   - The hub keeps the batch, tile H shows it, and the link applies the fields Blender can take: Transform `translation`/`rotation`/`scale` and Material colours. Anything else is listed as "not applied".
4. **Real time.**
   - Save-driven first (WatchService).
   - Later, a live channel from inside X3D-Edit: it is NetBeans-based, so a module could listen to its document model and stream field changes as they happen. Whether that model exposes change events is unknown [U].
   - Edits then flow X3D-Edit → xray → hub → Blender → all engines, with the referee re-grading after each batch.
5. **Module split** for when it is built: `X3dDom.kt` (parser, field map, diff: unit-testable without X3DJSAIL), `Hub.kt` (manifest client, local-host guard, return op), `Check.kt` (X3DJSAIL), `Main.kt` (CLI). Add JUnit tests for the diff, with whitespace-only saves as the negative case.

**Witnesses for it:**

- **Ingress witness:** an edit made in X3D-Edit arrives in Blender, and the next export carries it. Graded by DEF and field, with the value equal after normalisation.
- **Control:** an edit naming a DEF the scene does not have must be refused by the hub.
- **Control:** a whitespace-only save must produce zero edits.

**Gates:**

- JDK 21 and the X3DJSAIL jar are downloads and need a yes.
- X3D-Edit itself is a download and needs a yes.
- Any message to the X3D-Edit maintainers needs a yes.
- Compiling the bridge was deferred by the user on 2026-12-05: "just build out the files without compiler", then "all future dev".

---

## 9. The live agent and the key

**Cadence.**

- One call every 5–10 min, uniformly jittered.
- Paused while the tab is hidden.
- A visible countdown in the header.
- A **"fire now"** button, rate-limited to one per minute.

**Each tick.**

1. **Snapshot.** Scene hash, the exposed node inputs of the active G-scene, the last referee verdicts, and the last 3 agent actions.
2. **Ask.** A build.nvidia.com chat model is asked for **one** change, as strict JSON:
   - `{"set": [{"path": "...", "value": ...}], "why": "..."}`, or
   - an `x3d_patch` limited to adding or changing ROUTEs and interpolators.
   - Default model `nvidia/nemotron-3.5-lightning-30b-a3b`; escalation `nvidia/nemotron-3-ultra-550b-a55b` [V, M0: hosted catalog].
3. **Validate.** Schema-check the change. Out-of-range values are clamped and the clamp is shown.
4. **Apply.** Send to Blender (or the fallback); everything re-exports and every engine re-grades.
5. **Optional Cosmos critique** (§7.1), every 3rd tick.
6. **Log.** Append the whole tick to `agent-log.jsonl` (hashes, verdicts, the model's text), cached and replayable.

**Budget.**

- A hard cap on calls per hour and per day, set in `config.local.json`.
- The counter is shown in the header.
- Hosted-API credits are the user's; building the paid cloud RTX host needs a separate spend yes.

**The key: baked into a local-only build** (user's choice). Guard rails:

- **Source.** The key is read at build time from `config.local.json`, which is gitignored, or from an env var. Never from a tracked file.
- **Output.** It goes only into `dist-local/`, which is gitignored. The build **refuses** to write a key-bearing file anywhere else.
- **Public build.** `dist/` has no key and runs the scripted agent; this is the only build that may ever be published.
- **Leak tripwire.**
  - A pre-commit and pre-push hook greps staged and outgoing content for `nvapi-` and the key's sha256 prefix.
  - The release script reruns the same sweep over `dist/`.
  - A **failing control** plants a fake `nvapi-TEST…` string and expects the hook to block.
- **Display.** The key is never printed in logs or the UI; the page shows `nvapi-••••` + last 4.

---

## 10. Witnesses (each with a failing control)

| Witness | Passes when | Control that must fail |
|---|---|---|
| Blender honesty | Blender viewport shot ≈ X_ITE drawing of the exported X3D (NEAR or better) | Export with one material's base colour swapped → FAR |
| Instance count (G1) | Florets counted in every engine = 600 | Drop one instance in the exporter output → mismatch caught |
| Field bake (G3) | In-page slope rule reselects the same scatter set (Jaccard = 1.0) | Perturb one height by 1 % → the set changes |
| Behaviour (G4) | All engines' vertex positions at t=0.5 within tolerance of X_ITE | Shift the interpolator keys by one frame → FAR |
| USD round trip | X3D → USD → Blender → X3D diff has zero geometry changes | Corrupt one `points` sample → diff reports it |
| Rust reader | `x3d-scene` census = exporter's own census | One malformed field → refusal |
| Agent schema | 100 % of applied changes pass the schema | A deliberately malformed reply is refused, not applied |
| Key tripwire | No `nvapi-` in any tracked or published byte | Planted fake key → commit blocked |
| Fallback label | Simulated mode always says SIMULATED | Kill Blender mid-session → label appears within 2 s |
| 15x · X_ITE draws the capture like x3d.wgpu (x3d.accret AC-0001) | One camera; 256-bit difference hash ≤ 96 bits apart and 32×32 luminance correlation ≥ 0.5 between two independent decoder + renderer chains | 15xc: a Box where the splats were, in X_ITE only |
| 21 · Physics laws in the exported keys | Free-flight least squares ÿ = g − c·ẏ recovers g within 1% and c = −ln(1 − linearDampingFactor) within 5%; system energy Σm(½v² + gh) never above release (+2%); < 5% kinetic at the end; < 90° between orientation keys | 21ac gravity doubled; 21bc a stone lifted above release; 21dc one orientation key turned 200° |
| 22 · Physics + animation + mouse (X_ITE) | A dynamic paddle moved only by a PD Script (keyframed sweep + PlaneSensor drag, velocity fed forward) tracks within 8 cm RMS and follows a 0.6 m drag offset ± 0.15 | 22c: stiffness 0 |
| 23 · Compute-shader vortex (tile E, "vortex") | A WGSL compute shader integrates an 8,192-point material loop and 1,024 Jacobian-carrying probes (variational equation, analytic ∇u) through a Lamb–Oseen swirl with updraft, an exact steady Euler flow: Stokes (∮u·dl = ∬ω dA), Kelvin (|ΔΓ/Γ|) and Liouville (max \|det J − 1\|) each ≤ 1e-4 | 23c forward Euler; 23d a compressible radial inflow |
| 24 · Bullet vs MuJoCo, same X3D (tile P) | The exported X3D RigidBodyPhysics, converted to MJCF (`tools/x3d_mujoco.py`, kept Y-up) and run in MuJoCo 3.17: (a) before first contact the two engines' flights agree within 5 mm; (b) MuJoCo's run, written into the same keys, passes witness 21a/b/d; (c) the piles' centroids differ by no more than max(0.25 m, 3 × MuJoCo's own centroid shift when every stone starts 1 µm elsewhere). Logged beside the verdict: the finite-time Lyapunov exponent, and the friction at which MuJoCo's pile lands where Bullet's did (secant solve) | 24c: gravity doubled in the document given to MuJoCo → the pre-contact agreement must break |
| 25 · Physics the scene claims (tile P, library) | For library scenes whose description makes a physical claim, `tools/scene_laws.py` reads the authored keys and grades the claim: galton-board, landings against Binomial(n, ½) (χ², mean, variance); domino-galaxy, a steady topple front (straight-line residual < 10 cm), its speed in units of √(gh) reported as a finding; wave-pendulum, the clocks against 60/(40+i) s and realignment at 60 s, then MuJoCo hinges from the drawn lengths and from physical lengths (findings); chaos-fan, reversal, the 2e-4 rad fan, a positive Lyapunov exponent, and MuJoCo double pendulums (masses and g fitted, reported) following the keys for at least 0.6 of MuJoCo's own chaos horizon; hopf-fibration, Gauss linking number 1 for every pair of the 90 circles at two times (exact polygon formula). Round 5 adds: life-on-a-torus, B3/S23 on the 32 × 16 torus for all 128 generations and the loop closing; rubik-engine, every key a cube rotation, no two cubies in one slot, each move one slice, the second 18 turns the first inverted in reverse, solved at the end; kinetic-ocean, every column the same amplitudes with smoothly delayed phases (whether they share one profile is a finding); seven-shell-firework, the sparks ballistic with linear drag at one g; fourier-scribe, whole-number harmonics down each chain, all distinct, key steps under π (slerp-safe). Control 25c breaks each scene on purpose (balls two bins right, a fibre pulled away, pendulum 30 3 % slow, the way back 0.01 rad off, every other domino late): must be caught. |
| 26 · UsdPhysics twin → OpenUSD parser → MuJoCo (tile P; wave-pendulum, chaos-fan) | `tools/usd_joints.py` (pxr) writes `<sha>.twin.usda` over x3d.nVidia's stage, which it does not change: PhysicsScene (witness 25's g), RigidBodyAPI + MassAPI per bob, a PhysicsRevoluteJoint per hinge (axis Z, frames on the pivot), each body's start pose as a default stronger than the keys. The saved file is reopened and parsed by `UsdPhysics.LoadUsdPhysicsFromRange`; MuJoCo is built only from what the parser returns. Pass: every body, joint and the scene parsed, 0 validator errors, frames meet, and the run matches witness 25 (wave: periods to 1e-4 and the same realignment; chaos: the same agreement time with the keys, ±0.2 s, and λ to 5 %). Control 26c moves one pivot 5 cm in the USD: must be caught. Not shown: PhysX or Isaac Sim running the layer. |
| 25g · Physics the scene claims (G scenes, from Blender's live export and the sliders) | G20 Fuller dome: hubs and struts recovered from the exported tubes; the rigidity matrix of the free hubs must have full rank (no mechanism), the witness solves the pin-jointed truss under self-weight itself and the drawn colours must agree on ≥ 95 % of struts carrying ≥ 10 % of the peak (the hoop sign change against the membrane's 51.8° is a finding). G15 Chladni: the named mode must be a free-edge Laplacian eigenmode by finite differences (−∇²f/f = π²(n²+m²)/16 to 1e-3, edge slope < 5 %), and the sand share in the nodal band must rise key by key to > 3× an even spread. G19 tesseract: every hub's w lifted from the declared projection and |x|² + w² = 4; all 32 edges 2 ± 0.005, corners square (|cos| < 0.005), every sampled key a rigid 4D rotation of the first (< 5 mm). G16 ripple tank: a blind fit of two coherent circular sources must leave < 1e-3 of the amplitude and recover the wavelength (1 %) and separation (2 cm); the plane-wave fit must be ≥ 20× worse. G21 harmonograph: decay per radian within 5 % of the slider, x and y decaying alike (15 %), frequency ratio within 1 %. Controls: dome colours swapped, sand frozen, shadow stretched 5 % in x, half the tank 30 % taller, x pendulums without friction: each must be caught. |
| 27 · Tensegrity: UsdPhysics twin → OpenUSD parser → MuJoCo (G20) | `tools/usd_tensegrity.py` (pxr) writes `<sha>.teg.usda` over x3d.nVidia's stage of Blender's export, finding the 12 half-struts by DEF, their nodes from their own frames and the 24 cables as the node pairs at one common length. Standard UsdPhysics: RigidBodyAPI + MassAPI + CollisionAPI per half, a PrismaticJoint with a linear DriveAPI inside each strut (the strut's force gauge), a DistanceJoint per cable (maxDistance = rest length for 60 N prestress; spring in PhysX's PhysxPhysicsDistanceJointAPI attributes, authored by name, not validated), a ground. Read back by `UsdPhysics.LoadUsdPhysicsFromRange`; statics from the parsed nodes (equilibrium matrix: one self-stress, strut q = −3/2 cable q); MuJoCo from the parse (capsules, slide joints, tension-only spatial tendons). Pass: 12 bodies, 6 prismatic, 24 distance joints, 0 validator errors; the self-stress exact; 2 s without gravity drifts < 3 mm and the strut gauges read √6 × the cable tension to 1 %. The drop under gravity is reported as a simulation. Control 27c shortens one cable 8 % in the USD: must be caught. Not shown: PhysX or Isaac Sim running the layer. |
| 20 · Package opens on its own (tile H) | The endpoint package, hard-linked into a folder of its own and opened by pxr from there alone, composes the hub's stage: every layer it uses inside the folder, no sublayer missing, the same prim types, applied schemas and time-sampled attributes | 20c: the same package without x3d.nVidia's base layer → missing sublayer and a different stage |

Numbers are never quoted without the instrument that produced them; every verdict names its engine, version and scene hash.

---

## 11. Milestones

| M | Scope | Exit criterion |
|---|---|---|
| **M0 — census (done 2026-12-04)** | Settle every [U]. Covers: NVIDIA CORS and model ids, Cosmos hosted-model availability, InstancedShape in 4.1, x3d.wgpu stage recount, three.js tracker freshness, Unreal Remote Control ports, Unity USD package status | `M0-FACTS.md` with every [U] resolved or explicitly parked |
| **M1 — spine** | Hub, `blenderizer_link` add-on, G1 end to end in Blender → X_ITE/Babylon/three/wgpu, referee, fallback | Witnesses 1, 2 and 9 green with their controls red |
| **M2 — geometry** | G2–G4, the three.js walk, x3d.wgpu Now + Capabilities tabs | Witnesses 3, 4 and 6 |
| **M3 — USD** | Tile F, round trip, conformance counter, endpoint dock with packages | Witness 5; packages hash-stable |
| **M4 — agent + Cosmos** | Live agent with budget, key build and tripwire, Cosmos critique; Cosmos transfer if available; x3dom ribbon + census | Witnesses 7 and 8; 1 hour unattended with no crash |
| **M5 — outward** (needs yeses) | Cloud RTX: Kit, OmniGraph, validator, Isaac. Then Unreal and Unity live links, and X3D-Edit | Per-endpoint "done means" in §7 and §8 |

---

## 12. Repository and layout

The new repo is `work/blenderizer-v2` (local git first; push only on the user's yes, through the hagsmac fork rules).

```
hub/            server, translator runner, cache
addon/          blenderizer_link (Blender add-on)
page/           tiles, referee, agent, dock
scenes/         G1–G4 .blend + baked fallback sets
endpoints/      unreal/ unity/ omniverse/ isaac/ x3d-edit/   (specs + scripts)
config.local.json (gitignored)   dist-local/ (gitignored)   dist/ (public, keyless)
```

---

## 13. What is not covered or checked

- No frame rates are promised. v1 measured 17–53 fps depending on load; X_ITE was the biggest cost [K].
- Safari, Firefox and phones are untested; the target is desktop Chrome on the M3.
- Licences of any third-party scene content are out of scope until scenes are chosen (G1–G4 are procedural, so this starts at none).
- Cloud RTX cost has not been estimated. That comes with the spend request.
