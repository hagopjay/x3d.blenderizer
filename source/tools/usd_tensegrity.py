"""Witness 27's writer and reader: G20's six-strut tensegrity as a UsdPhysics twin, written by pxr over x3d.nVidia's
stage of the Blender export, then read back by OpenUSD's own physics parser (UsdPhysics.LoadUsdPhysicsFromRange).

stdin: {"base": <stage .usda>, "out": <twin .usda>, "g": m/s^2, "half_mass": kg, "radius": m, "k_cable": N/m,
        "tension": N (cable prestress), "k_strut": N/m, "damp": ..., "short": {"cable": i, "by": fraction} (control)}

Nothing about the tensegrity is handed over except the half-strut DEF names' pattern (OB_G20_S<k>a / b). The writer
finds every half on the stage, takes its outer node from the half's own frame (local +Z, half its length, which it
measures from the prim's points), pairs halves into struts, and finds the 24 cables as the node pairs at the cable
distance (each node's four nearest non-strut neighbours). It then authors, all in standard UsdPhysics:
  * PhysicsScene with gravity; a static ground (Cube, CollisionAPI) under the stage's lowest point
  * RigidBodyAPI + MassAPI on each half; CollisionAPI on each half (the parser reports its mesh shape)
  * PrismaticJoint between a strut's halves along the strut, with DriveAPI "linear" (stiffness, damping, target 0):
    the drive is a spring inside the strut, so its travel measures the strut's compression
  * DistanceJoint per cable, maxDistance = rest length (prestress: rest = length - tension / k). UsdPhysics has no
    spring on a distance joint; PhysX's PhysxPhysicsDistanceJointAPI does. Its attributes are authored by name
    (PhysxSchema is not in this pxr build, so they are not validated here) and also read back by name.
"""
import itertools
import json
import os
import sys
import time

from pxr import Gf, Sdf, Usd, UsdGeom, UsdPhysics, UsdValidation

PHX = "physxPhysicsDistanceJoint:"


def main():
    q = json.loads(sys.stdin.read())
    t0 = time.time()
    base, out = q["base"], q["out"]
    layer = Sdf.Layer.CreateNew(out)
    layer.subLayerPaths.append(os.path.relpath(base, os.path.dirname(out)))
    stage = Usd.Stage.Open(layer)
    stage.SetEditTarget(stage.GetRootLayer())
    bl = Sdf.Layer.FindOrOpen(base)
    layer.defaultPrim = bl.defaultPrim
    bs = Usd.Stage.Open(bl)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.GetStageUpAxis(bs))
    UsdGeom.SetStageMetersPerUnit(stage, UsdGeom.GetStageMetersPerUnit(bs))
    up = UsdGeom.GetStageUpAxis(stage)
    upv = Gf.Vec3d(0, 1, 0) if up == UsdGeom.Tokens.y else Gf.Vec3d(0, 0, 1)

    halves = {}
    for p in stage.Traverse():
        d = (p.GetCustomData() or {}).get("x3d_DEF") or ""
        if d.startswith("OB_G20_S") and d[-1] in "ab" and p.IsA(UsdGeom.Xformable) and d not in halves:
            halves[d] = p
    if len(halves) != 12:
        print(json.dumps({"ok": False, "error": "expected 12 half-struts on the stage, found %d" % len(halves)}))
        return
    xc = UsdGeom.XformCache(Usd.TimeCode.Default())
    info = {}
    for d, p in sorted(halves.items()):
        # the half's length along its own +Z, measured from its mesh points (the cap sphere pokes out past the node)
        zs = []
        for m in Usd.PrimRange(p):
            if m.IsA(UsdGeom.Mesh):
                rel = xc.GetLocalToWorldTransform(m) * xc.GetLocalToWorldTransform(p).GetInverse()
                zs += [rel.Transform(Gf.Vec3d(v))[2] for v in UsdGeom.Mesh(m).GetPointsAttr().Get()]
        W = xc.GetLocalToWorldTransform(p)
        # the cylinder runs -h..+h; the cap sphere (radius 1.9 r) is centred on +h, so h = (max - cap) and min = -h
        h = -min(zs)
        info[d] = {"prim": p, "W": W, "h": h, "node": W.Transform(Gf.Vec3d(0, 0, h)), "inner": W.Transform(Gf.Vec3d(0, 0, -h))}
    struts = sorted({d[:-1] for d in halves})
    nodes = [d for s in struts for d in (s + "a", s + "b")]
    P = [info[d]["node"] for d in nodes]
    strut_pairs = {(2 * i, 2 * i + 1) for i in range(len(struts))}
    dist = {(i, j): (P[i] - P[j]).GetLength() for i, j in itertools.combinations(range(12), 2) if (i, j) not in strut_pairs}
    # the cables: the 24 pairs (12 nodes x 4 / 2) at one common length. Not "each node's four nearest": the gap between
    # the ends of two parallel struts is shorter than a cable and is not one (the first draft took those four too)
    runs, cur = [], []
    for k, v in sorted(dist.items(), key=lambda kv: kv[1]):   # runs of lengths within 1 mm of the run's first
        if cur and v - cur[0][1] > 1e-3:
            runs.append(cur)
            cur = []
        cur.append((k, v))
    runs.append(cur)
    cab = next(({k for k, _ in r} for r in runs if len(r) == 24), None)
    if cab is None:
        print(json.dumps({"ok": False, "error": "no set of 24 equal-length node pairs: not the six-strut tensegrity"}))
        return
    cables = sorted(cab)

    scene = UsdPhysics.Scene.Define(stage, "/PhysicsTwin/Scene")
    scene.CreateGravityDirectionAttr(Gf.Vec3f(*(-upv)))
    scene.CreateGravityMagnitudeAttr(float(q["g"]))
    gp = UsdGeom.Cube.Define(stage, "/PhysicsTwin/Ground")
    gp.CreateSizeAttr(1.0)
    gx = UsdGeom.Xformable(gp)
    gx.AddTranslateOp().Set(upv * (-0.5 * 0.02 + 0.0))   # the stage's ground disc is at height 0: a 2 cm slab just under it
    gx.AddScaleOp().Set(Gf.Vec3f(*(Gf.Vec3d(8, 8, 8) - upv * 7.98)))
    UsdPhysics.CollisionAPI.Apply(gp.GetPrim())
    for d in nodes:
        p = info[d]["prim"]
        rb = UsdPhysics.RigidBodyAPI.Apply(p)
        rb.CreateVelocityAttr(Gf.Vec3f(0, 0, 0))
        rb.CreateAngularVelocityAttr(Gf.Vec3f(0, 0, 0))
        m = UsdPhysics.MassAPI.Apply(p)
        m.CreateMassAttr(float(q["half_mass"]))
        m.CreateCenterOfMassAttr(Gf.Vec3f(0, 0, 0))
        h, r = info[d]["h"], q["radius"]
        ia = 0.5 * q["half_mass"] * r * r
        it = q["half_mass"] * (3 * r * r + (2 * h) ** 2) / 12
        m.CreateDiagonalInertiaAttr(Gf.Vec3f(it, it, ia))
        m.CreatePrincipalAxesAttr(Gf.Quatf(1, 0, 0, 0))
        UsdPhysics.CollisionAPI.Apply(p)
        for mp in Usd.PrimRange(p):
            if mp.IsA(UsdGeom.Mesh):
                UsdPhysics.MeshCollisionAPI.Apply(mp).CreateApproximationAttr(UsdPhysics.Tokens.convexHull)
    for s in struts:
        a, b = info[s + "a"], info[s + "b"]
        j = UsdPhysics.PrismaticJoint.Define(stage, "/PhysicsTwin/Struts/" + s.replace("OB_", ""))
        j.CreateBody0Rel().SetTargets([a["prim"].GetPath()])
        j.CreateBody1Rel().SetTargets([b["prim"].GetPath()])
        mid = (a["inner"] + b["inner"]) / 2
        r0 = a["W"].ExtractRotationQuat().GetNormalized()
        r1 = b["W"].ExtractRotationQuat().GetNormalized()
        j.CreateLocalPos0Attr(Gf.Vec3f(*a["W"].GetInverse().Transform(mid)))
        j.CreateLocalRot0Attr(Gf.Quatf(Gf.Quatd(1, 0, 0, 0)))
        j.CreateLocalPos1Attr(Gf.Vec3f(*b["W"].GetInverse().Transform(mid)))
        j.CreateLocalRot1Attr(Gf.Quatf((r1.GetInverse() * r0).GetNormalized()))
        j.CreateAxisAttr(UsdPhysics.Tokens.z)
        dr = UsdPhysics.DriveAPI.Apply(j.GetPrim(), UsdPhysics.Tokens.linear)
        dr.CreateTypeAttr(UsdPhysics.Tokens.force)
        dr.CreateStiffnessAttr(float(q["k_strut"]))
        dr.CreateDampingAttr(float(q["damp"]) * 20)
        dr.CreateTargetPositionAttr(0.0)
    rests = []
    for k, (i, jn) in enumerate(cables):
        A, B = info[nodes[i]], info[nodes[jn]]
        L = (A["node"] - B["node"]).GetLength()
        rest = L - q["tension"] / q["k_cable"]
        if q.get("short") and q["short"].get("cable") == k:
            rest *= 1 - q["short"]["by"]
        rests.append(rest)
        dj = UsdPhysics.DistanceJoint.Define(stage, "/PhysicsTwin/Cables/C%02d" % k)
        dj.CreateBody0Rel().SetTargets([A["prim"].GetPath()])
        dj.CreateBody1Rel().SetTargets([B["prim"].GetPath()])
        dj.CreateLocalPos0Attr(Gf.Vec3f(0, 0, A["h"]))
        dj.CreateLocalPos1Attr(Gf.Vec3f(0, 0, B["h"]))
        dj.CreateMaxDistanceAttr(float(rest))
        pr = dj.GetPrim()
        pr.AddAppliedSchema("PhysxPhysicsDistanceJointAPI")
        pr.CreateAttribute(PHX + "springEnabled", Sdf.ValueTypeNames.Bool).Set(True)
        pr.CreateAttribute(PHX + "springStiffness", Sdf.ValueTypeNames.Float).Set(float(q["k_cable"]))
        pr.CreateAttribute(PHX + "springDamping", Sdf.ValueTypeNames.Float).Set(float(q["damp"]))
    layer.Save()
    write_ms = round((time.time() - t0) * 1000)

    # ---- read back: a fresh stage on the saved twin, parsed by OpenUSD's physics parser ----
    t1 = time.time()
    st = Usd.Stage.Open(out)
    res = UsdPhysics.LoadUsdPhysicsFromRange(st, [Sdf.Path("/")])
    kinds = {str(k).split(".")[-1]: len(v[0]) for k, v in res.items()}
    sd = res[UsdPhysics.ObjectType.Scene][1][0]
    B = {}
    for path, d in zip(*res.get(UsdPhysics.ObjectType.RigidBody, ([], []))):
        prim = st.GetPrimAtPath(path)
        m = UsdPhysics.MassAPI(prim)
        B[str(path)] = {"def": (prim.GetCustomData() or {}).get("x3d_DEF"), "pos": list(d.position), "rot": [d.rotation.GetReal(), *d.rotation.GetImaginary()],
                        "mass": m.GetMassAttr().Get(), "inertia": list(m.GetDiagonalInertiaAttr().Get()), "h": info.get((prim.GetCustomData() or {}).get("x3d_DEF"), {}).get("h")}
    PJ = []
    for path, d in zip(*res.get(UsdPhysics.ObjectType.PrismaticJoint, ([], []))):
        dv = d.drive   # the parser's JointDrive for the prismatic joint's linear drive
        drv = [{"stiffness": dv.stiffness, "damping": dv.damping, "target": dv.targetPosition, "enabled": dv.enabled}]
        PJ.append({"path": str(path), "body0": str(d.body0), "body1": str(d.body1), "axis": str(d.axis), "pos0": list(d.localPose0Position),
                   "rot0": [d.localPose0Orientation.GetReal(), *d.localPose0Orientation.GetImaginary()], "pos1": list(d.localPose1Position),
                   "rot1": [d.localPose1Orientation.GetReal(), *d.localPose1Orientation.GetImaginary()], "drive": drv[0]})
    DJ = []
    for path, d in zip(*res.get(UsdPhysics.ObjectType.DistanceJoint, ([], []))):
        pr = st.GetPrimAtPath(path)
        DJ.append({"path": str(path), "body0": str(d.body0), "body1": str(d.body1), "pos0": list(d.localPose0Position), "pos1": list(d.localPose1Position),
                   "max": d.limit.upper if d.maxEnabled else None, "min": d.limit.lower if d.minEnabled else None,
                   "k": pr.GetAttribute(PHX + "springStiffness").Get(), "c": pr.GetAttribute(PHX + "springDamping").Get()})
    vals = UsdValidation.ValidationRegistry().GetOrLoadAllValidators()
    errs = UsdValidation.ValidationContext(vals).Validate(st)
    errors = [str(e.GetMessage())[:200] for e in errs if "Error" in str(e.GetType())]
    print(json.dumps({"ok": True, "twin": os.path.basename(out), "write_ms": write_ms, "read_ms": round((time.time() - t1) * 1000), "parsed": kinds,
                      "gravity": list(sd.gravityMagnitude * sd.gravityDirection), "up": str(up), "bodies": B, "struts": PJ, "cables": DJ,
                      "ground_top": 0.0, "validators": len(vals), "errors": errors, "warnings": sum(1 for e in errs if "Warn" in str(e.GetType())),
                      "usd": ".".join(map(str, Usd.GetVersion())), "parser": "UsdPhysics.LoadUsdPhysicsFromRange"}))


if __name__ == "__main__":
    main()
