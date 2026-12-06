"""Witness 24: the same X3D RigidBodyPhysics document run in a second engine, MuJoCo, and graded against Bullet's run.

    python tools/x3d_mujoco.py < request.json        (x3d_mcp's venv: mujoco 3.17)
    request: {"x3d": "...", "seconds": 4, "keys": 97, "eps": 1e-6, "inertia": "bullet"|"mesh", "dt": 1/240}

The document is read as X3D, not as Blender: RigidBodyCollection.gravity, each RigidBody's position / orientation / mass /
fixed / damping factors, each CollidableShape's geometry (Box, Sphere, Cylinder, convex IndexedFaceSet), and the
CollisionCollection's friction. MuJoCo takes any gravity direction, so the model stays in X3D's own Y-up frame: no basis
change, so no axis-convention bug can hide here.

What does not map is listed in "loss", never dropped silently:
  - bounce (restitution): MuJoCo contacts are soft constraints (solref); there is no coefficient of restitution
  - linear/angularDampingFactor: X3D says "applied per step", Bullet (Blender) per SECOND: v *= (1-d)^dt. Here the
    Bullet meaning is used (the document came from Blender), as a force -m c v with c = -ln(1-d) and a torque -I c w
  - inertia: Bullet gives a convex hull the inertia of its AABB box about the ORIGIN (btPolyhedralConvexShape), MuJoCo
    the exact mesh inertia about the centroid. "bullet" (default) copies Bullet's approximation so the two engines
    integrate the same bodies; "mesh" is MuJoCo's own
  - collision margin (Bullet 0.04 m around hulls) has no MuJoCo counterpart

Chaos control: a rock pile is chaotic after the first contacts, so per-stone agreement between engines is meaningless
late in the run. The run is repeated with every stone moved by eps (1 micron) in MuJoCo itself; the spread that
perturbation causes is the yardstick for the cross-engine difference ("as different as a micron makes it").
Prints one JSON line.
"""
import json
import math
import re
import sys
import time
import xml.etree.ElementTree as ET

import mujoco
import numpy as np


def nums(s, d=None):
    if s is None:
        return d
    return [float(v) for v in re.split(r"[\s,]+", s.strip()) if v]


def aa_to_q(a):   # X3D axis-angle -> MuJoCo quaternion (w x y z)
    x, y, z, w = a
    n = math.sqrt(x * x + y * y + z * z) or 1.0
    s = math.sin(w / 2)
    return [math.cos(w / 2), x / n * s, y / n * s, z / n * s]


def q_to_aa(q):
    w, x, y, z = q
    s = math.sqrt(max(0.0, 1 - w * w))
    if s < 1e-9:
        return [0.0, 1.0, 0.0, 0.0]
    return [x / s, y / s, z / s, 2 * math.acos(max(-1.0, min(1.0, w)))]


def fmt(v):
    return " ".join("%.7g" % x for x in v)


def parse(x3d):
    if "<!ENTITY" in x3d:   # no entity expansion, ever (billion laughs / XXE): our documents never need one
        raise ValueError("entities are not accepted")
    x3d = re.sub(r"<!DOCTYPE[^>]*>", "", x3d)
    root = ET.fromstring(x3d)
    col = root.find(".//RigidBodyCollection")
    if col is None:
        raise ValueError("no RigidBodyCollection in the document")
    cc = root.find(".//CollisionCollection")
    fric = nums(cc.get("frictionCoefficients"), [0.5, 0.5])[0] if cc is not None else 0.5
    bounce = float(cc.get("bounce", "0")) if cc is not None else 0.0
    bodies = []
    for rb in col.findall("RigidBody"):
        geoms = []
        for cs in rb.findall("CollidableShape"):
            t = nums(cs.get("translation"), [0, 0, 0])
            r = nums(cs.get("rotation"), [0, 0, 1, 0])
            g = cs.find("Shape/*[last()]")
            for kind in ("Box", "Sphere", "Cylinder", "IndexedFaceSet", "IndexedTriangleSet"):
                g = cs.find("Shape/" + kind)
                if g is not None:
                    break
            if g is None:
                continue
            geom = {"tag": g.tag, "pos": t, "quat": aa_to_q(r)}
            if g.tag == "Box":
                geom["size"] = [v / 2 for v in nums(g.get("size"), [2, 2, 2])]
            elif g.tag == "Sphere":
                geom["size"] = [float(g.get("radius", "1"))]
            elif g.tag == "Cylinder":
                geom["size"] = [float(g.get("radius", "1")), float(g.get("height", "2")) / 2]
            else:
                c = g.find("Coordinate")
                pts = nums(c.get("point") if c is not None else "", [])
                if len(pts) < 12:
                    raise ValueError("RigidBody %s: its collidable mesh is empty (%d numbers)" % (rb.get("DEF"), len(pts)))
                geom["vertex"] = pts
            geoms.append(geom)
        bodies.append({"def": rb.get("DEF"), "pos": nums(rb.get("position"), [0, 0, 0]), "quat": aa_to_q(nums(rb.get("orientation"), [0, 0, 1, 0])),
                       "mass": float(rb.get("mass", "1")), "fixed": rb.get("fixed") == "true",
                       "ld": float(rb.get("linearDampingFactor", "0.001")), "ad": float(rb.get("angularDampingFactor", "0.001")),
                       "v0": nums(rb.get("linearVelocity"), [0, 0, 0]), "w0": nums(rb.get("angularVelocity"), [0, 0, 0]), "geoms": geoms})
    return {"gravity": nums(col.get("gravity"), [0, -9.81, 0]), "friction": fric, "bounce": bounce, "bodies": bodies}


def aabb_inertia(verts, m):   # Bullet: btPolyhedralConvexShape::calculateLocalInertia, the AABB box about the origin
    v = np.array(verts).reshape(-1, 3)
    lx, ly, lz = (v.max(0) - v.min(0))
    return [m / 12 * (ly * ly + lz * lz), m / 12 * (lx * lx + lz * lz), m / 12 * (lx * lx + ly * ly)]


def mjcf(sc, dt, inertia):
    assets, world = [], []
    for i, b in enumerate(sc["bodies"]):
        g_xml = []
        for k, g in enumerate(b["geoms"]):
            common = 'pos="%s" quat="%s" friction="%g 0.005 0.0001"' % (fmt(g["pos"]), fmt(g["quat"]), sc["friction"])
            if g["tag"] == "Box":
                g_xml.append('<geom type="box" size="%s" %s/>' % (fmt(g["size"]), common))
            elif g["tag"] == "Sphere":
                g_xml.append('<geom type="sphere" size="%s" %s/>' % (fmt(g["size"]), common))
            elif g["tag"] == "Cylinder":   # X3D cylinders run along Y, MuJoCo's along Z: turn it
                g_xml.append('<geom type="cylinder" size="%s" pos="%s" quat="0.7071068 -0.7071068 0 0" friction="%g 0.005 0.0001"/>' % (fmt(g["size"]), fmt(g["pos"]), sc["friction"]))
            else:
                name = "m%d_%d" % (i, k)
                assets.append('<mesh name="%s" vertex="%s"/>' % (name, fmt(g["vertex"])))
                g_xml.append('<geom type="mesh" mesh="%s" %s/>' % (name, common))
        if b["fixed"]:
            world.append('<body name="%s" pos="%s" quat="%s">%s</body>' % (b["def"], fmt(b["pos"]), fmt(b["quat"]), "".join(g_xml)))
            continue
        inert = ""
        if inertia == "bullet":
            verts = [v for g in b["geoms"] for v in g.get("vertex", [])]
            if verts:
                inert = '<inertial pos="0 0 0" mass="%g" diaginertia="%s"/>' % (b["mass"], fmt(aabb_inertia(verts, b["mass"])))
        if not inert:   # mesh inertia from MuJoCo, scaled to the document's mass
            g_xml = [x.replace("<geom ", '<geom mass="%g" ' % (b["mass"] / max(1, len(g_xml))), 1) for x in g_xml]
        world.append('<body name="%s" pos="%s" quat="%s"><freejoint/>%s%s</body>' % (b["def"], fmt(b["pos"]), fmt(b["quat"]), inert, "".join(g_xml)))
    return ('<mujoco model="x3d"><compiler angle="radian" boundmass="1e-6" boundinertia="1e-9"/>'
            '<option timestep="%g" gravity="%s" integrator="implicitfast" cone="elliptic"/>'
            '<asset>%s</asset><worldbody>%s</worldbody></mujoco>') % (dt, fmt(sc["gravity"]), "".join(assets), "".join(world))


def run(sc, xml, seconds, keys, dt, eps=0.0, seed=1):
    m = mujoco.MjModel.from_xml_string(xml)
    d = mujoco.MjData(m)
    active = [b for b in sc["bodies"] if not b["fixed"]]
    ids = [mujoco.mj_name2id(m, mujoco.mjtObj.mjOBJ_BODY, b["def"]) for b in active]
    adr = [m.jnt_qposadr[m.body_jntadr[i]] for i in ids]
    vdr = [m.jnt_dofadr[m.body_jntadr[i]] for i in ids]
    rng = np.random.default_rng(seed)
    for b, a, v in zip(active, adr, vdr):
        if eps:
            d.qpos[a:a + 3] += rng.normal(size=3) * eps
        d.qvel[v:v + 3] = b["v0"]
        d.qvel[v + 3:v + 6] = b["w0"]   # angular velocity: X3D gives world frame; for a body at rest this is exact enough
    cl = [-math.log(1 - b["ld"]) if 0 < b["ld"] < 1 else 0.0 for b in active]
    ca = [-math.log(1 - b["ad"]) if 0 < b["ad"] < 1 else 0.0 for b in active]
    mujoco.mj_forward(m, d)
    steps = int(round(seconds / dt))
    every = steps / (keys - 1)
    tr = [[[], []] for _ in active]
    contact_t = [None] * len(active)
    nxt, k = 0.0, 0
    for s in range(steps + 1):
        if s >= nxt - 1e-9 and k < keys:
            for j, a in enumerate(adr):
                tr[j][0].append([float(x) for x in d.qpos[a:a + 3]])
                tr[j][1].append(q_to_aa([float(x) for x in d.qpos[a + 3:a + 7]]))
            k += 1
            nxt = k * every
        if s == steps:
            break
        d.xfrc_applied[:] = 0
        for j, (i, v) in enumerate(zip(ids, vdr)):   # Bullet's damping, as forces (see the header)
            d.xfrc_applied[i, :3] = -m.body_mass[i] * cl[j] * d.qvel[v:v + 3]
            w_world = d.xmat[i].reshape(3, 3) @ d.qvel[v + 3:v + 6]
            I_world = d.xmat[i].reshape(3, 3) @ np.diag(m.body_inertia[i]) @ d.xmat[i].reshape(3, 3).T
            d.xfrc_applied[i, 3:] = -ca[j] * (I_world @ w_world)
        mujoco.mj_step(m, d)
        for c in range(d.ncon):
            for gid in (d.contact[c].geom1, d.contact[c].geom2):
                bi = m.geom_bodyid[gid]
                if bi in ids:
                    j = ids.index(bi)
                    if contact_t[j] is None:
                        contact_t[j] = (s + 1) * dt
    return tr, contact_t, m


def main():
    req = json.loads(sys.stdin.read())
    t0 = time.time()
    sc = parse(req["x3d"])
    dt, seconds, keys = float(req.get("dt", 1 / 240)), float(req.get("seconds", 4)), int(req.get("keys", 97))
    inertia = req.get("inertia", "bullet")
    xml = mjcf(sc, dt, inertia)
    tr, ct, m = run(sc, xml, seconds, keys, dt)
    eps = float(req.get("eps", 1e-6))
    sens, cshift = [], []
    cen = lambda T: np.mean([t[0][-1] for t in T], axis=0)
    quick = bool(req.get("quick"))   # the bench (tile P sliders): one run, no chaos or friction-sensitivity reruns
    for seed in (() if quick else (1, 2, 3)):
        tr2, _, _ = run(sc, xml, seconds, keys, dt, eps=eps, seed=seed)
        sens.append([[float(np.linalg.norm(np.array(a[0][k]) - np.array(b[0][k]))) for k in range(keys)] for a, b in zip(tr, tr2)])
        cshift.append(float(np.linalg.norm(cen(tr) - cen(tr2))))
    # sensitivity of the pile to friction, the knob that dominates where a pile ends (2026-12-06: dx/dmu ~ -18 m on G6,
    # against 0.1-0.4 m for inertia model, cone shape, no-slip or restitution): two more runs at mu x 0.9 and x 1.1
    sens_mu = {}
    for f in (() if quick else (0.9, 1.1)):
        sc2 = dict(sc, friction=sc["friction"] * f)
        tr3, _, _ = run(sc2, mjcf(sc2, dt, inertia), seconds, keys, dt)
        sens_mu["%.1f" % f] = [float(v) for v in cen(tr3)]
    # when the caller says where the other engine's pile ended ("target", Bullet's centroid from the keys), solve for the
    # friction at which MuJoCo's pile ends there: secant steps on the centroid's position along the mu-gradient
    mu_solve = None
    if req.get("target") and not quick:
        T = np.array(req["target"], float)
        g = (np.array(sens_mu["1.1"]) - np.array(sens_mu["0.9"])) / (0.2 * sc["friction"])
        gn = g / (np.linalg.norm(g) or 1)
        f_of = lambda mu: float(np.dot(cen(run(dict(sc, friction=mu), mjcf(dict(sc, friction=mu), dt, inertia), seconds, keys, dt)[0]) - T, gn))
        m0, m1 = sc["friction"] * 0.9, sc["friction"] * 1.1
        f0, f1 = float(np.dot(np.array(sens_mu["0.9"]) - T, gn)), float(np.dot(np.array(sens_mu["1.1"]) - T, gn))
        steps = []
        for _ in range(5):
            if abs(f1 - f0) < 1e-9:
                break
            m2 = max(0.02, min(1.5, m1 - f1 * (m1 - m0) / (f1 - f0)))
            f2 = f_of(m2)
            steps.append([round(m2, 4), round(f2, 4)])
            m0, f0, m1, f1 = m1, f1, m2, f2
            if abs(f2) < 0.02:
                break
        mu_solve = {"mu": m1, "residual": f1, "steps": steps}
    active = [b for b in sc["bodies"] if not b["fixed"]]
    loss = []
    if sc["bounce"]:
        loss.append({"field": "CollisionCollection.bounce", "value": sc["bounce"], "how": "not mapped: MuJoCo contacts are soft (solref 0.02, 1); restitution emerges, it is not set"})
    loss.append({"field": "linear/angularDampingFactor", "how": "Bullet's meaning (per second) applied as forces -m c v, -I c w with c = -ln(1-d); X3D's text says per step"})
    loss.append({"field": "inertia", "how": "Bullet's AABB-about-origin approximation copied" if inertia == "bullet" else "MuJoCo's exact mesh inertia (differs from Bullet's)"})
    loss.append({"field": "collision margin", "how": "Bullet pads hulls by 0.04 m; MuJoCo has no margin here"})
    print(json.dumps({"ok": True, "engine": "MuJoCo %s" % mujoco.__version__, "dt": dt, "integrator": "implicitfast", "inertia": inertia,
                      "bodies": [b["def"] for b in active], "fixed": [b["def"] for b in sc["bodies"] if b["fixed"]],
                      "gravity": sc["gravity"], "friction": sc["friction"], "keys": keys, "seconds": seconds,
                      "tracks": {b["def"]: {"pos": t[0], "rot": t[1]} for b, t in zip(active, tr)},
                      "contact_t": {b["def"]: c for b, c in zip(active, ct)},
                      "eps": eps, "centroid_chaos": max(cshift) if cshift else None, "centroid": [float(v) for v in cen(tr)], "centroid_mu": sens_mu, "mu_solve": mu_solve, "sens": {b["def"]: [max(s[j][k] for s in sens) for k in range(keys)] for j, b in enumerate(active)} if sens else {},
                      "mjcf": xml if len(xml) < 400000 else xml[:400000], "ngeom": m.ngeom, "loss": loss, "ms": round((time.time() - t0) * 1000)}))


if __name__ == "__main__":
    main()
