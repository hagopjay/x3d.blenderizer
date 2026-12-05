// The static replay: no Blender, no hub, no key. A recorded tour (manifest.json, tour.json, each scene's exported X3D and
// Blender's own shot) is shown beside X_ITE drawing the same X3D live, and witness 1 plus its failing control (1c) are graded
// again in the viewer's browser with the live page's own code (honesty.mjs). Recorded verdicts are labelled as recorded.
import { viewOnly, pngPixels, probePixels, compare, grade, colourSwap } from './honesty.mjs';
import { scoreboard } from './tour.mjs';

const $ = (id) => document.getElementById(id);
const text = (el, t) => { el.textContent = t; return el; };
const toneOf = (v) => (/^AGREE|^caught/.test(v) ? 'ok' : /^NEAR/.test(v) ? 'near' : /^SKIP|^LOGGED|not graded/i.test(v) ? 'skip' : 'far');

async function main() {
  const [man, tour] = await Promise.all([fetch('data/manifest.json').then((r) => r.json()), fetch('data/tour.json').then((r) => r.json())]);
  text($('rp-when'), `recorded ${new Date(tour.started).toLocaleString()} · Blender ${man.blender || '?'} · ${tour.mode}`);
  if (tour.mode !== 'live') text($('rp-banner'), 'SIMULATED tour: Blender was not connected when this was recorded; the shots are baked presets.');
  $('tour').innerHTML = scoreboard(tour, { closable: false });   // scoreboard() escapes every value
  await customElements.whenDefined('x3d-canvas');
  const xite = X3D.getBrowser($('rp-xite')), probe = X3D.getBrowser($('probe'));
  xite.setBrowserOption('Antialiased', true);

  let busy = Promise.resolve();
  const tabs = $('rp-tabs');
  for (const sc of man.scenes) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
    text(b, `${sc.scene} · ${sc.title}`); b.onclick = () => { busy = busy.then(() => show(sc)).catch((e) => text($('rp-here'), 'failed: ' + e.message)); };
    tabs.append(b);
  }

  async function show(sc) {
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.textContent.startsWith(sc.scene + ' ')));
    $('rp-shot').src = 'data/' + sc.shot; text($('rp-here'), 'grading in your browser…');
    const doc = await (await fetch('data/' + sc.x3d)).text();
    await xite.replaceWorld(await xite.createX3DFromString(viewOnly(doc)));
    const rec = tour.scenes.find((s) => s.scene === sc.scene) || { rows: [] }, recOf = (id) => rec.rows.find((r) => r.id === id);
    const box = $('rp-here'); box.textContent = '';
    const row = (name, verdict, detail, recorded) => {
      const d = document.createElement('div'); d.className = 'rp-row';
      const n = text(document.createElement('span'), name), v = text(document.createElement('b'), verdict); v.className = toneOf(verdict);
      const sm = text(document.createElement('small'), detail + (recorded ? ` · recorded during the tour: ${recorded.verdict}` : ''));
      d.append(n, v, sm); box.append(d);
    };
    if (sc.splats) {   // Blender has no Gaussian-splat renderer, and the SPZ captures are not shipped with the replay
      row('1 · Blender honesty', 'SKIP', 'not graded for splat scenes: Blender draws a point proxy, and the SPZ files are not part of this replay', recOf('1'));
      return;
    }
    const shot = await (await fetch('data/' + sc.shot)).blob(), b64 = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(shot); });
    const bl = await pngPixels(b64);
    const h = compare(bl, await probePixels(probe, $('probe'), doc)), v = grade(h.iou, h.p95, h.off48);
    row('1 · Blender honesty', v, `Blender's recorded render vs X_ITE here: mask IoU ${h.iou.toFixed(3)}, p95 |Δ| ${h.p95.toFixed(1)}/255, ${(h.off48 * 100).toFixed(2)}% of pixels off by >48`, recOf('1'));
    const sw = colourSwap(doc), hc = compare(bl, await probePixels(probe, $('probe'), sw.doc)), vc = grade(hc.iou, hc.p95, hc.off48);
    row('1c · colour swapped (control)', vc === 'FAR' ? 'caught' : 'MISSED', `${sw.perVertex ? 'per-vertex colours rotated' : 'one material recoloured'} in your copy of the X3D: IoU ${hc.iou.toFixed(3)}, p95 ${hc.p95.toFixed(1)}/255, ${(hc.off48 * 100).toFixed(2)}% off; must be FAR`, recOf('1c'));
  }
  if (man.scenes.length) tabs.children[0].click();
}
main().catch((e) => text($('rp-when'), 'replay failed to load: ' + e.message));
