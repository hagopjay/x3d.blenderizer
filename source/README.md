# Blenderizer v2 — standalone proof of concept

Real Blender builds geometry-node scenes. The real **x3d-blender-io exporter** writes X3D 4.0, and four engines draw the same document side by side under one shared camera: **X_ITE**, **Babylon.js** (glTF made in the page by the x3d.threejs bridge and three's GLTFExporter), **three.js** (the bridge) and **x3d.wgpu** (Rust, WebGPU). A referee grades what each engine actually holds.

See `SPEC.md` for the whole design and `M0-FACTS.md` for the checked facts behind it.

## Run

```bash
/Applications/Blender.app/Contents/MacOS/Blender --python addon/start.py
```

```bash
node hub/hub.mjs --port 8930
```

Open http://127.0.0.1:8930. Use Chrome, because tile E needs WebGPU.

- Don't add `--factory-startup` to Blender: the exporter is a user extension (`bl_ext.user_default.x3d_blender_io`, v2.7.4 here).
- Headless Blender, for tests: `BLENDERIZER_HEADLESS=1 Blender -b --python addon/start.py`.
- Without Blender, the hub replays the baked presets in `scenes/G1/bake/`, and the page says **SIMULATED**.
- Rebake from a live Blender: `node hub/hub.mjs --bake`.
- `--test` adds `/api/test/freeze` (stops the heartbeat), used by witness 9a.
- **The live agent's key:** copy `config.local.example.json` to `config.local.json` (gitignored) and put the build.nvidia.com key in `nvidia_key`, or set `NVIDIA_API_KEY` before starting the hub. Without a key the agent runs **SCRIPTED**, and the header says so. The key stays in the hub process and is never sent to the page.
- **Tripwire hooks:** `git config core.hooksPath tools/hooks` (already set in this clone). Pre-commit and pre-push refuse any `nvapi-…` key-shaped string and the configured key itself.

## Pieces

| Path | What |
|---|---|
| `addon/blenderizer_link/` | In-Blender TCP server (JSON lines, polled by `bpy.app.timers`). Ops: `hello`, `build`, `params`, `graph`, `set`, `x3d`, `shot`, `ping` |
| `addon/blenderizer_link/scenes.py` | G1–G4 as real geometry-node trees (see M2 results) |
| `addon/blenderizer_link/x3dwrite.py` | Calls `bpy.ops.export_scene.x3d`, then puts the shared Viewpoint first. The drop and colour-override edits exist only for the failing controls |
| `hub/usd.mjs` | Normalise for x3d.nVidia, translate to USD, round trip through a fresh headless Blender (`addon/roundtrip.py`) |
| `hub/hub.mjs` | Serves the page and libraries. Holds the Blender link: a ping every 250 ms, and "down" after 1 s without a pong. Content-hash cache in `cache/`; baked fallback |
| `hub/agent.mjs` | The live agent: budget (hourly and daily caps, kept across restarts), the reply schema (witness 7), the build.nvidia.com call, the scripted fallback, the Cosmos Reason critique, `cache/agent-log.jsonl` |
| `tools/tripwire.sh`, `tools/hooks/`, `tools/tripwire-control.sh` | Witness 8: the key tripwire and its planted-key control (runs in a scratch repo under `cache/`) |
| `page/m4.mjs`, `page/x3dom.html` | Agent scheduler, ticker, witnesses 7 and 8, Cosmos frames; the x3dom ribbon and census in an isolated iframe |
| `page/` | The tiles, shared camera, four engines and referee. `m2.mjs` holds the document census, slope and behaviour checks |

## M4 results (2026-12-04): the live agent, Cosmos, the x3dom ribbon

| Witness | Result | Control (must fail) |
|---|---|---|
| 7 · Agent schema | **AGREE**: after each tick, Blender holds exactly the validated values (read back through `params`) | **caught**: prose, a string value, an unknown input, an extra `x3d_patch` key and an empty `set` are all refused (`agent-validate`), and nothing is applied |
| 8 · Key tripwire | **AGREE**: `git grep` finds no key-shaped string in tracked files, and the hooks are installed | **caught**: in a scratch repo with these hooks, a clean commit goes through and a commit with a fake `nvapi-TEST…` key is blocked. The pre-push hook was also checked by hand: it blocks a commit made with the hooks bypassed |

How a tick works:

1. The page schedules it: every 5–10 min (uniform jitter), paused while the tab is hidden, plus a **fire now** button allowed once a minute. The hub enforces the same 55 s gap.
2. The hub takes a snapshot: scene, input values and ranges, the last referee verdicts and the last 3 actions. In simulated mode it adds the baked presets, which are the only reachable states.
3. It asks `nvidia/nemotron-3.5-lightning-30b-a3b` for one JSON change. With no key it runs a scripted walk instead (±10 % of one input's range), labelled **SCRIPTED** in the header and the ticker.
4. It validates and clamps the reply, applies it, and the page re-exports, re-grades every engine and reports the verdicts back into `cache/agent-log.jsonl`.
5. Every 3rd tick, with a key, it sends 4 frames of a short orbit (x3d.wgpu, or X_ITE if those frames come back blank) to `nvidia/cosmos-reason2-8b`. The answer is shown verbatim as *the model's opinion, not a witness*. Without a key there is no critique, and none is simulated.

Departure from SPEC §9: the key is **not baked into a `dist-local/` page build**. It stays in the hub process, which must relay every call anyway (no CORS, M0). The page only ever sees `nvapi-••••` plus the last 4 characters. This is stricter than the spec, so there is no `dist-local/` folder.

What the agent found on its first scripted ticks:

1. **Witness 1 had a blind spot.** After the agent moved G1 to Angle 128.5 and Spread 0.24, the colour-swap control **MISSED**. The recoloured material covered only 3.5 % of the overlapping pixels, so p95 stayed at 1.0/255. Witness 1 now also grades the share of pixels off by more than 48/255: AGREE needs ≤ 0.5 %, NEAR ≤ 2 %. Measured on the default presets (baseline → control): G1 0 % → 3.5 %, G2 0.01 % → 21.8 %. At the agent's state the control now reads 4.18 % (**FAR**, caught) and the honest export 0.00 % (AGREE).
2. **Two refreshes could grade at once and duplicate rows.** Grading is now queued.

x3dom ribbon and census:

- **x3dom 1.8.3** comes from npm, not the hagopjay 1.8.4-dev fork, which is not published. It runs in an iframe and is fed the same document, rebuilt as DOM elements. Each thumbnail is paired with X_ITE's frame from the same moment and is shown, not graded.
- The census goes to `cache/x3dom-census.json` with a ranked patch list. The first finding, read from x3dom's own node: **x3dom's `PhysicalMaterial` declares `baseColorFactor`, `metallicFactor` and `roughnessFactor` (glTF names), not X3D 4.0's `baseColor`, `metallic` and `roughness`.** So every X3D 4.0 PBR material draws in x3dom's default colour; the ribbon shows grey florets beside X_ITE's gold. `DirectionalLight.shadows` is ignored too.

**Unattended hour (16:35–17:35):** no crash. The hub answered all 12 five-minute checks, and the scripted agent fired 7 times on its own 5–10 min schedule. All 7 replies were valid, and every tick was followed by witnesses 1, 2, 5, 6, 7 and 8 at AGREE. Two caveats:
- the user clicked in the page during the hour;
- the console logged unhandled "Replacing world aborted" rejections from X_ITE when a load overlapped a newer one. Harmless, but not handled yet.

### After M4: the exporter fix installed (x3d-blender-io 2.9.1 + `0aa07f0`), all scenes rebaked

The installed 2.7.4 was backed up to `work/ext-backup-x3d_blender_io-2.7.4`, and the old cache moved to `out/cache-pre-fix-2026-12-04/`.

| Scene | Before → after |
|---|---|
| G3 witness 1 | FAR → **AGREE** (p95 1.7/255, 0.00 % off by >48) |
| G4 witness 1 | FAR → **AGREE** (p95 1.0/255, 0.00 %) |
| G2 1b colour attributes | FAR → **AGREE** (ColorRGBA, 1040 colours) |
| G2 witness 1 | AGREE → FAR → **AGREE** (p95 1.0/255, 0.01 %), see below |

Final run: **G1 5/5 witnesses, 6/6 controls; G2 5/5, 5/5; G3 6/6, 7/7; G4 5/5, 6/6.**

What the fix exposed:

1. **G2 witness 1 had agreed for the wrong reason.** Blender's Workbench vertex-colour mode shows only the *active* colour attribute, and a geometry-node mesh has none, so Blender's own render showed the material's white. The export was white too, until the fix. The witness shot now renders a temporary copy of the evaluated mesh with its colour attribute made active (G2 only). The original is hidden for that one render, and everything is restored.
2. **Control 1c could not fire on G2** once colours were exported, because the Color node overrides the material. Where a document draws per-vertex colour, the control now rotates the Color node's channels: 21.79 % of pixels off, FAR.
3. **Control 7c's "unknown input" was `Gravity`, which is a real input on G4**, so the validator correctly accepted it and the control MISSED. It now uses a name checked to be absent.
4. **Witness 6 on G4** (see the M2 table correction): behaviour skips are reported, not failed.


Not done or not checked in M4:

- ~~No call to NVIDIA has been made.~~ **Update, M4.5 (2026-12-04):** the key is live.
  - The first real tick (G6) came back **empty**: `nemotron-3.5-lightning` spent all 300 completion tokens reasoning, and the schema refused it.
  - A `/no_think` prompt prefix did not help. `chat_template_kwargs: {enable_thinking: false}` did: reasoning tokens went 300 → 0 (NVIDIA API `usage`).
  - The agent now sends that switch (`think: true` in the config turns it back on). Cosmos Reason is left as it is.
  - After the fix, 3 live ticks were valid, each 0.7–0.9 s. The one fired from the page was graded on G6 at Count = 30: witnesses 1, 6, 7 and 8 AGREE, 12a AGREE 30/30, 12g AGREE, 12L logged.
  - Not run yet: the Cosmos critique (due every 3rd tick) and a 24 h live run.
- **Cosmos Transfer** is still not hosted (M0: 410 Gone). Not rechecked, because that needs the key.
- ~~`x3d_patch` not built.~~ It is built: whitelisted TimeSensor `cycleInterval`/`loop` and Interpolator `keyWarp`, applied by the hub to the exported document only. Control 7c refuses a patch outside the whitelist. No live model has sent one yet.
- The x3dom census has run on G1 only so far, and HAnim and Sound appear in no scene yet, so those priorities are still unexercised.
- Escalation to `nemotron-3-ultra` has a button now (`escalate`, enabled only with the key). It has not been pressed with the key.

## M3 results (2026-12-04): OpenUSD, proven by round trip

USD is produced by **x3d.nVidia** (`x3d2usdbehave`, branch `phase3/usd-classes-keyframes`, built on x3d.loom's USD lane). Tile F shows:

- the live `.usda`, with its prim tree;
- what the translator wrote: time-sampled attributes, instanceable prims, lights, materials and anything lost;
- exactly what the hub changed before translating;
- x3d.nVidia's own conformance receipt: **34/36 pass** (`usdconf-20261204-reference.json`, read and not rerun, because a run rewrites that repo's receipt).

**Witness 5 (USD round trip).** X3D → USD (x3d.nVidia) → Blender's own USD importer (a fresh headless Blender) → x3d-blender-io → compared with the original X3D in world space (triangle count, area, bounds, worst centroid-to-nearest-centroid distance, tolerance 0.1 mm).

| Scene | Witness 5 | Control: one USD point moved 0.25 m |
|---|---|---|
| G1 (600 instances) | AGREE: 12,062/12,062 triangles, area Δ 0, worst distance 0 m | caught (2.8 mm) |
| G2 | AGREE: 2,134/2,134, distance 0 m | caught (4.8 cm) |
| G3 | AGREE: 7,670/7,670, distance 0 m | caught (8.2 cm) |
| G4 (animated) | AGREE: 2,480/2,480, distance 6.1e-6 m at the first frame; Blender imports frames 0–96 | caught (8.3 cm) |

**Hash stability.** Two translations from scratch give byte-identical `.usda` (G1 `4d31b929…`, G4 `c78639ef…`). Tile H lists each endpoint's package (files, KiB, sha256, package hash). Nothing is sent anywhere.

What M3 found:

1. **A bug of mine, caught by the USD witness.** The link baked G4's animation keys in Blender's vertex order, while the exporter writes its points in another order, so X_ITE's drape scrambled after the first frame. Witness 4 had compared both sides in the same wrong order and passed. USD keeps the static `points` and the time samples apart, which exposed it (area 10.598 m² on a 10.24 m² grid). Fixed by matching first-frame positions. Witness 4 now also requires **key 0 = the static points, index by index**: the bug fails that check without any mapping.
2. **x3d.loom's USD lane takes `IndexedTriangleSet`/`Extrusion` only and refuses viewing nodes. x3d-blender-io writes `IndexedFaceSet`.** The hub converts faces to triangles (DEF/USE kept), strips Viewpoint, NavigationInfo and Background, and drops `TextureCoordinate`. Tile F lists every change. That is the seam between the two projects.
3. **G1's 600 florets become 600 mesh copies in USD (0 instanceable prims).** x3d.nVidia makes instanceable references for a USE of a Transform or Shape; the exporter reuses at the geometry level. The result is 967 KiB of USD against 194 KiB of X3D.
4. **Blender's USD import of an animated mesh starts at frame 1.** The round trip exports at the stage's first frame; the default `points` of a time-sampled prim are never read. The failing control therefore moves a point that is read.
5. **The re-export carries no `CoordinateInterpolator`.** USD → Blender → X3D loses G4's animation; it is reported and not graded.

## M2 results (2026-12-04, same machine; all four scenes, live Blender 5.3.0)

The scenes, each a real geometry-node tree in `addon/blenderizer_link/scenes.py`:

- **G1 · phyllotaxis bloom:** Points on the golden angle, Instance on Points.
- **G2 · spiral ribbon:** Curve Spiral → Resample → ripple (Set Position) → Store Named Attribute "Color" (HSV by spline parameter) → Curve to Mesh.
- **G3 · terrain + slope scatter:** Grid → noise heights → Distribute Points on Faces, selected by normal.z ≥ cos(Max Slope) → rocks instanced at random sizes.
- **G4 · drape:** a sheet dropped onto a ball inside a Simulation Zone (gravity, ball and ground contact), frames 1–97.

| Witness | Result | Its failing control |
|---|---|---|
| 1 · Blender honesty | G1 AGREE (p95 1.3/255), G2 AGREE (p95 14/255). **G3 FAR (p95 92), G4 FAR (p95 73): an exporter finding, see below** | Material recoloured after Blender rendered: FAR in all four (p95 66–124) |
| 1b · Colour attributes carried (G2) | **FAR: an exporter finding**. The node tree made "Color" (active: none) and the X3D has no Color node | — (the witness reads the evaluated mesh directly) |
| 2 · Instance count | G1 600/600 and G3 81/81 in all four engines | One instance dropped: all four report 599 or 80 |
| 3 · Field bake (G3) | **AGREE**: 81 rocks re-checked against the exported terrain (3,025 faces). Worst \|dz\| 9.7e-7; every rock's face meets the slope rule (Newell normal, margin ≥ 0.000) | Terrain heights +5% after placement: 46 of 81 rocks off the surface |
| 4 · Behaviour (G4) | **AGREE 2/4**: X_ITE and the three.js bridge match Blender's own frame 49 to max \|Δ\| 4.9e-6 over 784 points. Babylon: no animation reached it. x3d.wgpu: not graded (this build has no vertex readback) | CoordinateInterpolator keys shifted by one: X_ITE max \|Δ\| 0.44, FAR |
| 6 · Rust reader | **Counts agree in all four**: x3d.wgpu's loader (`x3d-view info`) and an independent DOM count agree on shapes, triangles, lights and viewpoints. *Corrected after M4:* on G4 the loader reports skipping the CoordinateInterpolator and its ROUTEs, and the page then graded the row as failed while printing AGREE. Behaviour skips are now reported and not failed; any other skip fails | First coordIndex made malformed: the loader reports a loss (G1 62 vs 12,062 triangles) |

Findings M2 surfaced (none is papered over in the link):

1. **x3d-blender-io loses materials set by geometry nodes on modified meshes.** G3's terrain, G4's cloth and G2's ribbon come out as an unnamed grey `PhysicalMaterial` (0.8). Instanced meshes (G1 florets, G3 rocks) and plain objects (G4's ball) keep theirs. The exporter reads the original object's material slots, not the evaluated mesh's materials.
2. **x3d-blender-io loses geometry-node colour attributes.** It reads only the *active* colour attribute, and an evaluated mesh leaves "Color" inactive even when the original mesh names it active. Blender's own Workbench "Attribute" view has the same blind spot, so witness 1 can't see this; witness 1b reads the evaluated mesh directly.
3. **x3d-blender-io has no geometry-node simulation sampling** (only shape-key morphs). For G4 the link samples the simulation itself into a `CoordinateInterpolator` (25 keys, every 4 frames), labelled `link-baked` in the document and the census.
4. **The bridge → glTF path carries no `CoordinateInterpolator`**, so Babylon shows G4 still. `behaviour-gltf.js` names this gap itself.
5. **x3d.wgpu's `x3d-view info` doesn't follow ROUTEs** (it draws a still). Witness 6 therefore compares geometry only and reports ROUTEs separately.
6. **The slope witness first failed 2 rocks.** Testing triangles of a triangulated export against a rule Blender applies to whole (non-planar) quads was my error. G3 is now exported as quads and tested with each face's Newell normal.

New in the page:

- a scene switcher;
- a node graph drawn by column (scrolls when wide);
- tile D **walk**: this scene's node types, what the bridge built, and the tracker status from x3d.loom main;
- tile E **capabilities**: PRs #1–#14 merged upstream, and S0–S8 on the fork only.

Not built in M2:

- the live mini-scene per x3d.wgpu stage;
- pixel grading of engines against each other;
- a behaviour readback for x3d.wgpu.

## M1 results (2026-12-04, MacBook M3, Chrome in the Claude app's browser pane)

| Witness | Result | Failing control |
|---|---|---|
| 1 · Blender honesty: Blender's Workbench render vs X_ITE drawing the exported X3D, flat colour, 256² | **AGREE**: mask IoU 1.000, p95 \|Δ\| 1.0–1.3/255, mean 0.5–0.6/255 (G1 at Count 600 and 300, Angle 137.3) | Floret colour changed in the export after Blender rendered → **FAR** (p95 123/255) |
| 2 · Instance count: what each engine holds vs what Blender evaluated | **AGREE**: 600/600 in all four (300/300 after a live `set`) | One instance dropped from the document → **caught**: all four report 599 |
| 9 · Fallback label within 2 s | **AGREE**. Heartbeat frozen with the socket open: 944, 1,246 and 1,268 ms. Process killed: 154 ms | The hang case is the one a socket-only check would miss |

Other measurements:

- **A live `set` round trip** (Blender re-evaluates, exports, all four engines reload, Blender renders, referee grades) took **2.1 s** with an empty cache.
- **Load times** on G1 (600 instances, 200 KB X3D):
  - X_ITE 0.9–1.2 s;
  - three.js bridge 0.12–0.3 s;
  - glTF made in 58–77 ms (1.65 MiB);
  - Babylon 0.1–0.27 s;
  - x3d.wgpu 5–17 ms.
- **Shared camera:** X_ITE, Babylon and three.js eye positions agree to 4 decimals after an orbit. x3d.wgpu's camera can't be read back, so it was checked by eye.

What M1 changed or found:

1. **The x3d-blender-io exporter handles geometry-node instances as reuse** (one `IndexedFaceSet` and `Appearance` DEF, 599 `USE`s each). My first assumption, that it would realize them into one mesh, was wrong, so the link uses the real exporter and not a private writer.
2. **Witness 1 first graded on the mean pixel difference.** Its own control showed this was too weak (a colour swap only reached NEAR, because the unchanged ground dilutes the mean). It now grades on the 95th-percentile pixel.
3. **x3d.wgpu `handle(def)` only knows ROUTE targets**, so its instance count is derived from `stats()` (draws + shared + culled − non-instance shapes) and is labelled so.
4. **x3d.wgpu's `set_camera` takes pitch positive-up.** Spatial Glass passed it negated for its own convention.
5. **Babylon needs a ResizeObserver.** Otherwise its render buffer keeps a stale size, and the X3D rule that the FOV spans the smaller side picks the wrong axis.
6. **The Blender link uses plain TCP, not WebSocket.** Blender's Python has no websockets module, so the hub relays. Port 8931 as specced. In Blender 5.3, modifier inputs live at `modifier.properties.inputs.<Socket_N>.value`.

Not done or not checked in M1:

- Engines are not yet graded against each other pixel by pixel. Babylon visibly lights the scene brighter (M2).
- The graph mirror is drawn but too small to read.
- Only G1 exists.
- USD, the agent, the endpoints and x3dom are M3–M5.
- Safari, Firefox and phones are untested.
- Frame rates were not measured.

### M4.5 findings from the live key (2026-12-04)

1. **Reasoning ate the reply.** See the update above.
2. **A restarted hub misnamed the scene.** It started as G1 while Blender held G6, so the model was told "G1 (bloom)" with G6's rockfall inputs. The hub now adopts the scene Blender reports in `hello`.
3. **A no-op passed as a change.** The model asked Count 30 → 30 (already at its maximum). The schema accepted it, nothing changed, and every witness read AGREE. The schema now refuses a reply in which every value already holds (also after clamping), and control 7c has a no-op case.
4. **Fire-now ignored ticks from elsewhere.** The page's button only knew its own last tick, so it could fire into the hub's 55 s rate limit. It now waits on the hub's clock too.
5. **Control 4c only tested X_ITE.** Witness 4 grades four engines, but the shifted-keys control reloaded only X_ITE, and one FAR engine counted as caught. So nothing showed that the Babylon grade (bridge → morph targets → GLB) or the x3d.wgpu grade could fail. 4c now sends the shifted document down every engine's own path, and is caught only if **each** graded engine is FAR. On G4: caught 4/4, every engine 0.44 m off Blender's frame 49 (page `maxAbs`). Witness 4 returns to AGREE 4/4 (4.9e-6 m) afterwards.

### The tour and the scoreboard (2026-12-04)

**run tour** (header) walks every scene in the connected Blender. Each scene is rebuilt in Blender's window, exported, loaded by the four engines, then put through every witness, every failing control and the x3dom census. The results fill a scene × witness matrix in a drawer (**scoreboard**). The hub saves each tour to `cache/tour-latest.json` and `cache/tours/`, so the last one can be shown without rerunning. The agent's timer is held while a tour runs.

First full tour, live Blender 5.3.0:
- **35/35** witness verdicts agree and **41/41** planted faults are caught, across G1–G6.
- 3 rows are shown but not counted: G5's witness 1 (Blender has no splat renderer) and 6c (no coordIndex in a splats-only document) are skipped, and G6's 12L is logged by design.
- It took 36 s, because the hub served exports and shots from its cache where the parameters, writer and camera matched an earlier run of the same Blender. A cold tour takes longer.

What the tour found on its first runs:
1. **G6 crashed the controls.** Control 4c (drape keys shifted) ran on any scene with a `behaviour` census, and G6's is rigid bodies with no CoordinateInterpolator. 4c now runs on drapes only. A scene that throws now becomes a red `0 · tour step` row and the tour carries on, instead of silently ending short.
2. **Controls run alongside witnesses were wiped.** `controls()` deleted every control row except 7c/8c, so 4gc, 12ac, 12gc and 15ac/bc/gc never reached a summary. They are kept now.
3. **6c counted as MISSED on G5.** There was nothing to corrupt. It now shows SKIP (not applicable), and skipped or logged rows are left out of every tally.
4. **Witness 1 read FAR on G4, and the exporter wasn't at fault.** Blender's timeline was playing, and the `shot` op rendered whatever frame playback had reached, while X_ITE showed the document's first frame (IoU 0.796, 33 % of pixels off). `shot` now pauses, renders `frame_start`, and resumes. Checked: 3/3 shots taken during playback hash identically to the stopped first frame. One shot right after the Blender restart still came back mid-drape; that hasn't reproduced since.
5. **The agent ticked during a tour.** Its timer switched parameters under the scene walk; the tour now holds it.

### The replay (2026-12-04)

A tour now also records each scene's exported X3D and Blender's own shot (`cache/replay/<stamp>/`). `node tools/build-replay.mjs` turns the latest recording into `dist-replay/`, a static folder that needs no Blender, no hub and no key (gitignored; publishing it is M9 and waits for a yes).

What a viewer gets:
- The recorded scoreboard, labelled as recorded.
- Blender's recorded render next to X_ITE drawing the same X3D **live in their own browser**.
- **Witness 1 and its control 1c, re-graded on their machine** with the live page's own code (`page/honesty.mjs`, now shared by both pages).

First build: 6 scenes, 1357 KiB. Re-graded in the in-app browser, every result matched the recording:
- witness 1 AGREE on G1–G4 and G6 (IoU 0.986–1.000, p95 1.0–1.7/255);
- 1c caught every time (p95 41.7–123.7/255);
- G5 skipped, as recorded.

Kept out of the replay:
- The SPZ captures: third-party files, licence not checked; their url is rewritten to `not-shipped.spz`.
- Witness 8's details: this machine's config file name and the masked key's tail. The verdicts stay.
- Local paths, made repo-relative.

The build's leak sweep refuses to write if a key, a masked key tail, a local path, an email, a local server address or the config file name remains. It caught the first two kinds on the first build.

Open for M9: SRI hashes on the CDN script tags (hashing needs a download, so it waits for a yes), and a cold, uncached tour recording.

**Published 2026-12-04** (M9, replay only, on the user's yes): https://github.com/hagsmac/x3d.blenderizer, Pages at https://hagsmac.github.io/x3d.blenderizer/.
- Committed as hagsmac (noreply), from the folder `work/x3d.blenderizer`.
- The leak sweep (text plus PNG metadata) was clean.
- The live page was checked after publishing: every scene re-grades as recorded.
- Still open, each waiting for a yes: SRI hashes (needs a download), and a code licence (none granted yet).

### Agent guardrails: variety is enforced (2026-12-05)

In the first live hour the model changed Count in 7 of its 9 valid ticks, and twice more asked for Count 30 when it was already at its maximum (refused as no-ops). The tick now carries three steers, computed by the hub from the logged history, which survives a hub restart:
- **Cooling down (enforced):** an input changed in either of the last two ticks on this scene can't be changed. A reply that does is refused by the schema and graded by witness 7, and control 7c has a case for it.
- **Suggested (prompted):** the input left alone longest.
- **Streak (prompted):** if the last three changes all went the same way, the prompt asks for the other direction or another input.

The system prompt also says decreases, mid-range values and seeds count, and asks the model to say in `why` what it expects the referee to see. The first tick under the new prompt took the suggestion: Slope 24 → 15, "slower, shorter tumbles". Referee: AGREE throughout.

### Babylon plays the rockfall; four angles; the look panels (2026-12-05)

**Babylon on G6 was frozen.** Babylon reads glTF, which the three.js bridge writes with GLTFExporter. The bridge carried only
the drape's morph clip, so G6's stones (PositionInterpolator/OrientationInterpolator ROUTEd into their Transforms, the
Bullet bake) arrived with no animation, posed at whatever frame three.js happened to be drawing. Now every interpolator
pair becomes a glTF translation/rotation channel on the node named after the Transform's DEF (`page/morph.mjs`,
`trsIn`/`trsClip`), held at fraction 0 for the export, and Babylon starts every animation group looped.
New witness **12b** reads Babylon's own animation system at fraction 0.5 against Blender's frame 49, with 12a's tolerance
(1e-4 m, 0.05°): AGREE 12/12 at 5.5e-6 m on the live run. Its control **12bc** sends the stone-swapped document down the
same path and is caught (5.047 m). Full tour after the change: 36/36 witnesses agree, 42/42 controls caught.

**Four angles.** Each engine tile looks from its own angle around the shared orbit: X_ITE keeps Blender's camera (the tile to
hold against Blender's render), Babylon is turned −90° about Y, three.js looks from above (−90° about X), x3d.wgpu sits low
on the far side. The header **angles** button locks all four back to Blender's camera. Witnesses never use these angles:
witness 1 grades an off-screen X_ITE at Blender's camera, and 4g/12g/12gc set tile E to Blender's camera for the frames they
count (`WGPU.gradeCam`).

**Look panels** (tile C and tile E headers, `page/look.mjs`), kept per viewer:
- Babylon: tone mapping (filmic ACES, Khronos PBR neutral, standard, off), exposure, contrast, bloom (weight, threshold),
  glow layer, PCF sun shadows from the exported DirectionalLight, SSAO2, FXAA, sharpen, vignette, film grain, chromatic
  aberration; 4x MSAA on the HDR pipeline.
- x3d.wgpu: tone map (ACES, AgX, off), exposure, bloom, cascaded sun shadows, headlight; the panel prints the adapter and
  the GPU budget's decisions (which can veto a setting).
- "as authored" turns a tile's whole look off. Looks change pixels, not what is graded: tile E's motion count on G6 read
  0.291% with the old fixed look and with the new one (0.217% with no look).

Known: witness 12g needs ≥ 0.3% of tile E's pixels to change; with Count 5 (five stones) at dolly 8.6 m it reads 0.29% and
is FAR, with 12 stones 1.0%. The threshold is unchanged (loosening it is the owner's call).

### The library (84 authored scenes) and G7–G9, the big node graphs (2026-12-05)

**Library.** The scene menu now holds 84 authored X3D scenes beside the Blender showcases: the Polys Director bridge suite
(55) and its Large scenes (29), see `library/README.md`. Picking one makes Blender import the file with x3d-blender-io and
export it again; the engines draw that re-export (or, by a switch on tile A, the authored file). Witnesses on library
scenes: 1 (Blender's render vs X_ITE), 6 (Rust reader), and **17 · Library round trip** (logged): both documents read
by x3d-view plus a tag census, listing what Blender kept and lost. The header **library** button sweeps all 84 into a
catalogue (one row per scene; `cache/library-latest.json`).
First example, Gear Cathedral: shapes 501→501, triangles 17,892→17,892, ROUTEs 66→66, all 23 OrientationInterpolators
and 10 PositionInterpolators kept, three TimeSensors merged into one.
Referee fixes found on the way, each measured:
- the honesty probe drew classic `Material` lit and in LINEAR colour space. It now draws it unlit, and the colour space
  follows the document (X_ITE's own rule: linear only with PhysicalMaterial). Measured on Gear Cathedral: Blender equals
  X_ITE with one sRGB transfer removed, to 2.0/255 mean over 1,106 pixels; after the fix p95 1.0/255, witness 1 AGREE;
- witness 6 no longer compares triangle totals when the document has primitives (Box, Cylinder…): each reader
  tessellates them its own way. Shapes, lights and viewpoints are still compared; the total is reported;
- control 1c recolours the most common classic-Material colour when there is no PhysicalMaterial (it changed nothing);
- Blender's shot cache is keyed on the scene builders too.

**G7–G9** are the wild graphs from the Blender tour (`work/blender-tour/wild.py`), ported as live showcases with their
time inputs turned into sliders (and agent inputs): **G7 Game of Life** on a 64×64 torus (Simulation Zone, Sample Index
over 8 wrapped neighbours, B3/S23; the X3D is the seeded starting board), **G8 Julia-set landscape** (Repeat Zone,
z ← z² + c up to 40 times on up to 90,000 vertices, escape count as height and vertex colour), **G9 procedural city**
(grid → lots → towers on a noise skyline). Live results: G7 5/5 (1,454 instances in all four engines), G8 5/5
(79,202/79,202 triangles), G9 4/4. `x3dwrite._sim_object` is now G4's alone (G7 also has a Simulation Zone). The shot's
vertex-colour scenes are listed in `scenes.VERTEX_COLOUR` (G2, G8), so a new one needs no Blender restart.
Not done: baked presets for G7–G9, so in simulated mode (Blender down) they can't be shown.

## Tile F as a USD stage, the physics bridge, and two outside bridges (2026-12-05)

- **Tile F** now shows the scene as a composed OpenUSD stage, read with pxr (`tools/usd_stage.py`). Three tabs: the
  layer stack with a prim tree and an inspector (applied schemas, which layers hold opinions, time samples per
  property); an X3D ⇄ USD concept map with this scene's counts on both sides; and the text of any layer. `expand`
  grows the tile over the page (Esc closes).
- **RigidBodyPhysics**: x3d.nVidia refused G6 outright ("node RigidBodyCollection not handled"). The hub now takes the
  collection out before translating and writes it back as UsdPhysics in its own layer: RigidBodyAPI and MassAPI on the
  prim each body's ROUTE moves, CollisionAPI on the meshes, and one physics Material. **Witness 18** reads it back
  against the X3D: G6 AGREE 14/14, 0 errors from OpenUSD 0.26.8's 28 validators on the composed stage. **Control
  18c** swaps two stones' masses and is caught (the validators still report 0 errors, which is why 18 exists).
- **Tile H's physics card** compares Blender (Bullet), X3D and UsdPhysics row by row. It also shows live energy,
  momentum and rest counts, measured from the baked keys as the replay plays. Findings: friction 0.55 and bounce 0.3
  per body arrive as 0.3025 and 0.09 per contact pair (Bullet multiplies the two bodies' values). Damping and solver
  iterations have no core UsdPhysics attribute. The G6 ramp's collider is exported with 0 triangles.
- **Library leak fixed**: the X3D importer keeps nodes Blender cannot build (ParticleSystem, Sound…) as `x3d_*` scene
  properties, and the exporter writes them back. Library imports left them on the scene, so later exports carried them
  (G6 came out with 4 ParticleSystems). `scenes.build()` now clears them, so sweeps before this fix overcount ROUTEs.
- **Bridges** (`bridges/`, prototypes, not run): Unreal (editor Python, a Remote Control pusher, and a C++ editor plugin)
  and X3D-Edit (Kotlin on X3DJSAIL). Both read `GET /api/bridge/manifest`.

## G10 Pantheon, the splat bridge into USD, and a clean library sweep (2026-12-05, evening)

- **G10, the Pantheon interior**: World Labs Marble's 500,000-splat SPZ export, not committed. The hub reads it from
  `~/Downloads/ancient-roman-pantheon-interior.spz` or `BLENDERIZER_PANTHEON`. It is SPZ version 3, which x3dnv.spz
  (v2 only) refuses, so the link adds `spzlite.py`, a v2/v3 reader that decodes v3's smallest-three rotations as
  x3d.wgpu's spz.rs does. SH degree is 0, and witness 15a now checks the degree Blender's decoder read from the file
  instead of assuming 3. G10 passes 15a, 15b and 15g, and its three controls are caught.
- **Witness 19, X3D GaussianSplats → OpenUSD.** OpenUSD 26.08 (bundled with Blender 5.3) ships
  `UsdVolParticleField3DGaussianSplat`. The hub strips GaussianSplats before x3d.nVidia, which refuses it, and writes
  the splats from the SPZ into a binary `.splats.usdc` layer. A fresh open of the composed stage reads them back.
  Pantheon: 500,000/500,000, positions exact, orientations to 3e-8, 0 validator errors, 25.5 MiB. The G5 lizard,
  786k splats at SH degree 3, takes 175 MB as float32. Control 19c moves every splat 0.5 and is caught.
- **Tile H** compares the Pantheon across every format on disk, by measured size: PLY 68 B/splat, .ksplat 44,
  .splat 32, SPZ 16.4, chunked PLY 16.3, SOG 11.9, the USD layer 53.4, inline X3D text 130.7.
- **Library sweep, after the leak fix:** witness 1 66/71, control 1c 67/72 (it was 60/79 with the leak), witness 6
  71/71. 12 Large scenes errored: 6 Blender timeouts on heavy imports, then 6 "image could not be decoded" while
  Blender was still busy with them. That makes 12 failures but one cause; the Large set needs a longer build timeout
  or a pause after a timeout. ROUTEs still grow in 7 scenes (6,533 authored → 7,188 after the round trip). That is
  the exporter, not the leak. Not investigated.

## Splats in three engines, the far plane, and a finalization pass (2026-12-05, night)

- **The Pantheon only showed its floor in x3d.wgpu.** The orbit camera's far plane is `distance + 4 × scene radius`,
  and the radius came from mesh draws only. A splats-only scene had an empty box, so the world was cut a few metres
  from the camera. Fixed in x3d.wgpu (`camera_for` now unions `Scene::splat_bounds()`, the splat centres through each
  cloud's Transform), commit `e0c0abc` on the local `coord-interp` branch of `work/wgpu-coordinterp`, not pushed.
  `vendor/x3d-web` is rebuilt from it (gitignored; the previous build is kept in `out/x3d-web-pre-splatbounds`).
- **X_ITE and Babylon draw the splats now, not only x3d.wgpu.** X_ITE 16.9's `GaussianSplats` has no `url` field (its
  fields are the arrays), so `page/spz.mjs`, a JS port of `spzlite.py`, decodes the SPZ and fills them, using X_ITE's
  own conventions from its PLY reader (linear scales, opacity 0–1, raw SH DC, quaternions x y z w). Babylon 9.32 reads
  the `.spz` with its own loader beside the glTF bridge. That loader flips y for display, so the page undoes it and
  hangs the cloud on the empty `GS_*` node the bridge carried, where the X3D's Transforms place it. Babylon's
  mesh look (exposure 2, bloom, contrast 1.45) blew the splats out, so a scene with splats draws at exposure 1,
  contrast 1, no bloom. Both are **drawn, not graded**. Babylon reports 786,240 for the lizard's 786,233, a multiple of 16
  and likely padding; the footer shows both numbers. three.js still draws no splats.
- **G10 camera** stands inside the rotunda: a circle fitted to the wall band of the splats gives centre (−2.1, −2.8),
  radius 11, floor at y −1. A drag may now tilt to −1.2 rad, so the dome and oculus can be seen.
- **Witness 5 and control 5c** are SKIP, not counted, when neither side has a triangle (G5, G10). Before, two empty
  boxes gave a NaN bounds error that read as FAR, and 5c's "caught" was the same NaN, not a catch. A scene where only
  one side has triangles is still FAR.
- **Agent budget:** 300 calls per rolling 24 h (was 120); 20 per hour unchanged.
- **Re-checked after the change:** G10 6/6 witnesses, 5/5 controls; G5 6/6, 5/5; G1 6/6, 7/7. The library sweep was
  not rerun.

## Four engines draw splats, an x3d.wgpu HUD, X_ITE at full quality, and G11 (2026-12-05, late)

- **three.js draws splats now** (`page/splats3.mjs`). The bridge has no GaussianSplats, so the page draws the capture
  itself: one instanced quad per splat, 3D covariance from scale and rotation projected to a 2D ellipse (EWA), splat
  data in float textures, a 16-bit counting sort back to front only when the camera moves. It hangs on the capture's
  own Transform in the bridge's scene graph, and is lifted out while the tile writes Babylon's glTF. SH degree 0 only.
  With this, X_ITE, Babylon, three.js and x3d.wgpu all draw G5, G10 and G11. All four are drawn, not graded; x3d.wgpu is
  still the graded splat engine.
- **x3d.wgpu info layer** (`hud` on tile E, `page/hud.mjs`): fps and frame time from the page clock; CPU and GPU ms,
  draw calls / shared / culled, lights, particles, splats per pixel, SH bands, MSAA, adapter, GPU budget and what the
  engine says it could not draw, all from x3d-web's own API; the orbit seen from above. Compact on the small tile, full
  when the tile is expanded. Every engine tile now has **expand** (Esc closes).
- **X_ITE at its best.** Its defaults are for phones: `ContentScale` 1 drew at CSS pixels, half resolution on a Retina
  screen, and spheres and textures at MEDIUM. Tile B now draws at the screen's density, HIGH quality, 8× MSAA, with
  order-independent transparency. Tone mapping stays NONE: B is the colour reference. G1 after the change: witness 1
  IoU 1.000, p95 1.3/255.
- **G11 · captured + procedural.** G10's Pantheon splats with G1's geometry-node bloom (600 instanced florets) standing
  under the oculus, in one X3D. The referee grades both halves: 15a/15b/15g and 19 for the capture, witness 2 for the
  florets. 8/8 witnesses, 11/11 controls. The florets glow (Blender emission → X3D `emissiveColor`): lit only by one sun
  at X3D intensity 1, a physically lit engine (X_ITE) drew them near black inside the dim rotunda. The sun shines
  straight down in G11; every other scene still gets the 50° sun (`ensure_stage` resets it on each build).
- **Instrument fix:** x3d.wgpu's instance count is derived from draw stats, and a splat cloud is one more draw, so a mixed
  scene read 601 for 600. The derivation now subtracts the clouds drawn; control 2c (one instance dropped) is still caught.
- **Control 5c** no longer ends a controls run on a splat-only scene ("no static points in this stage" is now a SKIP).
- **G5** keeps the lizard as its opening view. Each Niantic capture is a whole environment, so side by side they
  overlap and no camera frames both well; the tour now visits G5 twice, the horned lizard and then the raccoon family.
- **Known margins:** control 15gc on G11 passes at 14.3% lit against a 15% ceiling, because the glowing florets light
  pixels too. It needs a florets-only baseline for mixed scenes. The exporter writes Blender's sun (strength 3) as X3D
  intensity 1; X3D 4.0 allows more, which would let a physically lit engine match Blender's brightness.

## Tiles F, H and J: the stage you can take apart, packages that open alone, and a muse (2026-12-05, after midnight UTC)

- **Witness 20, tile H.** Each endpoint package is hard-linked into a folder of its own and opened by pxr from there
  alone. It must compose the hub's stage: every layer inside the folder, no sublayer missing, the same prim types,
  schemas and animated attributes. Control 20c drops x3d.nVidia's base layer and is caught (G11: 1,206 Xforms → 0).
  Finding it fixed: the Omniverse and Isaac packages used to ship only `scene.usda` (x3d.nVidia's layer), without the
  stage root, the UsdPhysics layer or the splat layer. They now carry the whole stack under the names its sublayer paths use.
- **Tile H pipeline.** Blender → X3D → x3d.nVidia → composed stage → each endpoint, as one measured picture, plus a
  **preflight** board of local probes (UE 5.6 installed; Remote Control port 30010 closed; no X3DJSAIL jar or JDK;
  Unity installed; NVIDIA key configured). Probes only read this Mac; nothing is sent.
- **Tile F.** A new **opinions** tab draws every prim against every layer (which layers hold a spec, which one wins).
  The layer stack now says what muting each layer takes away, measured by pxr (`UsdStage.MuteLayer`). Muting the
  base layer leaves 0 prims: the splat layer holds only `over`s and cannot stand alone.
- **15g / 15gc in mixed scenes.** The splats are graded on what they add over a meshes-only baseline of the same view
  (G11: 93.1% lit, baseline 40.2%, the splats add 52.9 points). The control shrinks the capture to 1% and is caught (0.0 points).
- **The muse (tile J) and x3d.accret.** A second agent (Nemotron 3 Ultra) proposes one idea, or fuses two, every
  20–30 minutes while the page is open, from the SPEC, the ROADMAP launch points, the Loom's laws and loop, and the live
  verdicts. Each idea must name a witness and a failing control; repeats are refused. `accret/ideas.jsonl` is
  append-only; keep / built / drop are appended reactions that steer the next turn. Model output: proposals, not facts.
- **The HUD toggle** now hides the overlay (`.eng canvas { display: block }` was outranking `[hidden]`).

G11 after this round: 9/9 witnesses, 12/12 controls caught (the referee's own tally). Not rerun this round: the
other scenes and the library sweep.

## Physics graded by law, physics you can play, and the muse's first idea built (2026-12-06)

- **Witness 21, physics laws in the exported keys (G6).** A least-squares fit of ÿ = g − c·ẏ over 137 free-flight
  samples recovers g = 9.8061 m/s² (document 9.81, 0.04%) and drag c = 0.1277/s, against −ln(1 − 0.12) = 0.1278/s:
  Bullet damps per second, and the exported `linearDampingFactor` means exactly that. System energy Σm(½v² + gh) never
  rises above release; 0.01% is still kinetic at 4 s; orientation keys turn at most 69.2° apart.
- **What it found, and what was fixed.** (1) Six of twelve G6 stones were spawned inside each other; Bullet's penetration
  recovery kicked them apart at the first step (about 248 J from nowhere, one stone leaving upward at 1.4 m/s). The
  stones are now rejection-sampled (bounding spheres clear by 2 cm). (2) The every-2nd-frame bake let a 7.5 kg stone turn
  118–130° between keys, within 50° of slerp's wagon-wheel limit; the bake is now every frame (97 keys).
  The bake's own comment had claimed "far below 180 degrees"; nobody had measured it.
- **Witness 22 and the play button (tile B, G6).** Physics, keyframed animation and the mouse in one X3D event graph:
  a TimeSensor-driven sweep plus a PlaneSensor drag feed a Script PD controller (2 Hz, ζ = 1, velocity fed forward) that
  moves a dynamic RigidBody paddle only through `forces` and `torques`; a wireframe ghost shows its target. Drag the
  paddle; Shift-drag orbits. Tracking: 4.2 cm RMS (stones hitting it included); a 0.6 m mouse offset moves it 0.60 m.
  Along the way, measured: without feedforward the paddle lagged 0.275 m, the textbook PD ramp error 2ζv/ω; with one
  inertia for all axes the upright torque gave ω·Δt ≈ 1.2 about the long axis and the explicit step diverged (62 km).
  X_ITE hands a Script the same SFVec3f object every event: store a copy.
- **15x (x3d.accret AC-0001, kept, now built).** X_ITE and x3d.wgpu from one camera, compared by structure: G11
  correlation 0.84 and 62/256 hash bits apart; a Box in place of the splats gives −0.10 and 137 bits (caught). Built as a
  cross-engine check instead of the muse's checked-in reference hash, which would break on camera, DPR or version.

G6: 12/12 witnesses, 15/15 controls caught. G11: 9/9 witnesses (controls run before this round's changes to G11's
splat rows: 15xc caught). Not rerun: the other scenes and the library sweep.

## The vortex: a compute shader graded by Stokes, Kelvin and Liouville (2026-12-06)

Tile E's **vortex** button opens a WebGPU compute-shader twister (`page/vortex.mjs`) and grades it (witness 23).
The flow is a Lamb–Oseen swirl with an axial updraft, u_θ = Γ/(2πr)(1 − e^(−r²/r_c²)), w = W e^(−r²/r_c²): any steady
axisymmetric field of r alone is an exact steady Euler solution (pressure balances the centripetal term; Du/Dt is a
gradient), so Kelvin's circulation theorem and Liouville's theorem hold exactly. The shader integrates (RK4, f32):

- an 8,192-point **material loop**, the white curve, which the swirl and updraft wind into a helix (stretched 4.5× in 3 s);
- 1,024 **probes**, each carrying its flow-map Jacobian J through the variational equation dJ/dt = (∇u)J with ∇u written
  out analytically, so det J is measured, not finite-differenced;
- 131,072 tracers for the eye (not graded), sepia at the floor and full colour up the funnel.

On Apple Metal-3: **Stokes** ∮u·dl = 1.234793 against ∬ω dA = 1.234793 (1.4e-7; an independent check of the
circulation instrument); **Kelvin** |ΔΓ/Γ| = 1.2e-8; **Liouville** max |det J − 1| = 8.5e-6. Controls: **forward Euler**
breaks them (2.4e-3, 0.43); a **compressible** radial inflow breaks Liouville whatever the integrator (0.59).
Along the way: WGSL has no comma-separated `let`, `loop` is a keyword, and a vertex stage cannot read `read_write`
storage (the render pass gets its own read-only binding).
