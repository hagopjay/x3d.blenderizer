// CoordinateInterpolator -> glTF morph targets, so engines that only read glTF (Babylon, and Unity through glTFast) get the
// same drape X_ITE plays. One morph target per key; the weights animation is one-hot at each key time, and linear blending
// of one-hot weights between two keys is exactly X3D's linear interpolation of the two rows.
const nums = (s) => (s || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);

/** Every CoordinateInterpolator ROUTEd into a Coordinate, with its TimeSensor's cycle. */
/** The X3D point index behind each corner, in coordIndex order (how the bridge lays out an IndexedFaceSet's vertices). */
function corners(xml, co) {
  const m = xml.match(new RegExp(`<IndexedFaceSet[^>]*coordIndex="([^"]*)"[^>]*>\\s*<Coordinate DEF="${co}"`));
  return m ? nums(m[1]).filter((v) => v >= 0) : null;
}

export function morphsIn(xml) {
  const out = [];
  for (const r of xml.matchAll(/<ROUTE fromNode="([^"]+)" fromField="value_changed" toNode="([^"]+)" toField="set_point"\/>/g)) {
    const [, ci, co] = r, m = xml.match(new RegExp(`<CoordinateInterpolator DEF="${ci}" key="([^"]*)" keyValue="([^"]*)"`));
    if (!m) continue;
    const ts = (xml.match(new RegExp(`<ROUTE fromNode="([^"]+)" fromField="fraction_changed" toNode="${ci}"`)) || [])[1];
    const cycle = ts ? Number((xml.match(new RegExp(`<TimeSensor DEF="${ts}"[^>]*cycleInterval="([^"]*)"`)) || [])[1] || 1) : 1;
    const key = nums(m[1]), kv = nums(m[2]), n = kv.length / 3 / key.length;
    if (!Number.isInteger(n)) continue;
    out.push({ ci, co, key, kv, n, cycle, corners: corners(xml, co) });
  }
  return out;
}

const keyOf = (x, y, z) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;

/** For each vertex of `pos` (a flat array), the X3D point index whose position (row 0 of the interpolator) it sits on. */
export function vertexMap(pos, m) {
  const at = new Map(); for (let j = 0; j < m.n; j++) at.set(keyOf(m.kv[3 * j], m.kv[3 * j + 1], m.kv[3 * j + 2]), j);
  const map = new Int32Array(pos.length / 3);
  for (let i = 0; i < map.length; i++) { const j = at.get(keyOf(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2])); if (j === undefined) return null; map[i] = j; }
  return map;
}

/** Corner mapping, accepted only if it is consistent: every vertex of one X3D point holds one position. */
function cornerMap(pos, m) {
  const c = m.corners; if (!c || c.length !== pos.length / 3) return null;
  const seen = new Map();
  for (let i = 0; i < c.length; i++) { const p = [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]], q = seen.get(c[i]); if (!q) seen.set(c[i], p); else if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5) return null; }
  return seen.size === m.n ? Int32Array.from(c) : null;
}

/** Add morph targets + a weights clip to the three.js mesh drawing `m`. Returns an undo() and the clip, or null.
 *  The base positions are set to row 0 for the export (and put back by undo), whatever frame the bridge is showing. */
export function attach(THREE, root, m) {
  let mesh = null, map = null;
  root.traverse((o) => { if (!mesh && o.isMesh && o.geometry.attributes.position) { const pos = o.geometry.attributes.position.array, mp = vertexMap(pos, m) || cornerMap(pos, m); if (mp) { mesh = o; map = mp; } } });
  if (!mesh) return null;
  const g = mesh.geometry, K = m.key.length, nv = map.length, targets = [];
  for (let k = 0; k < K; k++) {
    const a = new Float32Array(nv * 3), base = k * m.n * 3;
    for (let i = 0; i < nv; i++) { const j = map[i]; a[3 * i] = m.kv[base + 3 * j]; a[3 * i + 1] = m.kv[base + 3 * j + 1]; a[3 * i + 2] = m.kv[base + 3 * j + 2]; }
    targets.push(new THREE.Float32BufferAttribute(a, 3));
  }
  const normals = g.attributes.normal ? targets.map((t) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', t); if (g.index) c.setIndex(g.index); c.computeVertexNormals(); return c.attributes.normal; }) : null;
  const posAttr = g.attributes.position, posWas = Float32Array.from(posAttr.array), nrmWas = g.attributes.normal ? Float32Array.from(g.attributes.normal.array) : null;
  posAttr.array.set(targets[0].array); posAttr.needsUpdate = true; if (normals) { g.attributes.normal.array.set(normals[0].array); g.attributes.normal.needsUpdate = true; }
  const saved = { name: mesh.name, morph: g.morphAttributes.position, nmorph: g.morphAttributes.normal, rel: g.morphTargetsRelative, infl: mesh.morphTargetInfluences, dict: mesh.morphTargetDictionary };
  g.morphAttributes.position = targets; if (normals) g.morphAttributes.normal = normals; g.morphTargetsRelative = false; mesh.name = 'BZ_morph_' + m.co; mesh.updateMorphTargets();
  const times = m.key.map((t) => t * m.cycle), values = [];
  for (let k = 0; k < K; k++) for (let q = 0; q < K; q++) values.push(q === k ? 1 : 0);
  const clip = new THREE.AnimationClip('drape_' + m.co, m.cycle, [new THREE.NumberKeyframeTrack(mesh.name + '.morphTargetInfluences', times, values)]);
  const undo = () => { posAttr.array.set(posWas); posAttr.needsUpdate = true; if (nrmWas) { g.attributes.normal.array.set(nrmWas); g.attributes.normal.needsUpdate = true; } g.morphAttributes.position = saved.morph || []; if (saved.nmorph) g.morphAttributes.normal = saved.nmorph; else delete g.morphAttributes.normal; g.morphTargetsRelative = saved.rel; mesh.name = saved.name; mesh.morphTargetInfluences = saved.infl; mesh.morphTargetDictionary = saved.dict; };
  return { clip, undo, vertices: nv, keys: K };
}

/** Babylon: the morphed positions of mesh `BZ_morph_<co>` at `fraction`, read back in X3D point order (null if absent). */
export function babylonAt(scene, m, fraction) {
  const mesh = scene.meshes.find((x) => x.name === 'BZ_morph_' + m.co || (x.name.startsWith('BZ_morph_' + m.co + '_')));
  const group = scene.animationGroups.find((a) => a.name === 'drape_' + m.co);
  if (!mesh || !mesh.morphTargetManager || !group) return { error: !mesh ? 'no morph mesh in the glTF Babylon loaded' : !group ? 'no animation group' : 'no morph targets' };
  const fps = group.targetedAnimations[0]?.animation.framePerSecond || 60, wasPlaying = group.isPlaying;
  group.pause(); group.goToFrame(fraction * m.cycle * fps);
  const mtm = mesh.morphTargetManager, base = mesh.getVerticesData('position'), out = Float32Array.from(base);
  for (let t = 0; t < mtm.numTargets; t++) { const tg = mtm.getTarget(t), w = tg.influence; if (!w) continue; const p = tg.getPositions(); for (let i = 0; i < out.length; i++) out[i] += w * (p[i] - base[i]); }
  if (wasPlaying) group.play(true);
  const map = vertexMap(base, m) || cornerMap(base, m); if (!map) return { error: "Babylon's vertices match neither row 0 nor the corner order" };
  const pts = new Float64Array(m.n * 3);
  for (let i = 0; i < map.length; i++) { const j = map[i]; pts[3 * j] = out[3 * i]; pts[3 * j + 1] = out[3 * i + 1]; pts[3 * j + 2] = out[3 * i + 2]; }
  return { pts };
}

// ---------- Position/OrientationInterpolator -> glTF translation/rotation tracks ----------
// G6's stones move by interpolators ROUTEd into their Transforms (the Bullet bake). glTF has no ROUTE, so each pair becomes
// one channel on the node named after the Transform's DEF. X3D blends rotations by slerp and glTF's LINEAR rotation channel
// is slerp too, so between keys the two agree; neighbouring quaternions are sign-aligned so slerp takes the short way.
const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];

/** Every Position/OrientationInterpolator whose value_changed reaches a Transform's set_translation/set_rotation. */
export function trsIn(xml) {
  const out = [];
  // both spellings are X3D: the exporter writes set_rotation, the Polys Director (the library) writes rotation, and its
  // scenes also animate scale (2026-12-06: the authored library played nothing in Babylon until this read both)
  for (const r of xml.matchAll(/<ROUTE fromNode="([^"]+)" fromField="value_changed" toNode="([^"]+)" toField="(?:set_)?(translation|rotation|scale)"\s*\/>/g)) {
    const [, from, to, field] = r, kind = field === 'rotation' ? 'Orientation' : 'Position';
    const tag = (xml.match(new RegExp(`<${kind}Interpolator DEF="${from}"[^>]*>`)) || [])[0]; if (!tag) continue;
    const key = nums(attr(tag, 'key')), kv = nums(attr(tag, 'keyValue')), w = kind === 'Position' ? 3 : 4;
    if (!key.length || kv.length !== key.length * w) continue;
    const ts = (xml.match(new RegExp(`<ROUTE fromNode="([^"]+)" fromField="fraction_changed" toNode="${from}"`)) || [])[1];
    const cycle = ts ? Number((xml.match(new RegExp(`<TimeSensor DEF="${ts}"[^>]*cycleInterval="([^"]*)"`)) || [])[1] || 1) : 1;
    out.push({ from, to, field, key, kv, cycle, ts });
  }
  return out;
}

/** X3D axis-angle rows -> unit quaternions [x, y, z, w], each sign-aligned with the one before. */
export function quats(kv) {
  const q = [];
  for (let i = 0; i < kv.length; i += 4) {
    const [x, y, z, a] = kv.slice(i, i + 4), l = Math.hypot(x, y, z) || 1, s = Math.sin(a / 2) / l;
    let r = [x * s, y * s, z * s, Math.cos(a / 2)];
    const p = q.length ? q.slice(-4) : null;
    if (p && p[0] * r[0] + p[1] * r[1] + p[2] * r[2] + p[3] * r[3] < 0) r = r.map((v) => -v);
    q.push(...r);
  }
  return q;
}

/** One clip ('rigid') holding a track per interpolator whose target Transform exists in `root` under its DEF name. */
export function trsClip(THREE, root, list) {
  // one clip per TimeSensor, each as long as its own cycle: a single clip looping at the longest cycle would hold every
  // faster animation still until the slowest wrapped (the library's scenes run dozens of clocks). The busiest clock's clip
  // keeps the name 'rigid' (G6's replay controls look for it).
  const names = new Set(); root.traverse((o) => o.name && names.add(o.name));
  const by = new Map(); let missing = 0, n = 0;
  for (const m of list) {
    if (!names.has(m.to)) { missing++; continue; }
    const k = m.ts || '_', g = by.get(k) || { cycle: m.cycle, tracks: [] }; by.set(k, g);
    const times = m.key.map((t) => t * m.cycle);
    g.tracks.push(m.field === 'rotation' ? new THREE.QuaternionKeyframeTrack(m.to + '.quaternion', times, quats(m.kv)) : new THREE.VectorKeyframeTrack(m.to + (m.field === 'scale' ? '.scale' : '.position'), times, m.kv));
    n++;
  }
  const groups = [...by.entries()].sort((a, b) => b[1].tracks.length - a[1].tracks.length);
  const clips = groups.map(([k, g], i) => new THREE.AnimationClip(i ? 'rigid_' + k : 'rigid', g.cycle, g.tracks));
  return { clip: clips[0] || null, clips, tracks: n, missing };
}

/** Babylon: each named node's local translation and rotation at `fraction` of the 'rigid' group (null when absent). */
export function babylonTrsAt(scene, names, cycle, fraction) {
  const group = scene.animationGroups.find((a) => a.name === 'rigid');
  if (!group) return { error: 'no rigid animation group in the glTF Babylon loaded' };
  const fps = group.targetedAnimations[0]?.animation.framePerSecond || 60, wasPlaying = group.isPlaying;
  group.pause(); group.goToFrame(fraction * cycle * fps);
  const out = {};
  for (const n of names) {
    const node = scene.getTransformNodeByName(n) || scene.getMeshByName(n);
    out[n] = node && node.rotationQuaternion ? { t: node.position.asArray(), q: node.rotationQuaternion.asArray() } : null;
  }
  if (wasPlaying) group.play(true);
  return { out };
}
