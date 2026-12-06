"""Twelve more showcases (G12-G23), each a real geometry-node tree. Their maths is written once, as a formula, and
compiled by Expr into Math nodes, so the formula in this file and the tall tree in Blender's node editor are the same
object (Expr keeps a count: each scene reports how many nodes its tree holds).

    G12 gyroid           Volume Cube with a gyroid density -> Volume to Mesh (a triply periodic minimal surface)
    G13 seashell         Raup's model: a logarithmic helicospiral swept by an elliptic aperture
    G14 torus knot       a (p, q) knot on a torus, as a tube coloured along its length
    G15 Chladni plate    sand on a square plate: grains kept only near the nodal lines of mode (n, m)
    G16 ripple tank      two coherent point sources; the height is their summed waves; bright where they agree
    G17 Lorenz           6,000 particles (up to 40,000) carried by the Lorenz flow in a Repeat Zone (RK2), the attractor emerges
    G18 Klein bottle     the figure-8 immersion, a one-sided surface
    G19 tesseract        a 4D hypercube turned in the xw and yz planes and projected to 3D; 32 edges as tubes
    G20 geodesic dome    a subdivided icosahedron, upper half, struts and hubs
    G21 harmonograph     four damped pendulums drawing one decaying figure
    G22 supershape       Gielis' superformula, the spherical product of two superellipses
    G23 orbital          a real spherical harmonic Y_4^m: the surface r = |Y|, coloured by its sign
"""
import ast
import math
import operator

import bpy

from . import scenes as S

PY = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow, ast.Mod: operator.mod}
OPS = {ast.Add: "ADD", ast.Sub: "SUBTRACT", ast.Mult: "MULTIPLY", ast.Div: "DIVIDE", ast.Pow: "POWER", ast.Mod: "FLOORED_MODULO"}
FUN = {"sin": "SINE", "cos": "COSINE", "tan": "TANGENT", "abs": "ABSOLUTE", "sqrt": "SQRT", "exp": "EXPONENT", "log": "LOGARITHM",
       "min": "MINIMUM", "max": "MAXIMUM", "atan2": "ARCTAN2", "floor": "FLOOR", "fract": "FRACT", "pow": "POWER", "sign": "SIGN",
       "lt": "LESS_THAN", "gt": "GREATER_THAN", "asin": "ARCSINE", "acos": "ARCCOSINE", "atan": "ARCTANGENT", "mod": "FLOORED_MODULO",
       "round": "ROUND", "smin": "SMOOTH_MIN", "tanh": "TANH", "inv": None}


class Expr:
    """Compile a formula into ShaderNodeMath nodes over a _W group. Names are sockets or numbers from `env`; repeated
    sub-expressions are shared (one node, many links), as a hand-built tree would share them."""

    def __init__(self, w, env):
        self.w, self.env, self.memo = w, dict(env), {}

    def __call__(self, src, **more):
        self.env.update(more)
        return self.node(ast.parse(src, mode="eval").body)

    def let(self, **kv):   # name intermediate results so later formulas reuse them
        for k, v in kv.items():
            self.env[k] = self(v) if isinstance(v, str) else v
        return self

    def node(self, n):
        key = ast.dump(n)
        if key in self.memo:
            return self.memo[key]
        if isinstance(n, ast.Constant):
            return float(n.value)
        if isinstance(n, ast.Name):
            if n.id == "pi":
                return math.pi
            return self.env[n.id]
        if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.USub):
            r = self.w.math("MULTIPLY", self.node(n.operand), -1.0)
        elif isinstance(n, ast.BinOp):
            a, b = self.node(n.left), self.node(n.right)
            if isinstance(a, float) and isinstance(b, float):
                return float(PY[type(n.op)](a, b))   # constants fold here, in Python: no node for 2 * pi
            r = self.w.math(OPS[type(n.op)], a, b)
        elif isinstance(n, ast.Call):
            args = [self.node(a) for a in n.args]
            f = n.func.id
            if f == "inv":
                r = self.w.math("DIVIDE", 1.0, args[0])
            elif f == "smin":
                r = self.w.math("SMOOTH_MIN", args[0], args[1], args[2])
            else:
                r = self.w.math(FUN[f], *args)
        else:
            raise ValueError("Expr: cannot compile %s" % ast.dump(n))
        self.memo[key] = r
        return r


def _new(name, specs):
    ng = S._group(name, specs)
    return ng, S._W(ng)


def _hsv(w, h, s=0.8, v=0.95):
    c = w.n("FunctionNodeCombineColor", {"mode": "HSV"})
    for sock, val in zip(c.inputs, (h, s, v)):
        if hasattr(val, "is_output"):
            w.l(val, sock)
        else:
            sock.default_value = val
    return c.outputs["Color"]


def _finish(w, geo, color, mat_name, obj, smooth=False):
    geo = w.store(geo, "Color", color, kind="FLOAT_COLOR")
    if smooth:
        sh = w.n("GeometryNodeSetShadeSmooth")
        w.l(geo, sh.inputs["Geometry"])
        geo = sh.outputs["Geometry"]
    m = w.n("GeometryNodeSetMaterial")
    m.inputs["Material"].default_value = S._material(mat_name, (1.0, 1.0, 1.0))
    w.l(geo, m.inputs["Geometry"])
    w.l(m.outputs["Geometry"], w.gout.inputs[0])
    w.tidy()
    return S._object(obj, w.t, color_attr=True)


def _grid_uv(w, nu, nv, u0, u1, v0, v1):
    """A grid whose x, y run over [u0,u1] x [v0,v1]: returns (mesh socket, u field, v field). Grid resolution inputs may be
    sockets (the group's own inputs) or ints."""
    g = w.n("GeometryNodeMeshGrid", Size_X=1.0, Size_Y=1.0)
    for sock, val in ((g.inputs["Vertices X"], nu), (g.inputs["Vertices Y"], nv)):
        if hasattr(val, "is_output"):
            w.l(val, sock)
        else:
            sock.default_value = val
    px, py, _ = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e = Expr(w, {"px": px, "py": py, "u0": u0, "u1": u1, "v0": v0, "v1": v1})
    # stored, not recomputed: anything that reads (u, v) after Set Position has moved the grid must still get the grid's
    # own coordinates (the first draft read them back from Position and coloured every surface by its displaced points)
    geo = w.store(g.outputs["Mesh"], "u", e("u0 + (px + 0.5) * (u1 - u0)"))
    geo = w.store(geo, "v", e("v0 + (py + 0.5) * (v1 - v0)"))
    return geo, w.attr("u"), w.attr("v")


def _place(w, geo, x, y, z):
    sp = w.n("GeometryNodeSetPosition")
    w.l(geo, sp.inputs["Geometry"])
    w.l(w.comb(x, y, z), sp.inputs["Position"])
    return sp.outputs["Geometry"]


# ---------------------------------------------------------------------------------------------------------------------
def build_g12():
    ng, w = _new("GN_Gyroid", [("Cells", "NodeSocketFloat", 2.0, 1.0, 4.0), ("Thickness", "NodeSocketFloat", 0.35, 0.05, 1.0),
                               ("Resolution", "NodeSocketInt", 72, 24, 120), ("Hue", "NodeSocketFloat", 0.55, 0.0, 1.0)])
    vc = w.n("GeometryNodeVolumeCube", Min=(-1.6, -1.6, -1.6), Max=(1.6, 1.6, 1.6), Background=-1.0)
    for ax in ("X", "Y", "Z"):
        w.l(w.i("Resolution"), vc.inputs["Resolution " + ax])
    x, y, z = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e = Expr(w, {"x": x, "y": y, "z": z, "k": w.i("Cells"), "t": w.i("Thickness")})
    e.let(X="x * k * pi", Y="y * k * pi", Z="z * k * pi")
    g = e("sin(X) * cos(Y) + sin(Y) * cos(Z) + sin(Z) * cos(X)")
    ball = e("1.55 - sqrt(x*x + y*y + z*z)")   # cut by a sphere, so the lattice reads as an object
    dens = e("min(t - abs(g), ball * 4)", g=g, ball=ball)
    w.l(dens, vc.inputs["Density"])
    vm = w.n("GeometryNodeVolumeToMesh", Threshold=0.0)
    w.l(vc.outputs["Volume"], vm.inputs["Volume"])
    p = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e2 = Expr(w, {"x": p[0], "y": p[1], "z": p[2], "h": w.i("Hue")})
    geo = _place(w, vm.outputs["Mesh"], p[0], p[1], e2("z + 1.6 + 0.05"))
    return _finish(w, geo, _hsv(w, e2("fract(h + 0.12 * z + 0.05 * x)"), 0.7, 0.95), "Gyroid", "G12_Gyroid", smooth=True)


def build_g13():
    ng, w = _new("GN_Seashell", [("Whorls", "NodeSocketFloat", 5.0, 2.0, 8.0), ("Expansion", "NodeSocketFloat", 0.16, 0.05, 0.3),
                                 ("Translation", "NodeSocketFloat", 1.6, 0.0, 3.0), ("Aperture", "NodeSocketFloat", 0.55, 0.3, 1.2),
                                 ("Ribs", "NodeSocketFloat", 24.0, 0.0, 60.0)])
    geo, u, v = _grid_uv(w, 400, 48, 0.0, 1.0, 0.0, 2 * math.pi)
    e = Expr(w, {"u": u, "v": v, "W": w.i("Whorls"), "k": w.i("Expansion"), "T": w.i("Translation"), "a": w.i("Aperture"), "nr": w.i("Ribs")})
    e.let(th="u * W * 2 * pi")
    e.let(r="exp(k * (th - W * 2 * pi))")                              # log spiral: the shell grows by e^(k theta)
    e.let(rib="1 + 0.06 * max(sin(th * nr / (2 * pi) * 2 * pi / W * W), 0)")
    e.let(cx="r * (1 + a * cos(v) * rib)", cz="r * a * 1.4 * sin(v) * rib")
    X, Y, Z = e("cx * cos(th) * 1.3"), e("cx * sin(th) * 1.3"), e("1.3 * (T * (1 - r) + cz) + 1.35")
    col = _hsv(w, e("0.06 + 0.04 * sin(v * 3)"), e("0.45 + 0.35 * fract(th / (2 * pi) * 6)"), e("0.45 + 0.35 * r * (0.7 + 0.3 * cos(v))"))
    return _finish(w, _place(w, geo, X, Y, Z), col, "Shell", "G13_Seashell", smooth=True)


def build_g14():
    ng, w = _new("GN_TorusKnot", [("P", "NodeSocketInt", 3, 1, 9), ("Q", "NodeSocketInt", 7, 1, 15), ("Tube", "NodeSocketFloat", 0.11, 0.03, 0.3),
                                  ("Radius", "NodeSocketFloat", 1.2, 0.5, 2.0)])
    line = w.n("GeometryNodeCurvePrimitiveLine", Start=(0, 0, 0), End=(1, 0, 0))
    rs = w.n("GeometryNodeResampleCurve", Count=1200)
    w.l(line.outputs["Curve"], rs.inputs["Curve"])
    t = w.n("GeometryNodeSplineParameter").outputs["Factor"]
    e = Expr(w, {"t": t, "p": w.i("P"), "q": w.i("Q"), "R": w.i("Radius")})
    e.let(s="t * 2 * pi")
    e.let(rr="R * (1 + 0.42 * cos(q * s))")
    geo = _place(w, rs.outputs["Curve"], e("rr * cos(p * s)"), e("rr * sin(p * s)"), e("R * 0.42 * sin(q * s) + 1.4"))
    prof = w.n("GeometryNodeCurvePrimitiveCircle", Resolution=14)
    w.l(w.i("Tube"), prof.inputs["Radius"])
    c2m = w.n("GeometryNodeCurveToMesh", Fill_Caps=True)
    col = _hsv(w, e("fract(t * 2)"), 0.75, 0.95)
    geo = w.store(geo, "Color", col, kind="FLOAT_COLOR")
    w.l(geo, c2m.inputs["Curve"])
    w.l(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    return _finish(w, c2m.outputs["Mesh"], _attr_col(w), "Knot", "G14_TorusKnot", smooth=True)


def _attr_col(w):
    return w.n("GeometryNodeInputNamedAttribute", {"data_type": "FLOAT_COLOR"}, Name="Color").outputs["Attribute"]


def build_g15():
    """Chladni plate, animated (2026-12-06): sand starts spread evenly and gathers on the nodal lines. A Simulation Zone
    steps every grain each frame by a random hop scaled by the plate's local amplitude |f|: where the plate swings the
    grains are thrown about, where it is still (the nodal lines) nothing moves them, so they collect there. A stylised
    model of the bouncing (no contact mechanics, no air); the mode shape f is the square plate's (n, m) mode."""
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end, sc.render.fps = 1, 97, 24
    ng, w = _new("GN_Chladni", [("N", "NodeSocketFloat", 3.0, 1.0, 9.0), ("M", "NodeSocketFloat", 5.0, 1.0, 9.0),
                                ("Sand", "NodeSocketFloat", 3000.0, 500.0, 6000.0), ("Line", "NodeSocketFloat", 0.08, 0.02, 0.25),
                                ("Hop", "NodeSocketFloat", 0.35, 0.05, 0.6)])
    plate = w.n("GeometryNodeMeshGrid", Size_X=3.96, Size_Y=3.96, Vertices_X=2, Vertices_Y=2)
    dist = w.n("GeometryNodeDistributePointsOnFaces", {"distribute_method": "RANDOM"}, Seed=3)
    w.l(plate.outputs["Mesh"], dist.inputs["Mesh"])
    w.l(Expr(w, {"s": w.i("Sand")})("s / 15.68"), dist.inputs["Density"])       # grains per square metre of the 3.96 m plate
    sim_in, sim_out = w.n("GeometryNodeSimulationInput"), w.n("GeometryNodeSimulationOutput")
    sim_in.pair_with_output(sim_out)
    w.l(dist.outputs["Points"], sim_in.inputs["Geometry"])
    x, y, _ = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    rnd = w.n("FunctionNodeRandomValue", {"data_type": "FLOAT_VECTOR"})
    rin = [sk for sk in rnd.inputs if sk.enabled]
    next(sk for sk in rin if sk.name == "Min").default_value = (-1.0, -1.0, 0.0)
    next(sk for sk in rin if sk.name == "Max").default_value = (1.0, 1.0, 0.0)
    w.l(w.n("GeometryNodeInputSceneTime").outputs["Frame"], next(sk for sk in rin if sk.name == "Seed"))   # new dice every frame
    rx, ry, _ = w.xyz(next(o for o in rnd.outputs if o.enabled))
    e = Expr(w, {"x": x, "y": y, "n": w.i("N"), "m": w.i("M"), "hop": w.i("Hop"), "rx": rx, "ry": ry})
    e.let(X="(x / 4 + 0.5) * pi", Y="(y / 4 + 0.5) * pi")
    e.let(f="cos(n * X) * cos(m * Y) - cos(m * X) * cos(n * Y)")       # the square plate's (n, m) mode, free edges
    e.let(a="hop * abs(f) / 2")                                          # hop length follows the local amplitude
    sp = w.n("GeometryNodeSetPosition")
    w.l(sim_in.outputs["Geometry"], sp.inputs["Geometry"])
    w.l(w.comb(e("max(-1.97, min(1.97, x + a * rx))"), e("max(-1.97, min(1.97, y + a * ry))"), 0.0), sp.inputs["Position"])
    w.l(sp.outputs["Geometry"], sim_out.inputs["Geometry"])
    grain = w.n("GeometryNodeMeshCircle", {"fill_type": "NGON"}, Vertices=3, Radius=0.03)   # a grain is one small triangle
    inst = w.n("GeometryNodeInstanceOnPoints")
    w.l(sim_out.outputs["Geometry"], inst.inputs["Points"])
    w.l(grain.outputs["Mesh"], inst.inputs["Instance"])
    rot = w.n("FunctionNodeRandomValue", {"data_type": "FLOAT"})
    ro = [sk for sk in rot.inputs if sk.enabled]
    next(sk for sk in ro if sk.name == "Max").default_value = 6.283
    w.l(w.comb(0.0, 0.0, next(o for o in rot.outputs if o.enabled)), inst.inputs["Rotation"])
    real = w.n("GeometryNodeRealizeInstances")
    w.l(inst.outputs["Instances"], real.inputs["Geometry"])
    sand = w.n("GeometryNodeSetPosition", Offset=(0.0, 0.0, 0.62))
    w.l(real.outputs["Geometry"], sand.inputs["Geometry"])
    slab = w.n("GeometryNodeMeshCube", Size=(4.1, 4.1, 0.08))
    sp2 = w.n("GeometryNodeSetPosition", Offset=(0.0, 0.0, 0.56))
    w.l(slab.outputs["Mesh"], sp2.inputs["Geometry"])
    stem = w.n("GeometryNodeMeshCylinder", Radius=0.06, Depth=0.56)
    sp3 = w.n("GeometryNodeSetPosition", Offset=(0.0, 0.0, 0.28))
    w.l(stem.outputs["Mesh"], sp3.inputs["Geometry"])
    j = w.n("GeometryNodeJoinGeometry")
    zz = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])[2]
    for g in (sand.outputs["Geometry"], sp2.outputs["Geometry"], sp3.outputs["Geometry"]):
        w.l(g, j.inputs["Geometry"])
    e2 = Expr(w, {"z": zz})
    col = _hsv(w, e2("0.62 - 0.5 * gt(z, 0.61)"), e2("0.4 - 0.32 * gt(z, 0.61)"), e2("0.07 + 0.93 * gt(z, 0.61)"))   # blue-black plate, white sand
    return _finish(w, j.outputs["Geometry"], col, "Chladni", "G15_Chladni")


def build_g16():
    ng, w = _new("GN_Ripple", [("Wavelength", "NodeSocketFloat", 0.5, 0.15, 1.5), ("Separation", "NodeSocketFloat", 1.6, 0.0, 4.0),
                               ("Phase", "NodeSocketFloat", 0.0, 0.0, 6.283), ("Amplitude", "NodeSocketFloat", 0.12, 0.0, 0.4),
                               ("Resolution", "NodeSocketInt", 220, 60, 320)])
    geo, u, v = _grid_uv(w, w.i("Resolution"), w.i("Resolution"), -3.0, 3.0, -3.0, 3.0)
    e = Expr(w, {"x": u, "y": v, "lam": w.i("Wavelength"), "s": w.i("Separation"), "ph": w.i("Phase"), "A": w.i("Amplitude")})
    e.let(k="2 * pi / lam")
    e.let(r1="sqrt((x - s / 2) * (x - s / 2) + y * y) + 0.05", r2="sqrt((x + s / 2) * (x + s / 2) + y * y) + 0.05")
    e.let(h="A * (sin(k * r1 - ph) / sqrt(r1) + sin(k * r2 - ph) / sqrt(r2))")   # 2D waves fall off as 1/sqrt(r)
    env = e("abs(cos(k * (r1 - r2) / 2))")                                     # where the two agree (constructive)
    geo = _place(w, geo, u, v, e("h + 0.4"))
    col = _hsv(w, e("0.58 - 0.12 * env", env=env), 0.75, e("0.25 + 0.75 * env * env"))
    return _finish(w, geo, col, "Ripple", "G16_Ripple", smooth=True)


def build_g17():
    ng, w = _new("GN_Lorenz", [("Particles", "NodeSocketInt", 6000, 1000, 40000), ("Steps", "NodeSocketInt", 700, 100, 1500),
                               ("Rho", "NodeSocketFloat", 28.0, 10.0, 40.0), ("Sigma", "NodeSocketFloat", 10.0, 5.0, 15.0),
                               ("Beta", "NodeSocketFloat", 2.6667, 1.0, 4.0)])
    pts = w.n("GeometryNodePoints", Radius=0.02)
    w.l(w.i("Particles"), pts.inputs["Count"])
    rnd = w.n("FunctionNodeRandomValue", {"data_type": "FLOAT_VECTOR"}, Min=(-8.0, -8.0, 10.0), Max=(8.0, 8.0, 35.0), Seed=11)
    w.l(rnd.outputs["Value"], pts.inputs["Position"])
    ri, ro = w.n("GeometryNodeRepeatInput"), w.n("GeometryNodeRepeatOutput")
    ri.pair_with_output(ro)
    w.l(w.i("Steps"), ri.inputs["Iterations"])
    w.l(pts.outputs["Points"], ri.inputs["Geometry"])
    x, y, z = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e = Expr(w, {"x": x, "y": y, "z": z, "s": w.i("Sigma"), "r": w.i("Rho"), "b": w.i("Beta"), "h": 0.006})
    # midpoint (RK2): k1 = f(p); p' = p + h f(p + h/2 k1)
    e.let(ax="s * (y - x)", ay="x * (r - z) - y", az="x * y - b * z")
    e.let(mx="x + h / 2 * ax", my="y + h / 2 * ay", mz="z + h / 2 * az")
    sp = w.n("GeometryNodeSetPosition")
    w.l(ri.outputs["Geometry"], sp.inputs["Geometry"])
    w.l(w.comb(e("h * s * (my - mx)"), e("h * (mx * (r - mz) - my)"), e("h * (mx * my - b * mz)")), sp.inputs["Offset"])
    w.l(sp.outputs["Geometry"], ro.inputs["Geometry"])
    P = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e2 = Expr(w, {"x": P[0], "y": P[1], "z": P[2], "s": w.i("Sigma"), "r": w.i("Rho")})
    speed = e2("sqrt(s * s * (y - x) * (y - x) + (x * (r - z) - y) * (x * (r - z) - y)) / 120")
    col = _hsv(w, e2("0.62 - 0.55 * min(sp, 1)", sp=speed), 0.85, 1.0)
    geo = w.store(ro.outputs["Geometry"], "Color", col, kind="FLOAT_COLOR")
    sc_ = w.n("GeometryNodeSetPosition")
    w.l(geo, sc_.inputs["Geometry"])
    w.l(w.comb(e2("x * 0.09"), e2("y * 0.09"), e2("z * 0.09 - 0.6")), sc_.inputs["Position"])
    g = w.n("GeometryNodeMeshIcoSphere", Radius=0.018, Subdivisions=1)
    inst = w.n("GeometryNodeInstanceOnPoints")
    w.l(sc_.outputs["Geometry"], inst.inputs["Points"])
    w.l(g.outputs["Mesh"], inst.inputs["Instance"])
    real = w.n("GeometryNodeRealizeInstances")
    w.l(inst.outputs["Instances"], real.inputs["Geometry"])
    return _finish(w, real.outputs["Geometry"], _attr_col(w), "Lorenz", "G17_Lorenz")


def build_g18():
    ng, w = _new("GN_Klein", [("Radius", "NodeSocketFloat", 1.4, 0.6, 2.5), ("Twist", "NodeSocketFloat", 1.0, 0.0, 2.0)])
    geo, u, v = _grid_uv(w, 160, 48, 0.0, 2 * math.pi, 0.0, 2 * math.pi)
    e = Expr(w, {"u": u, "v": v, "R": w.i("Radius"), "tw": w.i("Twist")})
    e.let(c="R + cos(tw * u / 2) * sin(v) - sin(tw * u / 2) * sin(2 * v)")   # the figure-8 immersion
    X, Y = e("c * cos(u) * 0.8"), e("c * sin(u) * 0.8")
    Z = e("(sin(tw * u / 2) * sin(v) + cos(tw * u / 2) * sin(2 * v)) * 0.8 + 1.4")
    col = _hsv(w, e("fract(u / (2 * pi))"), e("0.5 + 0.4 * cos(v)"), 0.95)
    return _finish(w, _place(w, geo, X, Y, Z), col, "Klein", "G18_Klein", smooth=True)


def build_g19():
    ng, w = _new("GN_Tesseract", [("Angle XW", "NodeSocketFloat", 0.6, 0.0, 6.283), ("Angle YZ", "NodeSocketFloat", 0.35, 0.0, 6.283),
                                  ("Distance", "NodeSocketFloat", 3.0, 1.8, 6.0), ("Tube", "NodeSocketFloat", 0.035, 0.01, 0.08)])
    # 32 edges = 4 axes x 8 corners of the other three axes; each edge is two points of a Mesh Line, odd edges deleted
    sc = bpy.context.scene   # 2026-12-06: it turns. One full double rotation (xw and yz together) every 10 s, so the loop closes
    sc.frame_start, sc.frame_end, sc.render.fps = 1, 241, 24
    ml = w.n("GeometryNodeMeshLine", Count=64)
    idx = w.n("GeometryNodeInputIndex").outputs[0]
    fr = w.n("GeometryNodeInputSceneTime").outputs["Frame"]
    e = Expr(w, {"i": idx, "a0": w.i("Angle XW"), "b0": w.i("Angle YZ"), "D": w.i("Distance"), "fr": fr})
    e.let(spin="(fr - 1) / 240 * 2 * pi")
    e.let(aXW="a0 + spin", aYZ="b0 + spin")
    e.let(ed="floor(i / 2)", j="mod(i, 2)")
    e.let(a="mod(ed, 4)", rr="floor(ed / 4)")
    e.let(b0="mod(rr, 2)", b1="mod(floor(rr / 2), 2)", b2="mod(floor(rr / 4), 2)")
    # coordinate k is j on the edge's own axis, else the next unused bit: written out per axis with step functions
    e.let(isX="1 - min(abs(a - 0), 1)", isY="1 - min(abs(a - 1), 1)", isZ="1 - min(abs(a - 2), 1)", isW="1 - min(abs(a - 3), 1)")
    e.let(cx="isX * j + (1 - isX) * b0")
    e.let(cy="isY * j + isX * b0 + (isZ + isW) * b1")
    e.let(cz="isZ * j + (isX + isY) * b1 + isW * b2")
    e.let(cw="isW * j + (1 - isW) * b2")
    e.let(X0="2 * cx - 1", Y0="2 * cy - 1", Z0="2 * cz - 1", W0="2 * cw - 1")
    e.let(X1="X0 * cos(aXW) - W0 * sin(aXW)", W1="X0 * sin(aXW) + W0 * cos(aXW)")
    e.let(Y1="Y0 * cos(aYZ) - Z0 * sin(aYZ)", Z1="Y0 * sin(aYZ) + Z0 * cos(aYZ)")
    e.let(k="1.3 / (D - W1)")                                                # perspective from 4D: points with w near D swell
    geo = _place(w, ml.outputs["Mesh"], e("X1 * k"), e("Y1 * k"), e("Z1 * k + 1.5"))
    geo = w.store(geo, "w4", e("W1"))
    dl = w.n("GeometryNodeDeleteGeometry", {"domain": "EDGE"})
    w.l(geo, dl.inputs["Geometry"])
    ei = w.n("GeometryNodeInputIndex").outputs[0]
    w.l(Expr(w, {"e": ei})("mod(e, 2)"), dl.inputs["Selection"])
    m2c = w.n("GeometryNodeMeshToCurve")
    w.l(dl.outputs["Geometry"], m2c.inputs["Mesh"])
    prof = w.n("GeometryNodeCurvePrimitiveCircle", Resolution=8)
    w.l(w.i("Tube"), prof.inputs["Radius"])
    c2m = w.n("GeometryNodeCurveToMesh", Fill_Caps=True)
    w.l(m2c.outputs["Curve"], c2m.inputs["Curve"])
    w.l(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    hub = w.n("GeometryNodeMeshIcoSphere", Radius=0.075, Subdivisions=2)
    merge = w.n("GeometryNodeMergeByDistance", Distance=0.001)   # each corner is the end of four edges: one hub, not four
    w.l(dl.outputs["Geometry"], merge.inputs["Geometry"])
    inst = w.n("GeometryNodeInstanceOnPoints")
    w.l(merge.outputs["Geometry"], inst.inputs["Points"])
    w.l(hub.outputs["Mesh"], inst.inputs["Instance"])
    real = w.n("GeometryNodeRealizeInstances")
    w.l(inst.outputs["Instances"], real.inputs["Geometry"])
    j = w.n("GeometryNodeJoinGeometry")
    w.l(c2m.outputs["Mesh"], j.inputs["Geometry"])
    w.l(real.outputs["Geometry"], j.inputs["Geometry"])
    col = _hsv(w, Expr(w, {"q": w.attr("w4")})("0.55 + 0.25 * q"), 0.8, 1.0)
    return _finish(w, j.outputs["Geometry"], col, "Tesseract", "G19_Tesseract", smooth=True)


def build_g20():
    ng, w = _new("GN_Dome", [("Frequency", "NodeSocketInt", 3, 1, 4), ("Radius", "NodeSocketFloat", 2.0, 1.0, 3.0),
                             ("Strut", "NodeSocketFloat", 0.03, 0.01, 0.08), ("Cut", "NodeSocketFloat", -0.05, -0.6, 0.6)])
    ico = w.n("GeometryNodeMeshIcoSphere")
    w.l(w.i("Radius"), ico.inputs["Radius"])
    w.l(w.i("Frequency"), ico.inputs["Subdivisions"])
    z = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])[2]
    below = Expr(w, {"z": z, "R": w.i("Radius"), "c": w.i("Cut")})("lt(z, c * R)")
    dl = w.n("GeometryNodeDeleteGeometry", {"domain": "POINT"})
    w.l(ico.outputs["Mesh"], dl.inputs["Geometry"])
    w.l(below, dl.inputs["Selection"])
    m2c = w.n("GeometryNodeMeshToCurve")
    w.l(dl.outputs["Geometry"], m2c.inputs["Mesh"])
    prof = w.n("GeometryNodeCurvePrimitiveCircle", Resolution=8)
    w.l(w.i("Strut"), prof.inputs["Radius"])
    c2m = w.n("GeometryNodeCurveToMesh")
    w.l(m2c.outputs["Curve"], c2m.inputs["Curve"])
    w.l(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    hub = w.n("GeometryNodeMeshIcoSphere", Radius=0.07, Subdivisions=1)
    inst = w.n("GeometryNodeInstanceOnPoints")
    w.l(dl.outputs["Geometry"], inst.inputs["Points"])
    w.l(hub.outputs["Mesh"], inst.inputs["Instance"])
    real = w.n("GeometryNodeRealizeInstances")
    w.l(inst.outputs["Instances"], real.inputs["Geometry"])
    j = w.n("GeometryNodeJoinGeometry")
    w.l(c2m.outputs["Mesh"], j.inputs["Geometry"])
    w.l(real.outputs["Geometry"], j.inputs["Geometry"])
    P = w.xyz(w.n("GeometryNodeInputPosition").outputs[0])
    e = Expr(w, {"x": P[0], "y": P[1], "z": P[2], "R": w.i("Radius")})
    col = _hsv(w, e("0.08 + 0.5 * z / R"), 0.55, e("0.6 + 0.4 * z / R"))
    geo = _place(w, j.outputs["Geometry"], P[0], P[1], e("z + 0.02"))
    return _finish(w, geo, col, "Dome", "G20_Dome")


def build_g21():
    ng, w = _new("GN_Harmonograph", [("Ratio", "NodeSocketFloat", 1.505, 1.0, 3.0), ("Damping", "NodeSocketFloat", 0.012, 0.0, 0.05),
                                     ("Phase", "NodeSocketFloat", 1.2, 0.0, 6.283), ("Turns", "NodeSocketFloat", 90.0, 20.0, 160.0)])
    line = w.n("GeometryNodeCurvePrimitiveLine", Start=(0, 0, 0), End=(1, 0, 0))
    rs = w.n("GeometryNodeResampleCurve", Count=6000)
    w.l(line.outputs["Curve"], rs.inputs["Curve"])
    t0 = w.n("GeometryNodeSplineParameter").outputs["Factor"]
    e = Expr(w, {"u": t0, "fr": w.i("Ratio"), "d": w.i("Damping"), "ph": w.i("Phase"), "N": w.i("Turns")})
    e.let(t="u * N")
    e.let(dmp="exp(-d * t)")
    X = e("1.6 * dmp * (sin(t + ph) + 0.5 * sin(fr * t + 2 * ph))")
    Y = e("1.6 * dmp * (sin(fr * 1.003 * t) + 0.5 * sin(t * 0.997 + ph / 3))")
    geo = _place(w, rs.outputs["Curve"], X, Y, e("0.05 + 1.2 * (1 - u) + 0.3"))
    col = _hsv(w, e("fract(0.55 + u * 0.7)"), 0.8, e("0.35 + 0.65 * dmp"))
    geo = w.store(geo, "Color", col, kind="FLOAT_COLOR")
    prof = w.n("GeometryNodeCurvePrimitiveQuadrilateral", Width=0.035, Height=0.01)
    c2m = w.n("GeometryNodeCurveToMesh")
    w.l(geo, c2m.inputs["Curve"])
    w.l(prof.outputs["Curve"], c2m.inputs["Profile Curve"])
    return _finish(w, c2m.outputs["Mesh"], _attr_col(w), "Harmonograph", "G21_Harmonograph")


def build_g22():
    ng, w = _new("GN_Supershape", [("M", "NodeSocketFloat", 7.0, 0.0, 20.0), ("N1", "NodeSocketFloat", 0.2, 0.05, 5.0),
                                   ("N2", "NodeSocketFloat", 1.7, 0.1, 5.0), ("N3", "NodeSocketFloat", 1.7, 0.1, 5.0),
                                   ("M2", "NodeSocketFloat", 3.0, 0.0, 20.0)])
    geo, th, ph = _grid_uv(w, 220, 110, -math.pi, math.pi, -math.pi / 2, math.pi / 2)
    e = Expr(w, {"th": th, "ph": ph, "m": w.i("M"), "n1": w.i("N1"), "n2": w.i("N2"), "n3": w.i("N3"), "m2": w.i("M2")})
    # r(a) = (|cos(m a / 4)|^n2 + |sin(m a / 4)|^n3)^(-1/n1)
    e.let(r1="pow(pow(abs(cos(m * th / 4)) + 0.000001, n2) + pow(abs(sin(m * th / 4)) + 0.000001, n3), -1 / n1)")
    e.let(r2="pow(pow(abs(cos(m2 * ph / 4)) + 0.000001, n2) + pow(abs(sin(m2 * ph / 4)) + 0.000001, n3), -1 / n1)")
    e.let(s="1.0 / max(max(r1, r2), 1)")
    X, Y = e("r1 * cos(th) * r2 * cos(ph) * s * 1.6"), e("r1 * sin(th) * r2 * cos(ph) * s * 1.6")
    Z = e("r2 * sin(ph) * s * 1.6 + 1.7")
    col = _hsv(w, e("fract(0.9 + r1 * 0.25)"), 0.7, e("0.5 + 0.5 * r2 / max(r2, 1)"))
    return _finish(w, _place(w, geo, X, Y, Z), col, "Supershape", "G22_Supershape", smooth=True)


def build_g23():
    ng, w = _new("GN_Orbital", [("m", "NodeSocketInt", 2, 0, 4), ("Scale", "NodeSocketFloat", 2.4, 1.0, 4.0)])
    geo, th, ph = _grid_uv(w, 200, 120, 0.0, 2 * math.pi, 0.0, math.pi)
    e = Expr(w, {"phi": th, "th": ph, "m": w.i("m"), "S": w.i("Scale")})
    e.let(x="cos(th)", s="sin(th)")
    # associated Legendre P_4^m(x), unnormalised; the shape is what matters, the Scale input sizes it
    e.let(P0="(35 * x*x*x*x - 30 * x*x + 3) / 8", P1="s * (7 * x*x*x - 3 * x) * 0.8", P2="s*s * (7 * x*x - 1) * 0.6",
          P3="s*s*s * x * 1.6", P4="s*s*s*s * 1.1")
    e.let(w0="1 - min(abs(m - 0), 1)", w1="1 - min(abs(m - 1), 1)", w2="1 - min(abs(m - 2), 1)", w3="1 - min(abs(m - 3), 1)", w4="1 - min(abs(m - 4), 1)")
    e.let(Y="(w0 * P0 + w1 * P1 + w2 * P2 + w3 * P3 + w4 * P4) * cos(m * phi)")
    e.let(r="abs(Y) * S")
    X, Yp, Z = e("r * s * cos(phi)"), e("r * s * sin(phi)"), e("r * x + 1.7")
    col = _hsv(w, e("0.02 + 0.56 * gt(Y, 0)"), 0.75, e("0.45 + 0.55 * min(r / S, 1)"))
    return _finish(w, _place(w, geo, X, Yp, Z), col, "Orbital", "G23_Orbital", smooth=True)


BUILDERS = {"G12": build_g12, "G13": build_g13, "G14": build_g14, "G15": build_g15, "G16": build_g16, "G17": build_g17,
            "G18": build_g18, "G19": build_g19, "G20": build_g20, "G21": build_g21, "G22": build_g22, "G23": build_g23}
TITLES = {"G12": "gyroid lattice (Volume Cube -> Volume to Mesh)", "G13": "seashell (Raup's model)", "G14": "torus knot (p, q)",
          "G15": "Chladni plate (sand gathers on the nodal lines)", "G16": "ripple tank (two-source interference)",
          "G17": "Lorenz attractor (Repeat Zone, RK2, 6k particles)", "G18": "Klein bottle (figure-8 immersion)",
          "G19": "tesseract (turning in 4D, projected)", "G20": "Fuller: geodesic truss + six-strut tensegrity", "G21": "harmonograph (four damped pendulums)",
          "G22": "supershape (Gielis superformula)", "G23": "orbital (spherical harmonic Y_4^m)"}
