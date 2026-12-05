"""Blenderizer link: a localhost TCP server inside Blender (JSON, one object per line), polled from bpy.app.timers.

Blender's Python has no websockets module, so the page never talks to Blender directly: the hub (Node) holds one TCP
connection to this server and relays. Nothing here blocks the UI thread except a requested render.
"""
bl_info = {"name": "Blenderizer link", "blender": (5, 0, 0), "category": "Import-Export", "version": (0, 2, 0)}

import base64
import json
import math
import os
import socket
import tempfile

import bpy
from mathutils import Vector

from . import scenes, x3dwrite

PORT = int(os.environ.get("BLENDERIZER_PORT", "8931"))
_state = {"srv": None, "clients": [], "scene": None}


def _modifier():
    sid = _state["scene"]
    if not sid:
        return None, None
    ob = next((o for o in bpy.data.objects if o.name.startswith(sid + "_") and any(m.type == "NODES" for m in o.modifiers)), None)
    mod = next((m for m in ob.modifiers if m.type == "NODES"), None) if ob else None
    return ob, mod


def params():
    ob, mod = _modifier()
    if not mod:
        return []
    out = []
    for it in mod.node_group.interface.items_tree:
        if getattr(it, "in_out", None) == "INPUT" and it.socket_type != "NodeSocketGeometry":
            v = getattr(mod.properties.inputs, it.identifier).value
            out.append({"name": it.name, "id": it.identifier, "type": it.socket_type, "value": v,
                        "min": getattr(it, "min_value", None), "max": getattr(it, "max_value", None)})
    return out


def graph():
    ob, mod = _modifier()
    if not mod:
        return {"nodes": [], "links": []}
    nt = mod.node_group
    nodes = [{"name": n.name, "type": n.bl_idname, "label": n.label or n.bl_label, "x": n.location.x, "y": n.location.y,
              "op": getattr(n, "operation", None)} for n in nt.nodes]
    links = [{"from": l.from_node.name, "out": l.from_socket.name, "to": l.to_node.name, "in": l.to_socket.name} for l in nt.links]
    return {"group": nt.name, "object": ob.name, "nodes": nodes, "links": links}


def set_param(name, value):
    ob, mod = _modifier()
    for p in params():
        if p["name"] == name:
            lo, hi = p["min"], p["max"]
            v = int(round(value)) if p["type"] == "NodeSocketInt" else float(value)
            clamped = min(max(v, lo), hi) if lo is not None and hi is not None else v
            getattr(mod.properties.inputs, p["id"]).value = clamped
            ob.update_tag()
            bpy.context.view_layer.update()
            hook = scenes.AFTER_SET.get(_state["scene"]) if hasattr(scenes, "AFTER_SET") else None
            if hook:   # G6: the stones and the bodies' Bounce/Friction live outside the node tree
                hook()
            return {"name": name, "value": clamped, "clamped": clamped != v}
    raise KeyError("no input named %r" % name)


def shot(cam, w=256, h=256):
    """Render the scene from the shared camera, Workbench flat colour on a transparent film: the exporter-honesty view."""
    sc = bpy.context.scene
    eye, t = x3dwrite.eye_target(cam)
    zup = lambda p: Vector((p[0], -p[2], p[1]))  # noqa: E731  X3D (Y-up) -> Blender (Z-up)
    cd = bpy.data.cameras.get("BZ_Cam") or bpy.data.cameras.new("BZ_Cam")
    co = bpy.data.objects.get("BZ_Cam") or bpy.data.objects.new("BZ_Cam", cd)
    if co.name not in sc.collection.objects:
        sc.collection.objects.link(co)
    co.location = zup(eye)
    co.rotation_euler = (zup(t) - zup(eye)).to_track_quat("-Z", "Y").to_euler()
    cd.sensor_fit = "AUTO"
    cd.angle = cam.get("fov", 0.7854)
    cd.clip_start, cd.clip_end = 0.05, 200
    sc.camera = co
    r = sc.render
    engine_was = r.engine   # G5 shows itself in EEVEE in the window: put the viewport's engine back after the shot
    try:
        r.engine = "BLENDER_WORKBENCH"
    except TypeError as e:
        raise RuntimeError("workbench engine unavailable: %s" % e)
    sh = sc.display.shading
    sh.light = "FLAT"
    # scenes whose colour lives in a "Color" attribute (G2, G8): the list is in scenes.py, which reloads without a restart
    sh.color_type = "VERTEX" if _state["scene"] in getattr(scenes, "VERTEX_COLOUR", ("G2",)) else "MATERIAL"
    sc.display.render_aa = "OFF"
    r.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    path = os.path.join(tempfile.gettempdir(), "blenderizer_shot.png")
    r.filepath = path
    stand_ins = _colour_stand_ins() if sh.color_type == "VERTEX" else []
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        for ob, tmp, me in stand_ins:
            ob.hide_render = False
            bpy.data.objects.remove(tmp)
            bpy.data.meshes.remove(me)
        r.engine = engine_was
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode()


def _colour_stand_ins():
    """Workbench's vertex-colour mode shows only the ACTIVE colour attribute, and a geometry-node mesh has none, so the
    render showed the material colour instead of the colours the tree made. For each such object, render a temporary copy
    of its evaluated mesh with the colour attribute made active; the original is hidden for this render only."""
    dg = bpy.context.evaluated_depsgraph_get()
    out = []
    for ob in list(bpy.context.scene.objects):
        if ob.type != "MESH" or ob.hide_render or not any(m.type == "NODES" for m in ob.modifiers):
            continue
        ev = ob.evaluated_get(dg)
        cols = ev.data.color_attributes
        if not len(cols) or cols.active_color is not None:
            continue
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        me.color_attributes.active_color_name = cols[0].name
        tmp = bpy.data.objects.new("BZ_ColourStandIn", me)
        tmp.matrix_world = ob.matrix_world.copy()
        bpy.context.scene.collection.objects.link(tmp)
        ob.hide_render = True
        out.append((ob, tmp, me))
    return out


def _play(on):
    """Start or stop timeline playback in the first 3D view; returns whether it was playing before."""
    playing = bool(bpy.context.screen and bpy.context.screen.is_animation_playing)
    if bpy.app.background or playing == on:
        return playing
    for win in bpy.context.window_manager.windows:
        area = next((a for a in win.screen.areas if a.type == "VIEW_3D"), None)
        if area:
            with bpy.context.temp_override(window=win, area=area, screen=win.screen):
                if on:
                    bpy.context.scene.frame_set(bpy.context.scene.frame_start)
                    bpy.ops.screen.animation_play()
                else:
                    bpy.ops.screen.animation_cancel(restore_frame=True)
            break
    return playing


def handle(req):
    op = req.get("op")
    if op == "ping":
        return {"pong": True}
    if op == "hello":
        return {"blender": bpy.app.version_string, "scene": _state["scene"], "params": params()}
    if op == "play":   # run the timeline in the window (G4's drape, G6's rockfall) for the user to watch; looping
        return {"playing": _play(bool(req.get("on", True)))}
    if op == "reload":   # pick up edited scene builders and the writer without restarting Blender
        import importlib
        importlib.reload(scenes)
        importlib.reload(x3dwrite)
        return {"reloaded": ["scenes", "x3dwrite"]}
    if op == "build":
        scenes.build(req["scene"])
        _state["scene"] = req["scene"]
        return {"scene": _state["scene"], "params": params()}
    if op == "graph":
        return graph()
    if op == "params":
        return {"params": params()}
    if op == "set":
        return set_param(req["name"], req["value"])
    if op == "x3d":
        was = _play(False)   # the bake steps frames itself; a running timeline would fight it
        try:
            doc, census = x3dwrite.export(req["cam"], req.get("drop", 0), req.get("override"),
                                          triangulate=False, scale_heights=req.get("scale_heights"))
        finally:
            if was:
                _play(True)
        return {"x3d": doc, "census": census}
    if op == "shot":
        # witness 1 compares this with the document's first frame: a running timeline (the user's, or play) once handed it
        # a mid-drape frame, which read as FAR. Pause, render frame_start, resume.
        was = _play(False)
        try:
            bpy.context.scene.frame_set(bpy.context.scene.frame_start)
            return {"png": shot(req["cam"], req.get("w", 256), req.get("h", 256))}
        finally:
            if was:
                _play(True)
    raise ValueError("unknown op %r" % op)


def _tick():
    srv = _state["srv"]
    if srv is None:
        return None
    try:
        while True:
            c, _ = srv.accept()
            c.setblocking(False)
            _state["clients"].append([c, b""])
    except (BlockingIOError, OSError):
        pass
    for entry in list(_state["clients"]):
        c = entry[0]
        try:
            data = c.recv(1 << 20)
            if not data:
                raise ConnectionError("closed")
            entry[1] += data
        except BlockingIOError:
            pass
        except (ConnectionError, OSError):
            c.close()
            _state["clients"].remove(entry)
            continue
        while b"\n" in entry[1]:
            line, entry[1] = entry[1].split(b"\n", 1)
            try:
                req = json.loads(line)
                out = {"id": req.get("id"), "ok": True, **handle(req)}
            except Exception as e:  # report every failure to the caller, never crash the timer
                out = {"id": req.get("id") if "req" in dir() and isinstance(req, dict) else None, "ok": False, "error": "%s: %s" % (type(e).__name__, e)}
            try:
                c.setblocking(True)
                c.sendall((json.dumps(out) + "\n").encode())
                c.setblocking(False)
            except OSError:
                pass
    return 0.03


def start():
    if _state["srv"]:
        return PORT
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", PORT))
    s.listen(4)
    s.setblocking(False)
    _state["srv"] = s
    bpy.app.timers.register(_tick, persistent=True)
    print("Blenderizer link listening on 127.0.0.1:%d" % PORT)
    return PORT


def stop():
    for c, _ in _state["clients"]:
        c.close()
    _state["clients"].clear()
    if _state["srv"]:
        _state["srv"].close()
        _state["srv"] = None


def register():
    start()


def unregister():
    stop()
