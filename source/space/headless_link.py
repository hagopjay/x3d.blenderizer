"""Run the Blenderizer link in a Blender with no window (blender -b): the Space's Blender.

In background mode Blender has no event loop, so bpy.app.timers never fire and the link's _tick would never run.
This script starts the link's TCP server and then pumps _tick itself, on Blender's main thread, forever; every
request is still handled exactly as in the windowed Blender. Usage:
    blender -b --python space/headless_link.py      (BLENDERIZER_PORT picks the port, default 8931)
"""
import os
import sys
import time

import bpy

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(here), "addon"))
import blenderizer_link as L  # noqa: E402

for mod in ("bl_ext.user_default.x3d_blender_io",):   # the exporter/importer the link drives
    try:
        bpy.ops.preferences.addon_enable(module=mod)
    except Exception as e:  # report, keep going: the hub shows the failure on the first export
        print("could not enable %s: %s" % (mod, e))
print("x3d export op:", hasattr(bpy.ops.export_scene, "x3d"), " import op:", hasattr(bpy.ops.import_scene, "x3d"))
# a fresh Blender opens its startup scene (the default cube, camera and light); the scene builders only clear their own
# objects, so the cube would sit in the middle of every shot
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
L.start()
if bpy.app.timers.is_registered(L._tick):
    bpy.app.timers.unregister(L._tick)
print("headless link pumping on 127.0.0.1:%d" % L.PORT, flush=True)
while True:
    d = L._tick()
    time.sleep(d if d else 0.03)
