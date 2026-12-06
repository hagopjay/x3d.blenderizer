// Witness 24: Bullet (Blender's run, in the document's keys) against MuJoCo (the same document, tools/x3d_mujoco.py).
// A rock pile is chaotic once stones touch, so the comparison is in three parts that each mean something:
//   24a  before contact the physics is an ODE with one answer: Bullet's and MuJoCo's flights must agree to millimetres
//   24b  MuJoCo's run, written into the same document's keys, must obey the same laws witness 21 grades (g, drag,
//        energy, sampling): the graders are engine-blind
//   24c  after contact only statistics can agree: the piles' centroids must differ by no more than the chaos itself
//        moves MuJoCo's own centroid when every stone starts 1 micron elsewhere (with a 0.25 m floor)
// The chart is the picture a greybeard asks for: per-stone distance Bullet-MuJoCo against MuJoCo-vs-itself (1 micron),
// on a log axis over time: the two curves meet where chaos has erased the initial condition.
import { tracks, laws } from './laws.mjs';

const nums = (s) => s.trim().split(/[\s,]+/).map(Number);
const median = (a) => { const b = [...a].sort((p, q) => p - q); return b.length ? b[b.length >> 1] : NaN; };
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/** The document with every stone's keys replaced by MuJoCo's: the same file, the other engine's motion. */
export function mujocoDoc(doc, mj) {
  let d = doc;
  for (const [n, t] of Object.entries(mj.tracks)) {
    d = d.replace(new RegExp(`(<PositionInterpolator DEF="PI_${n}" key="[^"]*" keyValue=")[^"]*"`), (m, h) => h + t.pos.map((p) => p.map((v) => +v.toFixed(5)).join(' ')).join(', ') + '"');
    d = d.replace(new RegExp(`(<OrientationInterpolator DEF="OI_${n}" key="[^"]*" keyValue=")[^"]*"`), (m, h) => h + t.rot.map((p) => p.map((v) => +v.toFixed(5)).join(' ')).join(', ') + '"');
  }
  return d;
}

/** First key at which a stone leaves free flight: its vertical acceleration jumps by > 2 m/s^2 between keys. */
function firstContact(pos, dt) {
  let prev = null;
  for (let k = 1; k + 1 < pos.length; k++) { const a = (pos[k + 1][1] - 2 * pos[k][1] + pos[k - 1][1]) / (dt * dt); if (prev !== null && Math.abs(a - prev) > 2) return k; prev = a; }
  return pos.length - 1;
}

export function compare(doc, rocks, cycle, mj) {
  const B = Object.fromEntries(tracks(doc, rocks).filter((t) => !t.missing).map((t) => [t.n, t]));
  const names = rocks.filter((n) => B[n] && mj.tracks[n]), K = Math.min(...names.map((n) => Math.min(B[n].pos.length, mj.tracks[n].pos.length)));
  const dt = cycle / (K - 1);
  let pre = 0, preWho = null, contacts = [];
  const curve = [], chaos = [];
  for (const n of names) {
    const b = B[n].pos, m = mj.tracks[n].pos, kb = firstContact(b, dt), km = firstContact(m, dt), kc = Math.min(kb, km);
    contacts.push({ n, bullet: kb * dt, mujoco: km * dt, mjExact: mj.contact_t[n] });
    for (let k = 0; k < kc; k++) { const e = dist(b[k], m[k]); if (e > pre) { pre = e; preWho = n; } }
  }
  for (let k = 0; k < K; k++) { curve.push(median(names.map((n) => dist(B[n].pos[k], mj.tracks[n].pos[k])))); chaos.push(median(names.map((n) => mj.sens[n][k]))); }
  const cen = (get) => [0, 1, 2].map((j) => names.reduce((a, n) => a + get(n)[j], 0) / names.length);
  const cb = cen((n) => B[n].pos[K - 1]), cm = cen((n) => mj.tracks[n].pos[K - 1]), dc = dist(cb, cm), allow = Math.max(0.25, 3 * mj.centroid_chaos);
  const meet = chaos.findIndex((v) => v > 1e-2);   // when MuJoCo's own 1-micron chaos has grown to 1 cm
  // friction attribution: the pile centroid's derivative in mu (central difference, mu x 0.9 and x 1.1), projected on the
  // Bullet-MuJoCo centroid difference, gives the mu at which MuJoCo's pile would sit where Bullet's did
  let muEq = null, dxdmu = null; const cmu = mj.centroid_mu;
  if (cmu && cmu['0.9'] && cmu['1.1']) { const mu = mj.friction, dmu = 0.2 * mu, g = [0, 1, 2].map((j) => (cmu['1.1'][j] - cmu['0.9'][j]) / dmu), d = [0, 1, 2].map((j) => cb[j] - cm[j]), gg = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
    if (gg > 1e-9) { dxdmu = Math.sqrt(gg); muEq = mj.mu_solve ? mj.mu_solve.mu : mu + (d[0] * g[0] + d[1] * g[1] + d[2] * g[2]) / gg; } }
  // finite-time Lyapunov exponent of the pile: the slope of ln(distance) while a 1 micron difference grows through
  // 10 microns .. 1 cm (before it saturates at the pile's size); the predictability horizon is ln(1 cm / 1 micron) / lambda
  const fx = [], fy = []; chaos.forEach((v, k) => { if (v > 1e-5 && v < 1e-2) { fx.push(k * dt); fy.push(Math.log(v)); } });
  let lyap = null; if (fx.length >= 3) { const n = fx.length, mx = fx.reduce((a, b) => a + b, 0) / n, my = fy.reduce((a, b) => a + b, 0) / n; lyap = fx.reduce((a, x, i) => a + (x - mx) * (fy[i] - my), 0) / fx.reduce((a, x) => a + (x - mx) ** 2, 0); }
  const q = laws(mujocoDoc(doc, mj), rocks, cycle);
  const dContact = median(contacts.map((c) => Math.abs(c.bullet - c.mujoco)));
  return {
    a: { pre, preWho, dContact, ok: pre < 0.005 },
    b: { q, ok: q.a.ok && q.b.ok && q.d.ok, dissipated: q.c.ok },
    c: { dc, allow, cb, cm, chaos: mj.centroid_chaos, ok: dc <= allow, muEq, dxdmu, mu: mj.friction },
    curve, chaosCurve: chaos, dt, lyap, horizon: lyap > 0 ? Math.log(1e-2 / 1e-6) / lyap : null, fitPoints: fx.length, meet: meet > 0 ? meet * dt : null, contacts, stones: names.length,
  };
}

/** Log-scale picture: median stone distance Bullet-MuJoCo (orange) and MuJoCo-vs-itself after 1 micron (blue). */
export function chart(r) {
  const W = 520, H = 150, cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2; cv.className = 'xechart'; cv.style.width = W + 'px';
  const g = cv.getContext('2d'); g.scale(2, 2); g.fillStyle = '#101317'; g.fillRect(0, 0, W, H);
  const lo = -7, hi = 1, X = (k) => 40 + (W - 50) * k / (r.curve.length - 1), Y = (v) => { const l = Math.log10(Math.max(v, 1e-7)); return 8 + (H - 26) * (hi - l) / (hi - lo); };
  g.font = '9px system-ui'; g.fillStyle = '#7d8592'; g.strokeStyle = '#232830';
  for (let e = lo; e <= hi; e++) { g.beginPath(); g.moveTo(40, Y(10 ** e)); g.lineTo(W - 10, Y(10 ** e)); g.stroke(); g.fillText(e === 0 ? '1 m' : e === -3 ? '1 mm' : e === -6 ? '1 µm' : '1e' + e, 4, Y(10 ** e) + 3); }
  const line = (a, col) => { g.strokeStyle = col; g.lineWidth = 1.6; g.beginPath(); a.forEach((v, k) => (k ? g.lineTo(X(k), Y(v)) : g.moveTo(X(k), Y(v)))); g.stroke(); };
  line(r.chaosCurve, '#6cb6dc'); line(r.curve, '#e5843b');
  const tc = median(r.contacts.map((c) => c.bullet)) / r.dt; g.strokeStyle = '#4cc38a'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(tc), 8); g.lineTo(X(tc), H - 18); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#9b978f'; g.fillText('t = 0', 40, H - 6); g.fillText(`${((r.curve.length - 1) * r.dt).toFixed(1)} s`, W - 30, H - 6); g.fillStyle = '#4cc38a'; g.fillText('first contacts', X(tc) + 3, 18);
  g.fillStyle = '#e5843b'; g.fillText('Bullet vs MuJoCo (median stone)', 48, H - 6 - 12); g.fillStyle = '#6cb6dc'; g.fillText('MuJoCo vs itself, stones moved 1 µm', 220, H - 6 - 12);
  return cv;
}
