// Tile P: the Physics lab. One X3D RigidBodyPhysics document, several engines, every number from a witness that ran
// on this page (21, 24, 12L) or marked as not run. The plan column says how each engine is reached from X3D and what
// does not map; the metrics are the ones that should steer the converters (and the Omniverse / digital-twin path).
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const row = (t, cells, cls = []) => { const r = t.insertRow(); cells.forEach((c, i) => { const d = r.insertCell(); if (c instanceof Node) d.append(c); else d.textContent = c; if (cls[i]) d.className = cls[i]; }); return r; };

// how each engine gets the document, and where it stands on this machine. "ran" only when a witness on this page ran it.
const ENGINES = [
  { id: 'bullet', name: 'Bullet 3 (in Blender 5.3)', via: 'Blender rigid bodies; the run is baked into the X3D keys', where: 'the source run' },
  { id: 'mujoco', name: 'MuJoCo 3.17', via: 'X3D → MJCF (tools/x3d_mujoco.py); model kept Y-up, gravity as written', where: 'ran here (witness 24)' },
  { id: 'ammo', name: 'Bullet (ammo.js) in X_ITE', via: 'the X3D itself, RigidBodyCollection enabled', where: 'ran here (witness 12L)' },
  { id: 'physx', name: 'PhysX 5 (WASM)', via: 'X3D through SAI (work/x3d-physx-bridge)', where: 'built, not wired to this page' },
  { id: 'omni', name: 'PhysX in Omniverse / Isaac Sim', via: 'the UsdPhysics layers tile F writes (rock pile; pendulum twins, witness 26)', where: 'layers written, parsed by OpenUSD; not run (cloud)' },
  { id: 'next', name: 'Jolt · Rapier · Newton (Warp) · Drake', via: 'MJCF (Newton, Drake read it) or UsdPhysics (Newton)', where: 'plan' },
];

// X3D RigidBodyPhysics field by field: where it lands in each target, and whether it lands at all
const MAP = [
  ['RigidBodyCollection.gravity', 'option gravity (any direction)', 'PhysicsScene gravityDirection + magnitude', 'exact'],
  ['RigidBody position / orientation', 'body pos / quat (wxyz)', 'xformOp translate / orient', 'exact'],
  ['RigidBody.mass', 'inertial mass', 'MassAPI mass', 'exact'],
  ['inertia (absent: engine computes)', 'Bullet-compatible AABB box, or exact mesh', 'MassAPI diagonalInertia (if written)', 'engine choice: stated'],
  ['linear/angularDampingFactor', 'forces −m c v, c = −ln(1−d)', 'PhysxRigidBodyAPI damping (PhysX schema)', 'meaning differs per engine'],
  ['CollidableShape Box / Sphere / Cylinder', 'box / sphere / cylinder (axis turned)', 'Cube / Sphere / Cylinder + CollisionAPI', 'exact'],
  ['CollidableShape IndexedFaceSet', 'mesh (convex hull)', 'Mesh + MeshCollisionAPI convexHull', 'hull only'],
  ['CollisionCollection friction', 'geom friction (max-combined)', 'PhysicsMaterialAPI static/dynamicFriction', 'combine rule differs'],
  ['CollisionCollection bounce', '— (soft contacts: solref)', 'PhysicsMaterialAPI restitution', 'MuJoCo: not mapped'],
  ['hinges (keyframed pendulums; X3D SingleAxisHingeJoint)', 'joint type hinge (witness 25)', 'PhysicsRevoluteJoint, body start pose as default (witness 26)', 'exact: OpenUSD parser read-back'],
];

export function renderPlab(S) {
  const board = document.getElementById('plab-board'), plan = document.getElementById('plab-plan'); if (!board) return;
  const xe = S.xengine && S.xengine.r, mj = S.xengine && S.xengine.mj, rows = (S.refRows || []);
  const w21 = rows.find((r) => /^21 /.test(r.name)), w12 = rows.find((r) => /^12L/.test(r.name));
  board.textContent = ''; board.append(el('h3', null, 'Engines: one document, graded by the same laws'));
  const t = el('table'), th0 = t.insertRow(); for (const k of ['engine', 'reached through', 'status', 'measured']) th0.append(el('th', null, k));
  for (const e of ENGINES) {
    let m = '—', c = 's';
    if (e.id === 'bullet' && w21) { m = w21.verdict + ' (witness 21)'; c = w21.pass ? 'y' : 'n'; }
    if (e.id === 'mujoco' && xe) { const q = xe.b.q; m = `g ${q.a.g.toFixed(3)}, drag ${q.a.c.toFixed(3)}/s, energy +${(q.b.worst * 100).toFixed(1)}%; flight Δ ${(xe.a.pre * 1000).toFixed(2)} mm`; c = xe.a.ok && xe.b.ok && xe.c.ok ? 'y' : 'm'; }
    if (e.id === 'ammo' && w12) { m = w12.verdict + ' (12L, logged)'; c = 'm'; }
    row(t, [e.name, e.via, e.where, m], [null, 's', /ran/.test(e.where) ? 'y' : 's', c]);
  }
  board.append(t);
  if (xe) {
    const n = el('div', 'note');
    n.textContent = `Chaos, measured in MuJoCo: a 1 µm start difference grows at λ ≈ ${xe.lyap ? xe.lyap.toFixed(1) : '?'} /s (finite-time Lyapunov exponent, fitted over ${xe.fitPoints} keys between 10 µm and 1 cm), so the pile forgets its initial state to 1 cm after ≈ ${xe.horizon ? xe.horizon.toFixed(2) : '?'} s. `
      + `Before contact the engines agree to ${(xe.a.pre * 1000).toFixed(2)} mm; after it only pile statistics can agree: centroids ${(xe.c.dc * 100).toFixed(1)} cm apart against ${(xe.c.chaos * 100).toFixed(1)} cm of chaos${xe.c.muEq ? `, which MuJoCo matches at friction μ ≈ ${xe.c.muEq.toFixed(3)} instead of ${xe.c.mu.toFixed(4)}: the pile moves ${xe.c.dxdmu.toFixed(0)} m per unit μ, so frictionCoefficients is this scene's most consequential physics number, and engines do not read it alike` : ''}. Not mapped to MuJoCo: ${mj.loss.map((l) => l.field).join(', ')}.`;
    board.append(n);
    const ct = document.getElementById('plab-contacts');
    if (ct) ct.textContent = `First contact (median over ${xe.contacts.length} stones): Bullet ${med(xe.contacts.map((c) => c.bullet)).toFixed(3)} s, MuJoCo ${med(xe.contacts.map((c) => c.mujoco)).toFixed(3)} s from the keys (MuJoCo's own contact list: ${med(xe.contacts.map((c) => c.mjExact || 0)).toFixed(3)} s). MJCF: /api/mjcf/${mj.key}`;
  }
  plan.textContent = ''; plan.append(el('h3', null, 'X3D RigidBodyPhysics → MJCF → UsdPhysics'));
  const p = el('table'); const h = p.insertRow(); for (const k of ['X3D', 'MuJoCo (MJCF)', 'OpenUSD (UsdPhysics)', 'fidelity']) { const th = document.createElement('th'); th.textContent = k; h.append(th); }
  for (const [x, m2, u, f] of MAP) row(p, [x, m2, u, f], [null, null, null, /exact/.test(f) ? 'y' : /not|differs/.test(f) ? 'm' : 's']);
  plan.append(p, el('div', 'note', 'Metrics that steer the converters: free-flight g and drag recovered from the keys (21a); system energy never above release (21b); dissipation share (21c); rotational Nyquist, < 90° between keys (21d); pre-contact agreement across engines (24a); the chaos envelope and its Lyapunov exponent, which says how long any two engines, or a digital twin and its plant, can be compared stone by stone (24c).'));
}
const med = (a) => { const b = [...a].sort((p, q) => p - q); return b.length ? b[b.length >> 1] : NaN; };

// ---- the interactive bench: one knob, three worlds ----
/** The document with friction, gravity and bounce set: the X3D fields every engine reads. */
export function setPhysics(doc, { mu, g, e }) {
  return doc.replace(/(<CollisionCollection\b[^>]*frictionCoefficients=")[^"]*"/, `$1${mu} ${mu}"`)
    .replace(/(<CollisionCollection\b[^>]*\sbounce=")[^"]*"/, `$1${e}"`)
    .replace(/(<RigidBodyCollection\b[^>]*gravity=")[^"]*"/, `$10 ${-g} 0"`);
}
/** The same three numbers as each consumer writes them. UsdPhysics names are the schema's own
 *  (PhysicsMaterialAPI, PhysicsScene): what Isaac Sim / Omniverse PhysX read from the stage. */
export function threeWorlds({ mu, g, e }) {
  return [
    ['X3D (CollisionCollection, RigidBodyCollection)', `<CollisionCollection frictionCoefficients="${mu} ${mu}" bounce="${e}" appliedParameters='"BOUNCE" "FRICTION_COEFFICIENT_2"'/>\n<RigidBodyCollection gravity="0 ${-g} 0"/>`],
    ['MuJoCo (MJCF)', `<option gravity="0 ${-g} 0"/>\n<geom friction="${mu} 0.005 0.0001"/>   <!-- bounce: no coefficient; soft contacts (solref) -->`],
    ['OpenUSD (UsdPhysics), schema names; the real layer pxr wrote is above', `def PhysicsScene "physicsScene" {\n  vector3f physics:gravityDirection = (0, -1, 0)\n  float physics:gravityMagnitude = ${g}\n}\ndef Material "rock" (prepend apiSchemas = ["PhysicsMaterialAPI"]) {\n  float physics:staticFriction = ${mu}\n  float physics:dynamicFriction = ${mu}\n  float physics:restitution = ${e}\n}`],
  ];
}
export function benchUI(box, state, onRun) {
  box.textContent = ''; box.append(el('h3', null, 'Try it: one knob, three worlds'));
  const row = (label, key, min, max, step) => {
    const l = el('label', 'pk'); l.append(el('span', null, label)); const i = document.createElement('input'); Object.assign(i, { type: 'range', min, max, step, value: state[key] });
    const v = el('b', null, String(state[key])); i.oninput = () => { state[key] = +i.value; v.textContent = i.value; }; i.onchange = () => onRun(state); l.append(i, v); box.append(l);
  };
  row('friction μ', 'mu', 0.05, 0.9, 0.01); row('gravity g (m/s²)', 'g', 1, 25, 0.1); row('bounce e', 'e', 0, 0.9, 0.01);
  const out = el('div', 'note', 'move a slider: MuJoCo runs the changed document (~0.5 s) and X_ITE replays its run in tile B'); out.id = 'pk-out'; box.append(out);
  const usd = el('div', 'pk-usd'); usd.id = 'pk-usd'; box.append(usd);
  const pre = el('div', 'pk-worlds'); pre.id = 'pk-worlds'; box.append(pre); drawWorlds(state);
}
export function drawWorlds(state) {
  const pre = document.getElementById('pk-worlds'); if (!pre) return; pre.textContent = '';
  for (const [t, code] of threeWorlds(state)) { pre.append(el('div', 'pkt', t)); pre.append(el('pre', null, code)); }
}

/** The UsdPhysics hook, real: what pxr wrote into the stage's physics layer for these values, read back, validated,
 *  and packaged as the Omniverse / Isaac Sim endpoint would receive it. */
export function drawUsd(st, stage, layerText, pkg) {
  const box = document.getElementById('pk-usd'); if (!box) return; box.textContent = '';
  const c = stage.physics && stage.physics.check, m = c && c.material, v = stage.validation;
  const ok = c && c.ok && Math.abs(m.dynamicFriction - st.mu) < 1e-5 && Math.abs(m.restitution - st.e) < 1e-5 && Math.abs(-c.gravity[1] - st.g) < 1e-4;
  box.append(el('div', 'pkt', `OpenUSD stage, written by pxr ${ok ? '✓' : '✗'}: the UsdPhysics layer Isaac Sim and Omniverse PhysX read`));
  box.append(el('div', 'note', `read back from the composed stage: staticFriction ${m ? m.staticFriction.toFixed(4) : '?'}, dynamicFriction ${m ? m.dynamicFriction.toFixed(4) : '?'}, restitution ${m ? m.restitution.toFixed(4) : '?'}, gravity ${c ? c.gravity.map((x) => +x.toFixed(3)).join(' ') : '?'}; OpenUSD's ${v ? v.validators : '?'} validators: ${v ? v.errors.length : '?'} errors; ${(stage.layers || []).length} layers. `
    + (pkg ? (pkg.same ? `Package opens alone (${pkg.layers.length} files, pxr, own folder): ready for the Omniverse endpoint. ` : 'Package does NOT compose alone. ') : '')));
  const links = el('div', 'note'); for (const l of stage.layers || []) { if (!/\.(stage|physics)\.usda$/.test(l.name)) continue; const a = document.createElement('a'); a.href = '/api/usdlayer/' + l.name; a.target = '_blank'; a.textContent = l.name.replace(/^[0-9a-f]{8}[0-9a-f]+/, (h) => h.slice(0, 8) + '…'); links.append(a, document.createTextNode('  ')); }
  box.append(links);
  if (layerText) {   // the real layer, trimmed to the scene and the contact material
    const keep = []; let on = 0; for (const line of layerText.split('\n')) { if (/def PhysicsScene|def Material "X3DContact"/.test(line)) on = 1; if (on) keep.push(line); if (on && /^\s*}\s*$/.test(line)) { on = 0; keep.push(''); } if (keep.length > 40) break; }
    const pre = document.createElement('pre'); pre.textContent = keep.join('\n') || layerText.split('\n').slice(0, 30).join('\n'); box.append(pre);
  }
}
