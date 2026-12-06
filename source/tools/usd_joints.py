"""Witness 26's writer and reader: a pendulum scene as a UsdPhysics twin, written by pxr and read back by OpenUSD's
own physics parser (UsdPhysics.LoadUsdPhysicsFromRange, the reference parser engines integrating UsdPhysics use).

stdin: {"base": <x3d.nVidia stage .usda>, "out": <twin .usda path>, "g": m/s^2,
        "bodies": [{"def": X3D DEF, "mass": kg, "com": [x, y, z] body-local, "radius": m, "omega_z": rad/s}],
        "joints": [{"name": ..., "body0": DEF or null (world), "body1": DEF}]}   each joint's pivot is body1's origin
The twin layer sublayers the stage and adds: a PhysicsScene (gravity), RigidBodyAPI + MassAPI on each body, a
PhysicsRevoluteJoint per joint (axis Z, both joint frames on the pivot), and each body's start pose as a default
value, which is stronger than the stage's keyframes: the twin starts where the keys start and then belongs to the
physics engine. The stage file itself is not changed. Then the twin is opened fresh and parsed; the parsed bodies,
joints and gravity (and the MassAPI values, which the parser leaves to the engine) are printed as JSON for MuJoCo.
"""
import json
import math
import os
import sys
import time

from pxr import Gf, Sdf, Usd, UsdGeom, UsdPhysics, UsdValidation


def main():
    q = json.loads(sys.stdin.read())
    t0 = time.time()
    base, out = q["base"], q["out"]
    layer = Sdf.Layer.CreateNew(out)
    layer.subLayerPaths.append(os.path.relpath(base, os.path.dirname(out)))
    stage = Usd.Stage.Open(layer)
    stage.SetEditTarget(stage.GetRootLayer())
    bl = Sdf.Layer.FindOrOpen(base)   # the time range lives on the stage's own root layer, now our sublayer: carry it up
    start = bl.startTimeCode if bl.HasStartTimeCode() else 0.0
    if bl.HasStartTimeCode():
        layer.startTimeCode, layer.endTimeCode = bl.startTimeCode, bl.endTimeCode
    if bl.HasTimeCodesPerSecond():
        layer.timeCodesPerSecond = bl.timeCodesPerSecond
    layer.defaultPrim = bl.defaultPrim
    bs = Usd.Stage.Open(bl)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.GetStageUpAxis(bs))
    UsdGeom.SetStageMetersPerUnit(stage, UsdGeom.GetStageMetersPerUnit(bs))
    by_def = {}
    for p in stage.Traverse():
        d = (p.GetCustomData() or {}).get("x3d_DEF")
        if d and p.IsA(UsdGeom.Xformable) and d not in by_def:
            by_def[d] = p
    xc = UsdGeom.XformCache(Usd.TimeCode(start))
    world = {}
    missing = []
    # freeze every body at its start pose (local transform at the first key, as a default: stronger than the keys)
    for b in q["bodies"]:
        p = by_def.get(b["def"])
        if p is None:
            missing.append(b["def"])
            continue
        world[b["def"]] = xc.GetLocalToWorldTransform(p)
        for op in UsdGeom.Xformable(p).GetOrderedXformOps():
            a = op.GetAttr()
            if a.GetNumTimeSamples():
                v = a.Get(Usd.TimeCode(start))
                if b.get("start_rot_z") and op.GetOpType() == UsdGeom.XformOp.TypeTransform:   # released from rest at the keys' turning point
                    v = Gf.Matrix4d().SetRotate(Gf.Rotation(Gf.Vec3d(0, 0, 1), math.degrees(b["start_rot_z"]))) * v
                a.Set(v)
        if b.get("start_rot_z"):
            world[b["def"]] = UsdGeom.XformCache(Usd.TimeCode(start)).GetLocalToWorldTransform(p)
    if missing:
        print(json.dumps({"ok": False, "error": "bodies not found in the stage: " + ", ".join(missing[:5])}))
        return
    scene = UsdPhysics.Scene.Define(stage, "/PhysicsTwin/Scene")
    up = UsdGeom.GetStageUpAxis(stage)
    scene.CreateGravityDirectionAttr(Gf.Vec3f(0, -1, 0) if up == UsdGeom.Tokens.y else Gf.Vec3f(0, 0, -1))
    scene.CreateGravityMagnitudeAttr(float(q["g"]))
    for b in q["bodies"]:
        p = by_def[b["def"]]
        rb = UsdPhysics.RigidBodyAPI.Apply(p)
        rb.CreateVelocityAttr(Gf.Vec3f(0, 0, 0))
        rb.CreateAngularVelocityAttr(Gf.Vec3f(0, 0, math.degrees(b.get("omega_z", 0.0))))   # UsdPhysics: degrees per second
        m = UsdPhysics.MassAPI.Apply(p)
        m.CreateMassAttr(float(b["mass"]))
        m.CreateCenterOfMassAttr(Gf.Vec3f(*b["com"]))
        i = 0.4 * b["mass"] * b["radius"] ** 2   # a solid sphere bob about its own centre
        m.CreateDiagonalInertiaAttr(Gf.Vec3f(i, i, i))
        m.CreatePrincipalAxesAttr(Gf.Quatf(1, 0, 0, 0))
    meet = 0.0
    for j in q["joints"]:
        jp = UsdPhysics.RevoluteJoint.Define(stage, "/PhysicsTwin/Joints/" + j["name"])
        w1 = world[j["body1"]]
        pivot = w1.ExtractTranslation()
        r1 = w1.ExtractRotationQuat().GetNormalized()
        if j.get("body0"):
            w0 = world[j["body0"]]
            jp.CreateBody0Rel().SetTargets([by_def[j["body0"]].GetPath()])
            lp0 = w0.GetInverse().Transform(pivot)
            r0 = w0.ExtractRotationQuat().GetNormalized()
            lr0 = Gf.Quatd(1, 0, 0, 0)   # the joint frame is body0's frame at the pivot ...
            frame_rot = r0
        else:
            lp0, lr0, frame_rot = pivot, Gf.Quatd(1, 0, 0, 0), Gf.Quatd(1, 0, 0, 0)   # ... or the world's
        jp.CreateBody1Rel().SetTargets([by_def[j["body1"]].GetPath()])
        lr1 = (r1.GetInverse() * frame_rot).GetNormalized()   # ... and body1's frame turned onto it, so the frames coincide
        if q.get("pivot_shift") and j is q["joints"][0]:   # control 26c: one pivot moved, the frames no longer meet
            lp0 = Gf.Vec3d(*lp0) + Gf.Vec3d(*q["pivot_shift"])
        jp.CreateLocalPos0Attr(Gf.Vec3f(*lp0))
        jp.CreateLocalRot0Attr(Gf.Quatf(lr0))
        jp.CreateLocalPos1Attr(Gf.Vec3f(0, 0, 0))
        jp.CreateLocalRot1Attr(Gf.Quatf(lr1))
        jp.CreateAxisAttr(UsdPhysics.Tokens.z)
        a = (world[j["body0"]].Transform(Gf.Vec3d(*lp0)) if j.get("body0") else Gf.Vec3d(*lp0))
        meet = max(meet, (a - pivot).GetLength())
    layer.Save()
    write_ms = round((time.time() - t0) * 1000)

    # ---- read back: a fresh stage on the saved twin, parsed by OpenUSD's physics parser ----
    t1 = time.time()
    st = Usd.Stage.Open(out)
    res = UsdPhysics.LoadUsdPhysicsFromRange(st, [Sdf.Path("/")])
    kinds = {str(k).split(".")[-1]: len(v[0]) for k, v in res.items()}
    scenes = res.get(UsdPhysics.ObjectType.Scene, ([], []))
    bodies_ = res.get(UsdPhysics.ObjectType.RigidBody, ([], []))
    joints_ = res.get(UsdPhysics.ObjectType.RevoluteJoint, ([], []))
    sd = scenes[1][0]
    g = sd.gravityMagnitude * sd.gravityDirection
    B = {}
    for path, d in zip(*bodies_):
        prim = st.GetPrimAtPath(path)
        m = UsdPhysics.MassAPI(prim)
        com_l = m.GetCenterOfMassAttr().Get()
        rot = Gf.Rotation(d.rotation)
        com_w = Gf.Vec3d(d.position) + rot.TransformDir(Gf.Vec3d(com_l))
        B[str(path)] = {"pos": list(d.position), "com": list(com_w), "mass": m.GetMassAttr().Get(), "inertia": list(m.GetDiagonalInertiaAttr().Get()),
                        "w": list(d.angularVelocity), "def": (prim.GetCustomData() or {}).get("x3d_DEF")}
    J = []
    for path, d in zip(*joints_):
        b0, b1 = str(d.body0) if d.body0 and not d.body0.isEmpty else None, str(d.body1)
        p0 = Gf.Vec3d(d.localPose0Position)
        piv = Gf.Vec3d(B[b0]["pos"]) + Gf.Rotation(_rot_of(res, b0)).TransformDir(p0) if b0 else p0
        J.append({"path": str(path), "body0": b0, "body1": b1, "axis": str(d.axis), "pivot": list(piv)})
    # validators on the twin
    vals = UsdValidation.ValidationRegistry().GetOrLoadAllValidators()
    errs = UsdValidation.ValidationContext(vals).Validate(st)
    errors = [str(e.GetMessage())[:200] for e in errs if "Error" in str(e.GetType())]
    print(json.dumps({"ok": True, "twin": os.path.basename(out), "write_ms": write_ms, "read_ms": round((time.time() - t1) * 1000),
                      "parsed": kinds, "gravity": list(g), "bodies": B, "joints": J, "frames_meet": meet,
                      "validators": len(vals), "errors": errors, "warnings": sum(1 for e in errs if "Warn" in str(e.GetType())),
                      "usd": ".".join(map(str, Usd.GetVersion())), "parser": "UsdPhysics.LoadUsdPhysicsFromRange"}))


def _rot_of(res, path):
    for p, d in zip(*res.get(UsdPhysics.ObjectType.RigidBody, ([], []))):
        if str(p) == path:
            return d.rotation
    return Gf.Quatf(1, 0, 0, 0)


if __name__ == "__main__":
    main()
