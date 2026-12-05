"""USD -> Blender -> X3D, for the round-trip witness. Run headless:
    Blender -b --python addon/roundtrip.py -- IN.usda OUT.x3d
Starts from an empty scene, imports with Blender's own USD importer, exports with the user's x3d-blender-io (X3D 4.0).
Prints one line "RT {json}" with what was imported."""
import json
import sys

import bpy

usda, out = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
# factory settings disable user extensions: turn the exporter back on
import addon_utils  # noqa: E402

mod = next((m.__name__ for m in addon_utils.modules() if m.__name__.endswith("x3d_blender_io")), None)
if mod:
    addon_utils.enable(mod, default_set=False)
bpy.ops.wm.usd_import(filepath=usda)
obs = list(bpy.context.scene.objects)
stats = {"objects": len(obs), "meshes": sum(o.type == "MESH" for o in obs), "lights": sum(o.type == "LIGHT" for o in obs),
         "empties": sum(o.type == "EMPTY" for o in obs), "exporter": mod,
         "frame_range": [bpy.context.scene.frame_start, bpy.context.scene.frame_end]}
# an animated stage imports with its time samples; the X3D's static geometry is its first sample, so export there
bpy.context.scene.frame_set(bpy.context.scene.frame_start)
stats["exported_at_frame"] = bpy.context.scene.frame_current
bpy.ops.export_scene.x3d(filepath=out, x3d_version="X3D40")
print("RT " + json.dumps(stats))
