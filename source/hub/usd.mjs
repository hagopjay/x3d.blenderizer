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
  for (const tag of ['Viewpoint', 'NavigationInfo', 'Background']) out = out.replace(new RegExp(`\\s*<${tag}\\b[^>]*?/>`, 'g'), () => { bump(notes.stripped, tag); return ''; });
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

/** Run x3d.nVidia's x3d2usdbehave on a normalised document. Cached by the document hash. Returns { usda, report, notes } or { refused }. */
export function toUsd({ xml, cacheDir, nvidiaRepo, python, pxr, loom }) {
  const { xml: norm, notes } = normalise(xml), h = sha(norm), dir = resolve(cacheDir, 'usd'); mkdirSync(dir, { recursive: true });
  const f = join(dir, h + '.json'); if (existsSync(f)) return Promise.resolve({ ...JSON.parse(readFileSync(f, 'utf8')), cache: 'hit' });
  const src = join(dir, h + '.x3d'), usda = join(dir, h + '.usda'), rep = join(dir, h + '.report.json'); writeFileSync(src, norm);
  const env = { ...process.env, PYTHONPATH: `${join(nvidiaRepo, 'src')}:${pxr}` };
  return new Promise((ok) => execFile(python, ['-m', 'x3dnv.x3d2usdbehave', src, usda, '--loom', loom, '--report', rep], { env, cwd: nvidiaRepo, timeout: 180000, maxBuffer: 64e6 }, (err, stdout, stderr) => {
    const text = (String(stdout) + String(stderr)).trim();
    const r = existsSync(usda) && existsSync(rep) && !err
      ? { ok: true, usda: readFileSync(usda, 'utf8'), usdaPath: resolve(usda), report: JSON.parse(readFileSync(rep, 'utf8')), notes, sha: h, log: text.split('\n').slice(-3).join('\n') }
      : { ok: false, refused: text.split('\n').slice(-4).join('\n'), notes, sha: h };
    r.translator = 'x3d.nVidia x3d2usdbehave (work/nvidia-phase1/x3d.nVidia, branch phase3/usd-classes-keyframes)';
    save(f, r); ok(r);
  }));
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
