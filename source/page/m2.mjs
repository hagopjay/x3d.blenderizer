// M2 witnesses: read the exported X3D itself (DOMParser), the engines' state, and x3d.wgpu's Rust loader.
const P = (xml) => new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml');
const nums = (s) => (s || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);

/** The document's own count: Shape elements, triangles (USE'd geometry counted per use), lights, viewpoints, ROUTEs. */
export function docCensus(xml) {
  const d = P(xml), defs = new Map();
  for (const e of d.querySelectorAll('[DEF]')) defs.set(e.getAttribute('DEF'), e);
  // a CollidableShape's Shape is collision geometry for the physics, not drawn: not counted
  // a Switch draws only its chosen child (whichChoice, -1 = none): shapes under the others are not drawn, so not counted
  const hidden = (el) => { for (let p = el; p && p.parentElement; p = p.parentElement) { const sw = p.parentElement; if (sw.tagName === 'Switch') { const k = +(sw.getAttribute('whichChoice') ?? -1), kids = [...sw.children].filter((c) => !/^(IS|metadata|Metadata)/.test(c.tagName) && c.getAttribute('containerField') !== 'metadata'); if (kids.indexOf(p) !== k) return true; } } return false; };
  let tris = 0; const shapes = [...d.getElementsByTagName('Shape')].filter((s) => !s.closest('CollidableShape') && !hidden(s));
  const prims = {};
  for (const s of shapes) {
    const pr = [...s.children].find((c) => /^(Box|Sphere|Cylinder|Cone|Capsule|Torus|Disk2D|Rectangle2D|Text|ElevationGrid|Extrusion)$/.test(c.tagName)); if (pr) prims[pr.tagName] = (prims[pr.tagName] || 0) + 1;
    let g = [...s.children].find((c) => /^(IndexedFaceSet|IndexedTriangleSet)$/.test(c.tagName)); if (!g) continue;
    if (g.getAttribute('USE')) g = defs.get(g.getAttribute('USE')); if (!g) continue;
    if (g.tagName === 'IndexedTriangleSet') tris += nums(g.getAttribute('index')).length / 3;
    else { let n = 0; for (const v of nums(g.getAttribute('coordIndex'))) { if (v < 0) { if (n >= 3) tris += n - 2; n = 0; } else n++; } if (n >= 3) tris += n - 2; }
  }
  const count = (re) => [...d.getElementsByTagName('*')].filter((e) => re.test(e.tagName) && !e.getAttribute('USE')).length;
  return { prims, shapes: shapes.length, triangles: tris, lights: count(/^(DirectionalLight|PointLight|SpotLight)$/), viewpoints: count(/^Viewpoint$/), routes: d.getElementsByTagName('ROUTE').length };
}

/** Witness 3: every scattered rock sits on the exported terrain (|dz| small) and on a face no steeper than Max Slope. */
export function slopeWitness(xml, maxSlopeDeg) {
  const d = P(xml), terrain = [...d.querySelectorAll('Transform[DEF="OB_G3_Terrain"]')][0];
  if (!terrain) return { ok: false, why: 'no OB_G3_Terrain in the document' };
  let best = null;   // the terrain is the IndexedFaceSet with the most points under the object
  for (const g of terrain.getElementsByTagName('IndexedFaceSet')) { const c = g.getElementsByTagName('Coordinate')[0]; if (!c) continue; const p = nums(c.getAttribute('point')); if (!best || p.length > best.p.length) best = { p, idx: nums(g.getAttribute('coordIndex')) }; }
  // faces as exported (quads); a face's normal is Newell's over all its corners, which is what Blender's face normal is,
  // and a point may lie on either triangle of a quad, depending on the diagonal Blender used to place it
  const faces = []; let cur = [];
  for (const v of best.idx) { if (v < 0) { if (cur.length >= 3) faces.push(cur); cur = []; } else cur.push(v); } if (cur.length >= 3) faces.push(cur);
  const P3 = (i) => [best.p[3 * i], best.p[3 * i + 1], best.p[3 * i + 2]];
  const newell = (f) => { const n = [0, 0, 0]; for (let k = 0; k < f.length; k++) { const a = P3(f[k]), b = P3(f[(k + 1) % f.length]); n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return Math.abs(n[2]) / Math.hypot(...n); };
  const splits = (f) => (f.length === 4 ? [[f[0], f[1], f[2]], [f[0], f[2], f[3]], [f[0], f[1], f[3]], [f[1], f[2], f[3]]] : f.slice(1, -1).map((_, k) => [f[0], f[k + 1], f[k + 2]]));
  const rocks = [...terrain.querySelectorAll('Transform')].filter((t) => /_instance\d+$/.test(t.getAttribute('DEF') || '')).map((t) => nums(t.getAttribute('translation')));
  const cosMax = Math.cos(maxSlopeDeg * Math.PI / 180);
  let worstDz = 0, minMargin = Infinity, off = 0, steep = 0, miss = 0;
  for (const r of rocks) {
    let hit = null;
    for (const f of faces) for (const [a, b, c] of splits(f)) {
      const A = P3(a), B = P3(b), C = P3(c), v0 = [B[0] - A[0], B[1] - A[1]], v1 = [C[0] - A[0], C[1] - A[1]], v2 = [r[0] - A[0], r[1] - A[1]];
      const den = v0[0] * v1[1] - v1[0] * v0[1]; if (Math.abs(den) < 1e-12) continue;
      const u = (v2[0] * v1[1] - v1[0] * v2[1]) / den, v = (v0[0] * v2[1] - v2[0] * v0[1]) / den; if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const dz = Math.abs(r[2] - (A[2] + u * (B[2] - A[2]) + v * (C[2] - A[2])));
      if (!hit || dz < hit.dz) hit = { dz, nz: newell(f) };
    }
    if (!hit) { miss++; continue; }
    worstDz = Math.max(worstDz, hit.dz); if (hit.dz > 2e-3) off++;
    const margin = hit.nz - cosMax; minMargin = Math.min(minMargin, margin); if (margin < -1e-4) steep++;
  }
  const tri = faces;
  return { ok: rocks.length > 0 && !off && !steep && !miss, rocks: rocks.length, faces: tri.length, worstDz, minMargin, off, steep, miss };
}

/** Rotate a CoordinateInterpolator's keyValue by one key: the behaviour witness's failing control. */
export function shiftKeys(xml, ci) {
  return xml.replace(new RegExp(`(<CoordinateInterpolator DEF="${ci}" key="([^"]*)" keyValue=")([^"]*)"`), (m, head, keys, vals) => {
    const k = nums(keys).length, v = vals.trim().split(/\s+/), per = v.length / k; return head + v.slice(per).concat(v.slice(0, per)).join(' ') + '"';
  });
}

/** Witness 4 for one engine that exposes an SAI: stop the clock, set_fraction 0.5, read the Coordinate it drives. */
export async function saiAtHalf(scene, browserNextFrame, name) {
  const ts = scene.getNamedNode('TS_' + name), ci = scene.getNamedNode('CI_' + name), co = scene.getNamedNode('CO_' + name);
  ts.enabled = false; await browserNextFrame(); ci.set_fraction = 0.5; await browserNextFrame(); await browserNextFrame();
  const out = new Float64Array(co.point.length * 3); for (let i = 0; i < co.point.length; i++) { const p = co.point[i]; out[3 * i] = p.x; out[3 * i + 1] = p.y; out[3 * i + 2] = p.z; }
  ts.enabled = true; return out;
}
export const maxAbs = (a, b) => { if (!a || !b || a.length !== b.length) return Infinity; let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

/** The graph as columns: each node's column is the rank of its x, rows keep Blender's vertical order. Readable at tile size. */
export function columnLayout(g) {
  const xs = [...new Set(g.nodes.map((n) => Math.round(n.x / 60)))].sort((a, b) => a - b), col = new Map(xs.map((x, i) => [x, i]));
  const byCol = new Map(); for (const n of g.nodes) { const c = col.get(Math.round(n.x / 60)); (byCol.get(c) || byCol.set(c, []).get(c)).push(n); }
  const pos = new Map(); for (const [c, list] of byCol) list.sort((a, b) => b.y - a.y).forEach((n, r) => pos.set(n.name, { x: c * 132, y: r * 34 }));
  return { pos, cols: xs.length, rows: Math.max(...[...byCol.values()].map((l) => l.length)) };
}

// x3d.wgpu's state on 2026-12-04 (M0-FACTS.md): merged into hagopjay/x3d.wgpu main, and stages only on the hagsmac fork
export const WGPU_CAPS = {
  upstream: [['#1', '0.2: Rust + wgpu (Vulkan) renderer for X3D'], ['#2', '0.3: animation, ComposedShaders, HDR, sun shadows'], ['#3', '0.4: hardened, measured'], ['#4', '0.5: EnvironmentLight vs X_ITE'], ['#5', '0.5.1: lavapipe conformance fixture'],
    ['#6', 'x3d-web: WebAssembly, WebGPU + WebGL2'], ['#7', 'Vulkan validation in every receipt'], ['#9', 'Fog, PixelTexture, Box UVs'], ['#10', '260-node coverage audit'], ['#11', 'third runtime under x3d.loom behaviour'],
    ['#12', 'instancing, Extrusion, GPU ParticleSystem, referee API'], ['#13', 'GaussianSplats with GPU gravity, live edits'], ['#14', 'GPU particle-mesh gravity, Spatial Glass panels']],
  fork: [['S0', 'PROTO expansion; Scripts inside PROTO; PROTO name scope'], ['S1/S2', 'Wasm Script: fuel budgets, snapshot/restore, tapes'], ['S3', 'Traits (Activatable, Damageable, Grabbable) → KHR_interactivity'],
    ['S4', 'Compute ROUTEs: a WGSL Script is a GPU kernel'], ['S5', 'Smart-asset GLB: glTF + X3D source + Wasm + provenance'], ['S6', 'GaussianSplats from real captures: SPZ, SH3, GPU sort'], ['S7/S8', 'Perception; replicated edits (first slice)']],
};

/** Failing control for witness 1: the scene's own (non-ground) material recoloured in the document after Blender rendered. */
export function recolour(xml, rgb) {
  let done = false;
  if (!/<PhysicalMaterial\b/.test(xml)) {   // classic Material (library scenes): the most common diffuseColor, everywhere it is used
    const n = {}; for (const [, c] of xml.matchAll(/<Material\b[^>]*?\sdiffuseColor="([^"]*)"/g)) n[c] = (n[c] || 0) + 1;
    const top = Object.entries(n).sort((p, q) => q[1] - p[1])[0]; if (!top) return xml;
    return xml.replace(/(<Material\b[^>]*?\sdiffuseColor=")([^"]*)"/g, (m, h, c) => (c === top[0] ? `${h}${rgb.join(' ')}"` : m));
  }
  return xml.replace(/<PhysicalMaterial(?![^>]*DEF="MA_Soil")([^>]*?)baseColor="[^"]*"/g, (m, a) => (done ? m : ((done = true), `<PhysicalMaterial${a}baseColor="${rgb.join(' ')}"`)));
}
