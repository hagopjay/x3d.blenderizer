"""X3D export for the link: the real x3d-blender-io exporter (bpy.ops.export_scene.x3d), then three text edits.

1. The shared camera's Viewpoint goes first in the Scene, so every engine binds the same view.
2. and 3. exist only for the witnesses' failing controls: drop the last N geometry-node instance Transforms, or
   change a material's baseColor. The census counts what the exporter itself wrote.
The exporter keeps geometry-node instances as reuse: one IndexedFaceSet and Appearance DEF, then USE per instance.
"""
import hashlib
import math
import bpy
from mathutils import Vector

F = lambda v: ("%.5f" % v).rstrip("0").rstrip(".") if abs(v) >= 5e-6 else "0"  # noqa: E731
V = lambda seq: " ".join(F(x) for x in seq)  # noqa: E731


def eye_target(cam):
    """Shared camera (X3D, Y-up): target, yaw, pitch, dist -> eye point."""
    t = cam["target"]
    cp = math.cos(cam["pitch"])
    return [t[0] + cam["dist"] * cp * math.sin(cam["yaw"]), t[1] + cam["dist"] * math.sin(cam["pitch"]), t[2] + cam["dist"] * cp * math.cos(cam["yaw"])], t


def viewpoint(cam):
    eye, t = eye_target(cam)
    d = Vector(t) - Vector(eye)
    d.normalize()
    # orientation that turns -Z to d with +Y kept up: yaw about Y, then pitch about X
    yaw = math.atan2(-d.x, -d.z)
    pitch = math.asin(max(-1.0, min(1.0, d.y)))
    from mathutils import Quaternion
    q = Quaternion((0, 1, 0), yaw) @ Quaternion((1, 0, 0), pitch)
    ax, an = q.to_axis_angle()
    return "<Viewpoint DEF='VP' position='%s' orientation='%s %s' fieldOfView='%s' centerOfRotation='%s'/>" % (
        V(eye), V(ax), F(an), F(cam.get("fov", 0.7854)), V(t))


def export(cam, drop_instances=0, color_override=None, triangulate=False, scale_heights=None):
    """Returns (x3d_text, census)."""
    import os
    import re
    import tempfile
    path = os.path.join(tempfile.gettempdir(), "blenderizer_export.x3d")
    cam_ob = bpy.data.objects.get("BZ_Cam")
    if cam_ob:  # the shot camera is ours, not the scene's: keep it out of the export
        bpy.data.objects.remove(cam_ob, do_unlink=True)
    sc = bpy.context.scene
    sim = _sim_object()
    rocks = _rigid_bodies()
    if sim or rocks:
        sc.frame_set(sc.frame_start)  # the document's static geometry is the simulation's first frame
    res = bpy.ops.export_scene.x3d(filepath=path, x3d_version="X3D40", use_triangulate=bool(triangulate))
    if "FINISHED" not in res:
        raise RuntimeError("x3d-blender-io export returned %s" % res)
    with open(path, encoding="utf-8") as f:
        doc = f.read()
    inst = re.findall(r'<Transform DEF="OB_[^"]*_instance\d+"', doc)
    census = {"instances": len(inst), "shapes": doc.count("<Shape"), "uses": doc.count(' USE="'),
              "receipt": (re.search(r'x3d-blender-io.receipt" content="([^"]*)"', doc) or [None, None])[1],
              "exporter": (re.search(r'content="(X3D Blender I/O v[^"]*)"', doc) or [None, None])[1]}
    if drop_instances:
        for _ in range(drop_instances):
            m = list(re.finditer(r'\s*<Transform DEF="OB_[^"]*_instance\d+"[^>]*>\s*<Shape>\s*<Appearance USE="[^"]*"\s*/>\s*<IndexedFaceSet USE="[^"]*"\s*/>\s*</Shape>\s*</Transform>', doc))
            if m:
                doc = doc[:m[-1].start()] + doc[m[-1].end():]
    for name, rgb in (color_override or {}).items():
        doc = re.sub(r'(<PhysicalMaterial DEF="MA_%s" baseColor=")[^"]*"' % re.escape(name), lambda mm: mm.group(1) + V(rgb) + '"', doc)
    # colour attributes the node trees made, read from the evaluated meshes: the page checks the X3D carries them
    dg = bpy.context.evaluated_depsgraph_get()
    census["color_attrs"] = {}
    for o in sc.objects:
        if o.type == "MESH" and any(m.type == "NODES" for m in o.modifiers):
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            if me is not None and len(me.color_attributes):
                census["color_attrs"][o.name] = {"names": [a.name for a in me.color_attributes],
                                                 "active": me.color_attributes.active_color_name or None}
            ev.to_mesh_clear()
    if sim:
        doc, census["behaviour"] = _bake_simulation(doc, sim)
    if rocks:
        doc, census["behaviour"] = _bake_rigid(doc, rocks)
    cap = next((bpy.data.objects.get(n) for n in ("G5_Captures", "G10_Pantheon", "G11_Pantheon") if bpy.data.objects.get(n) and n in sc.objects), None)
    if cap:
        doc, census["splats"] = _captures(doc, cap)
    if scale_heights:  # failing control for witness 3: every terrain height scaled after Blender placed the rocks
        doc = _scale_ifs_z(doc, "G3_Terrain", scale_heights)
    doc = doc.replace("<NavigationInfo", viewpoint(cam).replace("'", '"') + "\n    <NavigationInfo", 1)
    census["instances_written"] = len(re.findall(r'<Transform DEF="OB_[^"]*_instance\d+"', doc))
    census["sha256"] = hashlib.sha256(doc.encode()).hexdigest()
    return doc, census


ANIMATED = ("G4_", "G15_", "G19_")   # G7 (Life) also has a Simulation Zone, but it makes instances, not a fixed mesh to sample


def _sim_object():
    # a mesh whose node tree moves with time (a Simulation Zone, or Scene Time) and keeps its point count: G4's drape,
    # G15's sand, G19's turning tesseract
    return next((o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.startswith(ANIMATED) and any(
        m.type == "NODES" and m.node_group and any(n.bl_idname in ("GeometryNodeSimulationInput", "GeometryNodeInputSceneTime") for n in m.node_group.nodes)
        for m in o.modifiers)), None)


SIM_STEP = 4  # frames 1, 5, ... 97: 25 keys, and fraction 0.5 is exactly key 12 (frame 49)


def _bake_simulation(doc, ob):
    """x3d-blender-io samples shape-key morphs, not geometry-node simulations, so the link samples the simulation
    itself: the evaluated mesh at every SIM_STEP frames becomes a CoordinateInterpolator on the exported Coordinate."""
    import re
    sc = bpy.context.scene
    frames = list(range(sc.frame_start, sc.frame_end + 1, SIM_STEP))
    dg = bpy.context.evaluated_depsgraph_get()
    keys = []
    for f in range(sc.frame_start, sc.frame_end + 1):  # every frame in order: a simulation zone only steps forward
        sc.frame_set(f)
        if f in frames:
            ev = ob.evaluated_get(dg)
            me = ev.to_mesh()
            keys.append([c for v in me.vertices for c in v.co])
            ev.to_mesh_clear()
    sc.frame_set(sc.frame_start)
    n = len(keys[0]) // 3
    m = re.search(r'<IndexedFaceSet DEF="(ME_%s[^"]*)"' % re.escape(ob.name), doc)
    if not m:
        raise RuntimeError("no IndexedFaceSet for %s in the export" % ob.name)
    i = doc.index("<Coordinate", m.end())
    pts = re.match(r'<Coordinate\s+point="([^"]*)"', doc[i:])
    if not pts or len(pts.group(1).split()) != 3 * n:
        raise RuntimeError("exported Coordinate does not have the simulation's %d points in order" % n)
    # the exporter writes its points in its own order (not Blender's vertex order): match the first frame's positions
    # to the exported points and put every key in the exporter's order, or the animation scrambles the mesh
    exported = [float(t) for t in pts.group(1).split()]
    # nearest exported point within 0.1 mm, each used once (2026-12-06: matching on values rounded to 4 decimals failed
    # whenever a coordinate sat on a rounding boundary, which a 10k-point mesh always has somewhere)
    from mathutils import kdtree
    kd = kdtree.KDTree(n)
    for j in range(n):
        kd.insert(exported[3 * j:3 * j + 3], j)
    kd.balance()
    order, used = [None] * n, [False] * n   # order[doc_index] = blender_vertex_index
    for v in range(n):
        p = keys[0][3 * v:3 * v + 3]
        hit = next((j for _, j, d in kd.find_n(p, 8) if not used[j] and d < 1e-4), None)
        if hit is None:
            raise RuntimeError("vertex %d of %s has no exported point within 0.1 mm of its first-frame position" % (v, ob.name))
        used[hit] = True
        order[hit] = v
    keys = [[k[3 * order[j] + c] for j in range(n) for c in range(3)] for k in keys]
    doc = doc[:i] + '<Coordinate DEF="CO_%s"' % ob.name + doc[i + len("<Coordinate"):]
    span = (frames[-1] - frames[0]) / sc.render.fps
    keyf = " ".join(F((f - frames[0]) / (frames[-1] - frames[0])) for f in frames)
    vals = " ".join(V(k) for k in keys)
    beh = ('\n    <!-- link-baked: x3d-blender-io has no geometry-node simulation sampling; frames %d-%d every %d -->\n'
           '    <TimeSensor DEF="TS_%s" cycleInterval="%s" loop="true"/>\n'
           '    <CoordinateInterpolator DEF="CI_%s" key="%s" keyValue="%s"/>\n'
           '    <ROUTE fromNode="TS_%s" fromField="fraction_changed" toNode="CI_%s" toField="set_fraction"/>\n'
           '    <ROUTE fromNode="CI_%s" fromField="value_changed" toNode="CO_%s" toField="set_point"/>\n') % (
        frames[0], frames[-1], SIM_STEP, ob.name, F(span), ob.name, keyf, vals, ob.name, ob.name, ob.name, ob.name)
    doc = doc.replace("</Scene>", beh + "  </Scene>", 1)
    mid = keys[len(keys) // 2]
    return doc, {"kind": "link-baked CoordinateInterpolator (keys in the exporter's point order)", "object": ob.name, "keys": len(frames), "points": n,
                 "cycle": span, "mid_fraction": (frames[len(frames) // 2] - frames[0]) / (frames[-1] - frames[0]), "mid": mid}


def _scale_ifs_z(doc, name, k):
    """Scale the Blender-local z of every point of `name`'s IndexedFaceSet (z is the third value: Blender coordinates)."""
    import re
    m = re.search(r'<IndexedFaceSet DEF="(ME_%s[^"]*)"' % re.escape(name), doc)
    i = doc.index('<Coordinate point="', m.end()) + len('<Coordinate point="')
    j = doc.index('"', i)
    v = [float(x) for x in doc[i:j].split()]
    for t in range(2, len(v), 3):
        v[t] *= k
    return doc[:i] + V(v) + doc[j:]


def _captures(doc, ob):
    """G5: the stage's inputs become one Transform per shown capture around <GaussianSplats url="....spz">, the whole
    file (all splats, SH degree 3), not the proxy Blender draws. The exporter's own output for the stage and the hidden
    proxies is removed: a point cloud has no X3D geometry it could write, and the proxies are Blender-only.
    Blender -> X3D: translation (x, 0, lift) -> (x, lift, 0); a spin about +Z -> rotation 0 1 0 spin. Inside, the SPZ
    keeps its own Y-up frame, so no splat is converted."""
    import re
    mod = next(m for m in ob.modifiers if m.type == "NODES")
    val = {it.name: getattr(mod.properties.inputs, it.identifier).value for it in mod.node_group.interface.items_tree
           if getattr(it, "in_out", None) == "INPUT" and it.socket_type != "NodeSocketGeometry"}
    for name in [ob.name] + [o.name for o in bpy.data.objects if o.name.startswith("BZ_proxy_")]:
        doc = re.sub(r'\s*<Transform DEF="OB_%s"[^>]*?(/>|>.*?</Transform>)' % re.escape(name), "", doc, count=1, flags=re.S)
    # G5 has Show (0, 1, both) and Gap; G10 one capture and Upright (Marble writes Y-down: 180 degrees about X first)
    show, spin, scale, lift = int(val.get("Show", 2)), math.radians(val["Spin"]), val["Scale"], val["Lift"]
    gap, upright = val.get("Gap", 0.0), int(val.get("Upright", 0))
    out, nodes = [], []
    for i, c in enumerate(ob["captures"]):
        if show != i and show != 2:
            continue
        x = (-0.5 if i == 0 else 0.5) * gap if show == 2 and len(ob["captures"]) > 1 else 0.0
        t = {"translation": [x, lift, 0.0], "rotation": [0.0, 1.0, 0.0, spin], "scale": [scale] * 3}
        inner = '<GaussianSplats DEF="GS_%s" url=\'"%s"\'/>' % (c["name"], c["spz"])
        if upright:
            inner = '<Transform DEF="UP_%s" rotation="1 0 0 %s">%s</Transform>' % (c["name"], F(math.pi), inner)
        nodes.append('    <Transform DEF="CAP_%s" translation="%s" rotation="%s" scale="%s">\n      %s\n    </Transform>\n'
                     % (c["name"], V(t["translation"]), V(t["rotation"]), V(t["scale"]), inner))
        # where the capture's centre should land in the world (X3D): translation + R_y(spin) * scale * R_x(upright) * median
        m0 = [float(v) for v in c["median"]]
        if upright:
            m0 = [m0[0], -m0[1], -m0[2]]
        mx, my, mz = (v * scale for v in m0)
        cs, sn = math.cos(spin), math.sin(spin)
        centre = [x + cs * mx + sn * mz, lift + my, -sn * mx + cs * mz]
        out.append({"name": c["name"], "spz": c["spz"], "count": int(c["count"]), "degree": int(c.get("degree", 3)), "decoder": c.get("decoder", "x3dnv.spz"), "centre": centre, **t})
    doc = doc.replace("</Scene>", "    <!-- link-written: SPZ captures placed by %s (x3d-blender-io has no GaussianSplats) -->\n" % ob.name
                      + "".join(nodes) + "  </Scene>", 1)
    doc = re.sub(r'<X3D version="4\.0"', '<X3D version="4.1"', doc, count=1)
    doc = doc.replace("4.0//EN", "4.1//EN").replace("x3d-4.0.dtd", "x3d-4.1.dtd").replace("x3d-4.0.xsd", "x3d-4.1.xsd")
    doc = doc.replace("<head>", '<head>\n    <component name="GaussianSplats" level="1" />', 1)
    return doc, out


RIGID_STEP = 1   # frames 1, 2, ... 97: 97 keys; fraction 0.5 is key 48 = frame 49. Witness 21d (2026-12-06) measured the
                 # old every-2nd-frame bake: G6_Rock_01 (7.5 kg) tumbled 118-130 degrees between keys, within 50 degrees of the
                 # 180 at which slerp takes the short way round and the replay spins backwards. Every frame halves it.


def _rigid_bodies():
    sc = bpy.context.scene
    if sc.rigidbody_world is None:
        return []
    return sorted((o for o in sc.objects if o.rigid_body and o.rigid_body.type == "ACTIVE"), key=lambda o: o.name)


def _fill_empty_collidables(doc):
    """x3d-blender-io writes a rigid body's collidable from the object's BASE mesh, so a body whose geometry comes from a
    node tree (G6_Ramp) arrives as an empty IndexedFaceSet: every engine that runs the document has nothing to collide
    with. Found 2026-12-06 by the X3D -> MuJoCo converter (tools/x3d_mujoco.py), which refused the empty mesh. Here the
    evaluated mesh, in the object's own frame (the RigidBody's position/orientation already place it), fills it in."""
    import re
    dg = bpy.context.evaluated_depsgraph_get()
    pat = re.compile(r'(<RigidBody DEF="([^"]+)"[^>]*>\s*<CollidableShape[^>]*>\s*<Shape[^>]*>\s*<IndexedFaceSet[^>]*?)coordIndex=""(>\s*<Coordinate )point=""')
    def fill(m):
        ob = bpy.data.objects.get(m.group(2))
        if ob is None:
            return m.group(0)
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        try:
            idx = " ".join(" ".join(str(v) for v in p.vertices) + " -1" for p in me.polygons)
            pts = ", ".join(V(v.co) for v in me.vertices)
        finally:
            ev.to_mesh_clear()
        return '%scoordIndex="%s"%spoint="%s"' % (m.group(1), idx, m.group(3), pts)
    return pat.sub(fill, doc)


def _bake_rigid(doc, rocks):
    """x3d-blender-io samples keyframed object motion, not a rigid-body simulation, so the link samples the simulation:
    each active body's world matrix every RIGID_STEP frames becomes a PositionInterpolator and an
    OrientationInterpolator on the exporter's own Transform for it. Blender (Z-up) -> X3D (Y-up) is the exporter's
    convention, C = rotation of -90 degrees about X: translation C t, rotation C R."""
    import re
    from mathutils import Matrix
    sc = bpy.context.scene
    C = Matrix.Rotation(-math.pi / 2, 4, "X")
    frames = list(range(sc.frame_start, sc.frame_end + 1, RIGID_STEP))
    track = {o.name: ([], []) for o in rocks}
    for f in range(sc.frame_start, sc.frame_end + 1):   # every frame in order: Bullet only steps forward
        sc.frame_set(f)
        if f in frames:
            for o in rocks:
                m = C @ o.matrix_world
                t, q, _ = m.decompose()
                ax, an = q.to_axis_angle()
                track[o.name][0].append((t.x, t.y, t.z))
                track[o.name][1].append((ax.x, ax.y, ax.z, an))
    sc.frame_set(sc.frame_start)
    span = (frames[-1] - frames[0]) / sc.render.fps
    keyf = " ".join(F((f - frames[0]) / (frames[-1] - frames[0])) for f in frames)
    parts = ['\n    <!-- link-baked: x3d-blender-io has no rigid-body sampling; Bullet run, frames %d-%d every %d -->\n'
             '    <TimeSensor DEF="TS_G6" cycleInterval="%s" loop="true"/>\n' % (frames[0], frames[-1], RIGID_STEP, F(span))]
    mid, end, mid_q, missing = {}, {}, {}, []
    for o in rocks:
        if not re.search(r'<Transform DEF="OB_%s"' % re.escape(o.name), doc):
            missing.append(o.name)
            continue
        pos, rot = track[o.name]
        n = o.name
        parts.append('    <PositionInterpolator DEF="PI_%s" key="%s" keyValue="%s"/>\n'
                     '    <OrientationInterpolator DEF="OI_%s" key="%s" keyValue="%s"/>\n'
                     '    <ROUTE fromNode="TS_G6" fromField="fraction_changed" toNode="PI_%s" toField="set_fraction"/>\n'
                     '    <ROUTE fromNode="TS_G6" fromField="fraction_changed" toNode="OI_%s" toField="set_fraction"/>\n'
                     '    <ROUTE fromNode="PI_%s" fromField="value_changed" toNode="OB_%s" toField="set_translation"/>\n'
                     '    <ROUTE fromNode="OI_%s" fromField="value_changed" toNode="OB_%s" toField="set_rotation"/>\n'
                     % (n, keyf, ", ".join(V(p) for p in pos), n, keyf, ", ".join(V(r) for r in rot), n, n, n, n, n, n))
        mid[n], end[n] = list(pos[len(pos) // 2]), list(pos[-1])
        ax, an = rot[len(rot) // 2][:3], rot[len(rot) // 2][3]
        h = math.sin(an / 2)
        mid_q[n] = [ax[0] * h, ax[1] * h, ax[2] * h, math.cos(an / 2)]   # xyzw
    if missing:
        raise RuntimeError("no exported Transform for %s" % ", ".join(missing))
    doc = doc.replace("</Scene>", "".join(parts) + "  </Scene>", 1)
    doc = _fill_empty_collidables(doc)
    # the exporter's own RigidBodyCollection would make an engine with physics (X_ITE) simulate again and fight the
    # replay over the same Transforms: switched off here, labelled; the live variant (X_ITE) keeps it on
    doc = re.sub(r'<RigidBodyCollection (DEF="[^"]*")', r'<!-- link: enabled="false" so every engine replays the Blender run; see the live variant -->\n    <RigidBodyCollection \1 enabled="false"', doc, count=1)
    # the fixed colliders as boxes, for the live variant's X_ITE repair (X_ITE 16.9: mesh-against-mesh collidables never
    # collide, 2026-12-04 repro): body pose in X3D (C t, C R) and the box's size in the body's own frame
    boxes = {}
    for o in sc.objects:
        if o.rigid_body and o.rigid_body.type == "PASSIVE" and o.name in ("G6_Ramp", "G6_Floor"):
            ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
            from mathutils import Vector
            if o.name == "G6_Ramp":
                from . import scenes
                slope = math.radians(scenes.g6_inputs()["Slope"])
                local = Matrix.Translation((0.0, 0.0, 1.0)) @ Matrix.Rotation(slope, 4, "Y")   # GN_Ramp's own transform
                size = (4.0, 2.2, 0.14)
            else:
                local, size = Matrix.Identity(4), tuple(ev.dimensions)
            t, q, _ = (C @ o.matrix_world @ local).decompose()
            ax, an = q.to_axis_angle()
            boxes[o.name] = {"size": list(size), "position": [t.x, t.y, t.z], "orientation": [ax.x, ax.y, ax.z, an]}
    # what Bullet was told, for tile H's physics bridge (Blender | X3D RigidBodyPhysics | UsdPhysics side by side)
    w = sc.rigidbody_world
    world = {"engine": "Bullet (Blender %s)" % bpy.app.version_string, "gravity": list(sc.gravity), "use_gravity": sc.use_gravity,
             "substeps": w.substeps_per_frame, "iterations": w.solver_iterations, "time_scale": w.time_scale,
             "fps": sc.render.fps, "frames": [sc.frame_start, sc.frame_end], "step": RIGID_STEP}
    bodies = {}
    for o in sorted((o for o in sc.objects if o.rigid_body), key=lambda o: o.name):
        b = o.rigid_body
        bodies[o.name] = {"type": b.type, "mass": b.mass, "friction": b.friction, "restitution": b.restitution, "shape": b.collision_shape,
                          "margin": b.collision_margin, "linear_damping": b.linear_damping, "angular_damping": b.angular_damping}
    return doc, {"boxes": boxes, "world": world, "bodies": bodies, "kind": "link-baked rigid bodies (Bullet in Blender; Position/OrientationInterpolator per stone)",
                 "object": "G6", "rocks": [o.name for o in rocks], "keys": len(frames), "cycle": span,
                 "mid_fraction": (frames[len(frames) // 2] - frames[0]) / (frames[-1] - frames[0]), "mid_pos": mid, "mid_quat": mid_q, "end_pos": end}
