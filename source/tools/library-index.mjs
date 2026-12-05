#!/usr/bin/env node
// library/index.json: the catalogue of authored X3D scenes Blenderizer can route through Blender.
//   suite/ : the 55-case bridge suite from the Polys Director demo (small behaviour probes: clicks, interpolators, routes)
//   large/ : the 29 Large scenes from the Polys Director WebGPU edition (gears, galaxies, reefs, particle forges)
// Per scene: title and description from its <meta>, a node census, and the orbit camera the page and Blender's shot use,
// taken from the author's first Viewpoint (target: its centerOfRotation, else the point straight ahead at the eye's
// distance from the origin).   node tools/library-index.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', 'library');
const SETS = [['suite', 'Suite · Polys bridge cases'], ['large', 'Large · Polys Director scenes']];
const num = (s, d) => (s == null ? d : s.trim().split(/[\s,]+/).map(Number));
const attr = (tag, a) => (tag.match(new RegExp(`\\s${a}="([^"]*)"`)) || [])[1];

function camera(x) {
  const vp = (x.match(/<(?:Viewpoint|OrthoViewpoint)\b[^>]*>/) || [])[0];
  const p = num(vp && attr(vp, 'position'), [0, 0, 10]), o = num(vp && attr(vp, 'orientation'), [0, 0, 1, 0]), cr = vp && attr(vp, 'centerOfRotation');
  // forward = rotate (0,0,-1) by the axis-angle orientation (Rodrigues)
  const [ax, ay, az, a] = o, l = Math.hypot(ax, ay, az) || 1, k = [ax / l, ay / l, az / l], v = [0, 0, -1], c = Math.cos(a), s = Math.sin(a), kd = k[2] * -1;
  const kv = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  const f = v.map((vi, i) => vi * c + kv[i] * s + k[i] * kd * (1 - c));
  const reach = Math.max(1, Math.hypot(...p));
  const t = cr ? num(cr) : p.map((pi, i) => pi + f[i] * reach);
  const d = p.map((pi, i) => pi - t[i]), dist = Math.max(0.5, Math.hypot(...d));
  return { target: t.map((q) => +q.toFixed(4)), yaw: +Math.atan2(d[0], d[2]).toFixed(4), pitch: +Math.asin(Math.max(-1, Math.min(1, d[1] / dist))).toFixed(4), dist: +dist.toFixed(3), fov: +(Number(vp && attr(vp, 'fieldOfView')) || 0.7854).toFixed(4) };
}

const COUNT = ['Shape', 'Transform', 'TimeSensor', 'TouchSensor', 'PositionInterpolator', 'OrientationInterpolator', 'ScalarInterpolator', 'ColorInterpolator', 'CoordinateInterpolator', 'ParticleSystem', 'IndexedFaceSet', 'IndexedTriangleSet', 'IndexedLineSet', 'PointSet', 'ImageTexture', 'Switch', 'BooleanTrigger', 'BooleanFilter', 'IntegerSequencer'];
const scenes = [];
for (const [set, label] of SETS) {
  for (const f of readdirSync(join(LIB, set)).filter((n) => n.endsWith('.x3d')).sort()) {
    const x = readFileSync(join(LIB, set, f), 'utf8'), name = f.replace(/\.x3d$/, '');
    const meta = (n) => ((x.match(new RegExp(`<meta name="${n}" content="([^"]*)"`)) || [])[1] || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const census = {}; for (const t of COUNT) { const n = (x.match(new RegExp(`<${t}\\b`, 'g')) || []).length; if (n) census[t] = n; }
    const types = new Set([...x.matchAll(/<([A-Z][A-Za-z0-9]*)\b/g)].map((m) => m[1]));
    scenes.push({ id: `L:${set}/${name}`, set, name, title: meta('title') || name, description: meta('description'), bytes: statSync(join(LIB, set, f)).size,
      routes: (x.match(/<ROUTE\b/g) || []).length, defs: (x.match(/\sDEF="/g) || []).length, types: types.size, census, cam: camera(x) });
  }
}
writeFileSync(join(LIB, 'index.json'), JSON.stringify({ built: new Date().toISOString(), sets: Object.fromEntries(SETS), scenes }, null, 1));
const by = (s) => scenes.filter((q) => q.set === s);
console.log(`library/index.json: ${scenes.length} scenes (${SETS.map(([s]) => `${s} ${by(s).length}`).join(', ')}), ${scenes.reduce((a, q) => a + q.routes, 0)} ROUTEs, ${(scenes.reduce((a, q) => a + q.bytes, 0) / 1048576).toFixed(1)} MiB`);
