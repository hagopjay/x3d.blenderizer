// M3: the USD round trip, graded. Both X3D documents are flattened to world-space triangles (Transform chains applied,
// USE resolved), then compared: triangle count, total area, bounds, and the worst distance from any triangle's centroid
// to the nearest centroid on the other side. Structure may change on the way; the geometry must not.
const nums = (s) => (s || '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
const P = (xml) => new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml');

function mat(t) {   // translation * rotation(axis-angle) * scale, column-major 4x4
  const [tx, ty, tz] = nums(t.getAttribute('translation') || '0 0 0'), r = nums(t.getAttribute('rotation') || '0 0 1 0'), [sx, sy, sz] = nums(t.getAttribute('scale') || '1 1 1');
  let [x, y, z, a] = r; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; const c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  const R = [c + x * x * C, y * x * C + z * s, z * x * C - y * s, x * y * C - z * s, c + y * y * C, z * y * C + x * s, x * z * C + y * s, y * z * C - x * s, c + z * z * C];
  return [R[0] * sx, R[1] * sx, R[2] * sx, 0, R[3] * sy, R[4] * sy, R[5] * sy, 0, R[6] * sz, R[7] * sz, R[8] * sz, 0, tx, ty, tz, 1];
}
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const app = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** World-space triangles of every Shape, plus the distinct baseColors and the light count. */
export function flatten(xml) {
  const d = P(xml), defs = new Map(); for (const e of d.querySelectorAll('[DEF]')) defs.set(e.getAttribute('DEF'), e);
  const res = (e) => (e && e.getAttribute('USE') ? defs.get(e.getAttribute('USE')) : e);
  const tris = [], colours = new Set(); let lights = 0;
  const walk = (e, m) => {
    for (const c of e.children) {
      const n = res(c); if (!n) continue;
      if (/^(Transform)$/.test(n.tagName)) walk(n, mul(m, mat(n)));
      else if (/^(Group|Scene|Collision|Anchor|Switch|StaticGroup)$/.test(n.tagName)) walk(n, m);
      else if (/Light$/.test(n.tagName)) lights++;
      else if (n.tagName === 'Shape') {
        const kids = [...n.children].map(res), g = kids.find((k) => k && /^(IndexedFaceSet|IndexedTriangleSet)$/.test(k.tagName)); if (!g) continue;
        const ap = kids.find((k) => k && k.tagName === 'Appearance'), mt = ap && [...ap.children].map(res).find((k) => k && /Material$/.test(k.tagName));
        if (mt) colours.add(nums(mt.getAttribute('baseColor') || mt.getAttribute('diffuseColor') || '').map((v) => v.toFixed(3)).join(' '));
        const co = res([...g.children].find((k) => /^Coordinate$/.test(k.tagName))); if (!co) continue; const p = nums(co.getAttribute('point')), V = (i) => app(m, [p[3 * i], p[3 * i + 1], p[3 * i + 2]]);
        if (g.tagName === 'IndexedTriangleSet') { const ix = nums(g.getAttribute('index')); for (let k = 0; k + 2 < ix.length; k += 3) tris.push([V(ix[k]), V(ix[k + 1]), V(ix[k + 2])]); }
        else { let poly = []; const flush = () => { for (let k = 1; k + 1 < poly.length; k++) tris.push([V(poly[0]), V(poly[k]), V(poly[k + 1])]); poly = []; }; for (const v of nums(g.getAttribute('coordIndex'))) { if (v < 0) flush(); else poly.push(v); } flush(); }
      }
    }
  };
  walk(d.getElementsByTagName('Scene')[0], I);
  return { tris, colours: [...colours].filter(Boolean).sort(), lights };
}

function stats(t) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], cents = []; let area = 0;
  for (const [a, b, c] of t) {
    for (const q of [a, b, c]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    cents.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]);
  }
  return { n: t.length, area, lo, hi, cents };
}
function worstNearest(A, B, cell = 0.05) {   // max over A of the distance to the nearest point of B (grid hashed)
  const g = new Map(), key = (p) => p.map((v) => Math.floor(v / cell)).join(',');
  for (const p of B) { const k = key(p); (g.get(k) || g.set(k, []).get(k)).push(p); }
  let worst = 0;
  for (const p of A) {
    let best = Infinity; const [i, j, k] = p.map((v) => Math.floor(v / cell));
    for (let r = 1; r <= 4 && best === Infinity; r++) for (let x = i - r; x <= i + r; x++) for (let y = j - r; y <= j + r; y++) for (let z = k - r; z <= k + r; z++) for (const q of g.get(`${x},${y},${z}`) || []) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    worst = Math.max(worst, best);
  }
  return worst;
}
/** Geometry diff between two X3D documents. tol is in metres. */
export function geomDiff(a, b, tol = 1e-4) {
  const A = flatten(a), B = flatten(b), sa = stats(A.tris), sb = stats(B.tris);
  const bounds = Math.max(...[0, 1, 2].map((i) => Math.max(Math.abs(sa.lo[i] - sb.lo[i]), Math.abs(sa.hi[i] - sb.hi[i]))));
  const near = Math.max(worstNearest(sa.cents, sb.cents), worstNearest(sb.cents, sa.cents));
  const areaRel = Math.abs(sa.area - sb.area) / Math.max(1e-9, sa.area);
  const ok = sa.n === sb.n && bounds <= tol && near <= tol && areaRel <= 1e-4;
  return { ok, triangles: [sa.n, sb.n], area: [sa.area, sb.area], areaRel, bounds, near, lights: [A.lights, B.lights], colours: [A.colours, B.colours] };
}
