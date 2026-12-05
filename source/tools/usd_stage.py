"""Tile F's stage: real OpenUSD composition over x3d.nVidia's layer, and what the composed stage holds.

    python tools/usd_stage.py <base.usda> <source.x3d> <out-dir> <sha> [--corrupt]

x3d.nVidia translates the scene's geometry, looks, lights and keyframes into one layer (the base). X3D's
RigidBodyPhysics component has no place in that translator (it refuses the whole scene), so the hub strips it
before translating and this tool writes it again, as UsdPhysics, into a SEPARATE, stronger layer:

    <sha>.stage.usda   root: stage metadata only, subLayers = [physics, base]   (strongest first)
    <sha>.physics.usda over "World/OB_x" { RigidBodyAPI, MassAPI, CollisionAPI ... }   (only when the scene has physics)
    <sha>.usda         x3d.nVidia's translation, untouched

That split is USD's own idea (layers that each say a part, composed at load), which X3D has no counterpart for.
Then it opens the composed stage with pxr and reports the layer stack, the prim tree with applied schemas, every
property's time-sample count and which layers hold an opinion on it, and reads the physics back against the X3D
(witness 18). --corrupt swaps the masses of two dynamic bodies in the physics layer (control 18c must catch it).
Prints one JSON line."""
import json
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

import numpy as np
from pxr import Gf, Sdf, Usd, UsdGeom, UsdPhysics, UsdShade, UsdValidation, UsdVol, Vt

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "addon", "blenderizer_link"))
import spzlite  # noqa: E402  (the link's v2/v3 reader; no bpy needed)

base_path, x3d_path, out_dir, sha = sys.argv[1:5]
corrupt = "--corrupt" in sys.argv
SPZ = {}
for i, a in enumerate(sys.argv):
    if a == "--spz" and i + 1 < len(sys.argv):
        k, v = sys.argv[i + 1].split("=", 1); SPZ[k] = v
tag = ".corrupt" if corrupt else ""

def nums(s, d=None):
    if s is None:
        return d
    return [float(t) for t in re.split(r"[\s,]+", s.strip()) if t]

# ---------- X3D RigidBodyPhysics, as authored ----------
src = re.sub(r"<!DOCTYPE[^>]*>", "", open(x3d_path, encoding="utf-8").read())
root = ET.fromstring(src)
coll = next(root.iter("RigidBodyCollection"), None)
x3d_phys = None
if coll is not None:
    cc = coll.find("CollisionCollection")
    applied = re.findall(r'"([^"]+)"', cc.get("appliedParameters", "")) if cc is not None else []
    x3d_phys = {
        "gravity": nums(coll.get("gravity"), [0, -9.8, 0]), "iterations": int(float(coll.get("iterations", 10))),
        "enabled": coll.get("enabled", "true") != "false", "autoDisable": coll.get("autoDisable", "false") == "true",
        "contact": None if cc is None else {"applied": applied, "bounce": float(cc.get("bounce", 0)),
                                             "friction": nums(cc.get("frictionCoefficients"), [0, 0]),
                                             "minBounceSpeed": float(cc.get("minBounceSpeed", 0.1)), "softnessConstantForceMix": float(cc.get("softnessConstantForceMix", 0.0001))},
        "bodies": [],
    }
    # the standard link from a body to what it moves is a ROUTE  body.position(_changed) -> Transform.set_translation
    routes = {(r.get("fromNode"), r.get("fromField")): r.get("toNode") for r in root.iter("ROUTE")}
    for b in coll.iter("RigidBody"):
        name = b.get("DEF") or b.get("USE") or "?"
        shapes = b.findall("./CollidableShape")
        tris = 0
        for s in shapes:   # triangles in the collider: IndexedTriangleSet index / 3, or IndexedFaceSet polygons fanned
            its, ifs = s.find(".//IndexedTriangleSet"), s.find(".//IndexedFaceSet")
            if its is not None:
                tris += len(nums(its.get("index", ""), [])) // 3
            elif ifs is not None:
                n = 0
                for v in nums(ifs.get("coordIndex", ""), []) + [-1]:
                    if v < 0:
                        tris += max(0, n - 2); n = 0
                    else:
                        n += 1
        x3d_phys["bodies"].append({
            "name": name, "fixed": b.get("fixed", "false") == "true", "mass": float(b.get("mass", 1)),
            "position": nums(b.get("position"), [0, 0, 0]), "orientation": nums(b.get("orientation"), [0, 0, 1, 0]),
            "linearVelocity": nums(b.get("linearVelocity"), [0, 0, 0]), "angularVelocity": nums(b.get("angularVelocity"), [0, 0, 0]),
            "linearDamping": float(b.get("linearDampingFactor", 0.001)), "angularDamping": float(b.get("angularDampingFactor", 0.001)),
            "autoDamp": b.get("autoDamp", "false") == "true", "inertia": b.get("inertia"), "centerOfMass": b.get("centerOfMass"),
            "colliders": len(shapes), "colliderTriangles": tris,
            "routedTo": next((routes[(name, f)] for f in ("position", "position_changed", "orientation", "orientation_changed") if (name, f) in routes), None),
        })

# ---------- X3D 4.1 GaussianSplats (url to an allow-listed .spz), with the DEF of the Transform holding it ----------
parent = {c: p for p in root.iter() for c in p}
x3d_splats = []
for g in root.iter("GaussianSplats"):
    url = (re.findall(r'"([^"]+)"', g.get("url", "")) or [g.get("url", "").strip("'\" ")])[0]
    up = parent.get(g)
    x3d_splats.append({"def": g.get("DEF"), "url": url, "parent": up.get("DEF") if up is not None else None, "file": SPZ.get(url)})

# ---------- compose: root -> [physics, splats, base] ----------
base = Sdf.Layer.FindOrOpen(base_path)
root_path = os.path.join(out_dir, sha + tag + ".stage.usda")
phys_path = os.path.join(out_dir, sha + tag + ".physics.usda")
rl = Sdf.Layer.CreateNew(root_path) if not os.path.exists(root_path) else Sdf.Layer.FindOrOpen(root_path)
rl.Clear()
# stage metadata is read from the ROOT layer only: a sublayer's upAxis does not count, so it is copied up
for k in ("upAxis", "metersPerUnit", "startTimeCode", "endTimeCode", "timeCodesPerSecond", "framesPerSecond", "defaultPrim"):
    if base.pseudoRoot.HasInfo(k):
        rl.pseudoRoot.SetInfo(k, base.pseudoRoot.GetInfo(k))
rl.comment = "Blenderizer stage: composed from layers; strongest first"
subs = [os.path.relpath(os.path.abspath(base_path), os.path.abspath(out_dir))]   # sublayer paths resolve against the root layer
written = {}
splat_path = os.path.join(out_dir, sha + tag + ".splats.usdc")   # binary crate: 500k splats as text would be ~100 MB
if x3d_splats:
    sl = Sdf.Layer.CreateNew(splat_path) if not os.path.exists(splat_path) else Sdf.Layer.FindOrOpen(splat_path)
    sl.Clear()
    subs.insert(0, os.path.basename(splat_path))
if x3d_phys:
    pl = Sdf.Layer.CreateNew(phys_path) if not os.path.exists(phys_path) else Sdf.Layer.FindOrOpen(phys_path)
    pl.Clear()
    pl.comment = "X3D RigidBodyPhysics (stripped before x3d.nVidia, which refuses it) written as UsdPhysics by the Blenderizer hub"
    subs.insert(0, os.path.basename(phys_path))
rl.subLayerPaths = subs
rl.Save()

stage = Usd.Stage.Open(rl)
up = UsdGeom.GetStageUpAxis(stage)

def find_xform(body):
    """RigidBody -> the prim it moves: the ROUTE target if the scene routes it, else x3d-blender-io's naming (OB_<name>)."""
    want = [body["routedTo"]] if body["routedTo"] else []
    want += ["OB_" + body["name"], body["name"]]
    for p in stage.Traverse():
        d = p.GetCustomDataByKey("x3d_DEF")
        if d in want:
            return p, ("ROUTE " + body["routedTo"]) if body["routedTo"] == d else "name convention (RigidBody DEF X moves Transform DEF OB_X)"
    return None, "no prim"

if x3d_phys:
    stage.SetEditTarget(Usd.EditTarget(pl))
    if stage.GetDefaultPrim():
        stage.OverridePrim(stage.GetDefaultPrim().GetPath())   # an "over", so the physics layer never re-types World
    g = Gf.Vec3f(*x3d_phys["gravity"])
    scene = UsdPhysics.Scene.Define(stage, "/World/PhysicsScene")
    scene.CreateGravityMagnitudeAttr(float(g.GetLength()))
    scene.CreateGravityDirectionAttr(g.GetNormalized() if g.GetLength() > 0 else Gf.Vec3f(0, -1, 0))
    sp = scene.GetPrim()
    sp.CreateAttribute("x3d:iterations", Sdf.ValueTypeNames.Int, custom=True).Set(x3d_phys["iterations"])
    sp.CreateAttribute("x3d:enabled", Sdf.ValueTypeNames.Bool, custom=True).Set(x3d_phys["enabled"])
    mat = None
    if x3d_phys["contact"]:
        c = x3d_phys["contact"]
        UsdGeom.Scope.Define(stage, "/World/Physics")
        mat = UsdShade.Material.Define(stage, "/World/Physics/X3DContact")
        pm = UsdPhysics.MaterialAPI.Apply(mat.GetPrim())
        pm.CreateStaticFrictionAttr(float(c["friction"][0])); pm.CreateDynamicFrictionAttr(float(c["friction"][0]))
        pm.CreateRestitutionAttr(float(c["bounce"]))
    dyn = [b for b in x3d_phys["bodies"] if not b["fixed"]]
    swap = {dyn[0]["name"]: dyn[1]["mass"], dyn[1]["name"]: dyn[0]["mass"]} if corrupt and len(dyn) >= 2 else {}
    for b in x3d_phys["bodies"]:
        p, how = find_xform(b)
        written[b["name"]] = {"prim": str(p.GetPath()) if p else None, "how": how}
        if not p:
            continue
        o = stage.OverridePrim(p.GetPath())
        if not b["fixed"]:   # X3D fixed=true is a static collider: in UsdPhysics that is a collider with NO RigidBodyAPI
            rb = UsdPhysics.RigidBodyAPI.Apply(o)
            rb.CreateVelocityAttr(Gf.Vec3f(*b["linearVelocity"]))
            rb.CreateAngularVelocityAttr(Gf.Vec3f(*[math.degrees(v) for v in b["angularVelocity"]]))   # X3D rad/s, USD deg/s
            ma = UsdPhysics.MassAPI.Apply(o)
            ma.CreateMassAttr(float(swap.get(b["name"], b["mass"])))
            if b["centerOfMass"]:
                ma.CreateCenterOfMassAttr(Gf.Vec3f(*nums(b["centerOfMass"])))
            if b["inertia"]:   # X3D: a 3x3 matrix; UsdPhysics: diagonal + principal axes. Kept when diagonal only
                m = nums(b["inertia"])
                if len(m) == 9 and max(abs(m[i]) for i in (1, 2, 3, 5, 6, 7)) < 1e-12:
                    ma.CreateDiagonalInertiaAttr(Gf.Vec3f(m[0], m[4], m[8]))
            for k in ("linearDamping", "angularDamping"):   # core UsdPhysics has no damping (PhysX's schema does)
                o.CreateAttribute("x3d:" + k + "Factor", Sdf.ValueTypeNames.Float, custom=True).Set(b[k])
        meshes = [d for d in Usd.PrimRange(p) if d.IsA(UsdGeom.Mesh)]
        for m in meshes:
            mo = stage.OverridePrim(m.GetPath())
            UsdPhysics.CollisionAPI.Apply(mo)
            # X3D does not say how a triangle collider is approximated; PhysX needs a convex one for a moving mesh
            UsdPhysics.MeshCollisionAPI.Apply(mo).CreateApproximationAttr(UsdPhysics.Tokens.none if b["fixed"] else UsdPhysics.Tokens.convexHull)
            if mat:
                UsdShade.MaterialBindingAPI.Apply(mo).Bind(mat, UsdShade.Tokens.weakerThanDescendants, "physics")
        written[b["name"]]["colliders"] = len(meshes)
    pl.Save()

# ---------- splats: X3D GaussianSplats -> UsdVolParticleField3DGaussianSplat (OpenUSD 26.08) ----------
splat_check = None
if x3d_splats:
    stage.SetEditTarget(Usd.EditTarget(sl))
    rows, bad = [], []
    for g in x3d_splats:
        r = {"def": g["def"], "url": g["url"], "parent": g["parent"]}
        if not g["file"]:
            r["error"] = "no allow-listed file for " + g["url"]; bad.append(r["error"]); rows.append(r); continue
        c = spzlite.decode(open(g["file"], "rb").read(), full=True)
        host = next((p for p in stage.Traverse() if p.GetCustomDataByKey("x3d_DEF") == g["parent"]), None)
        if host is None:
            r["error"] = "no prim for Transform " + str(g["parent"]); bad.append(r["error"]); rows.append(r); continue
        path = host.GetPath().AppendChild(g["def"] or "Splats")
        gs = UsdVol.ParticleField3DGaussianSplat.Define(stage, path)
        P = c.positions.astype(np.float32)
        if corrupt:
            P = P + np.array([0.5, 0, 0], np.float32)   # control 19c: every splat moved 0.5 along x in the layer
        gs.CreatePositionsAttr(Vt.Vec3fArray.FromNumpy(P))
        q = c.rotations.astype(np.float32)   # x y z w, as X3D's GaussianSplats orders them
        gs.CreateOrientationsAttr(Vt.QuatfArray([Gf.Quatf(float(w), float(x), float(y), float(z)) for x, y, z, w in q]))
        gs.CreateScalesAttr(Vt.Vec3fArray.FromNumpy(c.scales.astype(np.float32)))   # linear standard deviations
        gs.CreateOpacitiesAttr(Vt.FloatArray.FromNumpy(c.opacities.astype(np.float32)))   # 0..1 after the sigmoid
        shc = np.concatenate([c.sh, c.sh_rest], 1).reshape(-1, 3).astype(np.float32)   # per splat: DC then the rest
        gs.CreateRadianceSphericalHarmonicsDegreeAttr(int(c.degree))   # the schema's fallback is 3: always authored
        gs.CreateRadianceSphericalHarmonicsCoefficientsAttr(Vt.Vec3fArray.FromNumpy(shc))
        gs.CreateExtentAttr(Vt.Vec3fArray([Gf.Vec3f(*P.min(0).tolist()), Gf.Vec3f(*P.max(0).tolist())]))
        prim = gs.GetPrim()
        prim.SetCustomDataByKey("x3d_DEF", g["def"] or ""); prim.SetCustomDataByKey("x3d_node", "GaussianSplats")
        prim.CreateAttribute("x3d:url", Sdf.ValueTypeNames.String, custom=True).Set(g["url"])
        r.update({"prim": str(path), "count": int(c.n), "degree": int(c.degree), "spzVersion": int(c.version)})
        rows.append(r)
    sl.Save()
    # read back from a FRESH open of the composed stage: what any USD reader would get
    rb = Usd.Stage.Open(rl.identifier)
    rng = np.random.default_rng(7)
    for r in rows:
        if "prim" not in r:
            continue
        g = next(x for x in x3d_splats if x["def"] == r["def"])
        c = spzlite.decode(open(g["file"], "rb").read(), full=True)
        gs = UsdVol.ParticleField3DGaussianSplat(rb.GetPrimAtPath(r["prim"]))
        P = np.asarray(gs.GetPositionsAttr().Get()); O = np.asarray(gs.GetOpacitiesAttr().Get()); Sc = np.asarray(gs.GetScalesAttr().Get())
        Q = gs.GetOrientationsAttr().Get(); deg = gs.GetRadianceSphericalHarmonicsDegreeAttr().Get()
        idx = rng.choice(c.n, min(2000, c.n), replace=False)
        q_err = max(min(np.abs(np.array([Q[i].GetImaginary()[0], Q[i].GetImaginary()[1], Q[i].GetImaginary()[2], Q[i].GetReal()]) - s * c.rotations[i]).max() for s in (1, -1)) for i in map(int, idx[:300]))
        med = [float(np.sort(P[:, k])[len(P) // 2]) for k in range(3)]
        med0 = [float(np.sort(c.positions[:, k])[c.n // 2]) for k in range(3)]
        r.update({"readCount": int(len(P)), "readDegree": int(deg), "posErr": float(np.abs(P[idx] - c.positions[idx]).max()),
                  "opacityErr": float(np.abs(O[idx] - c.opacities[idx]).max()), "scaleRelErr": float((np.abs(Sc[idx] - c.scales[idx]) / c.scales[idx]).max()),
                  "quatErr": float(q_err), "medianShift": float(max(abs(a - b) for a, b in zip(med, med0))),
                  "layer": [os.path.basename(x.layer.identifier) for x in rb.GetPrimAtPath(r["prim"]).GetAttribute("positions").GetPropertyStack(Usd.TimeCode.Default())]})
        ok = r["readCount"] == c.n and r["readDegree"] == c.degree and r["posErr"] < 1e-5 and r["opacityErr"] < 1e-6 and r["scaleRelErr"] < 1e-6 and r["quatErr"] < 1e-6
        if not ok:
            bad.append("%s: count %d/%d, degree %d/%d, worst position %.3g, quaternion %.3g" % (r["def"], r["readCount"], c.n, r["readDegree"], c.degree, r["posErr"], r["quatErr"]))
    splat_check = {"ok": not bad, "bad": bad, "rows": rows, "schema": "UsdVolParticleField3DGaussianSplat"}

# ---------- read back (witness 18) ----------
check = None
if x3d_phys:
    rows, bad = [], []
    gs = UsdPhysics.Scene(stage.GetPrimAtPath("/World/PhysicsScene"))
    g_usd = gs.GetGravityDirectionAttr().Get() * gs.GetGravityMagnitudeAttr().Get()
    g_err = max(abs(a - b) for a, b in zip(g_usd, x3d_phys["gravity"]))
    if g_err > 1e-5:
        bad.append("gravity")
    for b in x3d_phys["bodies"]:
        w = written[b["name"]]
        p = stage.GetPrimAtPath(w["prim"]) if w["prim"] else None
        r = {"name": b["name"], "prim": w["prim"], "how": w["how"], "fixed": b["fixed"], "x3dMass": b["mass"]}
        if not p:
            r["ok"] = False; bad.append(b["name"] + ": no prim"); rows.append(r); continue
        has_rb = p.HasAPI(UsdPhysics.RigidBodyAPI)
        r["rigidBodyAPI"] = has_rb
        r["usdMass"] = UsdPhysics.MassAPI(p).GetMassAttr().Get() if p.HasAPI(UsdPhysics.MassAPI) else None
        cols = [d for d in Usd.PrimRange(p) if d.HasAPI(UsdPhysics.CollisionAPI)]
        r["colliders"] = len(cols)
        stack = p.GetAttribute("physics:mass").GetPropertyStack(Usd.TimeCode.Default()) if r["usdMass"] is not None else []
        r["massFrom"] = [os.path.basename(s.layer.identifier) for s in stack]
        ok = (has_rb != b["fixed"]) and r["colliders"] >= 1 and (b["fixed"] or (r["usdMass"] is not None and abs(r["usdMass"] - b["mass"]) <= 1e-6 * max(1, b["mass"])))
        if b["fixed"] is False and r["usdMass"] is not None and abs(r["usdMass"] - b["mass"]) > 1e-6 * max(1, b["mass"]):
            bad.append("%s mass %.4g, X3D says %.4g" % (b["name"], r["usdMass"], b["mass"]))
        elif not ok:
            bad.append(b["name"])
        r["ok"] = ok
        rows.append(r)
    fr = None
    if x3d_phys["contact"]:
        m = UsdPhysics.MaterialAPI(stage.GetPrimAtPath("/World/Physics/X3DContact"))
        fr = {"staticFriction": m.GetStaticFrictionAttr().Get(), "dynamicFriction": m.GetDynamicFrictionAttr().Get(), "restitution": m.GetRestitutionAttr().Get()}
        if abs(fr["restitution"] - x3d_phys["contact"]["bounce"]) > 1e-6 or abs(fr["dynamicFriction"] - x3d_phys["contact"]["friction"][0]) > 1e-6:
            bad.append("contact material")
    check = {"ok": not bad, "bad": bad, "bodies": rows, "gravity": list(g_usd), "gravityErr": g_err, "material": fr,
             "upAxis": up, "stageMetersPerUnit": UsdGeom.GetStageMetersPerUnit(stage)}

# ---------- inspect the composed stage ----------
names = {l.identifier: os.path.basename(l.identifier) for l in stage.GetLayerStack(includeSessionLayers=False)}
layers = []
for l in stage.GetLayerStack(includeSessionLayers=False):
    prims = props = 0
    def walk(spec):
        global prims, props
        for c in spec.nameChildren:
            prims += 1; props += len(c.properties); walk(c)
    walk(l.pseudoRoot)
    role = "root (stage metadata, sublayer list)" if l == rl else ("UsdPhysics, written by the hub" if l.identifier.endswith(".physics.usda") else "Gaussian splats (ParticleField3DGaussianSplat), written by the hub" if l.identifier.endswith(".splats.usdc") else "x3d.nVidia's translation")
    size = os.path.getsize(l.realPath) if l.realPath and os.path.exists(l.realPath) else None
    layers.append({"name": os.path.basename(l.identifier), "role": role, "primSpecs": prims, "propertySpecs": props, "bytes": size})

prims, counts = [], {"types": {}, "schemas": {}, "timeSampled": 0, "variantSets": 0, "instanceable": 0, "materialBound": 0, "customData": 0}
for p in stage.Traverse():
    t = p.GetTypeName() or "(over/typeless)"
    counts["types"][t] = counts["types"].get(t, 0) + 1
    schemas = list(p.GetAppliedSchemas())
    for s in schemas:
        counts["schemas"][s] = counts["schemas"].get(s, 0) + 1
    vs = p.GetVariantSets().GetNames()
    counts["variantSets"] += len(vs)
    counts["instanceable"] += int(p.IsInstanceable())
    if p.HasRelationship("material:binding"):
        counts["materialBound"] += 1
    props = []
    for a in p.GetAuthoredAttributes():   # opinions someone wrote; schema fallbacks are left out
        n = a.GetNumTimeSamples()
        counts["timeSampled"] += int(n > 0)
        if len(props) < 40:
            st = a.GetPropertyStack(Usd.TimeCode.Default())
            props.append({"name": a.GetName(), "type": str(a.GetTypeName()), "samples": n, "from": [names.get(s.layer.identifier, os.path.basename(s.layer.identifier)) for s in st],
                          "custom": a.IsCustom()})
    for r in p.GetAuthoredRelationships():
        if len(props) < 40:
            props.append({"name": r.GetName(), "type": "rel", "samples": 0, "targets": [str(x) for x in r.GetTargets()][:4],
                          "from": [names.get(s.layer.identifier, "?") for s in r.GetPropertyStack(Usd.TimeCode.Default())]})
    if len(prims) < 1500:
        x = p.GetCustomData()
        prims.append({"path": str(p.GetPath()), "type": t, "schemas": schemas, "variantSets": list(vs), "instanceable": p.IsInstanceable(),
                      "x3d": {"DEF": x.get("x3d_DEF"), "node": x.get("x3d_node")} if x.get("x3d_DEF") or x.get("x3d_node") else None,
                      "specs": [names.get(s.layer.identifier, "?") for s in p.GetPrimStack()], "props": props})

# OpenUSD's validators on the COMPOSED stage (witness 10 runs them on x3d.nVidia's layer alone); includes UsdPhysics' own
validation = None
if x3d_phys or x3d_splats:
    vals = UsdValidation.ValidationRegistry().GetOrLoadAllValidators()
    errs = UsdValidation.ValidationContext(vals).Validate(stage)
    validation = {"validators": len(vals), "errors": [{"name": str(e.GetName()), "validator": e.GetValidator().GetMetadata().name if e.GetValidator() else None, "message": e.GetMessage()[:240]} for e in errs]}

meta = {k: stage.GetRootLayer().pseudoRoot.GetInfo(k) for k in ("upAxis", "metersPerUnit", "startTimeCode", "endTimeCode", "timeCodesPerSecond") if stage.GetRootLayer().pseudoRoot.HasInfo(k)}
print(json.dumps({"usd": ".".join(map(str, Usd.GetVersion())), "root": os.path.basename(root_path), "layers": layers, "meta": meta,
                  "counts": counts, "prims": prims, "validation": validation, "splats": splat_check, "physics": {"x3d": x3d_phys, "written": written, "check": check} if x3d_phys else None}, default=str))
