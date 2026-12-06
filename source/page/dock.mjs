// Tile H, upper half: the whole chain as one picture, and what is ready on this Mac for each endpoint.
//   pipeline  : Blender → X3D → x3d.nVidia's layer → the composed stage (+physics, +splats) → each endpoint, every box
//               carrying a measured number (bytes, prims, layers) and each endpoint coloured by how far it really goes
//   preflight : local probes from the hub (files on disk, one localhost port); green only for what was found just now
// Nothing here sends anything anywhere.

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, a = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const kib = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MiB' : (b / 1024).toFixed(0) + ' KiB');
const TONE = { live: '#4cc38a', file: '#6cb6dc', proto: '#e5b84b', spec: '#6b7079' };
const tone = (mode) => (/live/.test(mode) ? 'live' : /file/.test(mode) ? 'file' : /prototype/.test(mode) ? 'proto' : 'spec');

/** The chain, measured. `s` = { scene, mode, x3dBytes, x3dSha, usd, stage, packages, pkgCheck, preflight }. */
export function pipeline(s) {
  const W = 640, rowH = 22, eps = s.packages || [], H = Math.max(120, 18 + eps.length * rowH);
  const svg = sv('svg', { viewBox: `0 0 ${W} ${H}`, class: 'pipe', role: 'img', 'aria-label': 'the chain from Blender to each endpoint' });
  const defs = sv('defs'), mk = sv('marker', { id: 'arr', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto' });
  mk.append(sv('path', { d: 'M0,0 L8,4 L0,8 z', fill: '#5a6170' })); defs.append(mk); svg.append(defs);
  const box = (x, y, w, h, title, sub, col = '#2a2f38', glow) => {
    const g = sv('g'); g.append(sv('rect', { x, y, width: w, height: h, rx: 6, fill: '#12151a', stroke: col, 'stroke-width': glow ? 1.6 : 1 }));
    g.append(sv('text', { x: x + 7, y: y + 14, fill: '#e8e6e1', 'font-size': 10.5, 'font-weight': 600 }, title));
    (Array.isArray(sub) ? sub : [sub]).filter(Boolean).forEach((t, i) => g.append(sv('text', { x: x + 7, y: y + 27 + i * 11, fill: '#9b978f', 'font-size': 9 }, t)));
    svg.append(g); return { x, y, w, h, cx: x + w, cy: y + h / 2 };
  };
  const link = (a, b, label) => {
    const x1 = a.cx, y1 = a.cy, x2 = b.x, y2 = b.cy, mx = (x1 + x2) / 2;
    svg.append(sv('path', { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`, fill: 'none', stroke: '#5a6170', 'stroke-width': 1.1, 'marker-end': 'url(#arr)' }));
    if (label) svg.append(sv('text', { x: mx, y: Math.min(y1, y2) - 3, fill: '#7d8592', 'font-size': 8.5, 'text-anchor': 'middle' }, label));
  };
  const midY = H / 2 - 24;
  const st = s.stage, usd = s.usd, layers = st ? st.layers.length : 0, pc = s.pkgCheck;
  const b0 = box(4, midY, 92, 48, 'Blender ' + (s.mode === 'live' ? '●' : '○'), [s.scene || '–', s.mode === 'live' ? 'live, geometry nodes' : 'SIMULATED (baked)'], s.mode === 'live' ? '#4cc38a' : '#e5b84b');
  const b1 = box(124, midY, 96, 48, 'X3D 4.x', [s.x3dBytes ? kib(s.x3dBytes) : '–', s.x3dSha ? 'sha ' + s.x3dSha.slice(0, 8) : ''], '#6cb6dc');
  const b2 = box(248, midY, 104, 48, 'x3d.nVidia', usd && usd.usdOk ? [kib(usd.bytes) + ' .usda', usd.tree.prims + ' prims'] : ['refused', ''], usd && usd.usdOk ? '#6cb6dc' : '#e5604b');
  const extra = st ? [st.physics && 'physics', st.splats && 'splats'].filter(Boolean).join(' + ') : '';
  const b3 = box(380, midY - 6, 112, 60, 'composed stage', [layers ? `${layers} layers${extra ? ': +' + extra : ''}` : 'not composed', st ? `${st.prims.length} prims (pxr)` : '', pc ? (pc.same ? 'package opens alone ✓' : 'package differs ✗') : 'witness 20 not run'], pc ? (pc.same ? '#4cc38a' : '#e5604b') : '#2a2f38', !!pc);
  link(b0, b1, 'x3dwrite.py'); link(b1, b2, 'translate'); link(b2, b3, 'usd_stage.py');
  const ready = (name) => { const rows = (s.preflight || []).filter((r) => name.startsWith(r.endpoint.split(' ')[0])); return rows.length ? `${rows.filter((r) => r.ok).length}/${rows.length} ready` : ''; };
  eps.forEach((p, i) => {
    const y = 6 + i * rowH, t = tone(p.mode), x = 528;
    const g = sv('g'); g.append(sv('rect', { x, y, width: W - x - 4, height: rowH - 4, rx: 5, fill: '#12151a', stroke: TONE[t] }));
    g.append(sv('circle', { cx: x + 9, cy: y + (rowH - 4) / 2, r: 3.2, fill: TONE[t] }));
    g.append(sv('text', { x: x + 17, y: y + 12.5, fill: '#e8e6e1', 'font-size': 9.5 }, p.name.replace(' · OmniGraph', '').replace(' 6000.2', '').replace(' 5.6', '')));
    const rd = ready(p.name); if (rd) g.append(sv('text', { x: W - 8, y: y + 12.5, fill: '#9b978f', 'font-size': 8, 'text-anchor': 'end' }, rd));
    svg.append(g);
    const from = /X3D-Edit|Cosmos|Unity/.test(p.name) ? b1 : b3, x1 = from.cx, y1 = from.cy, y2 = y + (rowH - 4) / 2, mx = (x1 + x) / 2;
    svg.append(sv('path', { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x - 2},${y2}`, fill: 'none', stroke: TONE[t], 'stroke-opacity': 0.55, 'stroke-dasharray': t === 'spec' ? '2 3' : t === 'proto' ? '5 3' : null, 'stroke-width': 1 }));
  });
  const leg = sv('g'); [['live', 'live'], ['file', 'file hand-off'], ['proto', 'prototype, not run'], ['spec', 'spec only']].forEach(([k, t], i) => { leg.append(sv('circle', { cx: 8 + i * 92, cy: H - 7, r: 3, fill: TONE[k] })); leg.append(sv('text', { x: 14 + i * 92, y: H - 4, fill: '#7d8592', 'font-size': 8.5 }, t)); });
  svg.append(leg);
  return svg;
}

/** The preflight rows as a compact board: one light per probe, the probe's own words beside it. */
export function preflightBoard(pf) {
  const d = el('div', 'preflight'); d.append(el('div', 'cap', `preflight on this Mac · ${new Date(pf.at).toLocaleTimeString()} · local probes only`));
  for (const r of pf.rows) { const row = el('div', 'pf ' + (r.ok ? 'ok' : 'no')); row.append(el('i'), el('b', null, r.endpoint), el('span', null, r.check), el('small', null, r.how)); d.append(row); }
  return d;
}

/** A package card's witness-20 line, when the check has run on this scene. */
export function packageBadge(p, pc) {
  if (!p.check || !pc) return null;
  return el('div', 'pkbadge ' + (pc.same ? 'ok' : 'bad'), pc.same ? `opens alone: ${pc.layers.length} files, every layer inside the folder; same ${pc.counts.prims} prims as the hub (witness 20)` : `does not compose the hub's stage: ${[...pc.missing.map((m) => 'missing ' + m.sublayer), ...pc.diff].slice(0, 3).join('; ')}`);
}
