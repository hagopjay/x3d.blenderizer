"""Blenderizer -> Unreal Engine 5, inside the editor (prototype; written, not yet run in Unreal).

Run it in the Unreal Editor's Python (Python Editor Script Plugin + USD Importer plugin enabled):
    import blenderizer_unreal as bz; bz.load()          # Output Log, Python mode
or from outside the editor with remote_push.py (Remote Control API).

What it does:
  1. reads the hub's manifest (http://127.0.0.1:8930/api/bridge/manifest): the scene's X3D and its USD layers
  2. downloads the layers side by side into <Project>/Saved/Blenderizer/<scene>/ under their own names
     (the stage layer names its sublayers by relative path, so the names must be kept)
  3. spawns (or reuses) one UsdStageActor and points its root layer at the composed stage:
     x3d.nVidia's translation, plus the UsdPhysics layer the hub wrote when the X3D had RigidBodyPhysics
  4. physics: for each body in the manifest, finds the component the stage actor generated for its prim and turns
     Chaos simulation on with the X3D mass. It does not rely on the USD importer reading UsdPhysics itself.
  5. time: the X3D keyframes arrive as USD time samples; scrub() moves the stage actor's time

Unverified against a running Unreal (no UE on this machine): the UsdStageActor property and function names below are the
ones UE 5.x exposes to Python as far as known; each call is wrapped so a name that differs reports instead of crashing.
"""
import json
import os
import urllib.request

import unreal

HUB = os.environ.get("BLENDERIZER_HUB", "http://127.0.0.1:8930")
ACTOR_LABEL = "Blenderizer_Stage"


def _get(path):
    with urllib.request.urlopen(HUB + path, timeout=30) as r:   # local hub only; it refuses other hosts and origins
        return r.read()


def manifest():
    m = json.loads(_get("/api/bridge/manifest"))
    if not m.get("ok"):
        raise RuntimeError("hub: " + m.get("error", "no manifest"))
    return m


def fetch(m):
    """Download every file of the manifest into Saved/Blenderizer/<scene>/; returns {role: local path}."""
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in m["scene"])
    out = os.path.join(unreal.Paths.project_saved_dir(), "Blenderizer", safe)
    os.makedirs(out, exist_ok=True)
    paths = {}
    for f in m["files"]:
        name = os.path.basename(f["name"])            # never a path from the manifest, only a file name
        dst = os.path.join(out, name)
        with open(dst, "wb") as fh:
            fh.write(_get(f["url"]))
        paths[f["role"]] = dst
    unreal.log("Blenderizer: %d files for %s in %s" % (len(paths), m["scene"], out))
    return paths


def stage_actor():
    """The one Blenderizer stage actor in the level, spawned on first use."""
    subsystem = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in subsystem.get_all_level_actors():
        if a.get_actor_label() == ACTOR_LABEL:
            return a
    a = subsystem.spawn_actor_from_class(unreal.UsdStageActor, unreal.Vector(0, 0, 0))
    a.set_actor_label(ACTOR_LABEL)
    return a


def _component_for(actor, prim_path):
    for name in ("get_generated_component", "get_generated_components"):   # UE versions differ
        fn = getattr(actor, name, None)
        if fn:
            c = fn(prim_path)
            return c[0] if isinstance(c, (list, tuple)) and c else c
    return None


def apply_physics(actor, m):
    """UsdPhysics -> Chaos, from the manifest (X3D values): moving bodies simulate with their mass, fixed ones collide."""
    if not m.get("physics"):
        return []
    report = []
    for b in m["physics"]["bodies"]:
        c = _component_for(actor, b["prim"]) if b.get("prim") else None
        if not c:
            report.append((b["name"], "no component for " + str(b.get("prim"))))
            continue
        try:
            c.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
            if not b["fixed"]:
                c.set_mass_override_in_kg(unreal.Name(""), b["mass"], True)
                c.set_simulate_physics(True)
            report.append((b["name"], "simulating, %.3f kg" % b["mass"] if not b["fixed"] else "static collider"))
        except Exception as e:   # a different UE API: say so, keep going
            report.append((b["name"], "physics call failed: %s" % e))
    # gravity: X3D (and the stage) are Y-up metres; Unreal is Z-up centimetres. The USD importer converts transforms;
    # world gravity stays Unreal's own (-980 cm/s^2 Z), the same 9.81 m/s^2 the X3D says for G6
    return report


def load():
    m = manifest()
    paths = fetch(m)
    root = paths.get("usd-stage") or paths.get("usd-base")
    if not root:
        raise RuntimeError("the hub has no USD for %s (x3d.nVidia may have refused it)" % m["scene"])
    a = stage_actor()
    try:
        a.set_editor_property("root_layer", unreal.FilePath(root))
    except Exception:
        a.set_root_layer(root)   # the function form, if the property is not writable from Python
    phys = apply_physics(a, m)
    unreal.log("Blenderizer: %s loaded from %s; physics: %s" % (m["scene"], os.path.basename(root), phys or "none"))
    return {"scene": m["scene"], "root": root, "physics": phys}


def scrub(time_code):
    """Move the stage to a time code (the X3D keyframes are USD time samples: 24 per second for the G scenes)."""
    a = stage_actor()
    try:
        a.set_editor_property("time", float(time_code))
    except Exception:
        a.set_time(float(time_code))
