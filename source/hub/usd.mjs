// The USD lane: X3D from the exporter -> the form x3d.nVidia's translator accepts -> .usda, plus what changed on the way.
// x3d.nVidia (x3d2usdbehave) sits on x3d.loom's USD lane, which takes IndexedTriangleSet / Extrusion shapes only and refuses
// viewing nodes; the x3d-blender-io exporter writes IndexedFaceSet. normalise() bridges that, and says exactly what it did.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

// a cache write must never take the hub down (the folder may have been cleared meanwhile)
const save = (f, v) => { try { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(v)); } catch (e) { console.log('cache write failed:', e.message); } };

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function normalise(xml) {
  const notes = { stripped: {}, facesToTriangles: 0, polygonsSplit: 0, droppedChildren: {} };
  const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  let out = xml.replace(/<!DOCTYPE[^>]*>/, '');
  // X3D RigidBodyPhysics: x3d.nVidia refuses the whole scene on it ("node RigidBodyCollection not handled"). It is taken
  // out here, with every ROUTE that touches a node inside it, and written back as UsdPhysics in a layer of its own
  // (tools/usd_stage.py), so the geometry, looks and keyframes still translate.
  out = out.replace(/<RigidBodyCollection\b[\s\S]*?<\/RigidBodyCollection>/g, (blk) => {
    bump(notes.stripped, 'RigidBodyCollection'); notes.physics = true;
    notes.bodies = (notes.bodies || 0) + (blk.match(/<RigidBody\b/g) || []).length;
    const defs = new Set([...blk.matchAll(/\sDEF="([^"]+)"/g)].map((m) => m[1]));
    notes._defs = [...(notes._defs || []), ...defs]; return '';
  });
  if (notes._defs) {
    const defs = new Set(notes._defs); delete notes._defs;
    out = out.replace(/\s*<ROUTE\b[^>]*\/>/g, (r) => { const f = (r.match(/fromNode="([^"]+)"/) || [])[1], t = (r.match(/toNode="([^"]+)"/) || [])[1]; if (defs.has(f) || defs.has(t)) { bump(notes.stripped, 'ROUTE (physics)'); return ''; } return r; });
  }
  out = out.replace(/<!-- link: enabled="false"[^>]*-->\s*/g, '');
  // X3D 4.1 GaussianSplats: x3d.nVidia refuses it too. Taken out here (its Transforms stay) and written back by
  // tools/usd_stage.py as UsdVolParticleField3DGaussianSplat, the splat schema OpenUSD 26.08 ships, in a layer of its own.
  out = out.replace(/\s*<GaussianSplats\b[^>]*\/>/g, (g) => { bump(notes.stripped, 'GaussianSplats'); (notes.splats ||= []).push({ def: (g.match(/DEF="([^"]+)"/) || [])[1], url: (g.match(/url='"([^"']+)"'/) || g.match(/url="([^"]+)"/) || [])[1] }); return ''; });
  for (const tag of ['Viewpoint', 'NavigationInfo', 'Background', 'Fog']) out = out.replace(new RegExp(`\\s*<${tag}\\b[^>]*?/>`, 'g'), () => { bump(notes.stripped, tag); return ''; });
  // per-face Color (what the Director's <Bake> writes: one mesh per look, a colour per face, the material made white):
  // x3d.nVidia reads the material and not the Color node, so every baked piece came out white. In X3D a Color node
  // replaces the material's colour, so splitting the mesh by face colour into one Shape per colour, with that colour in
  // the material, is the same picture (exact). Shapes with a DEF/USE are left alone (something may refer to them).
  out = out.replace(/<Shape>\s*<Appearance>\s*<(Material|UnlitMaterial|PhysicalMaterial)\b([^>]*?)\/>\s*<\/Appearance>\s*<IndexedFaceSet\b([^>]*?)>\s*(<Coordinate\b[^>]*\/>)\s*<Color color="([^"]*)"\/>\s*<\/IndexedFaceSet>\s*<\/Shape>/g, (m, tag, ma, fa, coord, cols) => {
    if (/\b(?:DEF|USE)=/.test(ma + fa) || !/colorPerVertex="false"/.test(fa)) return m;
    const C = cols.trim().split(/[\s,]+/).map(Number), ci = ((fa.match(/\bcolorIndex="([^"]*)"/) || [])[1] || '').trim().split(/[\s,]+/).filter((t) => t !== '').map(Number);
    const faces = []; let f = [];
    for (const t of ((fa.match(/\bcoordIndex="([^"]*)"/) || [])[1] || '').trim().split(/[\s,]+/)) { if (t === '') continue; const v = +t; if (v < 0) { if (f.length) faces.push(f); f = []; } else f.push(v); }
    if (f.length) faces.push(f);
    const by = new Map(); faces.forEach((fc, i) => { const k = ci.length ? ci[i] : i; if (!by.has(k)) by.set(k, []); by.get(k).push(fc); });
    const field = tag === 'Material' ? 'diffuseColor' : tag === 'UnlitMaterial' ? 'emissiveColor' : 'baseColor', rest = fa.replace(/\s(?:coordIndex|colorIndex|colorPerVertex)="[^"]*"/g, '');
    notes.colourSplit = (notes.colourSplit || 0) + 1;
    return [...by].map(([k, fs]) => { const c = C.slice(3 * k, 3 * k + 3).join(' '); const a = ma.replace(new RegExp(`\\s${field}="[^"]*"`), '') + ` ${field}="${c}"`;
      return `<Shape><Appearance><${tag}${a}/></Appearance><IndexedFaceSet${rest} coordIndex="${fs.map((q) => q.join(' ') + ' -1').join(' ')}">${coord}</IndexedFaceSet></Shape>`; }).join('');
  });
  out = out.replace(/<IndexedFaceSet\b([^>]*?)(\/>|>([\s\S]*?)<\/IndexedFaceSet>)/g, (m, attrs, end, body) => {
    const use = attrs.match(/\bUSE="([^"]*)"/);
    if (use) return `<IndexedTriangleSet USE="${use[1]}"/>`;
    const ci = (attrs.match(/\bcoordIndex="([^"]*)"/) || [])[1] || '', def = attrs.match(/\bDEF="([^"]*)"/), solid = attrs.match(/\bsolid="([^"]*)"/);
    const idx = []; let poly = [];
    const flush = () => { if (poly.length >= 3) { if (poly.length > 3) notes.polygonsSplit++; for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]); } poly = []; };
    for (const t of ci.trim().split(/[\s,]+/)) { if (t === '') continue; const v = Number(t); if (v < 0) flush(); else poly.push(v); } flush();
    const keep = [];
    for (const c of (body || '').matchAll(/<(\w+)\b[^>]*?\/>/g)) { if (/^(Coordinate|ColorRGBA|Color)$/.test(c[1])) keep.push(c[0]); else bump(notes.droppedChildren, c[1]); }
    notes.facesToTriangles++;
    return `<IndexedTriangleSet${def ? ` DEF="${def[1]}"` : ''}${solid ? ` solid="${solid[1]}"` : ''} index="${idx.join(' ')}">${keep.join('')}</IndexedTriangleSet>`;
  });
  return { xml: out, notes };
}

// ---------- healing: when x3d.nVidia refuses, rewrite exactly what it refused and try again ----------
// Each healer answers one refusal message, rewrites only that construct, and says what kind of change it made:
//   exact        the same geometry/values in a form the translator takes (Box -> 12 triangles, "1, 2" -> "1 2")
//   approximate  a stated error bound (a Sphere becomes 24 x 12 facets: radial error <= r(1 - cos(pi/24)) = 0.86 % of r)
//   moved        kept beside the stage, not in it (metadata, sensors: USD has no TouchSensor; listed in heal.sidecar)
//   dropped      removed, with nothing kept (only when nothing else is possible; none so far)
// Found 2026-12-06 by sending all 84 library scenes through x3d.nVidia: 84 refused; after the Director expansion 69.
const num = (s, d) => (s == null ? d : String(s).trim().split(/[\s,]+/).map(Number));
const attr = (a, k) => { const m = a.match(new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`)); return m ? m[1] : null; };
const its = (P, T, solid = true) => `<IndexedTriangleSet solid="${solid}" index="${T.join(' ')}"><Coordinate point="${P.map((p) => p.map((v) => +v.toFixed(5)).join(' ')).join(' ')}"/></IndexedTriangleSet>`;
function lathe(rings, n, capTop, capBottom) {   // rings [r, y] top to bottom, CCW seen from outside
  const P = [], T = [];
  rings.forEach(([r, y]) => { for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; P.push([r * Math.sin(a), y, r * Math.cos(a)]); } });
  for (let q = 0; q + 1 < rings.length; q++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = q * n + i, b = q * n + j, c = a + n, d = b + n; T.push(a, c, b, b, c, d); }
  const cap = (ring, up) => { const ci = P.length; P.push([0, rings[ring][1], 0]); for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = ring * n + i, b = ring * n + j; if (up) T.push(ci, a, b); else T.push(ci, b, a); } };
  if (capTop && rings[0][0] > 1e-9) cap(0, true); if (capBottom && rings[rings.length - 1][0] > 1e-9) cap(rings.length - 1, false);
  return [P, T];
}
const SEG = 24;
const PRIM = {
  Box: (a) => { const [x, y, z] = num(attr(a, 'size'), [2, 2, 2]).map((v) => v / 2); const P = [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z], [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z]];
    return { geo: its(P, [0, 1, 2, 0, 2, 3, 5, 4, 7, 5, 7, 6, 1, 5, 6, 1, 6, 2, 4, 0, 3, 4, 3, 7, 3, 2, 6, 3, 6, 7, 4, 5, 1, 4, 1, 0]), kind: 'exact' }; },
  Sphere: (a) => { const r = +(attr(a, 'radius') ?? 1), rings = []; for (let k = 0; k <= SEG / 2; k++) { const t = Math.PI * k / (SEG / 2); rings.push([r * Math.sin(t), r * Math.cos(t)]); }
    const [P, T] = lathe(rings, SEG, false, false); return { geo: its(P, T), kind: 'approximate', err: r * (1 - Math.cos(Math.PI / SEG)) }; },
  Cylinder: (a) => { const r = +(attr(a, 'radius') ?? 1), h = +(attr(a, 'height') ?? 2) / 2, side = attr(a, 'side') !== 'false';
    const [P, T] = lathe([[r, h], [r, -h]], SEG, attr(a, 'top') !== 'false', attr(a, 'bottom') !== 'false'); if (!side) T.splice(0, SEG * 6); return { geo: its(P, T), kind: 'approximate', err: r * (1 - Math.cos(Math.PI / SEG)) }; },
  Cone: (a) => { const r = +(attr(a, 'bottomRadius') ?? 1), h = +(attr(a, 'height') ?? 2) / 2;
    const [P, T] = lathe([[1e-6, h], [r, -h]], SEG, false, attr(a, 'bottom') !== 'false'); return { geo: its(P, T), kind: 'approximate', err: r * (1 - Math.cos(Math.PI / SEG)) }; },
};
// X3D Extrusion, swept per ISO 19775-1 13.3.5: the spine-aligned cross-section plane (SCP) at each spine point, Y along
// the spine tangent, Z from the turn of the spine (flipped to stay continuous), then scale and orientation per point
function extrusion(a) {
  const cs = num(attr(a, 'crossSection'), [1, 1, 1, -1, -1, -1, -1, 1, 1, 1]), sp = num(attr(a, 'spine'), [0, 0, 0, 0, 1, 0]);
  const C = []; for (let i = 0; i + 1 < cs.length; i += 2) C.push([cs[i], cs[i + 1]]);
  const S = []; for (let i = 0; i + 2 < sp.length; i += 3) S.push([sp[i], sp[i + 1], sp[i + 2]]);
  const sc = num(attr(a, 'scale'), [1, 1]), or = num(attr(a, 'orientation'), [0, 0, 1, 0]);
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const len = (p) => Math.hypot(...p), nrm = (p) => { const l = len(p); return l > 1e-12 ? p.map((v) => v / l) : null; }, dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const rot = (v, [x, y, z, w]) => { const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const c = Math.cos(w), s = Math.sin(w), k = (1 - c) * (x * v[0] + y * v[1] + z * v[2]);
    return [v[0] * c + (y * v[2] - z * v[1]) * s + x * k, v[1] * c + (z * v[0] - x * v[2]) * s + y * k, v[2] * c + (x * v[1] - y * v[0]) * s + z * k]; };
  const n = S.length, closed = n > 2 && len(sub(S[0], S[n - 1])) < 1e-9, P = [], T = [];
  let prevZ = null;
  const frames = S.map((p, i) => {
    const nx = S[i + 1] || (closed ? S[1] : p), pv = S[i - 1] || (closed ? S[n - 2] : p);
    let Y = nrm(sub(nx, pv)) || [0, 1, 0];
    let Z = nrm(cross(sub(nx, p), sub(pv, p)));
    if (!Z) Z = prevZ || nrm(cross(Y, Math.abs(Y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    if (prevZ && dot(Z, prevZ) < 0) Z = Z.map((v) => -v);
    if (!nrm(cross(sub(nx, p), sub(pv, p))) && n === 2 || S.every((q, k) => !k || !nrm(cross(sub(q, S[0]), sub(S[1], S[0]))))) {   // straight spine: rotate +Y onto it
      const ax = nrm(cross([0, 1, 0], Y)), an = Math.acos(Math.max(-1, Math.min(1, Y[1]))); Z = ax ? rot([0, 0, 1], [...ax, an]) : (Y[1] < 0 ? [0, 0, -1] : [0, 0, 1]);
    }
    prevZ = Z; const X = cross(Y, Z); return [X, Y, Z];
  });
  S.forEach((p, i) => { const [X, Y, Z] = frames[i], s2 = sc.length >= (i + 1) * 2 ? [sc[2 * i], sc[2 * i + 1]] : [sc[0], sc[1]], o = or.length >= (i + 1) * 4 ? or.slice(4 * i, 4 * i + 4) : or.slice(0, 4);
    for (const [cx, cz] of C) { const v = rot([cx * s2[0], 0, cz * s2[1]], o); P.push([p[0] + X[0] * v[0] + Y[0] * v[1] + Z[0] * v[2], p[1] + X[1] * v[0] + Y[1] * v[1] + Z[1] * v[2], p[2] + X[2] * v[0] + Y[2] * v[1] + Z[2] * v[2]]); } });
  const m = C.length, ccw = attr(a, 'ccw') !== 'false';
  const tri = (i, j, k) => (ccw ? T.push(i, j, k) : T.push(i, k, j));
  for (let i = 0; i + 1 < n; i++) for (let j = 0; j + 1 < m; j++) { const a0 = i * m + j, b0 = a0 + 1, c0 = a0 + m, d0 = c0 + 1; tri(a0, c0, b0); tri(b0, c0, d0); }
  const capClosed = len(sub([...C[0], 0], [...C[m - 1], 0])) < 1e-9, k = capClosed ? m - 1 : m;   // fan caps: exact for convex sections
  if (attr(a, 'beginCap') !== 'false') for (let j = 1; j + 1 < k; j++) tri(0, j + 1, j);
  if (attr(a, 'endCap') !== 'false') { const b = (n - 1) * m; for (let j = 1; j + 1 < k; j++) tri(b, b + j, b + j + 1); }
  return { geo: its(P, T, attr(a, 'solid') !== 'false'), kind: 'exact', note: 'caps fanned: exact for convex cross-sections' };
}
const dropRoutes = (x, defs) => x.replace(/\s*<ROUTE\b[^>]*\/>/g, (r) => (defs.has((r.match(/fromNode="([^"]+)"/) || [])[1]) || defs.has((r.match(/toNode="([^"]+)"/) || [])[1]) ? '' : r));
const HEALERS = [
  { when: /Shape with \[[^\]]*'(?:Metadata\w+)'/, name: 'metadata out of Shape', run(x, heal) {
    let n = 0; const out = x.replace(/(<Shape\b[^>]*>)([\s\S]*?)(<\/Shape>)/g, (m, a, body, z) => a + body.replace(/\s*<(Metadata\w+)\b[^>]*?(\/>|>[\s\S]*?<\/\1>)/g, (md) => { n++; if (heal.sidecar.length < 200) heal.sidecar.push({ kind: 'metadata', x3d: md.trim().slice(0, 200) }); return ''; }) + z);
    return { x: out, n, kind: 'moved', what: `${n} Metadata nodes inside Shapes kept in the sidecar (USD customData later)` }; } },
  { when: /Shape with \[[^\]]*'PointSet'/, name: 'point sets to the sidecar', run(x, heal) {
    // USD's own type for these is UsdGeom.Points; the translator has none yet, so the Shapes go beside the stage with
    // their point counts (the presentation layer's star fields are PointSets: hub/polish.mjs)
    let n = 0, pts = 0; const out = x.replace(/<Shape\b[^>]*>(?:(?!<\/Shape>)[\s\S])*?<PointSet\b[\s\S]*?<\/Shape>/g, (s) => {
      n++; const k = ((s.match(/<Coordinate point="([^"]*)"/) || [])[1] || '').trim().split(/[\s,]+/).length / 3; pts += k;
      if (heal.sidecar.length < 200) heal.sidecar.push({ kind: 'PointSet', def: (s.match(/DEF="([^"]+)"/) || [])[1] || null, points: k }); return ''; });
    return { x: out, n, kind: 'moved', what: `${n} PointSet shape(s), ${pts.toLocaleString()} points, kept in the sidecar (target: UsdGeom.Points; not in the translator yet)` }; } },
  { when: /Shape with \[[^\]]*'(Box|Sphere|Cylinder|Cone)'/, name: 'primitives to triangles', run(x) {
    const by = {}; let worst = 0;
    const out = x.replace(/<(Box|Sphere|Cylinder|Cone)\b([^>]*?)(\/>|>\s*<\/\1>)/g, (m, tag, a) => {
      const use = attr(a, 'USE'); if (use) return `<IndexedTriangleSet USE="${use}"/>`;
      const r = PRIM[tag](a), def = attr(a, 'DEF'); by[tag] = (by[tag] || 0) + 1; worst = Math.max(worst, r.err || 0);
      return def ? r.geo.replace('<IndexedTriangleSet ', `<IndexedTriangleSet DEF="${def}" `) : r.geo; });
    const approx = Object.keys(by).some((t) => t !== 'Box');
    return { x: out, n: Object.values(by).reduce((a, b) => a + b, 0), kind: approx ? 'approximate' : 'exact', what: Object.entries(by).map(([t, k]) => `${k} ${t}`).join(', ') + ' as IndexedTriangleSet' + (approx ? `; round ones in ${SEG} facets, radial error <= ${(100 * (1 - Math.cos(Math.PI / SEG))).toFixed(2)} % of the radius (worst ${worst.toFixed(4)} m)` : ' (Box: exact)') }; } },
  { when: /node (\w*(?:Sensor|ParticleSystem|Script|Sound|AudioClip|Anchor|LoadSensor|StringSensor|KeySensor)) not handled/, name: 'interaction nodes to the sidecar', run(x, heal, m) {
    const tag = m[1], defs = new Set(); let n = 0;
    const out = x.replace(new RegExp(`\\s*<${tag}\\b([^>]*?)(\\/>|>[\\s\\S]*?<\\/${tag}>)`, 'g'), (blk, a) => { n++; const d = attr(a, 'DEF'); if (d) defs.add(d); if (heal.sidecar.length < 200) heal.sidecar.push({ kind: 'behaviour', node: tag, def: d, x3d: blk.trim().slice(0, 160) }); return ''; });
    const before = (out.match(/<ROUTE\b/g) || []).length, y = dropRoutes(out, defs), routes = before - (y.match(/<ROUTE\b/g) || []).length;
    return { x: y, n, kind: 'moved', what: `${n} ${tag} (and ${routes} ROUTEs to/from them) kept in the sidecar: USD has no ${tag}; the rest of the behaviour translates` }; } },
  { when: /Extrusion spine must be/, name: 'Extrusion swept to triangles', run(x) {
    let n = 0; const out = x.replace(/<Extrusion\b([^>]*?)(\/>|>\s*<\/Extrusion>)/g, (m, a) => { const use = attr(a, 'USE'); if (use) return `<IndexedTriangleSet USE="${use}"/>`; const s0 = num(attr(a, 'spine'), [0, 0, 0, 0, 1, 0]);
      if (s0.length === 6 && !s0[0] && !s0[1] && !s0[2] && !s0[3] && !s0[5] && s0[4] > 0) return m;   // the form the translator takes: leave it
      n++; const r = extrusion(a), def = attr(a, 'DEF'); return def ? r.geo.replace('<IndexedTriangleSet ', `<IndexedTriangleSet DEF="${def}" `) : r.geo; });
    return { x: out, n, kind: 'exact', what: `${n} Extrusion swept along its spine (ISO 19775-1 13.3.5 frames) into IndexedTriangleSet; caps fanned, exact for convex cross-sections` }; } },
  { when: /could not convert string to float: '[^']*,'/, name: 'commas in number lists', run(x) {
    let n = 0; const out = x.replace(/(\s[a-zA-Z]+\s*=\s*")([-+0-9.eE\s,]+)"/g, (m, k, v) => (v.includes(',') ? (n++, k + v.replace(/,/g, ' ').replace(/\s+/g, ' ').trim() + '"') : m));
    return { x: out, n, kind: 'exact', what: `${n} number lists with commas rewritten with spaces (X3D allows both; the translator reads spaces)` }; } },
];
function healOnce(x, refusal, heal) {
  for (const h of HEALERS) { const m = refusal.match(h.when); if (!m) continue; const r = h.run(x, heal, m); if (r.n && r.x !== x) return { ...r, healer: h.name }; }
  return null;
}

/** Run x3d.nVidia's x3d2usdbehave on a normalised document; when it refuses, heal what it refused and try again (up to
 *  8 rounds). Cached by the document hash. Returns { usda, report, notes, heal } or { refused, heal }. */
export async function toUsd({ xml, cacheDir, nvidiaRepo, python, pxr, loom }) {
  const { xml: norm, notes } = normalise(xml), h = sha(norm), dir = resolve(cacheDir, 'usd'); mkdirSync(dir, { recursive: true });
  const f = join(dir, h + '.healed.json');
  if (existsSync(f)) { const c = JSON.parse(readFileSync(f, 'utf8')); if (c.ok) return { ...c, cache: 'hit' }; }   // a refusal is not served from cache: a new healer may fix it
  const env = { ...process.env, PYTHONPATH: `${join(nvidiaRepo, 'src')}:${pxr}` };
  const run = (doc, tag) => { const src = join(dir, tag + '.x3d'), usda = join(dir, tag + '.usda'), rep = join(dir, tag + '.report.json'); writeFileSync(src, doc);
    return new Promise((ok) => execFile(python, ['-m', 'x3dnv.x3d2usdbehave', src, usda, '--loom', loom, '--report', rep], { env, cwd: nvidiaRepo, timeout: 180000, maxBuffer: 64e6 }, (err, stdout, stderr) => {
      const text = (String(stdout) + String(stderr)).trim();
      ok(existsSync(usda) && existsSync(rep) && !err ? { ok: true, usda: readFileSync(usda, 'utf8'), usdaPath: resolve(usda), report: JSON.parse(readFileSync(rep, 'utf8')), log: text.split('\n').slice(-3).join('\n') } : { ok: false, refused: text.split('\n').slice(-4).join('\n') });
    })); };
  const heal = { rounds: [], sidecar: [] }; let doc = norm, r = await run(doc, h), round = 0;
  while (!r.ok && round < 8) {
    const said = r.refused.split('\n').filter((l) => l.trim()).pop() || '', fix = healOnce(doc, r.refused, heal);
    if (!fix) { heal.rounds.push({ refusal: said, healer: null, what: 'no healer for this refusal' }); break; }
    heal.rounds.push({ refusal: said, healer: fix.healer, kind: fix.kind, n: fix.n, what: fix.what });
    doc = fix.x; round++; r = await run(doc, h + '.heal' + round);
  }
  heal.healed = r.ok && round > 0; heal.exact = heal.rounds.every((q) => !q.kind || q.kind === 'exact');
  if (r.ok && round > 0) {   // the stage, the packages and the round trip name the base layer <sha>.usda: keep that name for a healed one
    const canon = join(dir, h + '.usda'); writeFileSync(canon, r.usda); r.usdaPath = resolve(canon);
    try { writeFileSync(join(dir, h + '.report.json'), JSON.stringify(r.report)); } catch (e) { /* report optional */ }
  }
  const out = r.ok ? { ...r, notes, sha: h, heal } : { ok: false, refused: r.refused, notes, sha: h, heal };
  out.translator = 'x3d.nVidia x3d2usdbehave (work/nvidia-phase1/x3d.nVidia, branch phase3/usd-classes-keyframes) + hub healing (hub/usd.mjs)';
  save(f, out); return out;
}

/** Round trip in a separate headless Blender: import the .usda with Blender's own USD importer, export with x3d-blender-io. */
export function roundTrip({ usdaPath, cacheDir, blender, script }) {
  const h = sha(readFileSync(usdaPath)), dir = resolve(cacheDir, 'rt'); mkdirSync(dir, { recursive: true });
  const f = join(dir, h + '.json'); if (existsSync(f)) return Promise.resolve({ ...JSON.parse(readFileSync(f, 'utf8')), cache: 'hit' });
  const out = join(dir, h + '.x3d');
  return new Promise((ok) => execFile(blender, ['-b', '--python', resolve(script), '--', resolve(usdaPath), out], { timeout: 180000, maxBuffer: 64e6 }, (err, stdout, stderr) => {
    const text = String(stdout) + String(stderr), stats = (text.match(/^RT (.*)$/m) || [])[1];
    const r = existsSync(out) ? { ok: true, x3d: readFileSync(out, 'utf8'), stats: stats ? JSON.parse(stats) : null } : { ok: false, error: text.trim().split('\n').slice(-5).join('\n') };
    r.via = "Blender's own USD importer (wm.usd_import), then the x3d-blender-io exporter, in a fresh headless Blender";
    save(f, r); ok(r);
  }));
}
