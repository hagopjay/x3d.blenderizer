# Bridges: Blenderizer to Unreal and X3D-Edit (prototypes)

Both bridges read the hub's manifest, never the page: `GET http://127.0.0.1:8930/api/bridge/manifest`
(`blenderizer.bridge-manifest/1`). It lists the current scene's files: the X3D, x3d.nVidia's USD layer, the UsdPhysics
layer the hub writes when the X3D has RigidBodyPhysics, and the stage file that composes them. Keep the files side by
side under their own names: the stage layer finds its sublayers by relative path. The hub only answers 127.0.0.1.

Status: written, not yet run. No Unreal, Kotlin or Gradle on the machine they were written on. The manifest and the
Python pusher's `--dry-run` were tested against the hub, and a folder pulled the way the bridges pull it opens in pxr as a
three-layer stage with 12 rigid bodies (G6).

| bridge | files | does |
|---|---|---|
| Unreal, editor Python | `unreal/python/blenderizer_unreal.py` | `bz.load()`: fetch, one UsdStageActor on the composed stage, Chaos physics per X3D body; `bz.scrub(t)` |
| Unreal, outside the editor | `unreal/python/remote_push.py` | watches the manifest; on change asks the editor to run `bz.load()` via Remote Control (PUT :30010). `--dry-run` sends nothing |
| Unreal, C++ | `unreal/cpp/BlenderizerBridge/` | editor plugin: `UBlenderizerBridgeSubsystem::LoadFromHub()`, same steps natively (HTTP, Json, USDStage) |
| X3D-Edit, Kotlin | `x3d-edit/` | `pull` into an X3D-Edit workspace, `check` with X3DJSAIL (validate, RigidBodyPhysics, Java source), `watch` saves and diff DEF fields |

Not done: friction and restitution onto a `UPhysicalMaterial`; a Sequencer track for stage time; returning X3D-Edit's
edits to the hub (op `x3d-edit-return`); Schematron. X3DJSAIL is not on Maven Central: its jar goes in `x3d-edit/libs/`.
