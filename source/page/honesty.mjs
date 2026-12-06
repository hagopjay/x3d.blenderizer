// Witness 1 ("Blender honesty") as a module: Blender's own flat render vs X_ITE's unlit draw of the exported X3D.
// Shared by the live page and the replay, so a viewer of the replay re-grades with the very same code and thresholds.
import * as M2 from './m2.mjs';

export function viewOnly(xml) { return xml.replace(/<NavigationInfo([^>]*)type='[^']*'/, "<NavigationInfo$1type='\"NONE\"'").replace(/<NavigationInfo([^>]*)type="[^"]*"/, '<NavigationInfo$1type=\'"NONE"\''); }

export async function pngPixels(b64, w = 256, h = 256) { const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob()); const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; }

export function unlitProbe(xml) {  // the exporter-honesty view: each material's own colour, no lighting, black sky
  // the clocks are cut (ROUTEs from TimeSensors and Scripts), the interpolators' own ROUTEs kept: probePixels then sets every
  // interpolator to fraction 0, so X_ITE draws the first frame, as Blender's shot does. (Until 2026-12-06 every ROUTE was
  // stripped, so animated scenes were compared at their rest pose against Blender's frame 1: megacity and living-reef
  // went FAR on the poses of their cars and fish, not on any colour.)
  const clocks = new Set([...xml.matchAll(/<(?:TimeSensor|Script)\b[^>]*\sDEF="([^"]+)"/g)].map((m) => m[1]));
  return viewOnly(xml).replace(/<ROUTE[^>]*\/>/g, (r) => (clocks.has((r.match(/fromNode="([^"]+)"/) || [])[1]) ? '' : r)).replace(/<PhysicalMaterial([^>]*?)baseColor="([^"]*)"[^>]*?\/>/g, (m, a, c) => `<UnlitMaterial${a.replace(/\s(metallic|roughness)="[^"]*"/g, '')}emissiveColor="${c}"/>`)
    // classic Material (the library's scenes): its diffuseColor is the colour Blender holds; keep DEF and transparency only
    .replace(/<Material\b([^>]*?)\/>/g, (m, a) => { const g = (n) => (a.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1]; const def = g('DEF'), t = g('transparency');
      return `<UnlitMaterial${def ? ` DEF="${def}"` : ''} emissiveColor="${g('diffuseColor') || '0.8 0.8 0.8'}"${t ? ` transparency="${t}"` : ''}/>`; })
    .replace(/<Background[^>]*\/>/, '<Background skyColor="0 0 0"/>')
    .replace(/<Fog\b[^>]*\/>/g, '').replace(/<Shape DEF="POLISH_STARS">[\s\S]*?<\/Shape>/, '');   // presentation only (hub/polish.mjs): no Fog in the unlit probe, and Blender's shot draws no points
}

/** X_ITE (browser `b` on x3d-canvas `el`) draws the unlit probe; returns its 256×256 RGBA pixels. */
export async function probePixels(b, el, xml) {
  // the colour space follows the document's materials, as X_ITE's own default does (LINEAR_WHEN_PHYSICAL_MATERIAL):
  // PhysicalMaterial values are linear; classic Material values are sRGB. Both are drawn unlit below, so say which here.
  b.setBrowserOption('Antialiased', false); b.setBrowserOption('ColorSpace', /<PhysicalMaterial\b/.test(xml) ? 'LINEAR' : 'SRGB');
  const s = await b.createX3DFromString(unlitProbe(xml)); await b.replaceWorld(s);
  const sc = b.currentScene;
  for (const [, def] of xml.matchAll(/<\w*Interpolator\b[^>]*\sDEF="([^"]+)"/g)) { try { sc.getNamedNode(def).set_fraction = 0; } catch (e) { /* not in this scene */ } }
  for (let i = 0; i < 4; i++) await b.nextFrame();
  const src = el.shadowRoot ? el.shadowRoot.querySelector('canvas') : el.querySelector('canvas');
  const c = new OffscreenCanvas(256, 256), g = c.getContext('2d'); g.drawImage(src, 0, 0, 256, 256); return g.getImageData(0, 0, 256, 256).data;
}

export function compare(bl, xi) {  // Blender's alpha is its mask; X_ITE's mask is "not the black sky"
  let inter = 0, uni = 0, d = 0; const all = [];
  for (let i = 0; i < bl.length; i += 4) {
    const a = bl[i + 3] > 128, b = xi[i] + xi[i + 1] + xi[i + 2] > 24;
    if (a || b) uni++; if (a && b) { inter++; const px = (Math.abs(bl[i] - xi[i]) + Math.abs(bl[i + 1] - xi[i + 1]) + Math.abs(bl[i + 2] - xi[i + 2])) / 3; d += px; all.push(px); }
  }
  all.sort((p, q) => p - q);
  let hi = all.length; while (hi > 0 && all[hi - 1] > 48) hi--;   // share of overlapping pixels off by more than 48/255
  return { iou: inter / Math.max(1, uni), meanDelta: d / Math.max(1, inter), p95: all.length ? all[Math.floor(all.length * 0.95)] : 0, off48: (all.length - hi) / Math.max(1, all.length), pixels: inter };
}
// graded on the 95th-percentile pixel AND on the share of pixels off by more than 48/255: p95 alone missed a recolour confined
// to 3.5% of the picture (found by the agent on G1 after it widened Spread, 2026-12-04; baselines G1 0%, G2 0.01%)
export const grade = (iou, p95, off48) => (iou >= 0.9 && p95 <= 16 && off48 <= 0.005 ? 'AGREE' : iou >= 0.8 && p95 <= 32 && off48 <= 0.02 ? 'NEAR' : 'FAR');

/** Control 1c's fault: per-vertex colour channels rotated (R→G→B), or the first non-ground material recoloured. */
/** Every material colour in the document set to one blue: the library's control (its scenes mix Material, Physical and
 *  Unlit, and "the first material" can be a sliver nobody sees). Returns the document unchanged if it has no colours. */
export function recolourAll(doc, rgb = '0.1 0.3 0.9') {
  return doc.replace(/(<(?:Material|PhysicalMaterial|UnlitMaterial)\b[^>]*?\s(?:diffuseColor|baseColor|emissiveColor)=")[^"]*"/g, (m, h) => (/<Material\b/.test(h) && /emissiveColor="$/.test(h) ? m : `${h}${rgb}"`));
}
export function colourSwap(doc, { all = false } = {}) {
  if (all) { const out = recolourAll(doc); return { doc: out, perVertex: false, all: true }; }
  const perVertex = /<Color(RGBA)?\s+[^>]*color="/.test(doc);
  const out = perVertex ? doc.replace(/(<Color(RGBA)?\s+[^>]*color=")([^"]*)"/, (m, a, rgba, v) => { const n = v.trim().split(/\s+/), k = rgba ? 4 : 3; for (let i = 0; i + 2 < n.length; i += k) { const r = n[i]; n[i] = n[i + 2]; n[i + 2] = n[i + 1]; n[i + 1] = r; } return a + n.join(' ') + '"'; }) : M2.recolour(doc, [0.1, 0.3, 0.9]);
  return { doc: out, perVertex };
}
