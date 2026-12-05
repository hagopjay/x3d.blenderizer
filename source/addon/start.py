"""Start Blender with the link running and G1 built:
    /Applications/Blender.app/Contents/MacOS/Blender --python addon/start.py
Not --factory-startup: the x3d-blender-io exporter is a user extension and must be enabled.
Headless (no window, for tests): add -b and set BLENDERIZER_HEADLESS=1; background Blender has no event loop for
timers, so the script then polls the link itself until the process is stopped."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import blenderizer_link as bl  # noqa: E402

for o in list(bpy.data.objects):  # start from an empty stage (drops the default cube, camera and light)
    bpy.data.objects.remove(o, do_unlink=True)
# no splash in the driven window: the preference is turned off in memory only and put back after a few seconds,
# so the user's saved preferences (auto-saved on quit) are never changed by this script
_prefs = bpy.context.preferences.view
_had_splash = _prefs.show_splash
_prefs.show_splash = False
if not bpy.app.background:
    bpy.app.timers.register(lambda: setattr(_prefs, "show_splash", _had_splash), first_interval=5.0)
bl.start()
bl.handle({"op": "build", "scene": os.environ.get("BLENDERIZER_SCENE", "G1")})
print("Blenderizer: G1 built, link up")

if bpy.app.background and os.environ.get("BLENDERIZER_HEADLESS"):
    import time
    print("Blenderizer: headless loop", flush=True)
    while True:
        bl._tick()
        time.sleep(0.03)
