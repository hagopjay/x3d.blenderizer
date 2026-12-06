// Witness 21: the physics in the exported X3D obeys physics. Not "matches Bullet" (12a does that) but laws any honest
// solver must keep, read from the document's own PositionInterpolator / OrientationInterpolator keys, so every engine that
// replays the document replays these:
//   21a  free flight: least squares on  ÿ = g − c·ẏ  over every stone's pre-contact keys recovers gravity (and the
//        linear drag c, logged beside the document's linearDampingFactor: X3D's factor is ODE-style per step, Bullet's
//        per second, so the same number need not mean the same physics)
//   21b  no energy from nowhere, for the SYSTEM: Σ m(½|v|² + |g|·h) over all stones never rises above its value at release.
//        One stone may gain energy when another hits it (the first draft graded per stone and failed on exactly that);
//        rotational energy is left out, which only loosens the bound: the stones start at rest
//   21c  dissipation: at the last key the stones' kinetic energy is under 5% of the potential energy they released
//        (G6 ends at 4 s with some stones still rolling, so "all at rest" would be false; the bound says how far from it)
//   21d  rotation is sampled finely enough: consecutive orientation keys turn less than 90°, else slerp between them is
//        ambiguous (a rotational Nyquist limit), and every axis is a unit vector
// Pure functions on the X3D text; the referee and its controls call them.

const nums = (s) => s.trim().split(/[\s,]+/).map(Number);

export function tracks(doc, rocks) {
  return rocks.map((n) => {
    const p = doc.match(new RegExp(`<PositionInterpolator DEF="PI_${n}" key="([^"]*)" keyValue="([^"]*)"`));
    const o = doc.match(new RegExp(`<OrientationInterpolator DEF="OI_${n}" key="([^"]*)" keyValue="([^"]*)"`));
    if (!p) return { n, missing: true };
    const v = nums(p[2]), pos = []; for (let i = 0; i + 2 < v.length; i += 3) pos.push([v[i], v[i + 1], v[i + 2]]);
    const r = o ? nums(o[2]) : [], rot = []; for (let i = 0; i + 3 < r.length; i += 4) rot.push([r[i], r[i + 1], r[i + 2], r[i + 3]]);
    return { n, key: nums(p[1]), pos, rot };
  });
}

export function laws(doc, rocks, cycle) {
  const g0 = nums((doc.match(/<RigidBodyCollection[^>]*gravity="([^"]*)"/) || [, '0 -9.81 0'])[1]), G = Math.hypot(...g0);
  const damp = +((doc.match(/<RigidBody DEF="(?:OB_)?G6_Rock_\d+"[^>]*linearDampingFactor="([^"]*)"/) || doc.match(/linearDampingFactor="([^"]*)"/) || [, NaN])[1]);
  const T = tracks(doc, rocks).filter((t) => !t.missing), out = { stones: T.length, G, damp };
  // 21a: per stone, keys 1.. until the first contact (|Δÿ| jumps by > 2 m/s² between keys), fitted together
  const X = [], Y = [];
  for (const t of T) {
    const dt = cycle * (t.key[1] - t.key[0]), y = t.pos.map((p) => p[1]);
    let prev = null;
    for (let k = 1; k + 1 < y.length; k++) {
      const a = (y[k + 1] - 2 * y[k] + y[k - 1]) / (dt * dt), v = (y[k + 1] - y[k - 1]) / (2 * dt);
      if (prev !== null && Math.abs(a - prev) > 2) break; prev = a; X.push(v); Y.push(a);
    }
  }
  // ÿ = g + b·ẏ  (b = −c): two-parameter least squares
  const n = X.length, sx = X.reduce((a, b) => a + b, 0), sy = Y.reduce((a, b) => a + b, 0), sxx = X.reduce((a, b) => a + b * b, 0), sxy = X.reduce((a, b, i) => a + b * Y[i], 0);
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx), g = (sy - b * sx) / n;
  const res = Math.sqrt(Y.reduce((a, yy, i) => a + (yy - (g + b * X[i])) ** 2, 0) / Math.max(1, n - 2));
  // Bullet damps v by (1 - d) per SECOND: the drag it implies is c = -ln(1 - d). Graded within 5% when d is in the document.
  const cWant = Number.isFinite(damp) && damp > 0 && damp < 1 ? -Math.log(1 - damp) : null, cRel = cWant ? Math.abs(-b - cWant) / cWant : null;
  out.a = { samples: n, g: -g, c: -b, cWant, cRel, rms: res, rel: Math.abs(-g - G) / G, ok: n >= 8 && Math.abs(-g - G) / G <= 0.01 && (cRel === null || cRel <= 0.05) };
  // 21b: system energy, masses from each RigidBody, central-difference velocities
  const mass = (n) => +((doc.match(new RegExp(`<RigidBody DEF="[^"]*${n}"[^>]*\\smass="([^"]*)"`)) || [, 1])[1]);
  const m = T.map((t) => mass(t.n)), K = Math.min(...T.map((t) => t.pos.length)), dt0 = cycle * (T[0].key[1] - T[0].key[0]);
  const vel = (t, k) => [0, 1, 2].map((j) => (t.pos[Math.min(k + 1, t.pos.length - 1)][j] - t.pos[Math.max(k - 1, 0)][j]) / ((Math.min(k + 1, t.pos.length - 1) - Math.max(k - 1, 0)) * dt0));
  const E = [], KE = [];
  for (let k = 0; k < K; k++) { let e = 0, ke = 0; T.forEach((t, i) => { const v = vel(t, k), kk = 0.5 * m[i] * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2); ke += kk; e += kk + m[i] * G * t.pos[k][1]; }); E.push(e); KE.push(ke); }
  const E0 = T.reduce((a, t, i) => a + m[i] * G * t.pos[0][1], 0), Emin = Math.min(...E), released = Math.max(1e-9, E0 - Emin);
  // key 0 is skipped: a one-sided difference there gives stones released from rest a speed they do not have yet
  let worst = -Infinity, at = 0; E.forEach((e, k) => { if (!k) return; const over = (e - E0) / released; if (over > worst) { worst = over; at = k; } });
  out.b = { worst, at, E0, ok: worst <= 0.02, masses: m.length };
  // 21c: kinetic energy left at the end, as a share of the potential energy released
  const pe = (k) => T.reduce((a, t, i) => a + m[i] * G * t.pos[k][1], 0), drop = Math.max(1e-9, pe(0) - pe(K - 1)), left = KE[K - 1] / drop;
  let fastest = 0, fw = null; for (const t of T) { const s2 = Math.hypot(...vel(t, t.pos.length - 1)); if (s2 > fastest) { fastest = s2; fw = t.n; } }
  out.c = { left, fastest, who: fw, ok: left < 0.05 };
  // 21d: angle between consecutive orientation keys (axis-angle -> quaternion, |dot| so the double cover does not count)
  const q = ([x, y, z, a]) => { const l = Math.hypot(x, y, z) || 1, s = Math.sin(a / 2); return [x / l * s, y / l * s, z / l * s, Math.cos(a / 2)]; };
  let step = 0, sw = null, axisErr = 0;
  for (const t of T) for (let k = 0; k < t.rot.length; k++) {
    axisErr = Math.max(axisErr, Math.abs(Math.hypot(t.rot[k][0], t.rot[k][1], t.rot[k][2]) - 1));
    if (k) { const a = q(t.rot[k - 1]), c = q(t.rot[k]), d = Math.min(1, Math.abs(a[0] * c[0] + a[1] * c[1] + a[2] * c[2] + a[3] * c[3])), ang = 2 * Math.acos(d) * 180 / Math.PI; if (ang > step) { step = ang; sw = t.n; } }
  }
  out.d = { step, who: sw, axisErr, ok: step < 90 && axisErr < 1e-3 };
  out.ok = out.a.ok && out.b.ok && out.c.ok && out.d.ok;
  return out;
}

// ---- the failing controls: each breaks one law in a copy of the document ----
const editTrack = (doc, tag, def, fn) => doc.replace(new RegExp(`(<${tag} DEF="${def}" key="[^"]*" keyValue=")([^"]*)"`), (m, head, kv) => head + fn(nums(kv)).map((x) => +x.toFixed(6)).join(' ') + '"');
/** gravity doubled: every stone's height measured from its release, doubled */
export const doubleG = (doc, rocks) => rocks.reduce((d, n) => editTrack(d, 'PositionInterpolator', `PI_${n}`, (v) => v.map((x, i) => (i % 3 === 1 ? v[1] + 2 * (x - v[1]) : x))), doc);
/** energy from nowhere: one stone lifted 1 m above its release point for its last third */
export const lift = (doc, rock) => editTrack(doc, 'PositionInterpolator', `PI_${rock}`, (v) => { const m = v.length / 3, top = v[1] + 1; return v.map((x, i) => (i % 3 === 1 && i / 3 >= m * 2 / 3 ? top : x)); });
/** one orientation key turned 200° about its own axis: slerp between its neighbours is no longer well defined */
export const spin = (doc, rock) => editTrack(doc, 'OrientationInterpolator', `OI_${rock}`, (v) => v.map((x, i) => (i === 4 * 10 + 3 ? x + 200 * Math.PI / 180 : x)));
