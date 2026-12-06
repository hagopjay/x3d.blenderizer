"""G20, Fuller's two structures in one scene (2026-12-06; replaces the plain geodesic dome):

  * the geodesic dome as a TRUSS: a 4-frequency icosahedral hemisphere, pinned at its equator ring, every strut a
    pin-jointed bar. Its own weight is the load (each strut weighs 1 unit per unit length, half to each hub). The
    stiffness method (numpy, uniform EA) gives every strut's axial force; the geometry-node tree colours struts by it:
    warm = compression, cool = tension. Fuller's claim that an omnitriangulated shell carries load by axial force alone
    is what witness 25 checks on G20 (rigidity matrix of the exported hubs, and an independent force solve).
  * the six-strut tensegrity icosahedron inside it: "islands of compression in a sea of tension". Six struts touch no
    other strut; 24 cables hold them. Its single self-stress state has strut/cable force density -3/2, so every strut is
    pushed with sqrt(6) times the cable tension (checked by the witness from the equilibrium matrix). Each strut is two
    half-struts (own objects), so the UsdPhysics twin can put a prismatic joint with a stiff drive between the halves:
    a force gauge inside the strut. The cables become UsdPhysics distance joints (tools/usd_tensegrity.py).

Struts and hubs are swept by geometry nodes (Mesh to Curve -> Curve to Mesh); the statics are Python, because a node
tree cannot solve a linear system. The numbers live on the mesh as attributes ("force"), so the tree only draws them.
"""
import itertools
import math

import bmesh
import bpy
import numpy as np

from . import scenes as S

R_DOME = 2.0
FREQ = 4
TEG_A = 0.66           # half strut length: struts are 1.32 m long
TEG_C = (0.0, 0.0, 1.0)
TEG_TURN = (math.radians(14), math.radians(-9), math.radians(22))   # a gentle pose, so no strut is axis-aligned on screen
STRUT_R = 0.03


def _ico_pole_up():
    t = (1 + 5 ** 0.5) / 2
    V = np.array([(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
                  (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)], float)
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
         (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    V /= np.linalg.norm(V, axis=1)[:, None]
    a, z = V[0], np.array([0, 0, 1.0])
    ax = np.cross(a, z)
    s, c = np.linalg.norm(ax), a @ z
    K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return V @ (np.eye(3) + K + K @ K * ((1 - c) / s ** 2)).T, F


def geodesic(freq=FREQ, R=R_DOME):
    """hemisphere of the freq-subdivided icosahedron, pole up: (points, edges, support flags)"""
    V, F = _ico_pole_up()
    P, key, faces = [], {}, []

    def pt(p):
        k = tuple(np.round(p, 6))
        if k not in key:
            key[k] = len(P)
            P.append(p)
        return key[k]
    for a, b, c in F:
        A, B, C = V[a], V[b], V[c]
        idx = {}
        for i in range(freq + 1):
            for j in range(freq + 1 - i):
                p = (A * (freq - i - j) + B * i + C * j) / freq
                idx[i, j] = pt(p / np.linalg.norm(p))
        for i in range(freq):
            for j in range(freq - i):
                faces.append((idx[i, j], idx[i + 1, j], idx[i, j + 1]))
                if i + j < freq - 1:
                    faces.append((idx[i + 1, j], idx[i + 1, j + 1], idx[i, j + 1]))
    P = np.array(P)
    keep = P[:, 2] >= -1e-6
    faces = [f for f in faces if keep[list(f)].all()]
    used = sorted({i for f in faces for i in f})
    remap = {o: n for n, o in enumerate(used)}
    X = P[used] * R
    X[np.abs(X[:, 2]) < 1e-6, 2] = 0.0
    E = sorted({tuple(sorted((remap[f[i]], remap[f[(i + 1) % 3]]))) for f in faces for i in range(3)})
    return X, E, X[:, 2] < 1e-6


def truss_forces(X, E, support):
    """pin-jointed truss under self-weight, uniform EA: axial force per member (+ tension, - compression), in units of
    the mean strut's weight"""
    n = len(X)
    L = np.array([np.linalg.norm(X[j] - X[i]) for i, j in E])
    w = L / L.mean()                         # each strut's weight, the mean strut = 1
    f = np.zeros((n, 3))
    for (i, j), wk in zip(E, w):
        f[i, 2] -= wk / 2
        f[j, 2] -= wk / 2
    K = np.zeros((3 * n, 3 * n))
    for (i, j), l in zip(E, L):
        e = (X[j] - X[i]) / l
        k = np.outer(e, e) / l
        for a, b, s in ((i, i, 1), (j, j, 1), (i, j, -1), (j, i, -1)):
            K[3 * a:3 * a + 3, 3 * b:3 * b + 3] += s * k
    free = np.repeat(~support, 3)
    u = np.zeros(3 * n)
    u[free] = np.linalg.solve(K[np.ix_(free, free)], f.reshape(-1)[free])
    U = u.reshape(n, 3)
    N = np.array([((X[j] - X[i]) / l) @ (U[j] - U[i]) / l for (i, j), l in zip(E, L)])
    return N, L


def tensegrity(a=TEG_A, centre=TEG_C, turn=TEG_TURN):
    """the six-strut tensegrity icosahedron: 12 nodes, 6 struts (length 2a), 24 cables (length a*sqrt(6)/2)"""
    b = a / 2
    N = []
    for s1 in (1, -1):
        for s2 in (1, -1):
            N += [(0, s1 * b, s2 * a), (s2 * a, 0, s1 * b), (s1 * b, s2 * a, 0)]
    N = np.array(N, float)
    struts, cables = [], []
    for i, j in itertools.combinations(range(12), 2):
        d = np.linalg.norm(N[i] - N[j])
        if abs(d - 2 * a) < 1e-9:
            struts.append((i, j))
        elif abs(d - a * math.sqrt(1.5)) < 1e-9:
            cables.append((i, j))
    rx, ry, rz = turn
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    N = N @ (Rz @ Ry @ Rx).T + np.array(centre)
    return N, struts, cables


# ---------------------------------------------------------------------------------------------------------------------
def _edge_object(name, segs, attrs, ng, hubs=None):
    """a mesh of disconnected edges (two points each, so an edge's value stays its own through Mesh to Curve) plus,
    optionally, loose hub points flagged hub = 1"""
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    verts, edges = [], []
    for p, q in segs:
        edges.append((len(verts), len(verts) + 1))
        verts += [tuple(p), tuple(q)]
    nh = 0
    if hubs is not None:
        nh = len(hubs)
        verts += [tuple(h) for h in hubs]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, edges, [])
    for k, vals in attrs.items():
        a = me.attributes.new(k, "FLOAT", "POINT")
        a.data.foreach_set("value", [v for v in vals for _ in (0, 1)] + [0.0] * nh)
    h = me.attributes.new("hub", "FLOAT", "POINT")
    h.data.foreach_set("value", [0.0] * (2 * len(segs)) + [1.0] * nh)
    me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    me.color_attributes.active_color_name = "Color"
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.modifiers.new(ng.name, "NODES").node_group = ng
    return ob


def _geo_in(ng):
    """these trees draw a mesh the builder made, so they take the object's own geometry as their first input"""
    it = ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.move(it, 0)
    return ng


def _sweep(w, geo, radius, res=8):
    m2c = w.n("GeometryNodeMeshToCurve")
    w.l(geo, m2c.inputs["Mesh"])
    prof = w.n("GeometryNodeCurvePrimitiveCircle", Resolution=res)
    if hasattr(radius, "is_output"):
        w.l(radius, prof.inputs["Radius"])
    else:
        prof.inputs["Radius"].default_value = radius
    c2m = w.n("GeometryNodeCurveToMesh", Fill_Caps=True)
    w.l(m2c.outputs["Curve"], c2m.inputs["Curve"])
    w.l(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    return c2m.outputs["Mesh"]


def _dome_tree():
    from .gn_more import Expr, _hsv
    ng = S._group("GN_FullerDome", [("Strut", "NodeSocketFloat", 0.02, 0.01, 0.06), ("Hub", "NodeSocketFloat", 0.055, 0.02, 0.12),
                                     ("Contrast", "NodeSocketFloat", 0.4, 0.2, 1.5)])
    w = S._W(_geo_in(ng))
    hub = w.attr("hub")
    sep = w.n("GeometryNodeSeparateGeometry", {"domain": "POINT"})
    w.l(w.gin.outputs["Geometry"], sep.inputs["Geometry"])
    w.l(Expr(w, {"h": hub})("gt(h, 0.5)"), sep.inputs["Selection"])
    tubes = _sweep(w, sep.outputs["Inverted"], w.i("Strut"))
    ico = w.n("GeometryNodeMeshIcoSphere", Subdivisions=1)
    w.l(w.i("Hub"), ico.inputs["Radius"])
    inst = w.n("GeometryNodeInstanceOnPoints")
    w.l(sep.outputs["Selection"], inst.inputs["Points"])
    w.l(ico.outputs["Mesh"], inst.inputs["Instance"])
    real = w.n("GeometryNodeRealizeInstances")
    w.l(inst.outputs["Instances"], real.inputs["Geometry"])
    j = w.n("GeometryNodeJoinGeometry")
    w.l(tubes, j.inputs["Geometry"])
    w.l(real.outputs["Geometry"], j.inputs["Geometry"])
    # force -> colour: compression warm (hue 0.06), tension cool (hue 0.58), stronger = brighter and more saturated;
    # hubs pale brass. "f" is the strut's axial force over the largest |force| in the dome.
    e = Expr(w, {"f": w.attr("fn"), "h": w.attr("hub"), "c": w.i("Contrast")})
    e.let(m="pow(abs(f), c)", t="gt(f, 0)")
    col = _hsv(w, e("(1 - h) * (0.06 + 0.52 * t) + h * 0.12"), e("(1 - h) * (0.25 + 0.7 * m) + h * 0.3"), e("(1 - h) * (0.45 + 0.55 * m) + h * 0.92"))
    geo = w.store(j.outputs["Geometry"], "Color", col, kind="FLOAT_COLOR")
    sm = w.n("GeometryNodeSetShadeSmooth")
    w.l(geo, sm.inputs["Geometry"])
    mt = w.n("GeometryNodeSetMaterial")
    mt.inputs["Material"].default_value = S._material("FullerDome", (1.0, 1.0, 1.0))
    w.l(sm.outputs["Geometry"], mt.inputs["Geometry"])
    w.l(mt.outputs["Geometry"], w.gout.inputs[0])
    w.tidy()
    return ng


def _cable_tree():
    from .gn_more import _hsv
    ng = S._group("GN_TensegrityCables", [("Cable", "NodeSocketFloat", 0.0095, 0.002, 0.02)])
    w = S._W(_geo_in(ng))
    tubes = _sweep(w, w.gin.outputs["Geometry"], w.i("Cable"), res=6)
    geo = w.store(tubes, "Color", _hsv(w, 0.52, 0.55, 1.0), kind="FLOAT_COLOR")
    mt = w.n("GeometryNodeSetMaterial")
    mt.inputs["Material"].default_value = S._material("TensegrityCable", (0.55, 0.95, 1.0), glow=((0.35, 0.85, 1.0), 1.0))
    w.l(geo, mt.inputs["Geometry"])
    w.l(mt.outputs["Geometry"], w.gout.inputs[0])
    w.tidy()
    return ng


def _half_strut(name, outer, inner, rgb):
    """one half of a strut as its own object: body frame at the half's centre, local +Z pointing at its outer node (the
    UsdPhysics twin reads the frame from the stage). Cylinder plus an end cap at the node."""
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    outer, inner = np.asarray(outer), np.asarray(inner)
    d = outer - inner
    L = float(np.linalg.norm(d))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=STRUT_R, radius2=STRUT_R, depth=L)
    cap = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=STRUT_R * 1.9)
    bmesh.ops.translate(bm, verts=cap["verts"], vec=(0, 0, L / 2))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ca = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    ca.data.foreach_set("color", [*rgb, 1.0] * len(me.vertices))
    me.color_attributes.active_color_name = "Color"
    me.materials.append(S._material("TensegrityStrut", rgb))
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    import mathutils
    ob.location = tuple((outer + inner) / 2)
    ob.rotation_mode = "QUATERNION"
    ob.rotation_quaternion = mathutils.Vector(tuple(d / L)).to_track_quat("Z", "Y")
    ob["bz_half_strut"] = 1
    return ob


def build_g20():
    X, E, sup = geodesic()
    N, L = truss_forces(X, E, sup)
    big = float(np.abs(N).max())
    dome_ng = _dome_tree()
    dome = _edge_object("G20_Dome", [(X[i], X[j]) for i, j in E], {"force": list(N), "fn": list(N / big)}, dome_ng, hubs=X)
    dome["bz_truss"] = {"members": len(E), "hubs": int(len(X)), "supports": int(sup.sum()), "max_compression": float(-N.min()),
                        "max_tension": float(N.max()), "units": "mean strut weight"}
    TN, TS, TC = tensegrity()
    cab = _edge_object("G20_Tensegrity_Cables", [(TN[i], TN[j]) for i, j in TC], {}, _cable_tree())
    copper = (1.0, 0.36, 0.08)   # vivid: compression, like the dome's warm ribs but louder
    for k, (i, j) in enumerate(TS):
        mid = (TN[i] + TN[j]) / 2
        _half_strut("G20_S%da" % k, TN[i], mid, copper)
        _half_strut("G20_S%db" % k, TN[j], mid, copper)
    return dome
