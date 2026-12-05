// Tile H's physics bridge card, for scenes with X3D RigidBodyPhysics (G6). Two parts:
//   1. what each side was told: Blender's Bullet settings | the X3D RigidBodyCollection | the UsdPhysics layer the hub
//      wrote, row by row, so a value that changes or has no home on the way is visible
//   2. live: the stones' motion as every engine replays it, measured from the baked Position keys (finite differences
//      between keys) and the X3D masses: kinetic and potential energy, momentum, fastest stone, stones at rest, lowest
//      point. These are computed from the replay, not from a running solver; rotational energy is left out (the X3D
//      gives no inertia, and the spec's default is the identity matrix).
import * as MORPH from './morph.mjs';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fx = (v, d = 3) => (v == null || Number.isNaN(v) ? '–' : Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v) ? v.toExponential(2) : (+v.toFixed(d)).toString());
const uniq = (a) => [...new Set(a.map((v) => fx(v)))].join(' / ');

/** The replay's energy curve: per key, kinetic, potential (m g y, floor at y = 0), momentum, speeds. */
export function series(doc, x3dBodies, g = 9.81) {
  const trs = MORPH.trsIn(doc).filter((m) => m.field === 'translation');
  const routes = [...doc.matchAll(/<ROUTE fromNode="([^"]+)" fromField="(?:position|position_changed)" toNode="([^"]+)"/g)].reduce((a, m) => ((a[m[2]] = m[1]), a), {});
  const mass = Object.fromEntries(x3dBodies.map((b) => [b.name, b.mass]));
  const tracks = trs.map((m) => ({ name: routes[m.to] || m.to.replace(/^OB_/, ''), m, mass: mass[routes[m.to] || m.to.replace(/^OB_/, '')] })).filter((t) => t.mass != null);
  if (!tracks.length) return null;
  const K = tracks[0].m.key.length, cycle = tracks[0].m.cycle, t = tracks[0].m.key.map((k) => k * cycle);
  const out = { t, cycle, n: tracks.length, ke: [], pe: [], p: [], vmax: [], rest: [], miny: [], names: tracks.map((q) => q.name) };
  const pos = (tr, k) => tr.m.kv.slice(k * 3, k * 3 + 3);
  for (let k = 0; k < K; k++) {
    let ke = 0, pe = 0, px = 0, py = 0, pz = 0, vmax = 0, rest = 0, miny = Infinity;
    for (const tr of tracks) {
      const a = Math.max(0, k - 1), b = Math.min(K - 1, k + 1), dt = t[b] - t[a] || 1, p0 = pos(tr, a), p1 = pos(tr, b), here = pos(tr, k);
      const v = [(p1[0] - p0[0]) / dt, (p1[1] - p0[1]) / dt, (p1[2] - p0[2]) / dt], s = Math.hypot(...v);
      ke += 0.5 * tr.mass * s * s; pe += tr.mass * g * here[1]; px += tr.mass * v[0]; py += tr.mass * v[1]; pz += tr.mass * v[2];
      vmax = Math.max(vmax, s); if (s < 0.05) rest++; miny = Math.min(miny, here[1]);
    }
    out.ke.push(ke); out.pe.push(pe); out.p.push(Math.hypot(px, py, pz)); out.vmax.push(vmax); out.rest.push(rest); out.miny.push(miny);
  }
  return out;
}

/** The card. `now()` gives the replay's current fraction (X_ITE's TimeSensor), or null to follow the page clock. */
export function physicsCard(box, { doc, census, st, now }) {
  const ph = st && st.physics; if (!ph) return () => {};
  const X = ph.x3d, C = ph.check, beh = (census && census.behaviour) || {}, W = beh.world, B = beh.bodies || {};
  const card = el('div', 'card phys'); card.append(el('b', null, 'Physics bridge'), el('span', 'm live', 'Blender → X3D → UsdPhysics'));
  const dyn = X.bodies.filter((b) => !b.fixed), fixed = X.bodies.filter((b) => b.fixed), usdDyn = C.bodies.filter((b) => b.rigidBodyAPI);
  const bl = Object.entries(B), blDyn = bl.filter(([, b]) => b.type === 'ACTIVE'), blFix = bl.filter(([, b]) => b.type === 'PASSIVE');
  const sum = (a) => a.reduce((s, v) => s + v, 0), fr = blDyn.map(([, b]) => b.friction), xf = X.contact ? X.contact.friction[0] : null;
  const prod = fr.length && xf != null && new Set(fr.map((v) => v.toFixed(4))).size === 1 && Math.abs(fr[0] * fr[0] - xf) < 1e-3;
  const bb = blDyn.map(([, b]) => b.restitution), xb = X.contact ? X.contact.bounce : null, prodB = bb.length && xb != null && Math.abs(bb[0] * bb[0] - xb) < 1e-3;
  const emptyCol = X.bodies.filter((b) => b.colliders && !b.colliderTriangles).map((b) => b.name);
  const rows = [
    ['engine', W ? W.engine : 'not reported (restart Blender for the new census)', 'RigidBodyCollection: the spec names no solver', 'PhysicsScene: engine-neutral (PhysX in Omniverse, Newton in Isaac Lab)'],
    ['gravity', W ? `(${W.gravity.map((v) => fx(v, 2)).join(', ')}) Z-up` : '–', `(${X.gravity.map((v) => fx(v, 2)).join(', ')}) Y-up`, `${fx(C.gravity[1] ? Math.hypot(...C.gravity) : 0, 2)} along (${C.gravity.map((v) => fx(v / (Math.hypot(...C.gravity) || 1), 2)).join(', ')})`],
    ['solver', W ? `${W.substeps} substeps/frame, ${W.iterations} iterations, ${W.fps} fps` : '–', `iterations ${X.iterations}; no substeps field`, 'no core attribute; kept as x3d:iterations'],
    ['moving bodies', String(blDyn.length || '–'), String(dyn.length), `${usdDyn.length} with RigidBodyAPI`],
    ['static colliders', String(blFix.length || '–'), `${fixed.length} fixed="true"` + (emptyCol.length ? ` · ${emptyCol.join(', ')}: collider has 0 triangles` : ''), `${C.bodies.filter((b) => b.fixed && b.colliders).length} colliders, no RigidBodyAPI`],
    ['total mass (moving)', blDyn.length ? fx(sum(blDyn.map(([, b]) => b.mass)), 2) + ' kg' : '–', fx(sum(dyn.map((b) => b.mass)), 2) + ' kg', fx(sum(usdDyn.map((b) => b.usdMass)), 2) + ' kg, ' + (C.ok ? 'every body matches' : 'MISMATCH: ' + C.bad.join('; '))],
    ['friction', fr.length ? uniq(fr) + ' per body' : '–', xf != null ? `${fx(xf, 4)} per contact pair` + (prod ? ` (= ${fx(fr[0])}², Bullet multiplies the two bodies')` : '') : 'none', C.material ? `${fx(C.material.staticFriction, 4)} static / ${fx(C.material.dynamicFriction, 4)} dynamic, one physics Material` : '–'],
    ['restitution', bb.length ? uniq(bb) + ' per body' : '–', xb != null ? `bounce ${fx(xb)}` + (prodB ? ` (= ${fx(bb[0])}²)` : '') : 'none', C.material ? fx(C.material.restitution) : '–'],
    ['damping', blDyn.length ? `${uniq(blDyn.map(([, b]) => b.linear_damping))} lin, ${uniq(blDyn.map(([, b]) => b.angular_damping))} ang` : '–', `${uniq(dyn.map((b) => b.linearDamping))} lin, ${uniq(dyn.map((b) => b.angularDamping))} ang`, 'no core attribute (PhysX schema has one); kept as x3d:…DampingFactor'],
    ['collision shape', bl.length ? [...new Set(bl.map(([, b]) => b.shape))].join(', ') : '–', 'triangle meshes (CollidableShape); no hull flag (IndexedFaceSet convex="true" means convex faces, not a hull)', 'convexHull for moving, none for static: chosen by the hub, X3D does not say'],
    ['inertia', 'Bullet computes it from the shape', dyn.some((b) => b.inertia) ? 'authored' : 'not authored: spec default is the identity matrix', 'not authored: the engine computes it from the collider'],
    ['what moves the stones here', 'Bullet, then baked every ' + (W ? W.step : '?') + ' frames', `${beh.keys || '?'} keys per stone in interpolators; collection enabled="${X.enabled}"`, `same keys as xformOp timeSamples: a USD viewer replays them; a physics engine would simulate from the first`],
  ];
  const t = el('table', 'ptab'), h = t.insertRow(); for (const k of ['', 'Blender (Bullet)', 'X3D RigidBodyPhysics', 'UsdPhysics layer']) h.append(el('th', null, k));
  for (const r of rows) { const tr = t.insertRow(); r.forEach((v, i) => { const c = tr.insertCell(); c.textContent = v; if (i === 0) c.className = 'k'; if (/MISMATCH|0 triangles|no core|not authored|no hull|does not say/.test(v)) c.className = 'warn'; }); }
  // live strip
  const S = series(doc, X.bodies, X.gravity ? Math.hypot(...X.gravity) : 9.81);
  const live = el('div', 'plive'), cv = el('canvas'), read = el('div', 'pread'); cv.width = 520; cv.height = 64; live.append(cv, read);
  const note = el('small', 'mute', 'Live numbers are measured from the replay every engine plays (finite differences between the baked keys, X3D masses, g from the collection), not from a running solver. Rotational energy is left out: no inertia is authored. The drop in total energy is what friction, damping and the inelastic impacts took.');
  card.append(live, t, note); box.prepend(card);
  if (!S) { read.textContent = 'no baked keys to measure'; return () => {}; }
  const g = cv.getContext('2d'), Emax = Math.max(...S.ke.map((k, i) => k + S.pe[i] - Math.min(...S.pe))), pe0 = Math.min(...S.pe);
  const at = (arr, f) => { const x = f * (arr.length - 1), i = Math.floor(x), u = x - i; return i >= arr.length - 1 ? arr[arr.length - 1] : arr[i] * (1 - u) + arr[i + 1] * u; };
  const css = getComputedStyle(document.documentElement), acc = css.getPropertyValue('--acc').trim() || '#6cb6dc', mute = css.getPropertyValue('--mute').trim() || '#9b978f', near = css.getPropertyValue('--near').trim() || '#e5b84b';
  const line = (arr, col) => { g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); arr.forEach((v, i) => { const x = (i / (arr.length - 1)) * cv.width, y = cv.height - 4 - (v / (Emax || 1)) * (cv.height - 10); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); };
  let raf = 0, last = 0, t0 = performance.now();
  const tick = (ms) => {
    raf = requestAnimationFrame(tick); if (ms - last < 100) return; last = ms;
    let f = null; try { f = now(); } catch (e) { /* engine not ready */ } if (f == null || Number.isNaN(f)) f = (((ms - t0) / 1000) % S.cycle) / S.cycle;
    g.clearRect(0, 0, cv.width, cv.height);
    line(S.ke.map((k, i) => k + S.pe[i] - pe0), mute); line(S.ke, acc);
    const x = f * cv.width; g.strokeStyle = near; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, cv.height); g.stroke();
    const ke = at(S.ke, f), E = ke + at(S.pe, f) - pe0, i = Math.round(f * (S.t.length - 1));
    read.textContent = `t ${(f * S.cycle).toFixed(2)} s of ${S.cycle.toFixed(2)} · kinetic ${fx(ke, 1)} J · kinetic + potential ${fx(E, 1)} J (of ${fx(S.ke[0] + S.pe[0] - pe0, 1)} at t 0) · momentum ${fx(at(S.p, f), 2)} kg·m/s · fastest ${fx(at(S.vmax, f), 2)} m/s · at rest ${S.rest[i]}/${S.n} · lowest stone ${fx(at(S.miny, f), 3)} m`;
  };
  raf = requestAnimationFrame(tick);
  const legend = el('small', 'mute'); legend.append(el('i', 'sw ke'), ' kinetic  ', el('i', 'sw e'), ' kinetic + potential (relative to the lowest)'); live.append(legend);
  return () => cancelAnimationFrame(raf);
}
