"""Witness 25: the physics a library scene claims, graded from its own keyframes, and (for pendulums) re-run in MuJoCo.

The Polys Director wrote these scenes as keyframes, not as a simulation the engines run. Each description makes a
physical claim ("pendulum i swings 40+i times a minute", "two ten-thousandths of a radian apart fan out into chaos",
"stack into the binomial bell curve"). This reads the authored X3D (stdin: {"name", "x3d"}), recovers the motion from
the interpolators, and grades the claim with the law it implies. Where an engine can run the same system (a pendulum
is a hinge joint) MuJoCo runs it from the document's own lengths and starting state, and the keys are compared with it.
Prints one JSON line. numpy + mujoco only (x3d_mcp's venv). Nothing here is fitted to make a check pass: every fitted
quantity (an implied g, a mass ratio) is reported as a result, with what it was fitted on.
"""
import itertools
import json
import math
import re
import sys
import time

import numpy as np


# ---------- reading the document ----------
def nums(s):
    return [float(t) for t in re.split(r"[\s,]+", s.strip()) if t]


def interps(x):
    out = {}
    for m in re.finditer(r'<(Position|Orientation)Interpolator DEF="([^"]+)" key="([^"]*)" keyValue="([^"]*)"', x):
        k, v = np.array(nums(m.group(3))), np.array(nums(m.group(4)))
        out[m.group(2)] = (m.group(1), k, v.reshape(len(k), 3 if m.group(1) == "Position" else 4))
    return out


def routes(x):
    """interpolator DEF -> (target DEF, field), interpolator DEF -> clock DEF"""
    to, clock = {}, {}
    for m in re.finditer(r'<ROUTE fromNode="([^"]+)" fromField="([^"]+)" toNode="([^"]+)" toField="([^"]+)"', x):
        f, ff, t, tf = m.groups()
        if ff == "value_changed":
            to[f] = (t, re.sub(r"^set_", "", tf))
        if ff == "fraction_changed":
            clock[t] = f
    return to, clock


def cycles(x):
    return {m.group(1): float(m.group(2)) for m in re.finditer(r'<TimeSensor DEF="([^"]+)" cycleInterval="([^"]+)"', x)}


def signed_angle_z(v):
    """OrientationInterpolator values about +-Z -> signed angle"""
    return np.sign(v[:, 2] + 1e-30) * v[:, 3]


def by_target(x):
    I, (to, clock), C = interps(x), routes(x), cycles(x)
    T = {}
    for d, (kind, k, v) in I.items():
        if d in to:
            tgt, fld = to[d]
            T.setdefault(tgt, {})[fld] = (k, v, C.get(clock.get(d)), clock.get(d))
    return T


# ---------- MuJoCo pendulums ----------
def mj_pendulums(specs, g, seconds, dt=0.0005, record=200):
    """specs: [{'L': [l1] or [l1, l2], 'm': [...], 'q0': [...], 'w0': [...]}]; planar hinges about z, Y up, gravity -y.
    Point masses on massless rods (a sphere geom with the mass, rods without). Returns angles per record step."""
    import mujoco
    bodies = []
    for i, s in enumerate(specs):
        x = f'<body name="p{i}" pos="0 0 {i * 0.001}"><joint name="j{i}_0" type="hinge" axis="0 0 1" damping="0"/>'
        r = s.get("r", [0.01, 0.01])
        x += f'<geom type="sphere" size="{r[0]}" pos="0 {-s["L"][0]} 0" mass="{s["m"][0]}" contype="0" conaffinity="0"/>'
        if len(s["L"]) > 1:
            x += f'<body pos="0 {-s["L"][0]} 0"><joint name="j{i}_1" type="hinge" axis="0 0 1" damping="0"/>'
            x += f'<geom type="sphere" size="{r[1]}" pos="0 {-s["L"][1]} 0" mass="{s["m"][1]}" contype="0" conaffinity="0"/></body>'
        bodies.append(x + "</body>")
    xml = (f'<mujoco><option gravity="0 {-g} 0" timestep="{dt}" integrator="RK4"/><worldbody>{"".join(bodies)}</worldbody></mujoco>')
    model = mujoco.MjModel.from_xml_string(xml)
    data = mujoco.MjData(model)
    q = [a for s in specs for a in s["q0"]]
    w = [a for s in specs for a in s["w0"]]
    data.qpos[:] = q
    data.qvel[:] = w
    mujoco.mj_forward(model, data)
    n = int(round(seconds / dt))
    every = max(1, n // record)
    out, ts = [data.qpos.copy()], [0.0]
    for k in range(1, n + 1):
        mujoco.mj_step(model, data)
        if k % every == 0:
            out.append(data.qpos.copy())
            ts.append(k * dt)
    return np.array(ts), np.array(out), {"engine": "MuJoCo " + mujoco.__version__, "integrator": "RK4", "dt": dt, "mjcf": xml}


def zero_up_crossings(t, a):
    """times where a goes from - to + (linear interpolation)"""
    i = np.where((a[:-1] < 0) & (a[1:] >= 0))[0]
    return t[i] + (t[i + 1] - t[i]) * (-a[i]) / (a[i + 1] - a[i])


# ---------- the scenes ----------
def wave_pendulum(x):
    T = by_target(x)
    P = []
    for m in re.finditer(r'<Transform DEF="B(\d+)"><Bake><Transform translation="0 -([\d.]+) 0">', x):
        i, L = int(m.group(1)), float(m.group(2))
        k, v, cyc, _ = T["B%d" % i]["rotation"]
        A = float(np.max(np.abs(signed_angle_z(v))))
        P.append({"i": i, "L": 2 * L, "T": cyc, "A": A})   # the regex reads the rod's half-length translation
    P.sort(key=lambda p: p["i"])
    claim = max(abs(p["T"] - 60.0 / (40 + p["i"])) / (60.0 / (40 + p["i"])) for p in P)
    gi = np.array([4 * math.pi ** 2 * p["L"] / p["T"] ** 2 for p in P])
    g = float(np.median(gi))
    A = float(np.median([p["A"] for p in P]))
    # the keys are a pure sine at the small-angle period; a real pendulum at amplitude A is slower by 2K(sin(A/2))/pi
    kfac = 2 * _K(math.sin(A / 2)) / math.pi
    # MuJoCo: every pendulum from the keys' turning point (angle A, at rest), the document's lengths, the implied g
    t0 = time.time()
    specs = [{"L": [p["L"]], "m": [1.0], "q0": [p["A"]], "w0": [0.0]} for p in P]
    secs = 64.0
    g_scale = 4 * math.pi ** 2 * P[0]["L"] / P[0]["T"] ** 2   # pendulum 0 sets the scale: both MuJoCo runs (and the USD twin) use its g
    ts, qs, meta = mj_pendulums(specs, g_scale, secs, dt=0.001, record=6400)
    periods = []
    for j, p in enumerate(P):
        c = zero_up_crossings(ts, qs[:, j])
        periods.append(float(np.mean(np.diff(c))) if len(c) > 2 else float("nan"))
    ratio = np.array(periods) / np.array([p["T"] for p in P])
    # alignment: how far every pendulum is from its starting phase. keys: phase 2 pi t / T_i exactly; MuJoCo: from crossings
    tt = np.linspace(0, secs, 1281)
    key_align = np.abs(np.mean(np.exp(1j * 2 * np.pi * tt[:, None] / np.array([p["T"] for p in P])[None, :]), axis=1))
    mj_align = np.abs(np.mean(np.exp(1j * 2 * np.pi * tt[:, None] / np.array(periods)[None, :]), axis=1))
    i5 = int(np.searchsorted(tt, 5.0))
    peak = lambda a: (float(tt[i5 + int(np.argmax(a[i5:]))]), float(np.max(a[i5:])))   # the best realignment after 5 s: (time, |order|)
    # the same 60 pendulums with lengths that swing at the claimed rates (L_i = g T_i^2 / 4 pi^2, pendulum 0's g): the build
    # the description implies; MuJoCo again from the same amplitude
    g0 = 4 * math.pi ** 2 * P[0]["L"] / P[0]["T"] ** 2
    specs2 = [{"L": [g0 * p["T"] ** 2 / (4 * math.pi ** 2)], "m": [1.0], "q0": [p["A"]], "w0": [0.0]} for p in P]
    ts2, qs2, _ = mj_pendulums(specs2, g0, secs, dt=0.001, record=6400)
    per2 = []
    for j in range(len(P)):
        c = zero_up_crossings(ts2, qs2[:, j])
        per2.append(float(np.mean(np.diff(c))) if len(c) > 2 else float("nan"))
    phys_align = np.abs(np.mean(np.exp(1j * 2 * np.pi * tt[:, None] / np.array(per2)[None, :]), axis=1))
    return {
        "kind": "wave-pendulum",
        "n": len(P), "claim_err": claim, "g_implied": g, "g_spread": float(np.std(gi) / np.mean(gi)), "scale_vs_earth": g / 9.80665,
        "amplitude": A, "amplitude_deg": math.degrees(A), "small_angle_factor": kfac,
        "mj": {"ms": round((time.time() - t0) * 1000), "period_ratio_median": float(np.median(ratio)), "period_ratio_spread": float(np.max(ratio) - np.min(ratio)),
               "realign_keys": peak(key_align), "realign_mujoco": peak(mj_align), "realign_physical": peak(phys_align), "g0": g0,
               "L_physical_last": g0 * P[-1]["T"] ** 2 / (4 * math.pi ** 2), "L_drawn_last": P[-1]["L"], "L_first": P[0]["L"],
               "period_ratio_physical": float(np.median(np.array(per2) / np.array([p["T"] for p in P]))), **{k: v for k, v in meta.items() if k != "mjcf"}},
        "pend": P, "periods": periods,
        "curve": {"t": tt[::4].round(3).tolist(), "keys": key_align[::4].round(4).tolist(), "mujoco": mj_align[::4].round(4).tolist(), "physical": phys_align[::4].round(4).tolist()},
        "mjcf": meta["mjcf"],
    }


def _K(k):
    """complete elliptic integral of the first kind K(k), by the arithmetic-geometric mean"""
    a, b = 1.0, math.sqrt(1 - k * k)
    for _ in range(30):
        a, b = (a + b) / 2, math.sqrt(a * b)
    return math.pi / (2 * a)


def chaos_fan(x):
    T = by_target(x)
    U, Lw = {}, {}
    for d, f in T.items():
        m = re.match(r"([UL])(\d+)$", d)
        if m and "rotation" in f:
            k, v, cyc, _ = f["rotation"]
            (U if m.group(1) == "U" else Lw)[int(m.group(2))] = (k, signed_angle_z(v), cyc)
    ids = sorted(set(U) & set(Lw))
    k, _, cyc = U[ids[0]]
    t = np.arange(len(k)) * cyc / (len(k) - 1)   # the keys are evenly spaced; their 4-decimal fractions are rounding, not timing
    key_jitter = float(np.max(np.abs(k * cyc - t)))
    th1 = np.array([U[i][1] for i in ids])          # (n, K) upper angle from hanging straight down
    th2 = th1 + np.array([Lw[i][1] for i in ids])  # lower angle, absolute (the lower Transform is a child of the upper)
    l1 = l2 = 3.0
    # 1. reversal: the second half is the first half backwards (the description: "then time runs backwards")
    K = len(t)
    half = K // 2
    rev = float(np.max(np.abs(th1[:, :half] - th1[:, ::-1][:, :half]))) if K > 2 else float("nan")
    back = float(np.max(np.abs(np.r_[th1[:, -1] - th1[:, 0], th2[:, -1] - th2[:, 0]])))
    # 2. chaos: the spread between neighbouring pendulums, from 2e-4 rad to saturation; finite-time Lyapunov exponent
    d = np.median(np.hypot(np.diff(th1, axis=0), np.diff(th2, axis=0)), axis=0)
    sel = (d > 1e-3) & (d < 0.3) & (t < t[half])
    lyap = float(np.polyfit(t[sel], np.log(d[sel]), 1)[0]) if sel.sum() >= 3 else None
    rel0 = th2[:, 0] - th1[:, 0]
    start_sep = float(np.median(np.abs(np.diff(rel0))))   # the fan: the lower joint, 2e-4 rad per pendulum (keys hold 4 decimals)
    # 3. energy: point masses m1, m2 = r m1 on rods 3 and 3; velocities by central differences; fit r and g so that the
    #    total energy is most nearly constant over the forward half (the masses are not in the document: they are a result)
    h = t[1] - t[0]
    a1, a2 = th1[:, 1:half], th2[:, 1:half]
    w1 = (th1[:, 2:half + 1] - th1[:, 0:half - 1]) / (2 * h)
    w2 = (th2[:, 2:half + 1] - th2[:, 0:half - 1]) / (2 * h)
    best = None
    for r in np.exp(np.linspace(math.log(0.1), math.log(10), 161)):
        kin = 0.5 * (1 + r) * l1 ** 2 * w1 ** 2 + 0.5 * r * l2 ** 2 * w2 ** 2 + r * l1 * l2 * w1 * w2 * np.cos(a1 - a2)
        pot = -(1 + r) * l1 * np.cos(a1) - r * l2 * np.cos(a2)          # times g
        # E = kin + g pot constant per pendulum: least squares g over all pendulums (per-pendulum mean removed)
        kc, pc = kin - kin.mean(axis=1, keepdims=True), pot - pot.mean(axis=1, keepdims=True)
        g = -float((kc * pc).sum() / (pc * pc).sum())
        e = kin + g * pot
        drift = float(np.median(np.std(e, axis=1) / (np.ptp(kin, axis=1) + 1e-12)))
        if best is None or drift < best[2]:
            best = (float(r), g, drift)
    r, g, drift = best
    r_energy, g_energy = r, g
    # refine on the trajectory itself: MuJoCo from the keys' start, (r, g) by alternating golden-section searches on the
    # RMS angle difference over the first 6 s (chaos amplifies a 1e-4 rad key rounding only ~17x by then)
    n6 = int(6.0 / h)
    def miss(rr, gg):
        ts_, qs_, _ = mj_pendulums([{"L": [l1, l2], "m": [1.0, rr], "q0": [th1[0, 0], th2[0, 0] - th1[0, 0]], "w0": [0.0, 0.0]}], gg, float(t[n6]), dt=0.0005, record=n6 * 2)
        m1 = np.interp(t[:n6], ts_, qs_[:, 0]); m2 = m1 + np.interp(t[:n6], ts_, qs_[:, 1])
        return float(np.sqrt(np.mean((m1 - th1[0, :n6]) ** 2 + (m2 - th2[0, :n6]) ** 2)))
    def golden(f, lo, hi, it=14):
        q = (math.sqrt(5) - 1) / 2
        a_, b_ = lo, hi
        c_, d_ = b_ - q * (b_ - a_), a_ + q * (b_ - a_)
        fc, fd = f(c_), f(d_)
        for _ in range(it):
            if fc < fd:
                b_, d_, fd = d_, c_, fc; c_ = b_ - q * (b_ - a_); fc = f(c_)
            else:
                a_, c_, fc = c_, d_, fd; d_ = a_ + q * (b_ - a_); fd = f(d_)
        return (c_, fc) if fc < fd else (d_, fd)
    fit_rms = None
    for _ in range(3):
        g, fit_rms = golden(lambda gg: miss(r, gg), 0.85 * g, 1.15 * g)
        r, fit_rms = golden(lambda rr: miss(rr, g), max(0.05, 0.7 * r), 1.4 * r)
    # 4. MuJoCo: pendulum 0 and its neighbour from the keys' starting state, with the fitted r and g
    th0 = np.array([th1[:, 0], th2[:, 0]])
    w0 = np.array([(-3 * th1[:, 0] + 4 * th1[:, 1] - th1[:, 2]) / (2 * h), (-3 * th2[:, 0] + 4 * th2[:, 1] - th2[:, 2]) / (2 * h)])   # one-sided, second order
    t0 = time.time()
    specs = [{"L": [l1, l2], "m": [1.0, r], "q0": [th0[0, j], th0[1, j] - th0[0, j]], "w0": [0.0, 0.0] if np.max(np.abs(w0[:, j])) < 0.05 else [w0[0, j], w0[1, j] - w0[0, j]]} for j in (0, 1)]
    ts, qs, meta = mj_pendulums(specs, g, float(t[half]), dt=0.0005, record=half * 4)
    # MuJoCo's angles at the key times
    q_at = np.array([np.interp(t[:half], ts, qs[:, c]) for c in range(4)])
    mj1, mj2 = q_at[0], q_at[0] + q_at[1]
    dk = np.hypot(mj1 - th1[0, :half], mj2 - th2[0, :half])     # MuJoCo vs the keys, pendulum 0
    dn = np.hypot(q_at[2] - q_at[0], (q_at[2] + q_at[3]) - mj2)  # MuJoCo vs itself, neighbour 2e-4 rad away
    agree_until = float(t[:half][np.argmax(dk > 0.05)]) if np.any(dk > 0.05) else float(t[half - 1])
    self_until = float(t[:half][np.argmax(dn > 0.05)]) if np.any(dn > 0.05) else float(t[half - 1])
    # energy of MuJoCo's own run (its integrator's drift, the floor any comparison stands on)
    return {
        "kind": "chaos-fan", "n": len(ids), "keys": K, "dt_keys": float(h), "cycle": cyc, "key_jitter": key_jitter,
        "reverse_err": rev, "back_err": back, "start_sep": start_sep, "lyap": lyap, "lyap_points": int(sel.sum()),
        "horizon": (math.log(0.3 / start_sep) / lyap) if lyap and lyap > 0 and start_sep > 0 else None,
        "mass_ratio": r, "g_implied": g, "energy_drift": drift, "fit_rms_6s": fit_rms, "energy_fit": {"mass_ratio": r_energy, "g": g_energy},
        "mj": {"ms": round((time.time() - t0) * 1000), "agree_until": agree_until, "self_until": self_until, **{k: v for k, v in meta.items() if k != "mjcf"}},
        "curve": {"t": t[:half].round(3).tolist(), "fan": d[:half].round(6).tolist(), "mj_vs_keys": dk.round(6).tolist(), "mj_vs_self": dn.round(6).tolist()},
        "mjcf": meta["mjcf"],
    }


def galton(x):
    T = by_target(x)
    xs = []
    for d, f in T.items():
        if re.match(r"Ball\d+$", d) and "translation" in f:
            k, v, cyc, _ = f["translation"]
            xs.append(v[-1] if abs(v[-1][1] - v[0][1]) > 1 else v[np.argmin(v[:, 1])])
    xs = np.array(xs)
    walls = sorted(float(m.group(1)) for m in re.finditer(r'<Transform translation="([-\d.]+) -4\.1 0"><Shape><Appearance><Material [^>]*/></Appearance><Box size="0\.07 6\.6', x))
    peg_rows = len(set(re.findall(r'<Transform translation="[-\d.]+ ([-\d.]+) 0" rotation="1 0 0 1\.5708"><Shape><Appearance><Material[^>]*/></Appearance><Cylinder radius="0\.09"', x)))
    w = np.diff(walls).mean() if len(walls) > 1 else 0.9
    edges = np.array(walls)
    bins = np.clip(np.searchsorted(edges, xs[:, 0]) - 1, 0, len(edges) - 2)
    nb = len(edges) - 1
    n_rows = nb - 1
    counts = np.bincount(bins, minlength=nb)
    p = np.array([math.comb(n_rows, j) for j in range(nb)], float) / 2 ** n_rows
    E = p * len(xs)
    # chi-square with tails merged until every expected count is >= 5
    o, e, oo, ee = [], [], 0.0, 0.0
    for a, b in zip(counts, E):
        oo += a; ee += b
        if ee >= 5:
            o.append(oo); e.append(ee); oo = ee = 0.0
    if ee > 0:
        o[-1] += oo; e[-1] += ee
    o, e = np.array(o), np.array(e)
    chi2 = float(((o - e) ** 2 / e).sum())
    df = len(o) - 1
    mean_bin, var_bin = float(np.mean(bins)), float(np.var(bins))
    return {"kind": "galton", "balls": len(xs), "rows": n_rows, "peg_rows": peg_rows, "bins": nb, "counts": counts.tolist(), "expected": E.round(2).tolist(),
            "chi2": chi2, "df": df, "p": _chi2_sf(chi2, df), "mean_bin": mean_bin, "var_bin": var_bin, "var_want": n_rows / 4, "mean_want": n_rows / 2}


def _chi2_sf(x, k):
    """P(chi2_k > x): regularised upper incomplete gamma Q(k/2, x/2), series / continued fraction (Numerical Recipes)"""
    a, z = k / 2.0, x / 2.0
    if z <= 0:
        return 1.0
    gl = math.lgamma(a)
    if z < a + 1:
        s, term, n = 1.0 / a, 1.0 / a, a
        for _ in range(500):
            n += 1; term *= z / n; s += term
            if abs(term) < abs(s) * 1e-12:
                break
        return max(0.0, 1 - s * math.exp(-z + a * math.log(z) - gl))
    b, c, d = z + 1 - a, 1e300, 1 / (z + 1 - a)
    hh = d
    for i in range(1, 500):
        an = -i * (i - a); b += 2
        d = an * d + b; d = 1 / (d if abs(d) > 1e-300 else 1e-300)
        c = b + an / c; c = c if abs(c) > 1e-300 else 1e-300
        hh *= d * c
        if abs(d * c - 1) < 1e-12:
            break
    return math.exp(-z + a * math.log(z) - gl) * hh


def domino(x):
    T = by_target(x)
    cyc = cycles(x).get("Fall", 9.0)
    pos = {m.group(3): nums(m.group(1)) for m in re.finditer(r'<Transform translation="([^"]+)" rotation="([^"]+)"><Transform DEF="(Do\d+_\d+)">', x)}
    h = float(re.search(r'<Box size="[\d.]+ ([\d.]+) [\d.]+"', x).group(1))
    arms = {}
    for d, f in T.items():
        m = re.match(r"Do(\d+)_(\d+)$", d)
        if m and "rotation" in f and d in pos:
            k, v, _, _ = f["rotation"]
            ang = v[:, 3]
            i = int(np.argmax(ang > 0.3))
            # the fraction at which the domino has turned 0.3 rad (linear between keys)
            tf = k[i - 1] + (k[i] - k[i - 1]) * (0.3 - ang[i - 1]) / (ang[i] - ang[i - 1]) if i > 0 else k[0]
            arms.setdefault(int(m.group(1)), []).append((int(m.group(2)), tf * cyc, pos[d]))
    out = []
    for a, L in arms.items():
        L.sort()
        s = np.r_[0, np.cumsum([math.dist(L[j][2], L[j - 1][2]) for j in range(1, len(L))])]
        tt = np.array([q[1] for q in L])
        v, c = np.polyfit(tt, s, 1)
        res = float(np.sqrt(np.mean((s - (v * tt + c)) ** 2)))
        spacing = float(np.median(np.diff(s)))
        out.append({"arm": a, "n": len(L), "v": float(v), "res": res, "spacing": spacing})
    v = float(np.median([o["v"] for o in out]))
    return {"kind": "domino", "arms": out, "v": v, "h": h, "froude": v / math.sqrt(9.80665 * h), "d_over_h": float(np.median([o["spacing"] for o in out])) / h, "cycle": cyc}


def hopf(x):
    T = by_target(x)
    fib = {}
    for m in re.finditer(r'<Transform DEF="(F\d+_\d+)" translation="([^"]+)" rotation="([^"]+)" scale="([^"]+)"><Shape>.*?<Extrusion[^>]*spine="([^"]+)"', x):
        sp = np.array(nums(m.group(5))).reshape(-1, 3)
        fib[m.group(1)] = sp
    names = sorted(fib)

    def world(name, kk):
        f = T[name]
        tr = f["translation"][1][kk]
        ro = f["rotation"][1][kk]
        sc = f["scale"][1][kk]
        ax = ro[:3] / (np.linalg.norm(ro[:3]) or 1)
        c, s = math.cos(ro[3]), math.sin(ro[3])
        Kx = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
        R = np.eye(3) * c + s * Kx + (1 - c) * np.outer(ax, ax)
        return (fib[name] * sc) @ R.T + tr

    def link(P, Q):
        """Gauss linking number of two closed polygons, exact for polygons: the signed solid angle each segment pair
        subtends (Klenin & Langowski, Biopolymers 54, 2000), summed over all pairs, over 4 pi. An integer up to rounding."""
        p1, p2 = P[:-1][:, None, :], P[1:][:, None, :]
        q1, q2 = Q[:-1][None, :, :], Q[1:][None, :, :]
        r13, r14, r23, r24 = q1 - p1, q2 - p1, q1 - p2, q2 - p2
        def un(v):
            return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-300)
        n1, n2, n3, n4 = un(np.cross(r13, r14)), un(np.cross(r14, r24)), un(np.cross(r24, r23)), un(np.cross(r23, r13))
        d = lambda a, b: np.clip(np.einsum("...k,...k->...", a, b), -1, 1)
        om = np.arcsin(d(n1, n2)) + np.arcsin(d(n2, n3)) + np.arcsin(d(n3, n4)) + np.arcsin(d(n4, n1))
        sgn = np.sign(np.einsum("...k,...k->...", np.cross(q2 - q1, p2 - p1), r13))
        return float((om * sgn).sum() / (4 * math.pi))

    res = {}
    K = len(T[names[0]]["rotation"][0])
    for label, kk in (("start", 0), ("mid", K // 2)):
        W = [world(n, kk) for n in names]
        L = [link(W[i], W[j]) for i in range(len(W)) for j in range(i + 1, len(W))]
        L = np.abs(np.array(L))
        res[label] = {"pairs": len(L), "linked": int(np.sum(np.abs(L - 1) < 0.1)), "worst": float(np.max(np.abs(L - 1))), "min": float(L.min()), "max": float(L.max())}
    return {"kind": "hopf", "fibres": len(names), "keys": K, **res, "segments": int(len(fib[names[0]]) - 1)}


def twin(parsed, name, x, ref):
    """Witness 26: MuJoCo built only from what OpenUSD's physics parser read out of the UsdPhysics twin (bodies, masses,
    revolute joints, pivots, gravity, start velocities), run, and graded against witness 25 and the document's keys."""
    B, J = parsed["bodies"], parsed["joints"]
    g = math.sqrt(sum(v * v for v in parsed["gravity"]))
    planar = all(j["axis"].upper().endswith("Z") for j in J) and abs(parsed["gravity"][1] + g) < 1e-6 * max(g, 1)
    child = {j["body0"]: j for j in J if j["body0"]}
    chains = []
    for j in sorted((j for j in J if not j["body0"]), key=lambda j: [int(c) if c.isdigit() else c for c in re.split(r"(\d+)", j["path"])]):
        links, prev, cur = [], 0.0, j
        while cur:
            b = B[cur["body1"]]
            d = [b["com"][k] - cur["pivot"][k] for k in range(3)]
            th = math.atan2(d[0], -d[1])
            w = math.radians(b["w"][2])
            links.append({"L": math.hypot(d[0], d[1], d[2]), "m": b["mass"], "r": math.sqrt(b["inertia"][0] / (0.4 * b["mass"])), "th": th, "w": w, "def": b["def"]})
            cur = child.get(cur["body1"])
        chains.append(links)
    specs = []
    for links in chains:
        q0, w0, pa, pw = [], [], 0.0, 0.0
        for l in links:
            q0.append(l["th"] - pa); w0.append(l["w"] - pw); pa, pw = l["th"], l["w"]
        specs.append({"L": [l["L"] for l in links], "m": [l["m"] for l in links], "r": [l["r"] for l in links], "q0": q0, "w0": w0})
    t0 = time.time()
    out = {"chains": len(chains), "links": sum(len(c) for c in chains), "g": g, "planar": planar}
    if name == "wave-pendulum":
        ts, qs, meta = mj_pendulums(specs, g, 64.0, dt=0.001, record=6400)
        per = []
        for c in range(qs.shape[1]):
            z = zero_up_crossings(ts, qs[:, c])
            per.append(float(np.mean(np.diff(z))) if len(z) > 2 else float("nan"))
        ref_p = np.array(ref["periods"])
        tt = np.linspace(0, 64.0, 1281)
        al = np.abs(np.mean(np.exp(1j * 2 * np.pi * tt[:, None] / np.array(per)[None, :]), axis=1))
        i5 = int(np.searchsorted(tt, 5.0))
        out["realign"] = [float(tt[i5 + int(np.argmax(al[i5:]))]), float(np.max(al[i5:]))]
        out["start_deg"] = math.degrees(float(np.median([c[0]["th"] for c in chains])))
        out.update({"period_diff": float(np.nanmax(np.abs(np.array(per) / ref_p - 1))), "L_diff": float(max(abs(c[0]["L"] - p["L"]) for c, p in zip(chains, ref["pend"]))),
                    "periods_twin": per[:3], "ms": round((time.time() - t0) * 1000), **{k: v for k, v in meta.items() if k != "mjcf"}})
    elif name == "chaos-fan":
        T = by_target(x)
        k, v, cyc, _ = T["U0"]["rotation"]
        t = np.arange(len(k)) * cyc / (len(k) - 1)
        a1 = signed_angle_z(v); a2 = a1 + signed_angle_z(T["L0"]["rotation"][1])
        half = len(t) // 2
        ts, qs, meta = mj_pendulums(specs, g, float(t[half]), dt=0.0005, record=half * 4)
        m1 = np.interp(t[:half], ts, qs[:, 0]); m2 = m1 + np.interp(t[:half], ts, qs[:, 1])
        dk = np.hypot(m1 - a1[:half], m2 - a2[:half])
        th1 = np.array([np.interp(t[:half], ts, qs[:, 2 * i]) for i in range(len(specs))])
        th2 = th1 + np.array([np.interp(t[:half], ts, qs[:, 2 * i + 1]) for i in range(len(specs))])
        fan = np.median(np.hypot(np.diff(th1, axis=0), np.diff(th2, axis=0)), axis=0)
        sel = (fan > 1e-3) & (fan < 0.3)
        lyap = float(np.polyfit(t[:half][sel], np.log(fan[sel]), 1)[0]) if sel.sum() >= 3 else None
        out.update({"agree_until": float(t[:half][np.argmax(dk > 0.05)]) if np.any(dk > 0.05) else float(t[half - 1]), "lyap": lyap,
                    "mass_ratio": specs[0]["m"][1] / specs[0]["m"][0], "start_sep": float(np.median(np.abs(np.diff([s["q0"][1] for s in specs])))),
                    "ms": round((time.time() - t0) * 1000), **{k: v for k, v in meta.items() if k != "mjcf"},
                    "curve": {"t": t[:half][::2].round(3).tolist(), "twin_vs_keys": dk[::2].round(6).tolist(), "twin_fan": fan[::2].round(6).tolist()}})
    out["ok"] = True
    return out


def life(x):
    """Conway's B3/S23 on the 32 x 16 torus, generation by generation, from each cell's scale keys (alive 1, dead 0.001)"""
    T = by_target(x)
    cyc = cycles(x).get("Gen", 32.0)
    W, H, G = 32, 16, 128
    grid = np.zeros((G, W, H), bool)
    for d, f in T.items():
        m = re.match(r"C(\d+)_(\d+)$", d)
        if m and "scale" in f:
            k, v, _, _ = f["scale"]
            fr = (np.arange(G) + 0.5) / G
            grid[:, int(m.group(1)), int(m.group(2))] = np.interp(fr, k, v[:, 0]) > 0.5
    bad, first = 0, None
    for g in range(G):
        a, b = grid[g], grid[(g + 1) % G]
        n = sum(np.roll(np.roll(a, dx, 0), dy, 1) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy)
        want = (n == 3) | (a & (n == 2))
        e = int(np.sum(want != b))
        if e and first is None:
            first = g
        bad += e
    live = grid.sum(axis=(1, 2))
    return {"kind": "life", "w": W, "h": H, "gens": G, "cycle": cyc, "violations": bad, "first_bad": first, "closes": bool(np.array_equal(grid[0], grid[-1]) is not None and bad == 0),
            "live_min": int(live.min()), "live_max": int(live.max()), "live0": int(live[0]), "cells_ever": int(grid.any(axis=0).sum()), "transitions": G}


def _rotm(r):
    ax = np.array(r[:3], float); n = np.linalg.norm(ax)
    if n < 1e-12 or abs(r[3]) < 1e-12:
        return np.eye(3)
    ax /= n; c, s_ = math.cos(r[3]), math.sin(r[3])
    K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return np.eye(3) * c + s_ * K + (1 - c) * np.outer(ax, ax)


def rubik(x):
    """every key a cube rotation, every cubie in its own slot at every key, each move one slice turned about its axis,
    the second half the first undone in reverse, and solved at the end"""
    T = by_target(x)
    home = {m.group(1): np.array(nums(m.group(2))) for m in re.finditer(r'<Transform DEF="(Q\d+_\d+)"><Transform translation="([^"]+)">', x)}
    cubes = sorted({int(re.match(r"Q(\d+)_", d).group(1)) for d in home})
    out = []
    for c in cubes:
        names = sorted((d for d in home if d.startswith(f"Q{c}_")), key=lambda d: int(d.split("_")[1]))
        tr = {d: T[d]["rotation"] for d in names if d in T and "rotation" in T[d]}
        times = sorted({float(t) for d in tr for t in tr[d][0]})
        step = min(abs(v) for d in names for v in home[d] if abs(v) > 1e-6)
        def R(d, t):
            if d not in tr:
                return np.eye(3)
            k, v = tr[d][0], tr[d][1]
            i = int(np.searchsorted(k, t, side="right") - 1)
            return _rotm(v[max(0, min(i, len(k) - 1))])   # at a key time: the value at (or held from) that key
        lattice_bad, slot_bad, states = 0, 0, []
        for t in times:
            Rs = {d: R(d, t) for d in names}
            lattice_bad += sum(1 for M in Rs.values() if np.max(np.abs(M - np.round(M))) > 1e-3)
            slots = [tuple(np.round(Rs[d] @ home[d] / step).astype(int)) for d in names]
            slot_bad += len(slots) - len(set(slots))
            states.append(Rs)
        turns, bad_turns = [], 0
        for a, b in zip(states, states[1:]):
            movers = [d for d in names if np.max(np.abs(a[d] - b[d])) > 1e-3]
            if not movers:
                continue
            rel = [b[d] @ a[d].T for d in movers]
            same = all(np.max(np.abs(r - rel[0])) < 1e-3 for r in rel)
            w = np.array([rel[0][2, 1] - rel[0][1, 2], rel[0][0, 2] - rel[0][2, 0], rel[0][1, 0] - rel[0][0, 1]])
            ang = math.degrees(math.acos(max(-1, min(1, (np.trace(rel[0]) - 1) / 2))))
            axis = int(np.argmax(np.abs(w))) if np.linalg.norm(w) > 1e-6 else None
            pos = [a[d] @ home[d] for d in movers]
            if axis is None:   # a half turn: its axis is the rotation's +1 eigenvector
                ev, evec = np.linalg.eig(rel[0]); axis = int(np.argmax(np.abs(np.real(evec[:, np.argmin(np.abs(ev - 1))]))))
            layer = {round(p[axis] / step) for p in pos}
            full = [d for d in names if round((a[d] @ home[d])[axis] / step) in layer]
            ok = same and len(layer) == 1 and set(full) == set(movers) and min(ang % 90, 90 - ang % 90) < 1e-2   # keys hold 4 decimals: 1.5708 rad is 89.9997 deg
            bad_turns += (not ok)
            turns.append((axis, next(iter(layer)), round(ang), rel[0]))
        n = len(turns)
        pal = n % 2 == 0 and all(turns[i][0] == turns[n - 1 - i][0] and turns[i][1] == turns[n - 1 - i][1] and np.allclose(turns[i][3] @ turns[n - 1 - i][3], np.eye(3), atol=1e-3) for i in range(n // 2))
        solved = all(np.allclose(R(d, times[-1]), np.eye(3), atol=1e-3) for d in names)
        out.append({"cube": c, "cubies": len(names), "size": int(round(2 * max(abs(v) for d in names for v in home[d]) / step)) + 1, "keys": len(times), "turns": n, "bad_turns": bad_turns,
                    "lattice_bad": lattice_bad, "slot_bad": slot_bad, "palindrome": bool(pal), "solved": bool(solved)})
    return {"kind": "rubik", "cubes": out}


def ocean(x):
    """'each column on its own phase of one travelling wave': every column runs the same profile, only delayed. Per column
    the keys (one period of the clock) give harmonics 1 and 2; one profile means equal amplitudes everywhere and phi2 - 2 phi1
    the same constant everywhere. The delays form the wave's front; its gradient is the local wavenumber, and the
    deep-water dispersion relation w^2 = g k says what gravity that wave would need."""
    T = by_target(x)
    cyc = cycles(x).get("Tide", 6.0)
    w = 2 * math.pi / cyc
    cells = {}
    for d, f in T.items():
        m = re.match(r"W(\d+)_(\d+)$", d)
        if m and "translation" in f:
            k, v, _, _ = f["translation"]
            n = len(k) - 1
            if not np.allclose(k, np.linspace(0, 1, n + 1), atol=1e-3) or np.linalg.norm(v[0] - v[-1]) > 1e-6:
                continue
            cells[(int(m.group(1)), int(m.group(2)))] = (v[0, 0], v[0, 2], np.fft.rfft(v[:-1, 1]) / n)
    I = max(a for a, b in cells) + 1
    J = max(b for a, b in cells) + 1
    C = np.array([[cells[(a, b)][2] for b in range(J)] for a in range(I)])
    X = np.array([[cells[(a, b)][0] for b in range(J)] for a in range(I)])
    Z = np.array([[cells[(a, b)][1] for b in range(J)] for a in range(I)])
    a1, a2 = 2 * np.abs(C[..., 1]), 2 * np.abs(C[..., 2]) if C.shape[-1] > 2 else None
    p1 = np.angle(C[..., 1])
    lock = np.angle(np.exp(1j * (np.angle(C[..., 2]) - 2 * p1))) if a2 is not None else None
    lock_dev = float(np.max(np.abs(np.angle(np.exp(1j * (lock - np.angle(np.mean(np.exp(1j * lock))))))))) if lock is not None else None
    # unwrap the front: along z in every row, then the rows against the middle column
    u = np.unwrap(p1, axis=1)
    mid = J // 2
    u = u - u[:, mid:mid + 1] + np.unwrap(p1[:, mid])[:, None]
    gx = np.gradient(u, X[:, 0], axis=0)
    gz = np.gradient(u, Z[0, :], axis=1)
    kl = np.hypot(gx, gz)
    km = float(np.median(kl))
    # how far the front is from flat: the best plane through it, and what is left over
    A = np.c_[np.ones(u.size), X.ravel(), Z.ravel()]
    co, *_ = np.linalg.lstsq(A, u.ravel(), rcond=None)
    flat_rms = float(np.sqrt(np.mean((A @ co - u.ravel()) ** 2)))
    return {"kind": "ocean", "columns": len(cells), "grid": [I, J], "keys": 2 * (C.shape[-1] - 1), "cycle": cyc, "omega": w,
            "amp1": float(a1.mean()), "amp1_cv": float(a1.std() / a1.mean()), "amp2": float(a2.mean()) if a2 is not None else 0.0, "amp2_cv": float(a2.std() / a2.mean()) if a2 is not None and a2.mean() > 1e-6 else 0.0,
            "lock_dev": lock_dev, "k": km, "k_min": float(kl.min()), "k_max": float(kl.max()), "wavelength": 2 * math.pi / km, "speed": w / km,
            "g_deep": w * w / km, "front_curve_rms": flat_rms, "max_step": float(max(np.max(np.abs(np.diff(u, axis=0))), np.max(np.abs(np.diff(u, axis=1))))), "mirror": float(np.max(np.abs(np.angle(np.exp(1j * (p1 - p1[:, ::-1])))))),
            "period_deep_earth": 2 * math.pi / math.sqrt(9.80665 * km)}


def firework(x):
    """each spark from its burst on: ballistic with linear drag, x(t) = (v0/c)(1 - e^-ct) across and the same with
    gravity in height; c from the horizontal keys, then g and the launch speed from the vertical ones; one g for all"""
    T = by_target(x)
    cyc = cycles(x).get("Show", 7.0)
    rows, shells = [], []
    for d, f in T.items():
        m = re.match(r"K(\d+)_(\d+)$", d)
        if m and "translation" in f:
            k, v, _, _ = f["translation"]
            i0 = int(np.argmax(v[:, 1]))
            seq = [i0]
            for i in range(i0 + 1, len(k)):
                if np.linalg.norm(v[i] - v[i - 1]) > 1e-6 and np.linalg.norm(v[i] - v[0]) > 1e-6:
                    seq.append(i)
                else:
                    break
            if len(seq) < 4:
                continue
            t = (k[seq] - k[seq[0]]) * cyc
            P = v[seq] - v[seq[0]]
            best = None
            for c in np.exp(np.linspace(math.log(0.01), math.log(20), 400)):
                e = (1 - np.exp(-c * t)) / c
                hz = np.c_[e]
                err = 0.0
                for j in (0, 2):
                    co, *_ = np.linalg.lstsq(hz, P[:, j], rcond=None); err += float(np.sum((hz @ co - P[:, j]) ** 2))
                A = np.c_[e, (e - t) / c]
                cy, *_ = np.linalg.lstsq(A, P[:, 1], rcond=None); err += float(np.sum((A @ cy - P[:, 1]) ** 2))
                if best is None or err < best[0]:
                    best = (err, c, cy[1], math.sqrt(err / (3 * len(t))))
            rows.append({"c": best[1], "g": best[2], "rms": best[3]})
        m2 = re.match(r"Sh(\d+)$", d)
        if m2 and "translation" in f:
            k, v, _, _ = f["translation"]
            i = int(np.argmax(v[:, 1]))
            j = max(q for q in range(i) if abs(v[q, 1] - v[0, 1]) < 1e-6) if i else 0
            shells.append({"rise": float(v[i, 1] - v[0, 1]), "t": float((k[i] - k[j]) * cyc), "keys_in_rise": int(i - j)})
    total = sum(1 for d, f in T.items() if re.match(r"K\d+_\d+$", d) and "translation" in f)
    g = np.array([r["g"] for r in rows]); c = np.array([r["c"] for r in rows]); rms = np.array([r["rms"] for r in rows])
    gm = float(np.median(g))
    sh = shells[0] if shells else None
    return {"kind": "firework", "sparks": len(rows), "sparks_total": total, "g": gm, "g_spread": float(np.std(g) / abs(gm)), "drag": float(np.median(c)), "drag_spread": float(np.std(c) / np.median(c)),
            "rms": float(np.median(rms)), "rms_worst": float(np.max(rms)), "keys_per_arc": 5, "cycle": cyc, "shells": len(shells), "shell": sh,
            "shell_v_keys": sh["rise"] / sh["t"] if sh else None, "shell_t_ballistic": math.sqrt(2 * sh["rise"] / gm) if sh and gm > 0 else None, "shell_v0": math.sqrt(2 * gm * sh["rise"]) if sh and gm > 0 else None}


def fourier(x):
    """every arm turns at a whole multiple of one base frequency (a Fourier series), so the tip closes its figure"""
    T = by_target(x)
    cyc = cycles(x).get("Pen", 60.0)
    arms = []
    for d, f in T.items():
        m = re.match(r"A(\d+)_(\d+)$", d)
        if m and "rotation" in f:
            k, v, _, _ = f["rotation"]
            a = signed_angle_z(v)
            n = (a[-1] - a[0]) / (2 * math.pi)
            lin = float(np.max(np.abs(np.diff(a) / np.diff(k) - (a[-1] - a[0]) / (k[-1] - k[0]))) * (k[1] - k[0])) if len(k) > 2 else 0.0
            arms.append((int(m.group(1)), int(m.group(2)), n, lin, float(np.max(np.abs(np.diff(a))))))
    ns = np.array([a[2] for a in arms])
    chains = sorted({a[0] for a in arms})
    # the arms are nested, each turning relative to its parent: an arm's own frequency is the running sum along its chain
    absn = {}
    for c in chains:
        acc = 0.0
        for a in sorted((a for a in arms if a[0] == c), key=lambda a: a[1]):
            acc += a[2]; absn[(c, a[1])] = acc
    absv = np.array(list(absn.values()))
    per = {c: sorted(int(round(absn[(c, j)])) for (cc, j) in absn if cc == c) for c in chains}
    distinct = all(len(set(v)) == len(v) for v in per.values())
    max_step = max(a[4] for a in arms)
    return {"kind": "fourier", "arms": len(arms), "chains": len(chains), "per_chain": [sum(1 for a in arms if a[0] == c) for c in chains], "cycle": cyc,
            "harm_err": float(np.max(np.abs(ns - np.round(ns)))), "harmonics": per[chains[0]], "distinct": distinct, "nonlinear": float(max(a[3] for a in arms)),
            "max_key_step": max_step, "slerp_safe": max_step < math.pi - 1e-3,
            "closes": bool(np.max(np.abs(ns - np.round(ns))) < 1e-3)}


# ---------------------------------------------------------------------------------------------------------------------
def _qmul(a, b):
    w1, x1, y1, z1 = a
    w2, x2, y2, z2 = b
    return np.array([w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2,
                     w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2])


def _qmat(q):
    w, x, y, z = np.asarray(q, float) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def self_stress(P, struts, cables):
    """equilibrium matrix of the pin-jointed frame (nodes P, members struts + cables); its null space is the set of
    self-stress states. Returns (dimension, force densities scaled so the mean cable q = 1)"""
    M = list(struts) + list(cables)
    A = np.zeros((3 * len(P), len(M)))
    for k, (i, j) in enumerate(M):
        u = P[j] - P[i]
        A[3 * i:3 * i + 3, k] += u
        A[3 * j:3 * j + 3, k] -= u
    s = np.linalg.svd(A, compute_uv=False)
    tol = 1e-5 * s[0]   # positions come through USD as float32
    dim = int(sum(1 for v in s if v < tol)) + max(0, len(M) - len(s))
    _, _, Vt = np.linalg.svd(A)
    q = Vt[-1]
    q = q / q[len(struts):].mean()
    return dim, q, s[-1] / s[0]


def tensegrity_twin(parsed, control=False):
    """Witness 27: MuJoCo built only from OpenUSD's parse of the tensegrity twin. Halves -> capsules; each strut's
    prismatic joint + drive -> a slide joint with that stiffness (the strut's own force gauge); each distance joint
    -> a spatial tendon between the half ends, stiffness from the PhysX spring, slack below maxDistance (tension only:
    springlength '0 rest' is MuJoCo's dead band). Two runs: hold (gravity off, 2 s) and drop (the parsed gravity, 3 s)."""
    import mujoco
    B, PJ, DJ = parsed["bodies"], parsed["struts"], parsed["cables"]
    up = 1 if parsed["up"] == "Y" else 2
    g = np.array(parsed["gravity"], float)
    node = {}
    for path, b in B.items():
        R = _qmat(b["rot"])
        node[path] = np.array(b["pos"]) + R @ np.array([0, 0, b["h"]])
    paths = [p for j in PJ for p in (j["body0"], j["body1"])]
    idx = {p: i for i, p in enumerate(paths)}
    P = np.array([node[p] for p in paths])
    struts = [(idx[j["body0"]], idx[j["body1"]]) for j in PJ]
    cables = [(idx[c["body0"]], idx[c["body1"]]) for c in DJ]
    dim, q, cond = self_stress(P, struts, cables)
    L0 = {s: np.linalg.norm(P[s[1]] - P[s[0]]) for s in struts}
    xml = ['<mujoco model="g20-tensegrity-twin">', '<compiler angle="radian" autolimits="true"/>',
           '<option timestep="0.0005" integrator="implicitfast" gravity="0 0 0"/>', '<worldbody>']
    nrm = ["0 0 1", "0 1 0", "0 0 1"][up]
    xml.append(f'<geom name="ground" type="plane" size="6 6 0.1" zaxis="{nrm}" contype="2" conaffinity="1" friction="0.8"/>')
    for j in PJ:
        a, b = B[j["body0"]], B[j["body1"]]
        Ra, Rb = _qmat(a["rot"]), _qmat(b["rot"])
        prel = Ra.T @ (np.array(b["pos"]) - np.array(a["pos"]))
        qa_inv = np.array(a["rot"]) * np.array([1, -1, -1, -1])
        qrel = _qmul(qa_inv, np.array(b["rot"]))
        axis_b = Rb.T @ Ra @ np.array([0, 0, 1.0])         # the joint's Z (body0's frame, rot0 = identity) seen from body1
        jp = np.array(j["pos1"])
        r = 0.03
        cap = lambda bb, nm: f'<geom name="g_{nm}" type="capsule" fromto="0 0 {-bb["h"]} 0 0 {bb["h"]}" size="{r}" mass="{bb["mass"]}" contype="1" conaffinity="2"/>'
        na, nb = j["body0"].split("/")[-1], j["body1"].split("/")[-1]
        xml.append(f'<body name="{na}" pos="{" ".join(map(str, a["pos"]))}" quat="{" ".join(map(str, a["rot"]))}"><freejoint/>{cap(a, na)}'
                   f'<site name="s_{na}" pos="0 0 {a["h"]}" size="0.01"/>'
                   f'<body name="{nb}" pos="{" ".join(map(str, prel))}" quat="{" ".join(map(str, qrel))}">'
                   f'<joint name="j_{na}" type="slide" pos="{" ".join(map(str, jp))}" axis="{" ".join(map(str, axis_b))}" stiffness="{j["drive"]["stiffness"]}" damping="{j["drive"]["damping"]}"/>'
                   f'{cap(b, nb)}<site name="s_{nb}" pos="0 0 {b["h"]}" size="0.01"/></body></body>')
    xml.append('</worldbody><tendon>')
    for k, c in enumerate(DJ):
        na, nb = c["body0"].split("/")[-1], c["body1"].split("/")[-1]
        xml.append(f'<spatial name="c{k}" stiffness="{c["k"]}" damping="{c["c"]}" springlength="0 {c["max"]}"><site site="s_{na}"/><site site="s_{nb}"/></spatial>')
    xml.append('</tendon></mujoco>')
    mjcf = "\n".join(xml)
    m = mujoco.MjModel.from_xml_string(mjcf)
    sites = [m.site("s_" + p.split("/")[-1]).id for p in paths]
    rest = np.array([c["max"] for c in DJ])
    kc = np.array([c["k"] for c in DJ])
    ks = np.array([j["drive"]["stiffness"] for j in PJ])

    def measure(d):
        X = np.array([d.site_xpos[s] for s in sites])
        T = kc * np.maximum(0, d.ten_length - rest)
        comp = np.array([ks[i] * (L0[s] - np.linalg.norm(X[s[1]] - X[s[0]])) for i, s in enumerate(struts)])
        return X, T, comp

    t0 = time.time()
    d = mujoco.MjData(m)
    mujoco.mj_forward(m, d)
    X0, T0, _ = measure(d)
    for _ in range(int(2.0 / m.opt.timestep)):
        mujoco.mj_step(m, d)
    X, T, comp = measure(d)
    hold = {"drift_mm": float(np.linalg.norm(X - P, axis=1).max() * 1000), "tension": [float(T.min()), float(T.max())],
            "compression": [float(comp.min()), float(comp.max())], "ratio": float(comp.mean() / T.mean()) if T.mean() > 0 else None,
            "start_tension": float(T0.mean()), "ke": float(np.sum(d.qvel ** 2))}
    # drop: the same model, the parsed gravity, from the stage's pose
    m.opt.gravity[:] = g   # the model is built in the stage's own axes, so the parsed gravity goes in as it is
    d = mujoco.MjData(m)
    mujoco.mj_forward(m, d)
    tr = {"t": [], "h": [], "tmax": [], "tmin": [], "cmax": []}
    peak_t, min_t, peak_c, low, settle = 0.0, 1e9, 0.0, 1e9, None
    n = int(3.0 / m.opt.timestep)
    for i in range(n):
        mujoco.mj_step(m, d)
        if i % 20 == 0:
            Xd, Td, cd = measure(d)
            h = float(Xd[:, up].mean())
            peak_t, min_t, peak_c, low = max(peak_t, Td.max()), min(min_t, Td.min()), max(peak_c, cd.max()), min(low, Xd[:, up].min())
            if i % 200 == 0:
                tr["t"].append(round(i * m.opt.timestep, 3)); tr["h"].append(round(h, 4)); tr["tmax"].append(round(float(Td.max()), 2))
                tr["tmin"].append(round(float(Td.min()), 2)); tr["cmax"].append(round(float(cd.max()), 2))
            ke = 0.5 * float(np.sum(d.qvel ** 2))
            if settle is None and i * m.opt.timestep > 0.3 and ke < 2e-3:
                settle = i * m.opt.timestep
    Xd, Td, cd = measure(d)
    lowest3 = sorted(range(12), key=lambda k: Xd[k, up])[:3]
    tri = sorted(lowest3)
    face = all(tuple(sorted(p)) in {tuple(sorted(c)) for c in cables} for p in itertools.combinations(tri, 2))
    lens = [np.linalg.norm(Xd[s[1]] - Xd[s[0]]) / L0[s] - 1 for s in struts]
    drop = {"start_h": float(P[:, up].mean()), "rest_h": float(Xd[:, up].mean()), "rest_lowest": float(Xd[:, up].min()), "peak_tension": float(peak_t), "min_tension": float(min_t),
            "peak_compression": float(peak_c), "lowest_node": float(low), "settle_s": settle, "rests_on_cable_triangle": bool(face),
            "strut_strain_max": float(np.abs(lens).max()), "slack_cables_at_rest": int((Td <= 0).sum()), "trace": tr}
    mass = float(sum(b["mass"] for b in B.values()))
    return {"ok": True, "engine": "MuJoCo " + mujoco.__version__, "ms": round((time.time() - t0) * 1000), "mjcf": mjcf,
            "nodes": len(P), "struts": len(struts), "cables": len(cables), "self_stress_dim": dim, "q_strut": [float(v) for v in q[:len(struts)]],
            "q_cable_spread": float(np.ptp(q[len(struts):])), "sqrt6": math.sqrt(6), "cable_len": float(np.mean([np.linalg.norm(P[b] - P[a]) for a, b in cables])),
            "strut_len": float(np.mean(list(L0.values()))), "k_cable": float(kc.mean()), "k_strut": float(ks.mean()), "mass": mass, "g": float(np.linalg.norm(g)),
            "hold": hold, "drop": drop, "control": bool(control)}


# ---------------------------------------------------------------------------------------------------------------------
# G scenes (live Blender geometry nodes). Their meshes come out in Blender's own axes (Z up) inside the exporter's
# Transform, so these read the IndexedFaceSet points as Blender holds them. Each also gets the scene's sliders.
def _ifs(x, obj):
    m = re.search(r'<IndexedFaceSet DEF="ME_%s[^"]*"' % re.escape(obj), x)
    if not m:
        raise ValueError("no IndexedFaceSet for " + obj)
    seg = x[m.start():x.index("</IndexedFaceSet>", m.start())]
    ci = [int(t) for t in re.search(r'coordIndex="([^"]*)"', seg).group(1).split()]
    P = np.array(re.search(r'<Coordinate[^>]*point="([^"]*)"', seg).group(1).split(), float).reshape(-1, 3)
    faces, cur = [], []
    for t in ci:
        if t < 0:
            faces.append(cur)
            cur = []
        else:
            cur.append(t)
    if cur:
        faces.append(cur)
    C = None
    cm = re.search(r'<Color(RGBA)?[^>]*color="([^"]*)"', seg)
    if cm:
        C = np.array(cm.group(2).split(), float).reshape(-1, 4 if cm.group(1) else 3)[:, :3]
        cix = re.search(r'colorIndex="([^"]*)"', seg)
        if cix:   # per-corner colour indices: give each point the colour of a corner that uses it
            idx = [int(t) for t in cix.group(1).split()]
            Cv = np.zeros((len(P), 3))
            for pi_, ck in zip(ci, idx):
                if pi_ >= 0:
                    Cv[pi_] = C[ck]
            C = Cv
    K = None
    km = re.search(r'<CoordinateInterpolator DEF="CI_%s" key="([^"]*)" keyValue="([^"]*)"' % re.escape(obj), x)
    if km:
        K = np.array(km.group(2).split(), float).reshape(-1, len(P), 3)
    return P, faces, C, K


def _components(n, faces):
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for f in faces:
        r0 = find(f[0])
        for v in f[1:]:
            r = find(v)
            if r != r0:
                parent[r] = r0
    groups = {}
    for v in range(n):
        groups.setdefault(find(v), []).append(v)
    return [np.array(g) for g in groups.values()]


def _hubs_and_tubes(P, comps, hub_max):
    """hubs: compact components (spheres); tubes: long ones. Each tube's two end rings sit on two hubs."""
    hubs, tubes = [], []
    for c in comps:
        q = P[c]
        ctr = q.mean(axis=0)
        (hubs if np.linalg.norm(q - ctr, axis=1).max() < hub_max else tubes).append(c)
    H = np.array([P[c].mean(axis=0) for c in hubs])
    edges = []
    for c in tubes:
        q = P[c]
        ctr = q.mean(axis=0)
        ax = np.linalg.svd(q - ctr)[2][0]
        t = (q - ctr) @ ax
        ends = [q[t < 0].mean(axis=0), q[t >= 0].mean(axis=0)]
        ij = [int(np.argmin(np.linalg.norm(H - e, axis=1))) for e in ends]
        edges.append((min(ij), max(ij), c))
    return H, hubs, edges


def g20_dome(x, params):
    """Fuller's dome as a truss: the drawn hubs and struts (recovered from the exported tubes), pinned at the equator ring,
    under their own weight. Graded: rigidity (no mechanism), the force solve, and the colours the scene drew."""
    P, faces, C, _ = _ifs(x, "G20_Dome")
    comps = _components(len(P), faces)
    H, hubs, edges = _hubs_and_tubes(P, comps, 0.12)
    E = sorted({(i, j) for i, j, _ in edges if i != j})
    col = {}
    for i, j, c in edges:
        col[(i, j)] = C[c].mean(axis=0) if C is not None else None
    n = len(H)
    sup = H[:, 2] < 1e-3
    free = ~sup
    R = float(np.linalg.norm(H, axis=1).mean())
    L = np.array([np.linalg.norm(H[j] - H[i]) for i, j in E])
    # rigidity matrix over the free hubs
    fi = -np.ones(n, int)
    fi[free] = np.arange(free.sum())
    Rm = np.zeros((len(E), 3 * free.sum()))
    for k, (i, j) in enumerate(E):
        e = (H[j] - H[i]) / L[k]
        if fi[i] >= 0:
            Rm[k, 3 * fi[i]:3 * fi[i] + 3] = -e
        if fi[j] >= 0:
            Rm[k, 3 * fi[j]:3 * fi[j] + 3] = e
    sv = np.linalg.svd(Rm, compute_uv=False)
    rank = int((sv > 1e-8 * sv[0]).sum())
    # stiffness method, uniform EA, each strut's weight in proportion to its length (mean strut = 1), half to each end
    w = L / L.mean()
    f = np.zeros((n, 3))
    for (i, j), wk in zip(E, w):
        f[i, 2] -= wk / 2
        f[j, 2] -= wk / 2
    K = np.zeros((3 * n, 3 * n))
    for (i, j), l in zip(E, L):
        e = (H[j] - H[i]) / l
        kk = np.outer(e, e) / l
        for a, b, sg in ((i, i, 1), (j, j, 1), (i, j, -1), (j, i, -1)):
            K[3 * a:3 * a + 3, 3 * b:3 * b + 3] += sg * kk
    fr = np.repeat(free, 3)
    u = np.zeros(3 * n)
    u[fr] = np.linalg.solve(K[np.ix_(fr, fr)], f.reshape(-1)[fr])
    U = u.reshape(n, 3)
    N = np.array([((H[j] - H[i]) / l) @ (U[j] - U[i]) / l for (i, j), l in zip(E, L)])
    big = np.abs(N).max()
    agree = tot = 0
    for (i, j), Nk in zip(E, N):
        c = col.get((i, j))
        if c is None or abs(Nk) < 0.1 * big:
            continue
        tot += 1
        warm = c[0] > c[2]
        agree += int(warm == (Nk < 0))
    # the hoops: near-horizontal struts off the ring; where does their force change sign?
    hoops = []
    for (i, j), Nk, l in zip(E, N, L):
        if sup[i] and sup[j]:
            continue
        if abs(H[j][2] - H[i][2]) / l < 0.2:
            zm = (H[i][2] + H[j][2]) / 2
            hoops.append((math.degrees(math.acos(min(1, zm / R))), float(Nk)))
    comp = [t for t, v in hoops if v < 0]
    tens = [t for t, v in hoops if v > 0]
    phi = math.degrees(math.acos((math.sqrt(5) - 1) / 2))
    react = float(-f[:, 2][free].sum())
    return {"kind": "g20-dome", "hubs": n, "struts": len(E), "supports": int(sup.sum()), "R": R, "rank": rank, "dof": int(3 * free.sum()),
            "maxwell": len(E) - int(3 * free.sum()), "agree": agree, "graded": tot, "max_compression": float(-N.min()), "max_tension": float(N.max()),
            "hoop_comp_max_deg": max(comp) if comp else None, "hoop_tens_min_deg": min(tens) if tens else None, "phi_membrane": phi,
            "weight": react, "tubes": len(edges), "hoops": sorted(hoops)}


def _chladni(x, y, n, m):
    X = (x / 4 + 0.5) * np.pi
    Y = (y / 4 + 0.5) * np.pi
    return np.cos(n * X) * np.cos(m * Y) - np.cos(m * X) * np.cos(n * Y)


def g15_chladni(x, params):
    """the sand: where it starts, where it ends, measured against the mode the scene names; and the mode itself checked
    as a free-edge (Neumann) eigenmode of the Laplacian by finite differences"""
    n, m, d = params.get("N", 3), params.get("M", 5), params.get("Line", 0.08)
    P, faces, _, K = _ifs(x, "G15_Chladni")
    if K is None:
        raise ValueError("no baked keys for the sand")
    grains = np.array([f for f in faces if len(f) == 3 and P[f, 2].mean() > 0.615])
    rng = np.random.default_rng(5)
    u = rng.uniform(-1.98, 1.98, (200000, 2))
    uniform = float(np.mean(np.abs(_chladni(u[:, 0], u[:, 1], n, m)) < d))
    frac, inside = [], True
    for k in range(len(K)):
        c = K[k][grains].mean(axis=1)
        frac.append(float(np.mean(np.abs(_chladni(c[:, 0], c[:, 1], n, m)) < d)))
        inside = inside and bool(np.all(np.abs(c[:, :2]) <= 2.0))
    # the mode: -Laplacian f / f on a 401 x 401 grid (h = 1 cm), and the normal derivative on the four edges
    h = 0.01
    g = np.arange(-2, 2 + h / 2, h)
    XX, YY = np.meshgrid(g, g, indexing="ij")
    F = _chladni(XX, YY, n, m)
    lap = (F[2:, 1:-1] + F[:-2, 1:-1] + F[1:-1, 2:] + F[1:-1, :-2] - 4 * F[1:-1, 1:-1]) / h ** 2
    sel = np.abs(F[1:-1, 1:-1]) > 0.3
    lam = -lap[sel] / F[1:-1, 1:-1][sel]
    k2 = (math.pi / 4) ** 2 * (n * n + m * m)
    dn = max(np.abs((F[1, :] - F[0, :]) / h).max(), np.abs((F[-1, :] - F[-2, :]) / h).max(), np.abs((F[:, 1] - F[:, 0]) / h).max(), np.abs((F[:, -1] - F[:, -2]) / h).max())
    grad = np.abs(np.gradient(F, h)[0]).max()
    return {"kind": "g15-chladni", "n": n, "m": m, "band": d, "grains": len(grains), "keys": len(K), "frac": frac, "uniform": uniform,
            "inside": inside, "lam_mean": float(lam.mean()), "lam_spread": float(lam.std() / lam.mean()), "k2": k2, "edge_slope": float(dn / grad),
            "whole": bool(abs(n - round(n)) < 1e-6 and abs(m - round(m)) < 1e-6), "cycle": 4.0}


def g19_tesseract(x, params):
    """lift the drawn shadow back to 4D: every vertex of a +-1 hypercube lies on the 3-sphere of radius 2 in R4, and the
    scene's projection is p = 1.3 (x, y, z) / (D - w) + (0, 0, 1.5); so each hub's w solves one quadratic. Then all 32
    edges must be 2 long, every corner square, and each key a rotation of the first (no stretch)."""
    D = params.get("Distance", 3.0)
    P, faces, _, K = _ifs(x, "G19_Tesseract")
    keys = K if K is not None else P[None]
    comps = _components(len(P), faces)
    H0, hubs, edges = _hubs_and_tubes(keys[0], comps, 0.1)
    E = sorted({(i, j) for i, j, _ in edges if i != j})
    import itertools as it
    picks = list(range(0, len(keys), max(1, len(keys) // 12)))
    worst_len = worst_cos = worst_rig = 0.0
    Q0 = None
    amb_max = 0
    for k in picks:
        Hk = np.array([keys[k][c].mean(axis=0) for c in hubs])
        p = Hk - np.array([0, 0, 1.5])
        a = (p ** 2).sum(axis=1) / 1.69
        disc = np.sqrt(np.maximum(0, (2 * a * D) ** 2 - 4 * (a + 1) * (a * D * D - 4)))
        r1, r2 = (2 * a * D - disc) / (2 * (a + 1)), (2 * a * D + disc) / (2 * (a + 1))
        cand = [[w for w in (r1[i], r2[i]) if -2.02 <= w <= 2.02] or [r1[i]] for i in range(len(Hk))]
        amb = [i for i in range(len(Hk)) if len(cand[i]) > 1]
        amb_max = max(amb_max, len(amb))
        nbr = {v: [j if i == v else i for i, j in E if v in (i, j)] for v in range(len(Hk))}
        lift = lambda v, w: np.append(p[v] * (D - w) / 1.3, w)
        best = None
        for start in range(len(cand[0])):   # fix hub 0's root, then walk the edges: each new hub takes the root that puts it 2 from the hub it was reached from
            W = {0: cand[0][start]}
            todo = [0]
            while todo:
                v = todo.pop(0)
                for u in nbr[v]:
                    if u not in W:
                        W[u] = min(cand[u], key=lambda w: abs(np.linalg.norm(lift(u, w) - lift(v, W[v])) - 2))
                        todo.append(u)
            Q = np.array([lift(v, W[v]) for v in range(len(Hk))])
            err = max(abs(np.linalg.norm(Q[j] - Q[i]) - 2) for i, j in E)
            if best is None or err < best[0]:
                best = (err, Q)
        err, Q = best
        worst_len = max(worst_len, err)
        for v in range(len(Q)):
            nb = [Q[j] - Q[v] if i == v else Q[i] - Q[v] for i, j in E if v in (i, j)]
            for e1, e2 in it.combinations(nb, 2):
                worst_cos = max(worst_cos, abs(e1 @ e2) / (np.linalg.norm(e1) * np.linalg.norm(e2)))
        if Q0 is None:
            Q0 = Q
        else:   # orthogonal Procrustes: the best rotation (or reflection) taking key 0 onto this key
            Uu, _, Vt = np.linalg.svd(Q0.T @ Q)
            Rr = Uu @ Vt
            worst_rig = max(worst_rig, float(np.abs(Q0 @ Rr - Q).max()))
    deg = [sum(1 for e in E if v in e) for v in range(len(H0))]
    return {"kind": "g19-tesseract", "hubs": len(H0), "edges": len(E), "degree": sorted(set(deg)), "keys": len(keys), "checked": len(picks),
            "edge_err": float(worst_len), "cos_max": float(worst_cos), "rigid_err": float(worst_rig), "D": D, "ambiguous": amb_max, "cycle": 10.0}


def g16_ripple(x, params):
    """fit two coherent circular sources to the drawn surface: h = A (sin(k r1 - p)/sqrt(r1) + sin(k r2 - p)/sqrt(r2)),
    wavelength and separation found by search, amplitude and phase by least squares; and the same with plane-wave
    amplitude (no 1/sqrt(r)) to see whether the spreading is there"""
    P, _, _, _ = _ifs(x, "G16_Ripple")
    rng = np.random.default_rng(3)
    S = P[rng.choice(len(P), min(2500, len(P)), replace=False)]
    xs, ys, hs = S[:, 0], S[:, 1], S[:, 2] - 0.4

    def fit(lam, sep, spread=True):
        k = 2 * np.pi / lam
        r1 = np.sqrt((xs - sep / 2) ** 2 + ys ** 2) + 0.05
        r2 = np.sqrt((xs + sep / 2) ** 2 + ys ** 2) + 0.05
        w1, w2 = (1 / np.sqrt(r1), 1 / np.sqrt(r2)) if spread else (1.0, 1.0)
        B = np.stack([np.sin(k * r1) * w1 + np.sin(k * r2) * w2, -np.cos(k * r1) * w1 - np.cos(k * r2) * w2], 1)
        coef, *_ = np.linalg.lstsq(B, hs, rcond=None)
        return float(np.sqrt(np.mean((B @ coef - hs) ** 2))), coef
    best = None
    for lam in np.arange(0.15, 1.5, 0.01):
        for sep in np.arange(0.0, 4.0, 0.05):
            r, c = fit(lam, sep)
            if best is None or r < best[0]:
                best = (r, lam, sep, c)
    _, lam, sep, _ = best
    for step in (0.002, 0.0004):
        for lam2 in np.arange(lam - 5 * step, lam + 5 * step, step):
            for sep2 in np.arange(sep - 25 * step, sep + 25 * step, step * 5):
                r, c = fit(lam2, sep2)
                if r < best[0]:
                    best = (r, lam2, sep2, c)
        _, lam, sep, _ = best
    res, lam, sep, coef = best
    A = float(np.hypot(*coef))
    flat, _ = fit(lam, sep, spread=False)
    return {"kind": "g16-ripple", "lam": float(lam), "sep": float(sep), "A": A, "rms": res, "rel": res / max(A, 1e-9), "rel_flat": flat / max(A, 1e-9),
            "lam_set": params.get("Wavelength"), "sep_set": params.get("Separation"), "A_set": params.get("Amplitude"),
            "nodal": int(2 * math.floor(sep / lam + 0.5)), "points": len(P), "sampled": len(S)}


def g21_harmonograph(x, params):
    """the pen's line: centre line from the tube's 4-point rings, time from height (the scene lifts the pen linearly),
    then the decay envelope (log-linear if the damping is linear friction) and the two frequencies per axis"""
    P, _, _, _ = _ifs(x, "G21_Harmonograph")
    rings = P[: len(P) // 4 * 4].reshape(-1, 4, 3)
    spread = float(np.linalg.norm(rings - rings.mean(axis=1, keepdims=True), axis=2).max())
    c = rings.mean(axis=1)
    N = params.get("Turns", 90.0)
    u = (1.55 - c[:, 2]) / 1.2
    o = np.argsort(u)
    u, X, Y = u[o], c[o, 0], c[o, 1]
    t = u * N
    r = np.hypot(X, Y)
    nb = 60
    edges = np.linspace(t.min(), t.max(), nb + 1)
    tm, lm = [], []
    for a, b in zip(edges[:-1], edges[1:]):
        s = (t >= a) & (t < b)
        if s.sum() > 3:
            tm.append(t[s][np.argmax(r[s])])
            lm.append(np.log(r[s].max()))
    tm, lm = np.array(tm), np.array(lm)
    slope, icpt = np.polyfit(tm, lm, 1)
    pred = slope * tm + icpt
    r2 = 1 - np.sum((lm - pred) ** 2) / np.sum((lm - lm.mean()) ** 2)
    d = -slope
    # frequencies: undo the decay, resample evenly in t, FFT; peaks in cycles per 2 pi
    tt = np.linspace(t.min(), t.max(), 16384)
    out = {}
    for nm, v in (("x", X), ("y", Y)):
        g = np.interp(tt, t, v) * np.exp(d * tt)
        spec = np.abs(np.fft.rfft((g - g.mean()) * np.hanning(len(g))))
        fq = np.fft.rfftfreq(len(g), tt[1] - tt[0]) * 2 * np.pi
        pk = [int(i) for i in np.argsort(spec)[::-1] if 0 < i < len(spec) - 1 and spec[i] >= spec[i - 1] and spec[i] >= spec[i + 1]][:2]
        out[nm] = sorted(float(fq[i] + (fq[1] - fq[0]) * 0.5 * (spec[i - 1] - spec[i + 1]) / (spec[i - 1] - 2 * spec[i] + spec[i + 1])) for i in pk)
    def env(v):   # each axis's own decay: log of its peak per window against time
        a, b_ = [], []
        for lo, hi in zip(edges[:-1], edges[1:]):
            s_ = (t >= lo) & (t < hi)
            if s_.sum() > 3:
                a.append(t[s_][np.argmax(np.abs(v[s_]))])
                b_.append(np.log(np.abs(v[s_]).max()))
        return -float(np.polyfit(a, b_, 1)[0])
    return {"kind": "g21-harmonograph", "damping": float(d), "dx": env(X), "dy": env(Y), "damping_set": params.get("Damping"), "r2": float(r2), "freqs": out,
            "ratio_set": params.get("Ratio"), "ring_spread": spread, "points": int(len(c)), "turns": N}


G_SCENES = {"G20": g20_dome, "G15": g15_chladni, "G19": g19_tesseract, "G16": g16_ripple, "G21": g21_harmonograph}


SCENES = {"life-on-a-torus": life, "rubik-engine": rubik, "kinetic-ocean": ocean, "seven-shell-firework": firework, "fourier-scribe": fourier, "wave-pendulum": wave_pendulum, "chaos-fan": chaos_fan, "galton-board": galton, "domino-galaxy": domino, "hopf-fibration": hopf}


def main():
    q = json.loads(sys.stdin.read())
    x = q["x3d"]
    if "<!ENTITY" in x:
        print(json.dumps({"ok": False, "error": "entities refused"}))
        return
    if q.get("teg"):
        print(json.dumps(tensegrity_twin(q["teg"], q.get("control"))))
        return
    if q.get("twin"):
        r = twin(q["twin"], q["name"], x, q["ref"])
        print(json.dumps(r))
        return
    if q["name"] in G_SCENES:
        t0 = time.time()
        r = G_SCENES[q["name"]](x, q.get("params") or {})
        r["ok"] = True
        r["ms"] = round((time.time() - t0) * 1000)
        print(json.dumps(r))
        return
    f = SCENES.get(q["name"])
    if not f:
        print(json.dumps({"ok": False, "error": "no physics model for " + q["name"]}))
        return
    t0 = time.time()
    r = f(x)
    r["ok"] = True
    r["ms"] = round((time.time() - t0) * 1000)
    print(json.dumps(r))


if __name__ == "__main__":
    main()
