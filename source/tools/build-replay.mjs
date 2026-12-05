#!/usr/bin/env node
// Build dist-replay/: a static, keyless replay of the latest recorded tour (cache/replay/<stamp>/ with tour.json).
// No Blender, no hub, no key. Refuses to write if the output holds anything private (leak sweep at the end).
//   node tools/build-replay.mjs [stamp]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), REC = join(ROOT, 'cache', 'replay'), OUT = join(ROOT, 'dist-replay');
const TITLES = { G1: 'phyllotaxis bloom', G2: 'spiral ribbon', G3: 'terrain + slope scatter', G4: 'drape (simulation zone)', G5: 'captured splats', G6: 'rockfall (Bullet rigid bodies)' };

const stamps = existsSync(REC) ? readdirSync(REC).filter((d) => existsSync(join(REC, d, 'tour.json'))).sort() : [];
const stamp = process.argv[2] || stamps.at(-1);
if (!stamp) { console.error('no recorded tour with tour.json in cache/replay/: run a tour on the live page first'); process.exit(1); }
const src = join(REC, stamp), tour = JSON.parse(readFileSync(join(src, 'tour.json'), 'utf8'));

rmSync(OUT, { recursive: true, force: true }); mkdirSync(join(OUT, 'data'), { recursive: true });
copyFileSync(join(ROOT, 'page', 'replay.html'), join(OUT, 'index.html'));
for (const f of ['replay.mjs', 'honesty.mjs', 'm2.mjs', 'tour.mjs', 'style.css']) copyFileSync(join(ROOT, 'page', f), join(OUT, f));

const scenes = [];
for (const s of tour.scenes) {
  const x = join(src, s.scene + '.x3d'), p = join(src, s.scene + '-shot.png'); if (!existsSync(x) || !existsSync(p)) { console.log('skipped', s.scene, '(not recorded)'); continue; }
  let doc = readFileSync(x, 'utf8');
  const splats = /<GaussianSplats\b/.test(doc);
  // the SPZ captures stay out of the replay (third-party files, licence not checked here): point the url at nothing honest
  if (splats) doc = doc.replace(/(<GaussianSplats\b[^>]*\burl=)('[^']*'|"[^"]*")/g, `$1'"not-shipped.spz"'`);
  writeFileSync(join(OUT, 'data', s.scene + '.x3d'), doc); copyFileSync(p, join(OUT, 'data', s.scene + '-shot.png'));
  scenes.push({ scene: s.scene, title: TITLES[s.scene] || s.scene, x3d: s.scene + '.x3d', shot: s.scene + '-shot.png', splats });
}
// the recorded rows go out as they are, minus anything that only made sense on this machine
const pub = JSON.parse(JSON.stringify(tour));
for (const sc of pub.scenes) for (const r of sc.rows) {
  // witness 8 is about this machine's key handling (its detail names the config file and the masked key's tail): verdict only
  if (/^8c?$/.test(r.id)) r.detail = r.id === '8' ? 'key tripwire, graded on the recording machine (details not published)' : 'planted fake key blocked by the hooks on the recording machine (details not published)';
  r.detail = r.detail.split(ROOT + '/').join('').replace(/\/Users\/[^\s'"),;]*/g, '<local path>');
}
writeFileSync(join(OUT, 'data', 'tour.json'), JSON.stringify(pub));
writeFileSync(join(OUT, 'data', 'manifest.json'), JSON.stringify({ stamp: +stamp, blender: tour.blender, built: new Date().toISOString(), scenes }, null, 1));

// leak sweep: keys, this machine's paths, private addresses, the local hub. Any hit deletes the build.
const PATTERNS = [[/nvapi-[A-Za-z0-9_-]{8,}/, 'NVIDIA key'], [/\/Users\/[A-Za-z]/, 'local path'], [/nvapi-[•*]/, 'masked key tail'], [/@gmail\.com/i, 'email'], [/localhost:\d+|127\.0\.0\.1/, 'local server'], [/config\.local/, 'config file name']];
const hits = [], walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (!/\.png$/.test(f)) { const t = readFileSync(p, 'utf8'); for (const [re, what] of PATTERNS) { const m = t.match(re); if (m) hits.push(`${p.slice(OUT.length + 1)}: ${what} (${m[0].replace(/nvapi-.*/, 'nvapi-…')})`); } } } };
walk(OUT);
if (hits.length) { rmSync(OUT, { recursive: true, force: true }); console.error('LEAK SWEEP FAILED, build removed:\n  ' + hits.join('\n  ')); process.exit(2); }
let bytes = 0; const sum = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) sum(p); else bytes += statSync(p).size; } }; sum(OUT);
console.log(`dist-replay/ from tour ${stamp} (${tour.mode}, Blender ${tour.blender}): ${scenes.length} scenes, ${(bytes / 1024).toFixed(0)} KiB, leak sweep clean`);
