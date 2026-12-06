// Blenderizer v2 page: one shared camera, four engines fed the same X3D, Blender as the source, the referee grading.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as M2 from './m2.mjs';
import * as M3 from './m3.mjs';
import * as M4 from './m4.mjs';
import * as MORPH from './morph.mjs';
import * as TOUR from './tour.mjs';
import { LOOK } from './look.mjs';
import { renderUsd } from './usdpanel.mjs';
import { physicsCard } from './physics.mjs';
import { decodeSpz, fillXiteSplats } from './spz.mjs';
import { wgpuHud } from './hud.mjs';
import { pipeline, preflightBoard, packageBadge } from './dock.mjs';
import { initMuse } from './muse.mjs';
import { splatMesh } from './splats3.mjs';
import { viewOnly, pngPixels, probePixels as probeOn, compare, grade, colourSwap } from './honesty.mjs';

const $ = (id) => document.getElementById(id);
const api = (req) => fetch('/api/cmd', { method: 'POST', body: JSON.stringify(req) }).then((r) => r.json()).then((r) => { if (!r.ok) throw new Error(r.error); return r; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const INST = /^OB_.*_instance\d+$/;
export const S = (window.BZ = { status: null, doc: null, census: null, cam: null, engines: {}, results: [] });

// ---------- shared camera (X3D, Y-up): orbit by dragging any engine tile, wheel to dolly ----------
const CAM = { target: [0, 0.55, 0], yaw: 0.6, pitch: 0.62, dist: 6.4, fov: 0.7854, v: 0 };
export const eye = (c = CAM) => { const cp = Math.cos(c.pitch); return [c.target[0] + c.dist * cp * Math.sin(c.yaw), c.target[1] + c.dist * Math.sin(c.pitch), c.target[2] + c.dist * cp * Math.cos(c.yaw)]; };
function orient(c = CAM) {  // the Viewpoint orientation that looks from eye to target with +Y up: yaw about Y, then pitch about X
  const e = eye(c), d = [c.target[0] - e[0], c.target[1] - e[1], c.target[2] - e[2]], l = Math.hypot(...d); d.forEach((v, i) => (d[i] = v / l));
  const yaw = Math.atan2(-d[0], -d[2]), pitch = Math.asin(Math.max(-1, Math.min(1, d[1])));
  const qy = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], qx = [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)];
  const q = [qy[3] * qx[0] + qy[0] * qx[3] + qy[1] * qx[2] - qy[2] * qx[1], qy[3] * qx[1] - qy[0] * qx[2] + qy[1] * qx[3] + qy[2] * qx[0], qy[3] * qx[2] + qy[0] * qx[1] - qy[1] * qx[0] + qy[2] * qx[3], qy[3] * qx[3] - qy[0] * qx[0] - qy[1] * qx[1] - qy[2] * qx[2]];
  const s = Math.sqrt(Math.max(0, 1 - q[3] * q[3])) || 1; return { q, axisAngle: [q[0] / s, q[1] / s, q[2] / s, 2 * Math.acos(Math.max(-1, Math.min(1, q[3])))] };
}
// Each engine tile looks from its own angle around the shared orbit, so four panels don't show the same picture. X_ITE keeps
// Blender's camera exactly (tile B is the one to hold against Blender's own render); dragging any tile still turns them all.
export const VIEWS = {
  XITE: { dyaw: 0, dpitch: 0, label: "Blender's camera" },
  BAB: { dyaw: -Math.PI / 2, dpitch: 0, label: 'turned −90° about Y' },
  THREEJS: { dyaw: 0, dpitch: Math.PI / 2, label: 'from above (−90° about X)' },
  WGPU: { dyaw: Math.PI * 0.8, dpitch: -0.3, label: 'low, from the far side' },
};
S.varied = (() => { try { return localStorage.getItem('bz-angles') !== 'shared'; } catch (e) { return true; } })();
const view = (k) => { const v = VIEWS[k]; if (!S.varied || !v) return CAM; return { ...CAM, yaw: CAM.yaw + v.dyaw, pitch: Math.max(-1.2, Math.min(1.5, CAM.pitch + v.dpitch)) }; };
function orbitOn(el) {
  let d = null;
  el.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); e.preventDefault(); }, true);
  el.addEventListener('pointermove', (e) => { if (!d) return; CAM.yaw -= (e.clientX - d.x) * 0.008; CAM.pitch = Math.max(-1.2, Math.min(1.45, CAM.pitch + (e.clientY - d.y) * 0.008)); d = { x: e.clientX, y: e.clientY }; CAM.v++; e.stopPropagation(); }, true);
  el.addEventListener('pointerup', () => { d = null; }, true);
  el.addEventListener('wheel', (e) => { CAM.dist = Math.max(1.5, Math.min(30, CAM.dist * Math.exp(e.deltaY * 0.001))); CAM.v++; e.preventDefault(); e.stopPropagation(); }, { passive: false, capture: true });
}

// ---------- engines ----------
// Each engine: load(xml) -> Promise, cam() applies CAM, count() reads the instance DEFs it really holds, drawn() what it draws.
const xiteBrowser = (el) => X3D.getBrowser(el);

// SPZ captures named by GaussianSplats url: fetched once from the hub (allow-listed names only), decoded once in JS for the
// engines that take arrays (X_ITE). x3d.wgpu decodes in Rust and Babylon with its own loader, from the same bytes.
const SPZ = { bytes: new Map(), clouds: new Map() };
const splatsIn = (xml) => [...xml.matchAll(/<GaussianSplats DEF="([^"]+)"[^>]*url='"([^"']+\.spz)"/g)].map(([, def, name]) => ({ def, name }));
async function spzBytes(name) {
  if (!SPZ.bytes.has(name)) { const r = await fetch('/splat/' + name); if (!r.ok) throw new Error('hub has no ' + name); SPZ.bytes.set(name, new Uint8Array(await r.arrayBuffer())); }
  return SPZ.bytes.get(name);
}
// the DEF of the Transform that directly holds a GaussianSplats node, read from the document's nesting
function hostDef(xml, def) {
  const at = xml.indexOf(`<GaussianSplats DEF="${def}"`); if (at < 0) return null;
  const stack = []; for (const m of xml.slice(0, at).matchAll(/<(\/?)Transform\b([^>]*?)(\/?)>/g)) { if (m[1]) stack.pop(); else if (!m[3]) stack.push((m[2].match(/DEF="([^"]+)"/) || [])[1] || null); }
  return stack.length ? stack[stack.length - 1] : null;
}
async function spzCloud(name) { if (!SPZ.clouds.has(name)) SPZ.clouds.set(name, await decodeSpz(await spzBytes(name))); return SPZ.clouds.get(name); }

const XITE = {
  name: 'X_ITE', tile: 'tB', foot: 'fB',
  async init() {
    this.b = xiteBrowser($('xite'));
    // X_ITE's defaults are for phones: ContentScale 1 renders at CSS pixels (half resolution on a Retina screen) and
    // spheres, cones and textures at MEDIUM. The reference tile draws at the screen's own density, HIGH quality, 8x MSAA,
    // with order-independent transparency. Tone mapping stays NONE: tile B is the colour reference against Blender.
    for (const [k, v] of [['Antialiased', true], ['ContentScale', -1], ['Multisampling', 8], ['PrimitiveQuality', 'HIGH'], ['TextureQuality', 'HIGH'], ['OrderIndependentTransparency', true]]) {
      try { this.b.setBrowserOption(k, v); } catch (e) { console.warn('X_ITE option', k, e); }
    }
    orbitOn($('xite'));
  },
  async load(xml) {
    const s = await this.b.createX3DFromString(viewOnly(xml)); await this.b.replaceWorld(s); this.scene = s; this.cv = -1;
    // Blender's export names the referee camera VP; a document without one (some library re-exports) gets a bound one
    try { this.vp = s.getNamedNode('VP'); } catch (e) { const v = s.createNode('Viewpoint'); s.rootNodes.push(v); v.set_bind = true; this.vp = v; }
    // X_ITE 16.9's GaussianSplats takes arrays, not a url: decode the capture in JS and fill the node's fields
    this.splats = [];
    for (const g of splatsIn(xml)) {
      try { const c = await spzCloud(g.name); fillXiteSplats(s.getNamedNode(g.def), c); this.splats.push(`${g.def} ${c.n.toLocaleString()} (SPZ v${c.version}, JS decoder)`); }
      catch (e) { this.splats.push(`${g.def}: ${e.message}`); }
    }
  },
  cam() {
    if (!this.vp || this.cv === CAM.v) return; this.cv = CAM.v; const e = eye(), o = orient();
    this.vp.position = new X3D.SFVec3f(...e); this.vp.orientation = new X3D.SFRotation(...o.axisAngle); this.vp.centerOfRotation = new X3D.SFVec3f(...CAM.target); this.vp.fieldOfView = CAM.fov;
  },
  count(n) { let k = 0; for (let i = 0; i < n + 8; i++) { try { this.scene.getNamedNode(this.prefix + i); k++; } catch (e) { /* not there */ } } return k; },
  drawn() { return null; },
};

const THREEJS = {
  name: 'three.js', tile: 'tD', foot: 'fD',
  async init() {
    window.THREE = THREE; window.GLTFExporter = GLTFExporter;
    const xite = window.X3D, src = await fetch('/lib/bridge.js').then((r) => r.text());
    const s = document.createElement('script'); s.textContent = src; document.body.appendChild(s);   // the bridge's SAI takes window.X3D: keep X_ITE's
    window.X3D = xite;
    this.body = new Body($('three'), { tone: 'none', fontBase: '' }); await this.body.init(); X3DSAI.setBody(this.body); orbitOn($('three'));
  },
  async load(xml) {
    const B = X3DSAI.B; for (const m of this.splatMeshes || []) { m.parent && m.parent.remove(m); m.dispose(); } this.splatMeshes = []; this.splats = [];
    await B.replaceWorld(await B.createX3DFromString(viewOnly(xml))); for (let i = 0; i < 2; i++) await B.nextFrame(); this.cv = -1;
    // the bridge has no GaussianSplats: draw each capture with the page's own splat renderer, on its Transform
    const b = this.body;
    for (const g of splatsIn(xml)) {
      try {
        const c = await spzCloud(g.name), hd = hostDef(xml, g.def), node = hd && (b.world ? b.world.nodes : []).find((n) => n.def === hd), r = node && b.rec.get(node.id);
        const host = (r && r.tn && r.tn.isObject3D) ? r.tn : b.root, m = splatMesh(THREE, c); host.add(m); this.splatMeshes.push(m);
        this.splats.push(`${g.def} ${c.n.toLocaleString()} on ${host === b.root ? 'the root (no Transform found)' : hd}, SH 0 only`);
      } catch (e) { this.splats.push(`${g.def}: ${e.message}`); }
    }
  },
  cam() {
    const b = this.body; if (!b || !b.pose || this.cv === CAM.v) return; this.cv = CAM.v; const c = view('THREEJS'), o = orient(c);
    b.pose = { pos: eye(c), q: o.q, center: CAM.target.slice(), fov: CAM.fov }; b.tr = null; b.applyCamera();
  },
  count() { return (this.body.world ? this.body.world.nodes : []).filter((n) => n.type === 'Transform' && INST.test(n.def || '')).length; },
  drawn() { let k = 0; this.body.root && this.body.root.traverse((o) => { if (o.isMesh && o.name !== 'splats') k++; }); return k; },
  async gltf(xml) {  // three's GLTFExporter over the bridge's scene: the glTF Babylon loads. Node names are the X3D DEFs.
    const b = this.body, w = b.world, used = new Set(), lifted = (this.splatMeshes || []).filter((m) => m.parent).map((m) => [m, m.parent]);
    for (const [m, p] of lifted) p.remove(m);   // splats are not glTF: Babylon reads the SPZ itself
    for (const n of w.nodes) { const r = b.rec.get(n.id); if (!r || !r.tn || !r.tn.isObject3D || !n.def || used.has(n.def)) continue; used.add(n.def); r.tn.name = n.def; }
    // CoordinateInterpolators become morph targets + a weights clip (glTF has no CoordinateInterpolator). Hold each at
    // fraction 0 first, so the mesh sits on row 0, which is the base the targets are measured from.
    const morphs = xml ? MORPH.morphsIn(xml) : [], held = [], clips = [], undo = [], sc = X3DSAI.B.currentScene;
    const hold = (tsDef) => { try { const ts = sc.getNamedNode(tsDef); if (!held.includes(ts)) { ts.enabled = false; held.push(ts); } } catch (e) { /* no such TimeSensor */ } };
    for (const m of morphs) { hold((xml.match(new RegExp(`<ROUTE fromNode="([^"]+)" fromField="fraction_changed" toNode="${m.ci}"`)) || [])[1]); sc.getNamedNode(m.ci).set_fraction = 0; }
    // Position/OrientationInterpolators (G6's stones) become translation/rotation channels, held at fraction 0 the same
    // way, so each node's rest pose in the glTF is key 0, not whatever frame the bridge happened to be drawing
    const trs = xml ? MORPH.trsIn(xml) : [];
    for (const m of trs) { if (m.ts) hold(m.ts); try { sc.getNamedNode(m.from).set_fraction = 0; } catch (e) { /* not in the bridge's scene */ } }
    if (morphs.length || trs.length) { await X3DSAI.B.nextFrame(); await X3DSAI.B.nextFrame(); }
    // only now (after the hold) read each node's pose into position/quaternion, which is what GLTFExporter writes
    const kept = []; b.root.traverse((o) => { kept.push([o, o.userData, o.matrixAutoUpdate]); o.userData = {}; if (!o.matrixAutoUpdate) { o.matrix.decompose(o.position, o.quaternion, o.scale); o.matrixAutoUpdate = true; } });
    for (const m of morphs) { const a = MORPH.attach(THREE, b.root, m); if (a) { clips.push(a.clip); undo.push(a.undo); } }
    this.morphs = { found: morphs.length, attached: clips.length };
    const tc = trs.length ? MORPH.trsClip(THREE, b.root, trs) : { clip: null, tracks: 0, missing: 0 };
    if (tc.clip) clips.push(tc.clip); this.trs = { found: trs.length, tracks: tc.tracks, missing: tc.missing };
    try { return await new GLTFExporter().parseAsync(b.root, { binary: true, onlyVisible: false, animations: clips }); }
    finally { for (const [o, u, auto] of kept) { o.userData = u; o.matrixAutoUpdate = auto; } for (const u of undo) u(); for (const ts of held) ts.enabled = true; for (const [m, p] of lifted) p.add(m); }
  },
};

const BAB = {
  name: 'Babylon', tile: 'tC', foot: 'fC',
  async init() {
    const B = BABYLON; this.engine = new B.Engine($('bab'), true, { preserveDrawingBuffer: true, stencil: true, adaptToDeviceRatio: true });
    this.newScene(); this.engine.runRenderLoop(() => this.scene && this.scene.activeCamera && this.scene.render()); new ResizeObserver(() => { this.engine.resize(); this.cv = -1; }).observe($('bab')); orbitOn($('bab'));
  },
  newScene() {
    const B = BABYLON; if (this.scene) this.scene.dispose(); const s = (this.scene = new B.Scene(this.engine)); s.useRightHandedSystem = true;
    s.clearColor = new B.Color4(0.06, 0.07, 0.09, 1); this.camera = new B.UniversalCamera('cam', new B.Vector3(0, 2, 6), s); this.camera.minZ = 0.05; s.activeCamera = this.camera;
    this.cv = -1;
  },
  async load(_xml, glb) {
    const B = BABYLON; this.newScene(); const url = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
    try { this.res = await B.SceneLoader.ImportMeshAsync('', '', url, this.scene, null, '.glb'); } finally { URL.revokeObjectURL(url); }
    // the exported DirectionalLight: X3D intensity 1 and the direction the exporter wrote (its Transform turns local -Z)
    const sun = (this.sun = new B.DirectionalLight('sun', this.sunDir || new B.Vector3(-0.4, -1, -0.3), this.scene)); sun.intensity = 1;
    // the loader starts only the first group by default: run every clip (drape weights, stone channels) looped, from 0
    for (const g of this.res.animationGroups || []) { g.stop(); g.start(true, 1, g.from, g.to); }
    // the glTF bridge carries no splats; Babylon reads the SPZ itself. Its loader flips y for display (scaling 1 -1 1); the
    // X3D puts the raw SPZ frame inside the capture's Transforms, so undo that and hang the cloud on the empty DEF node
    this.splats = [];
    for (const g of splatsIn(_xml || '')) {
      const u = URL.createObjectURL(new Blob([await spzBytes(g.name)]));
      try {
        const r = await B.SceneLoader.ImportMeshAsync('', '', u, this.scene, null, '.spz'), m = r.meshes[0], host = this.scene.getTransformNodeByName(g.def);
        m.scaling.set(1, 1, 1); if (host) m.parent = host;
        // Babylon's splatCount can exceed the file's count (786,240 for the lizard's 786,233: a multiple of 16, likely padding
        // to its data textures). Show both; the file's count comes from the JS decoder X_ITE already ran.
        const bc = m.splatCount ?? 0, fc = SPZ.clouds.get(g.name)?.n, pad = fc && bc !== fc ? `; the file holds ${fc.toLocaleString()}, Babylon reports ${bc.toLocaleString()} (likely padding)` : '';
        this.splats.push(`${g.def} ${(fc ?? bc).toLocaleString()} (Babylon's SPZ loader${pad})${host ? '' : ', no DEF node: at the origin'}`);
      } catch (e) { this.splats.push(`${g.def}: ${e.message}`); } finally { URL.revokeObjectURL(u); }
    }
    LOOK.applyBab(this);
  },
  cam() {  // X3D fieldOfView spans the smaller side of the view, so the fixed axis follows the canvas shape every frame
    if (!this.camera) return; const B = BABYLON, asp = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()), key = CAM.v + ':' + (asp >= 1);
    if (this.cv === key) return; this.cv = key; const c = this.camera;
    c.position.set(...eye(view('BAB'))); c.setTarget(new B.Vector3(...CAM.target));
    c.fovMode = asp >= 1 ? B.Camera.FOVMODE_VERTICAL_FIXED : B.Camera.FOVMODE_HORIZONTAL_FIXED; c.fov = CAM.fov;
  },
  count() { const names = new Set(); for (const n of [...this.scene.transformNodes, ...this.scene.meshes]) if (INST.test(n.name)) names.add(n.name); return names.size; },
  drawn() { return this.scene.meshes.filter((m) => m.getTotalVertices() > 0).length; },
};

const WGPU = {
  name: 'x3d.wgpu', tile: 'tE', foot: 'fE',
  async init() {
    if (!navigator.gpu) throw new Error('no WebGPU in this browser');
    const m = await import('/lib/x3d_web.js'); await m.default({ module_or_path: '/lib/x3d_web_bg.wasm' });
    this.v = await m.Viewer.create($('wgpu'), 'webgpu'); LOOK.applyWgpu(this); orbitOn($('wgpu'));
    const loop = (t) => { try { this.size(); this.cam(); this.v.frame(t / 1000); } catch (e) { /* not loaded yet */ } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  },
  size() { const c = $('wgpu'), d = Math.min(devicePixelRatio || 1, 2), w = Math.max(2, Math.round(c.clientWidth * d)), h = Math.max(2, Math.round(c.clientHeight * d)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.v.resize(w, h); } },
  async load(xml) {
    for (const g of splatsIn(xml)) this.v.provide_file(g.name, await spzBytes(g.name));
    this.summary = this.v.load_scene(viewOnly(xml)); LOOK.applyWgpu(this); this.cv = -1;
  },
  // witnesses that count tile E's pixels grade from Blender's camera, whatever angle the tile is showing; the next frame puts the tile's own view back
  gradeCam() { this.v.set_camera(CAM.target[0], CAM.target[1], CAM.target[2], CAM.dist, CAM.yaw, CAM.pitch); this.cv = -1; },
  cam() { if (!this.v || this.cv === CAM.v) return; this.cv = CAM.v; const c = view('WGPU'); this.v.set_camera(c.target[0], c.target[1], c.target[2], c.dist, c.yaw, c.pitch); },
  // handle() only knows nodes that a ROUTE targets, so the count comes from the last frame's stats: every shape it drew,
  // shared or culled, minus the shapes in the document that are not instances. Derived, and labelled so.
  // a splat cloud is one more draw: subtract the clouds it says it drew (G11 has 600 florets and one capture)
  count() { const s = this.v.stats(), total = s[0] + s[1] + s[2], c = S.countCensus || S.census, clouds = this.v.splat_info()[0] > 0 ? (c.splats || []).length : 0; return total - (c.shapes - c.instances) - clouds; },
  drawn() { const s = this.v.stats(); return { draws: s[0], shared: s[1], culled: s[2] }; },
};

const ENGINES = [XITE, BAB, THREEJS, WGPU];
S.engines = { XITE, BAB, THREEJS, WGPU }; S.CAM = CAM; LOOK.bind(BAB, WGPU);

// ---------- Blender tile: params, graph mirror, its own render ----------
function drawGraph(g) {
  const svg = $('graph'); if (!g || !g.nodes) return; const L = M2.columnLayout(g), W = L.cols * 132 + 10, H = L.rows * 34 + 10;
  svg.setAttribute('viewBox', `-5 -5 ${W} ${H}`); svg.setAttribute('width', Math.round(W * 0.9)); svg.setAttribute('height', Math.round(H * 0.9));   // natural size; the panel scrolls
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  let h = ''; for (const l of g.links) { const a = L.pos.get(l.from), b = L.pos.get(l.to); if (!a || !b) continue; const ax = a.x + 120, ay = a.y + 13, bx = b.x, by = b.y + 13; h += `<path d="M${ax},${ay} C${ax + 8},${ay} ${bx - 8},${by} ${bx},${by}"/>`; }
  for (const n of g.nodes) { const q = L.pos.get(n.name), lab = n.op ? `${n.label} · ${n.op.toLowerCase().replace(/_/g, ' ')}` : n.label; h += `<g class="n${/Instance|Points|Simulation|Distribute|Spiral|Store/.test(n.type) ? ' hot' : ''}"><title>${esc(n.type)}</title><rect x="${q.x}" y="${q.y}" width="120" height="26" rx="5"/><text x="${q.x + 6}" y="${q.y + 16}">${esc(lab).slice(0, 24)}</text></g>`; }
  svg.innerHTML = h;
}
let setT = null;
function drawParams(params, simulated) {
  const box = $('params'); box.textContent = '';
  for (const p of params) {
    const l = document.createElement('label'), o = document.createElement('output'), i = document.createElement('input');
    const isInt = p.type === 'NodeSocketInt'; i.type = 'range'; i.min = p.min; i.max = p.max; i.step = isInt ? 1 : (p.max - p.min) / 200; i.value = p.value;
    o.textContent = isInt ? p.value : (+p.value).toFixed(3); l.append(p.name, o, i); box.append(l);
    i.disabled = !!simulated; i.title = simulated ? 'Simulated mode: only the baked presets exist' : '';
    i.addEventListener('input', () => { o.textContent = isInt ? i.value : (+i.value).toFixed(3); clearTimeout(setT); setT = setTimeout(async () => { await api({ op: 'set', name: p.name, value: +i.value }); await refresh(); }, 250); });
  }
}

// ---------- one refresh: Blender exports, every engine loads, the referee grades ----------
async function exportDoc(extra = {}) { const r = await api({ op: 'x3d', ...extra }); return r; }
async function loadAll(xml) {
  const prefix = (xml.match(/DEF="(OB_[^"]*_instance)0"/) || [])[1] || 'OB_none_instance'; for (const e of ENGINES) e.prefix = prefix;
  const sun = xml.match(/DEF="OB_Sun"[^>]*rotation="([^"]*)"/);
  if (sun) { const [x, y, z, a] = sun[1].split(/\s+/).map(Number), v = [0, 0, -1], c = Math.cos(a), s = Math.sin(a), k = [x, y, z], d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    const cr = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]; BAB.sunDir = new BABYLON.Vector3(...v.map((vi, i) => vi * c + cr[i] * s + k[i] * d * (1 - c))); }
  const t0 = performance.now(), times = {};
  await XITE.load(xml); times.xite = performance.now() - t0;
  let t = performance.now(); await THREEJS.load(xml); times.three = performance.now() - t;
  t = performance.now(); const glb = await THREEJS.gltf(xml); times.gltf = performance.now() - t;
  t = performance.now(); await BAB.load(xml, glb); times.bab = performance.now() - t;
  if (WGPU.v) { t = performance.now(); await WGPU.load(xml); times.wgpu = performance.now() - t; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
  CAM.v++; return { times, glbBytes: glb.byteLength, sun: !!sun };
}
const isLib = (sid = S.status && S.status.scene) => typeof sid === 'string' && sid.startsWith('L:');
export async function refresh() {
  const r = await exportDoc(); S.doc = r.x3d; S.census = r.census; S.orig = null;
  if (isLib()) { S.orig = (await api({ op: 'lib-source', id: S.status.scene })).x3d; S.census.library = S.status.scene; libCard(); }
  else $('lib-card').hidden = true;
  // a library scene's engines draw Blender's re-export (the round trip) unless the viewer picks the authored file
  const drawn = isLib() && S.libSource === 'authored' ? S.orig : r.x3d;
  const lt = await loadAll(drawn);
  $('fB').textContent = `loaded ${lt.times.xite.toFixed(0)} ms`; $('fD').textContent = `loaded ${lt.times.three.toFixed(0)} ms · glTF ${(lt.glbBytes / 1024).toFixed(0)} KiB in ${lt.times.gltf.toFixed(0)} ms`;
  $('fC').textContent = `loaded ${lt.times.bab.toFixed(0)} ms`; if (WGPU.v) $('fE').textContent = `loaded ${(lt.times.wgpu || 0).toFixed(0)} ms`;
  if (isLib() && S.status.mode !== 'live') { S.shot = null; $('shot').removeAttribute('src'); }
  else { const shot = await api({ op: 'shot' }); $('shot').src = 'data:image/png;base64,' + shot.png; S.shot = shot.png; }
  await Referee.witnesses();
  if (!(S.touring && isLib())) await usdLane();   // a library sweep skips the USD lane (84 translations); picking a scene runs it
}

// ---------- USD lane (tile F) and the endpoint dock (tile H) ----------
// tiles F and H can grow over the page to read them properly (Esc or the button puts them back)
for (const b of document.querySelectorAll('[data-grow]')) b.onclick = () => { const t = $(b.dataset.grow), on = t.classList.toggle('big'); b.textContent = on ? 'close' : 'expand'; };
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; for (const t of document.querySelectorAll('.tile.big')) { t.classList.remove('big'); t.querySelector('[data-grow]').textContent = 'expand'; } });
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
async function usdLane() {
  $('usd-meta').textContent = 'translating…';
  const u = await api({ op: 'usd', x3d: S.doc }); S.usd = u;
  const n = u.notes, changed = [Object.entries(n.stripped).map(([k, v]) => `${k}×${v}`).join(', ') && 'stripped ' + Object.entries(n.stripped).map(([k, v]) => `${k} ×${v}`).join(', '),
    `${n.facesToTriangles} IndexedFaceSet → IndexedTriangleSet (${n.polygonsSplit} polygons split)`, Object.keys(n.droppedChildren).length && 'dropped ' + Object.entries(n.droppedChildren).map(([k, v]) => `${k} ×${v}`).join(', ')].filter(Boolean).join('; ');
  if (!u.usdOk) { dock(); $('usd-meta').textContent = 'refused'; $('usd-sum').textContent = `x3d.nVidia refused: ${u.refused}. Normalised first: ${changed}.`; return; }
  const t = u.tree, r = u.report, conf = S.conf || (S.conf = await api({ op: 'conformance' }));
  $('usd-meta').textContent = `${(u.bytes / 1024).toFixed(0)} KiB .usda · ${t.prims} prims · upAxis ${t.upAxis} · ${t.metersPerUnit} m/unit`;
  const lost = (r.lost || []).length;
  $('usd-sum').innerHTML = `<b>x3d.nVidia</b> wrote ${esc(Object.entries(t.types).map(([k, v]) => `${v} ${k}`).join(', '))}; time-sampled attributes <b>${t.timeSampled}</b>, instanceable prims <b>${t.instanceable}</b>; report: animated ${typeof r.animated === 'object' && r.animated ? Object.keys(r.animated).length : (r.animated || 0)}, lights ${r.lights}, materials ${r.materials}, <span class="lost">lost ${lost}${lost ? ': ' + esc(r.lost.slice(0, 3).map((x) => (typeof x === 'string' ? x : x.what || x.route || JSON.stringify(x))).join('; ')) : ''}</span>.
    Before translating, the hub ${esc(changed)}. Conformance pack: <b>${conf.tally.pass}/${conf.cases}</b> pass (${esc(conf.receipt)}). <a href="/api/usda/${u.sha}" target="_blank">open .usda</a>`;
  $('tF').querySelector('.dot').className = 'dot ' + (lost ? 'near' : 'ok');
  // the composed stage, read with pxr: x3d.nVidia's layer, plus a UsdPhysics layer when the X3D has RigidBodyPhysics
  S.stage = null; $('usd-body').textContent = 'composing the stage with pxr…';
  try { S.stage = await api({ op: 'usdstage', sha: u.sha, x3d: S.doc }); S.usdUi = S.usdUi || {}; S.usdUi.sha = u.sha; S.usdUi.x3d = S.doc; S.usdUi.usd = u; renderUsd($('usd'), S.stage, S.usdUi); }
  catch (e) { $('usd-body').textContent = 'stage: ' + e.message; }
  if (S.stage && S.stage.physics) $('usd-meta').textContent += ` · +UsdPhysics layer (${S.stage.physics.x3d.bodies.length} bodies)`;
  if (S.stage && S.stage.splats) $('usd-meta').textContent += ` · +splat layer (${S.stage.splats.rows.reduce((a, r) => a + (r.count || 0), 0).toLocaleString()} splats)`;
  if (n.splats) $('usd-sum').append(` X3D GaussianSplats (${n.splats.length}) was taken out before translating (x3d.nVidia refuses it) and written back as OpenUSD's own splat schema, ParticleField3DGaussianSplat, in a binary layer.`);
  if (n.physics) $('usd-sum').append(` X3D RigidBodyPhysics (${n.bodies} bodies) was taken out before translating, because x3d.nVidia refuses the whole scene on it, and written back as UsdPhysics in its own layer.`);
  await Referee.usdRoundTrip(false);
  await Referee.usdValidate(false);
  await Referee.physicsBridge(false);
  await Referee.splatBridge(false);
  await Referee.packageCheck(false);
  await dock();
}
async function dock() {
  const p = await api({ op: 'packages', sha: S.usd && S.usd.sha, x3d: S.doc }), box = $('dock'); box.textContent = '';
  S.preflight = await api({ op: 'preflight' }).catch(() => null);
  const head = document.createElement('div'); head.className = 'dock-head';
  head.append(pipeline({ scene: S.status && S.status.scene, mode: S.status && S.status.mode, x3dBytes: S.doc ? new Blob([S.doc]).size : 0, x3dSha: S.usd && S.usd.sha, usd: S.usd, stage: S.stage, packages: p.packages, pkgCheck: S.pkgCheck, preflight: S.preflight && S.preflight.rows }));
  if (S.preflight) head.append(preflightBoard(S.preflight));
  box.append(head);
  for (const k of p.packages) {
    const c = document.createElement('div'); c.className = 'card'; const b = document.createElement('b'); b.textContent = k.name; const m = document.createElement('span'); m.className = 'm ' + (/live/.test(k.mode) ? 'live' : /file/.test(k.mode) ? 'file' : ''); m.textContent = k.mode;
    const ul = document.createElement('ul'); for (const f of k.files) { const li = document.createElement('li'); li.textContent = `${f.name.replace(/^([0-9a-f]{8})[0-9a-f]+/, '$1…')} · ${f.bytes >= 1048576 ? (f.bytes / 1048576).toFixed(1) + ' MiB' : (f.bytes / 1024).toFixed(0) + ' KiB'} · ${f.sha}`; ul.append(li); }
    const sm = document.createElement('small'); sm.textContent = (k.files.length ? `package ${k.hash}${k.root ? ' · open ' + k.root.replace(/^([0-9a-f]{8})[0-9a-f]+/, '$1…') : ''} · ` : '') + k.note; c.append(b, m, ul, sm);
    const badge = packageBadge(k, S.pkgCheck); if (badge) c.append(badge);
    if (k.steps) { c.classList.add('bridge'); const ol = document.createElement('ol'); for (const t of k.steps) { const li = document.createElement('li'); li.textContent = t; ol.append(li); } c.append(ol); }
    if (k.bridge && k.bridge.length) { const d = document.createElement('details'), su = document.createElement('summary'); su.textContent = `bridge source: ${k.bridge.length} files, ${k.bridge.reduce((a, f) => a + f.lines, 0)} lines (bridges/)`; d.append(su); const ul2 = document.createElement('ul'); for (const f of k.bridge) { const li = document.createElement('li'); li.textContent = `${f.name} · ${f.lines} lines · ${f.sha}`; ul2.append(li); } d.append(ul2); c.append(d); }
    box.append(c);
  }
  S.packages = p.packages;
  if (S.census && S.census.splats && S.census.splats.some((c) => c.spz === 'pantheon.spz')) {   // G10: one capture, every format on disk
    const f = await api({ op: 'splatformats' }), card = document.createElement('div'); card.className = 'card phys';
    const b = document.createElement('b'); b.textContent = 'One capture, every format'; const m = document.createElement('span'); m.className = 'm live'; m.textContent = `the Pantheon, ${f.splats.toLocaleString()} splats`; card.append(b, m);
    const t = document.createElement('table'); t.className = 'ptab'; const h = t.insertRow(); for (const k of ['format', 'size', 'bytes / splat', 'what it is', 'read here by']) { const th = document.createElement('th'); th.textContent = k; h.append(th); }
    const ul = S.stage && S.stage.splats && (S.stage.layers || []).find((l) => /\.splats\.usdc$/.test(l.name));
    if (ul) f.rows.push({ label: 'OpenUSD ParticleField3DGaussianSplat (.usdc)', bytes: ul.bytes, perSplat: +(ul.bytes / f.splats).toFixed(1), what: 'float32 positions, scales, opacities, SH; quatf orientations; written by the hub from the SPZ', readers: 'pxr (OpenUSD 26.08) reads it back exactly: witness 19' });
    const max = Math.max(...f.rows.map((r) => r.bytes || 0));
    for (const r of f.rows) {
      const tr = t.insertRow(); tr.insertCell().textContent = r.label; const sz = tr.insertCell(); sz.textContent = r.bytes ? (r.bytes / 1048576).toFixed(1) + ' MiB' : 'not on disk';
      if (r.bytes) { const bar = document.createElement('i'); bar.className = 'szbar'; bar.style.width = (60 * r.bytes / max).toFixed(0) + 'px'; sz.append(' ', bar); }
      tr.insertCell().textContent = r.perSplat ?? '–'; tr.insertCell().textContent = r.what; const rd = tr.insertCell(); rd.textContent = r.readers || 'nothing in this demo'; if (!r.readers) rd.className = 'warn';
    }
    const n = document.createElement('small'); n.className = 'mute'; n.textContent = 'Sizes are measured from the files; bytes per splat = size ÷ splat count. The six 500k files were exported from one World Labs Marble world; the inline X3D holds a merged 50k subset, so its per-splat figure is text cost, not the same scene. X3D 4.1 GaussianSplats is a draft node.';
    card.append(t, n); box.prepend(card);
  }
  if (S.physStop) S.physStop();
  S.physStop = physicsCard(box, { doc: S.doc, census: S.census, st: S.stage, now: () => { const b = S.census && S.census.behaviour; if (!b || !b.rocks) return null; const v = XITE.scene.getNamedNode('TS_G6').fraction_changed; return typeof v === 'number' ? v : null; } });
}

// ---------- referee ----------
const probePixels = (xml) => probeOn(xiteBrowser($('probe')), $('probe'), xml);   // witness 1's helpers live in honesty.mjs, shared with the replay

const Referee = (window.Referee = {
  rows: [],
  add(row) { this.rows.push(row); this.draw(); },
  draw() {
    const box = $('wit'); box.textContent = '';
    for (const r of this.rows) {
      const d = document.createElement('div'); d.className = 'w' + (r.control ? ' ctl' : '');
      const dot = document.createElement('span'); dot.className = 'dot ' + (r.pass ? 'ok' : 'far'); const t = document.createElement('span'); t.textContent = r.name; const v = document.createElement('b'); v.textContent = r.verdict;
      const sm = document.createElement('small'); sm.textContent = r.detail; d.append(dot, t, v, sm); box.append(d);
    }
    const graded = this.rows.filter((r) => !/^(SKIP|LOGGED)/.test(r.verdict)), w = graded.filter((r) => !r.control), c = graded.filter((r) => r.control);   // skipped and logged rows are shown, not counted
    $('verdict').textContent = `referee: ${w.filter((r) => r.pass).length}/${w.length} witnesses` + (c.length ? ` · ${c.filter((r) => r.pass).length}/${c.length} controls failed as they must` : '');
  },
  async honesty(xml, png) { const r = compare(await pngPixels(png), await probePixels(xml)); return { ...r, verdict: grade(r.iou, r.p95, r.off48) }; },
  counts(expected) { return ENGINES.filter((e) => e !== WGPU || e.v).map((e) => ({ engine: e.name, count: e.count(expected), drawn: e.drawn() })); },
  witnesses() { return (this.q = (this.q || Promise.resolve()).catch(() => {}).then(() => this.grade())); },   // one grading at a time: overlapping refreshes queue
  async grade() {
    this.rows = this.rows.filter((r) => r.control || /^[789]/.test(r.name)); const sim = S.status && S.status.mode === 'simulated', c0 = S.census, sid = S.status.scene;
    if (c0.splats) {   // G5, G10: their own witnesses (Blender has no Gaussian renderer to compare)
      await this.splats(c0.splats, sid);
      // G11 mixes a capture with geometry-node instances: the procedural half is graded as G1 is (witness 2)
      if (c0.instances > 0) {
        const n = c0.instances, c = this.counts(n), ok = c.every((x) => x.count === n);
        this.add({ name: '2 · Instance count (procedural half)', pass: ok, verdict: ok ? 'AGREE' : 'FAR', detail: `Blender evaluated ${n} florets beside the capture; engines hold ` + c.map((x) => `${x.engine} ${x.count}`).join(', ') + ' (x3d.wgpu: from draw stats, not DEF names)' });
      }
      return;
    }
    if (c0.library && !S.shot) {   // simulated: the authored file alone; nothing from Blender to grade against
      this.add({ name: '1 · Blender honesty', pass: true, verdict: 'SKIP', detail: 'Blender is not connected: the engines draw the authored file; no Blender render and no round trip to grade. Not counted.' });
      await this.rust(S.doc, false); return;
    }
    const h = await this.honesty(S.doc, S.shot);
    this.add({ name: '1 · Blender honesty', pass: h.verdict !== 'FAR', verdict: h.verdict, detail: `Blender render vs X_ITE of the exported X3D (flat colour${c0.behaviour ? ', first frame' : ''}): mask IoU ${h.iou.toFixed(3)}, p95 |Δ| ${h.p95.toFixed(1)}/255, ${(h.off48 * 100).toFixed(2)}% of pixels off by >48 (mean ${h.meanDelta.toFixed(1)}) over ${h.pixels} px${sim ? ' · SIMULATED (baked)' : ''}` });
    const made = Object.entries(c0.color_attrs || {});
    if (made.length) {
      const carried = /<ColorRGBA|<Color[\s>]/.test(S.doc);
      this.add({ name: '1b · Colour attributes carried', pass: carried, verdict: carried ? 'AGREE' : 'FAR', detail: made.map(([o, a]) => `${o} made ${a.names.join(', ')} (active: ${a.active || 'none'})`).join('; ') + (carried ? ' and the X3D carries a Color node' : '; the X3D has no Color node: x3d-blender-io reads only the active colour attribute, which geometry nodes leave unset') });
    }
    if (c0.instances > 0) {
      const n = c0.instances, c = this.counts(n), ok = c.every((x) => x.count === n);
      this.add({ name: '2 · Instance count', pass: ok, verdict: ok ? 'AGREE' : 'FAR', detail: `Blender evaluated ${n}; engines hold ` + c.map((x) => `${x.engine} ${x.count}`).join(', ') + ' (x3d.wgpu: from draw stats, not DEF names)' });
      for (const e of ENGINES) { const tile = $(e.tile).querySelector('.dot'); if (tile) tile.className = 'dot ' + (c.find((x) => x.engine === e.name)?.count === n ? 'ok' : 'far'); }
    }
    if (sid === 'G3') {
      const ms = (S.status.params.find((p) => p.name === 'Max Slope') || {}).value, w = M2.slopeWitness(S.doc, ms);
      this.add({ name: '3 · Field bake (slope rule)', pass: w.ok, verdict: w.ok ? 'AGREE' : 'FAR', detail: `${w.rocks} rocks re-checked against the exported terrain (${w.faces} faces): worst |dz| ${w.worstDz.toExponential(1)}, slope margin ≥ ${w.minMargin.toFixed(3)} (rule: face normal.z ≥ cos ${ms}°, Newell normal of each exported face); off surface ${w.off}, too steep ${w.steep}, outside ${w.miss}` });
    }
    if (c0.behaviour && c0.behaviour.rocks) await this.rigid(c0.behaviour);
    else if (c0.behaviour) await this.behaviour(S.doc, false);
    await this.rust(S.doc, false);
    if (c0.library) await this.roundTrip(S.orig, S.doc, c0.library);
    S.results.push({ when: Date.now(), scene: sid, rows: this.rows.filter((r) => !r.control).map((r) => [r.name, r.verdict]) });
  },
  // 17 (library scenes): what survives X3D -> Blender (x3d-blender-io importer) -> X3D (its exporter). Both documents go
  // through the same independent reader (x3d.wgpu's x3d-view) plus a tag census. Logged, not graded: Blender re-meshes
  // primitives with its own segment counts, so equal triangles is not the claim; the table is the finding.
  async roundTrip(orig, doc, id) {
    const [a, b] = await Promise.all([api({ op: 'rust', x3d: orig }), api({ op: 'rust', x3d: doc })]);
    const tags = (x) => { const m = {}; for (const [, t] of x.matchAll(/<([A-Z][A-Za-z0-9]*(?:Sensor|Interpolator|Trigger|Filter|Sequencer|System|Light|Texture|Viewpoint|Background))\b/g)) m[t] = (m[t] || 0) + 1; return m; };
    const ta = tags(orig), tb = tags(doc), names = [...new Set([...Object.keys(ta), ...Object.keys(tb)])].sort();
    const lost = names.filter((t) => (ta[t] || 0) > 0 && !(tb[t] || 0)), kept = names.filter((t) => (ta[t] || 0) > 0 && (tb[t] || 0) > 0);
    const row = (k) => `${k} ${a.ok ? a[k] : '?'}→${b.ok ? b[k] : '?'}`;
    // what x3d-view itself skipped (e.g. <Bake>, a Polys Director project extension, with everything inside it)
    const skip = (r, what) => { const k = r.ok ? [...String(r.text).matchAll(/^\s+(\d+) × (.+)$/gm)].map((m) => `${m[1]} × ${m[2]}`) : []; return k.length ? ` x3d-view skipped in ${what}: ${k.join(', ')}.` : ''; };
    const routesA = (orig.match(/<ROUTE\b/g) || []).length, routesB = (doc.match(/<ROUTE\b/g) || []).length;
    const detail = `authored → through Blender, read by x3d-view: ${['shapes', 'triangles', 'lights', 'viewpoints'].map(row).join(', ')}; ROUTEs ${routesA}→${routesB}. Behaviour and scene nodes kept: ${kept.map((t) => `${t} ${ta[t]}→${tb[t]}`).join(', ') || 'none'}; lost: ${lost.map((t) => `${t} ×${ta[t]}`).join(', ') || 'none'}. Engines draw ${S.libSource === 'authored' ? 'the authored file' : "Blender's re-export"}.` + skip(a, 'the authored file') + skip(b, "Blender's re-export");
    this.add({ name: '17 · Library round trip (logged)', pass: true, verdict: 'LOGGED', detail });
    S.lastTrip = { id, a, b, routesA, routesB, ta, tb, lost, kept };
  },
  // G5, real captures. x3d.wgpu is the graded engine: it decodes the SPZ itself (Rust), Blender decoded it too (Python,
  // x3dnv.spz); two decoders and two readings of the placement must agree. The other tiles read no SPZ and are labelled.
  async splats(caps, sid) {
    this.add({ name: '1 · Blender honesty', pass: true, verdict: 'SKIP', detail: "not graded for splat captures: Blender has no Gaussian-splat renderer; its window and shot show a proxy (100k most opaque splats as points), not what engines draw" });
    const drew = (eng, how) => (eng.splats && eng.splats.length ? `${how}: ${eng.splats.join('; ')} (drawn, not graded)` : `${how}: no splats drawn (not graded)`);
    for (const [e, why] of [['fB', drew(XITE, 'X_ITE, arrays filled from the page\'s JS SPZ decoder')], ['fC', drew(BAB, 'Babylon, its own SPZ loader beside the glTF bridge')], ['fD', drew(THREEJS, 'three.js, the page\'s own EWA splat renderer (the bridge has no GaussianSplats)')]]) { const f = $(e); if (f && !f.textContent.includes('not graded')) f.textContent += ' · ' + why; }
    if (!WGPU.v || typeof WGPU.v.splat_place !== 'function') return this.add({ name: '15 · Captured splats (x3d.wgpu)', pass: false, verdict: 'FAR', detail: WGPU.v ? 'this x3d-web build has no splat_place' : 'no WebGPU in this browser' });
    const read = () => caps.map((c) => ({ c, p: WGPU.v.splat_place('GS_' + c.name) }));
    const judge = (rows) => {
      const count = rows.map(({ c, p }) => ({ name: c.name, dec: c.decoder || 'x3dnv.spz', want: c.count, got: p.length ? p[3] : null })), deg = WGPU.v.splat_info()[1];
      const place = rows.map(({ c, p }) => ({ name: c.name, d: p.length ? Math.hypot(p[0] - c.centre[0], p[1] - c.centre[1], p[2] - c.centre[2]) : Infinity }));
      const wantDeg = Math.max(...caps.map((c) => c.degree ?? 3));   // the degree Blender's decoder read from the file(s)
      return { count, deg, wantDeg, place, countOk: count.every((x) => x.got === x.want) && deg === wantDeg, placeOk: place.every((x) => x.d <= 1e-3) };
    };
    const lit = () => { WGPU.gradeCam(); WGPU.v.frame(0); return grab($('wgpu')).lit; };
    // mixed scenes (G11): the meshes light pixels too, so the splats are graded on what they ADD over a meshes-only baseline,
    // rendered once from the same document without its GaussianSplats. Splat-only scenes have no mesh: the baseline is 0.
    const noSplats = S.doc.replace(/\s*<GaussianSplats [^>]*\/>/g, ''), mixed = /<Shape\b/.test(noSplats);
    let base = 0; if (mixed) { await WGPU.load(noSplats); await raf2(); base = lit(); await WGPU.load(S.doc); await raf2(); }
    const baseTxt = mixed ? ` over a meshes-only baseline of ${(base * 100).toFixed(1)}% (same view, GaussianSplats removed)` : '';
    const j = judge(read()), l = lit();
    this.add({ name: '15a · Splat count (two decoders)', pass: j.countOk, verdict: j.countOk ? 'AGREE' : 'FAR', detail: j.count.map((x) => `${x.name}: Blender (Python ${x.dec}) ${x.want.toLocaleString()}, x3d.wgpu (Rust) ${x.got === null ? 'none' : x.got.toLocaleString()}`).join('; ') + `; SH degree ${j.deg} (Blender's decoder read ${j.wantDeg} from the file)` });
    this.add({ name: '15b · Placement', pass: j.placeOk, verdict: j.placeOk ? 'AGREE' : 'FAR', detail: j.place.map((x) => `${x.name}: |x3d.wgpu world centre − Blender's| ${x.d.toExponential(1)}`).join('; ') + " (centre = per-axis median of all splats through the capture's Transform; tolerance 1e-3)" });
    const add = l - base;
    this.add({ name: '15g · x3d.wgpu draws it (GPU pixels)', pass: add >= 0.15, verdict: add >= 0.15 ? 'AGREE' : 'FAR', detail: `tile E, 256 px: ${(l * 100).toFixed(1)}% of pixels lit` + (mixed ? `, the splats add ${(add * 100).toFixed(1)} points${baseTxt} (needs ≥ 15)` : ' (needs ≥ 15%)') });
    // failing controls, each on a corrupted copy of the document, then the real one back
    const ctl = async (name, bad, test) => { if (bad === S.doc) return this.add({ control: true, name, pass: false, verdict: 'MISSED', detail: 'the corruption found nothing to change' }); await WGPU.load(bad); await raf2(); const r = test(); await WGPU.load(S.doc); await raf2(); this.add({ control: true, name, pass: r.caught, verdict: r.caught ? 'caught' : 'MISSED', detail: r.detail }); };
    const a = caps[0], other = a.spz === 'hornedlizard.spz' ? 'racoonfamily.spz' : 'hornedlizard.spz';
    await ctl('15ac · capture file swapped', S.doc.replace(`url='"${a.spz}"'`, `url='"${other}"'`), () => { const k = judge(read()); return { caught: !k.countOk, detail: `${a.name} now loads ${other}: ` + k.count.map((x) => `${x.name} ${x.got} vs ${x.want}`).join('; ') + ' (must be FAR)' }; });
    await ctl('15bc · capture moved 0.5', S.doc.replace(new RegExp(`(<Transform DEF="CAP_${a.name}" translation=")([-0-9.e]+)`), (m, p1, x) => p1 + (Number(x) + 0.5)), () => { const k = judge(read()); return { caught: !k.placeOk, detail: k.place.map((x) => `${x.name} off by ${x.d.toFixed(3)}`).join('; ') + ' (must be FAR)' }; });
    // mixed: removing the splats would render the baseline itself (0 by construction), so the control keeps every splat and
    // shrinks the capture to 1% about its own origin: the splats are there and drawn, and must add almost nothing
    if (mixed) await ctl('15gc · capture shrunk to 1%', S.doc.replace(new RegExp(`(<Transform DEF="CAP_${a.name}"[^>]*?)scale="[^"]*"`), '$1scale="0.01 0.01 0.01"'), () => { const v = lit(), d = v - base; return { caught: d < 0.15, detail: `${(v * 100).toFixed(1)}% lit with the capture at 1% scale: the splats add ${(d * 100).toFixed(1)} points over the meshes-only baseline of ${(base * 100).toFixed(1)}% (must be < 15)` }; });
    else await ctl('15gc · splats removed', noSplats, () => { const v = lit(), d = v - base; return { caught: d < 0.15, detail: mixed ? `${(v * 100).toFixed(1)}% lit without GaussianSplats: ${(d * 100).toFixed(1)} points over the meshes-only baseline (must be < 15)` : `${(v * 100).toFixed(1)}% lit without GaussianSplats (must be < 15%)` }; });
    S.results.push({ when: Date.now(), scene: sid, rows: this.rows.filter((r) => !r.control).map((r) => [r.name, r.verdict]) });
  },
  // G6: Blender's Bullet run, link-baked into interpolators. x3d.wgpu is graded: every stone's translation and
  // orientation at fraction 0.5 (its own interpolation of the doc) against Blender's frame 49.
  async rigid(b) {
    if (!WGPU.v || typeof WGPU.v.watch !== 'function') return this.add({ name: '12a · Rigid-body replay (x3d.wgpu)', pass: false, verdict: 'FAR', detail: 'no x3d.wgpu' });
    const at = () => {
      WGPU.v.watch(b.rocks.map((n) => `TS_G6\ttrs\tOB_${n}`).join('\n')); WGPU.v.frame(b.cycle * 0.5);
      const r = WGPU.v.readings(), out = {};
      b.rocks.forEach((n, i) => { const o = r.slice(i * 12, i * 12 + 12); out[n] = o[1] ? { t: [o[2], o[3], o[4]], q: [o[5], o[6], o[7], o[8]] } : null; });
      return out;
    };
    const judge = (got) => {
      let dt = 0, dq = 0, unread = 0;
      for (const n of b.rocks) {
        const g = got[n]; if (!g) { unread++; continue; }
        const w = b.mid_pos[n], wq = b.mid_quat[n];
        dt = Math.max(dt, Math.hypot(g.t[0] - w[0], g.t[1] - w[1], g.t[2] - w[2]));
        // angle between two unit quaternions, stable near 0 (2 acos(dot) cannot resolve below ~0.04 deg in float32)
        const s = g.q[0] * wq[0] + g.q[1] * wq[1] + g.q[2] * wq[2] + g.q[3] * wq[3] < 0 ? -1 : 1;
        const chord = Math.hypot(g.q[0] - s * wq[0], g.q[1] - s * wq[1], g.q[2] - s * wq[2], g.q[3] - s * wq[3]);
        dq = Math.max(dq, 4 * Math.asin(Math.min(1, chord / 2)) * 180 / Math.PI);
      }
      return { dt, dq, unread, ok: unread === 0 && dt <= 1e-4 && dq <= 0.05 };
    };
    const j = judge(at());
    this.add({ name: '12a · Rigid-body replay (x3d.wgpu)', pass: j.ok, verdict: j.ok ? `AGREE ${b.rocks.length}/${b.rocks.length}` : 'FAR', detail: `${b.rocks.length} stones at fraction 0.5 vs Blender's frame 49 (Bullet): worst |Δ position| ${j.dt.toExponential(1)} m, worst Δ orientation ${j.dq.toFixed(4)}°${j.unread ? `, ${j.unread} unread` : ''} (tolerance 1e-4 m, 0.05°; ${b.keys} keys, ${b.kind}). X_ITE, three.js: not graded here; Babylon: 12b` });
    // Babylon gets the stones' motion only through the bridge's glTF (interpolators -> translation/rotation channels):
    // its own animation system is read at the same fraction and held to the same tolerance
    const atBab = () => { const r = MORPH.babylonTrsAt(BAB.scene, b.rocks.map((n) => 'OB_' + n), b.cycle, 0.5); if (r.error) return { error: r.error }; const out = {}; for (const n of b.rocks) out[n] = r.out['OB_' + n]; return out; };
    const jb = (() => { const g = atBab(); return g.error ? { error: g.error, ok: false, dt: NaN, dq: NaN, unread: b.rocks.length } : judge(g); })(), tr = THREEJS.trs || {};
    this.add({ name: '12b · Rigid-body replay (Babylon, via glTF)', pass: jb.ok, verdict: jb.ok ? `AGREE ${b.rocks.length}/${b.rocks.length}` : 'FAR', detail: jb.error ? `Babylon: ${jb.error} (bridge wrote ${tr.tracks || 0} channels from ${tr.found || 0} interpolators)` : `${b.rocks.length} stones in Babylon's animation group at fraction 0.5 vs Blender's frame 49: worst |Δ position| ${jb.dt.toExponential(1)} m, worst Δ orientation ${jb.dq.toFixed(4)}°${jb.unread ? `, ${jb.unread} unread` : ''} (same tolerance as 12a). Path: X3D interpolators -> three.js bridge -> ${tr.tracks} glTF channels (${tr.missing ? tr.missing + ' targets missing' : 'every target found'}) -> Babylon` });
    const moved = () => {   // tile E pixels changing by > 48/255 between fraction 0 and 0.5
      const px = (t) => { WGPU.gradeCam(); WGPU.v.frame(t); return grab($('wgpu')).c.getContext('2d').getImageData(0, 0, 256, 256).data; };
      const a = px(0), c = px(b.cycle * 0.5); let n = 0;
      for (let i = 0; i < a.length; i += 4) n += Math.max(Math.abs(a[i] - c[i]), Math.abs(a[i + 1] - c[i + 1]), Math.abs(a[i + 2] - c[i + 2])) > 48;
      return n / (a.length / 4);
    };
    const m = moved();
    this.add({ name: '12g · x3d.wgpu draws the rockfall (GPU pixels)', pass: m >= 0.003, verdict: m >= 0.003 ? 'AGREE' : 'FAR', detail: `tile E, 256 px: ${(m * 100).toFixed(2)}% of pixels change between fraction 0 and 0.5 (needs ≥ 0.3%)` });
    // controls on corrupted copies, then the real document back
    const [r0, r1] = b.rocks;
    // swap the INTERPOLATOR routes (the exporter's own physics also ROUTEs into these Transforms)
    const route = (r) => new RegExp(`(fromNode="PI_${r}" fromField="value_changed" toNode=")OB_${r}(")`);
    const swapped = S.doc.replace(route(r0), `$1__A__$2`).replace(route(r1), `$1OB_${r0}$2`).replace('toNode="__A__"', `toNode="OB_${r1}"`);
    await WGPU.load(swapped); await raf2(); const k = judge(at());
    this.add({ control: true, name: '12ac · two stones\' motion swapped', pass: !k.ok, verdict: k.ok ? 'MISSED' : 'caught', detail: `${r0} and ${r1} swap PositionInterpolators: worst |Δ position| ${k.dt.toFixed(3)} m (must be FAR)` });
    // the same swapped document down Babylon's own path (bridge -> glTF channels -> Babylon), then the real one back
    try { await THREEJS.load(swapped); await BAB.load(swapped, await THREEJS.gltf(swapped)); const g = atBab(), kb = g.error ? { ok: false, dt: NaN } : judge(g);
      this.add({ control: true, name: '12bc · two stones\' motion swapped (Babylon)', pass: g.error ? true : !kb.ok, verdict: g.error ? 'SKIP' : kb.ok ? 'MISSED' : 'caught', detail: g.error ? `Babylon could not be read (${g.error}); not counted, and 12b is FAR for the same reason` : `same swap through the bridge's glTF into Babylon: worst |Δ position| ${kb.dt.toFixed(3)} m (must be FAR)` });
    } finally { await THREEJS.load(S.doc); await BAB.load(S.doc, await THREEJS.gltf(S.doc)); }
    await WGPU.load(S.doc.replace(/\s*<ROUTE fromNode="TS_G6"[^>]*\/>/g, '')); await raf2(); const still = moved();
    this.add({ control: true, name: '12gc · clock unrouted', pass: still < 0.003, verdict: still < 0.003 ? 'caught' : 'MISSED', detail: `${(still * 100).toFixed(2)}% changed with no ROUTE from TS_G6 (must be < 0.3%)` });
    await WGPU.load(S.doc); await raf2();
    await this.rigidLive(b);
  },
  // Logged, not gating: X_ITE runs the exporter's RigidBodyCollection itself (ammo.js, a Bullet port, at its own step):
  // a second simulation, so where stones come to rest is compared, not graded. Two runs: the document as exported (the
  // GN ramp's collider is empty), and with the link's repair (the ramp's drawn geometry copied into its collider).
  live(repair, b) {
    let x = S.doc.replace(/\s*<(Position|Orientation)Interpolator DEF="(PI|OI)_[^"]*"[^>]*\/>/g, '').replace(/\s*<ROUTE fromNode="(PI_|OI_|TS_G6)[^"]*"[^>]*\/>/g, '').replace(/\s*<TimeSensor DEF="TS_G6"[^>]*\/>/, '');
    x = x.replace(/<!-- link: enabled="false"[^>]*-->\s*/, '').replace(/(<RigidBodyCollection DEF="[^"]*") enabled="false"/, '$1');
    if (!repair) return x;
    // 1. X3D (19775-1 37.4.11) includes in collision detection only what the collider's collidables list; the exporter
    //    lists none. X_ITE 16.9 collides unlisted bodies anyway (minimal repro), so this is for conformance, not the fix.
    const names = []; x = x.replace(/(<RigidBody DEF="([^"]+)"[^>]*>\s*)<CollidableShape containerField="geometry">/g, (m, head, body) => { names.push(body); return `${head}<CollidableShape DEF="CS_${body}" containerField="geometry">`; });
    x = x.replace(/<CollisionCollection containerField="collider"([^>]*?)\s*\/>/, (m, attrs) => `<CollisionCollection containerField="collider"${attrs}>` + names.map((n) => `<CollidableShape USE="CS_${n}" containerField="collidables"/>`).join('') + '</CollisionCollection>');
    // 2. X_ITE 16.9: two IndexedFaceSet collidables never collide with each other (stones and floor are both meshes), and
    //    a CollidableShape's translation/rotation is ignored (minimal repros, 2026-12-04). The fixed bodies become Boxes,
    //    their pose put on the body (sizes and poses from Blender); the ramp's empty GN collider is replaced on the way.
    for (const [n, bx] of Object.entries(b.boxes || {})) {
      x = x.replace(new RegExp(`<RigidBody DEF="${n}"([^>]*?) position="[^"]*" orientation="[^"]*"`), `<RigidBody DEF="${n}"$1 position="${bx.position.join(' ')}" orientation="${bx.orientation.join(' ')}"`);
      x = x.replace(new RegExp(`(<RigidBody DEF="${n}"[\\s\\S]*?<Shape containerField="shape">)[\\s\\S]*?(</Shape>)`), `$1<Box size="${bx.size.join(' ')}"/>$2`);
      x = x.replace(new RegExp(`\\s*<ROUTE fromNode="${n}"[^>]*/>`, 'g'), '');   // the drawn ramp already carries its pose
    }
    return x;
  },
  async rigidLive(b) {
    if (!XITE.b) return;
    const runs = [];
    for (const repair of [false, true]) {
      const doc = this.live(repair, b);
      try {
        await XITE.load(doc); await new Promise((r) => setTimeout(r, b.cycle * 1000));   // X_ITE's physics runs on its own clock: read after Blender's 4 s
        const d = b.rocks.map((n) => { const t = XITE.scene.getNamedNode('OB_' + n).translation, w = b.end_pos[n]; return { y: t.y, d: Math.hypot(t.x - w[0], t.y - w[1], t.z - w[2]) }; });
        const fell = d.filter((q) => q.y < -0.5).length, near = d.filter((q) => q.d < 0.5).length, med = d.map((q) => q.d).sort((p, q) => p - q)[d.length >> 1];
        runs.push(`${repair ? 'repaired by the link (collidables listed; fixed bodies as posed Boxes)' : 'as exported (ramp collider empty, no collidables listed)'}: after ${b.cycle} s, median distance from Blender's frame-97 place ${med.toFixed(2)} m, ${near}/${d.length} within 0.5 m, ${fell}/${d.length} fell below the floor`);
      } catch (e) { runs.push(`${repair ? 'repaired' : 'as exported'}: X_ITE could not run it (${String(e.message || e).slice(0, 120)})`); }
    }
    await XITE.load(S.doc);
    this.add({ name: '12L · X_ITE live physics (logged)', pass: true, verdict: 'LOGGED', detail: runs.join('; ') + '. A second Bullet run (ammo.js in X_ITE) is compared, not graded: same bodies, masses, bounce and friction, its own step and solver state.' });
  },
  async behaviour(xml, control) {
    const b = S.census.behaviour, name = b.object, per = {}, patched = S.census.patched && !control;
    // after an agent x3d_patch the document is no longer Blender's timing: the reference is the patched document's own
    // CoordinateInterpolator evaluated at 0.5 (keys bracketed, rows blended), and Blender's frame 49 is not used
    let mid = Float64Array.from(b.mid);
    if (patched) { const m = MORPH.morphsIn(xml).find((q) => q.co === 'CO_' + name); const k = m.key; let hi = k.findIndex((x) => x > 0.5); if (hi < 0) hi = k.length - 1; const lo = Math.max(0, hi - 1), t = k[hi] === k[lo] ? 0 : (0.5 - k[lo]) / (k[hi] - k[lo]); mid = new Float64Array(m.n * 3); for (let i = 0; i < m.n * 3; i++) mid[i] = m.kv[lo * m.n * 3 + i] * (1 - t) + m.kv[hi * m.n * 3 + i] * t; }
    // the control sends the key-shifted document down every engine's own path (for Babylon: bridge -> morph targets -> GLB),
    // so each engine's grade is shown able to fail, not just X_ITE's
    if (control) { await XITE.load(xml); await THREEJS.load(xml); await BAB.load(xml, await THREEJS.gltf(xml)); if (WGPU.v) await WGPU.load(xml); }
    per['X_ITE'] = M2.maxAbs(await M2.saiAtHalf(XITE.scene, () => XITE.b.nextFrame(), name), mid);
    {
      try { const sc = X3DSAI.B.currentScene; per['three.js'] = M2.maxAbs(await M2.saiAtHalf(sc, () => X3DSAI.B.nextFrame(), name), mid); } catch (e) { per['three.js'] = 'unread: ' + e.message; }
      const m = MORPH.morphsIn(xml).find((q) => q.co === 'CO_' + name);
      if (m) { const r = MORPH.babylonAt(BAB.scene, m, 0.5); per['Babylon'] = r.pts ? M2.maxAbs(r.pts, mid) : 'unread: ' + r.error; } else per['Babylon'] = 'no CoordinateInterpolator found';
      if (WGPU.v && typeof WGPU.v.read_coords === 'function' && m) { WGPU.v.frame(m.cycle * 0.5); const p = WGPU.v.read_coords('CO_' + name); per['x3d.wgpu'] = p.length ? M2.maxAbs(Float64Array.from(p), mid) : 'read_coords returned nothing'; }
      else per['x3d.wgpu'] = WGPU.v ? 'not graded: this x3d-web build has no read_coords' : 'no WebGPU';
    }
    // independent of any mapping: key 0 must be the static Coordinate, index for index (a reordered bake fails here)
    const co = (xml.match(new RegExp(`<Coordinate DEF="CO_${name}"[^>]*point="([^"]*)"`)) || [])[1], kv = (xml.match(new RegExp(`<CoordinateInterpolator DEF="CI_${name}" key="[^"]*" keyValue="([^"]*)"`)) || [])[1];
    const a0 = co ? co.trim().split(/\s+/).map(Number) : [], k0 = kv ? kv.trim().split(/\s+/).slice(0, a0.length).map(Number) : []; let order0 = 0; for (let i = 0; i < a0.length; i++) order0 = Math.max(order0, Math.abs(a0[i] - k0[i]));
    const tol = 2e-5, graded = Object.entries(per).filter(([, v]) => typeof v === 'number'), ok = graded.length > 0 && graded.every(([, v]) => v <= tol) && order0 <= 1e-4;
    per['key 0 vs static points'] = order0;
    const detail = `${b.points} points at fraction 0.5 vs ${patched ? 'the agent-patched document (' + S.census.patched.map((o) => `${o.node}.${o.field}=${o.value}`).join(', ') + ')' : "Blender's frame 49"}: ` + Object.entries(per).map(([k, v]) => `${k} ${typeof v === 'number' ? 'max |Δ| ' + v.toExponential(1) : v}`).join('; ') + ` (tolerance ${tol}; keys ${b.kind})`;
    if (control) {
      await loadAll(S.doc);   // back to the real document in every tile
      const far = graded.filter(([, v]) => v > tol).map(([k]) => k), missed = graded.filter(([, v]) => v <= tol).map(([k]) => k), caught = graded.length > 0 && !missed.length;
      return this.add({ control: true, name: '4c · keys shifted by one', pass: caught, verdict: caught ? `caught ${far.length}/${graded.length}` : 'MISSED', detail: detail + ` (every graded engine must be FAR${missed.length ? '; MISSED by ' + missed.join(', ') : ''})` });
    }
    this.add({ name: patched ? '4b · Behaviour after agent patch' : '4 · Behaviour (simulation)', pass: ok, verdict: ok ? `AGREE ${graded.length}/4` : 'FAR', detail });

    if (!control && !patched) await this.gpuDrape(name);
  },
  // Witness 4 reads x3d.wgpu's points back from the CPU, which were right while the GPU kept drawing the flat sheet
  // (welded vertex count changed with the shape, so every upload was refused). This one looks at the pixels the GPU drew:
  // tile E at fraction 0 vs 0.5. Control: the same document without the ROUTE into set_point must not move.
  async gpuDrape(name) {
    if (!WGPU.v) return this.add({ name: '4g · x3d.wgpu draws the drape (GPU pixels)', pass: true, verdict: 'SKIP', detail: 'no WebGPU in this browser' });
    const m = MORPH.morphsIn(S.doc).find((q) => q.co === 'CO_' + name); if (!m) return;
    const moved = () => {   // share of tile pixels that change by > 48/255 in any channel between the two fractions
      const px = (t) => { WGPU.gradeCam(); WGPU.v.frame(t); const g = grab($('wgpu')); return g.c.getContext('2d').getImageData(0, 0, 256, 256).data; };
      const a = px(0), b = px(m.cycle * 0.5); let n = 0;
      for (let i = 0; i < a.length; i += 4) n += Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 48;
      return n / (a.length / 4);
    };
    const min = 0.01, real = moved();
    const still = S.doc.replace(new RegExp(`\\s*<ROUTE fromNode="CI_${name}" fromField="value_changed" toNode="CO_${name}" toField="set_point"/>`), '');
    let ctl = null;
    if (still !== S.doc) { await WGPU.load(still); await raf2(); ctl = moved(); await WGPU.load(S.doc); await raf2(); }
    const ok = real >= min;
    this.add({ name: '4g · x3d.wgpu draws the drape (GPU pixels)', pass: ok, verdict: ok ? 'AGREE' : 'FAR', detail: `tile E, 256 px: ${(real * 100).toFixed(1)}% of pixels change by > 48/255 between fraction 0 and 0.5 (needs ≥ ${min * 100}%)` });
    if (ctl !== null) this.add({ control: true, name: '4gc · drape ROUTE removed', pass: ctl < min, verdict: ctl < min ? 'caught' : 'MISSED', detail: `${(ctl * 100).toFixed(1)}% changed without the ROUTE into set_point (must be < ${min * 100}%)` });
  },
  async rust(xml, control) {
    const mine = M2.docCensus(xml), r = await api({ op: 'rust', x3d: xml });
    if (control) { const caught = !r.ok || !r.nothingSkipped || r.triangles !== mine.triangles; return this.add({ control: true, name: '6c · malformed coordIndex', pass: caught, verdict: caught ? 'caught' : 'MISSED', detail: (r.ok ? `loader: ${r.triangles} triangles vs document ${mine.triangles}${r.nothingSkipped ? '' : ', reported a loss'}` : 'loader refused: ' + r.text.split('\n')[0]) + ' (must not pass silently)' }); }
    // primitives (Box, Cylinder…) are tessellated by each reader its own way: their triangles are the loader's choice, so
    // with primitives in the document the triangle total is reported, not compared
    const np = Object.values(mine.prims || {}).reduce((x, y) => x + y, 0), keys = np ? ['shapes', 'lights', 'viewpoints'] : ['shapes', 'triangles', 'lights', 'viewpoints'], same = r.ok && keys.every((k) => r[k] === mine[k]);
    // a still-image loader skips behaviour by design (reported, not failed); any other skip is a loss and fails
    const skipped = r.ok ? [...String(r.text).matchAll(/^\s+(\d+) × (.+)$/gm)].map((m) => m[2]) : [], lost = skipped.filter((t) => !/Interpolator|ROUTE|TimeSensor|RigidBody|Collidable|Collision|Joint|Contact/.test(t));   // physics is behaviour too
    const pass = same && (r.nothingSkipped !== false ? true : skipped.length > 0 && lost.length === 0);
    this.add({ name: '6 · Rust reader (x3d.wgpu loader)', pass, verdict: pass ? 'AGREE' : 'FAR', detail: r.ok ? keys.map((k) => `${k} ${r[k]}/${mine[k]}`).join(', ') + (np ? `; triangles ${r.triangles} as the loader tessellates ${np} primitives (${Object.entries(mine.prims).map(([k, v]) => `${k} ${v}`).join(', ')}) plus ${mine.triangles} from meshes, not compared` : '') + ` (loader/document)${r.nothingSkipped ? ', nothing skipped' : lost.length ? ', LOST: ' + lost.join('; ') : ', skipped behaviour only (not run by a still-image loader): ' + skipped.join('; ')}; ROUTEs ${mine.routes} in the document, ${r.routes} followed` : 'loader refused: ' + r.text });
  },
  /** Witness 10: OpenUSD's validators (UsdValidation, all registered) on the translated stage. */
  async usdValidate(control) {
    if (!S.usd || !S.usd.usdOk) return;
    const v = await api({ op: 'usdvalidate', sha: S.usd.sha, corrupt: control });
    if (v.error) return this.add({ control, name: control ? '10c · stage metadata stripped' : '10 · USD validators', pass: false, verdict: 'ERROR', detail: v.error });
    const list = v.errors.map((e) => `${e.validator || e.name}: ${e.message}`).slice(0, 3).join(' | ');
    if (control) return this.add({ control: true, name: '10c · stage metadata stripped', pass: v.errors.length > 0, verdict: v.errors.length ? 'caught' : 'MISSED', detail: `upAxis and metersPerUnit removed: ${v.errors.length} errors (${list || 'none'}) (must be caught)` });
    this.add({ name: '10 · USD validators', pass: v.errors.length === 0, verdict: v.errors.length ? 'FAR' : 'AGREE', detail: `OpenUSD ${v.usd} UsdValidation, ${v.validators} validators: ${v.errors.length} errors${list ? ': ' + list : ''}` });
  },
  /** Witness 18: the X3D RigidBodyPhysics, read back from the composed USD stage (pxr): every body on the prim its ROUTE
   *  moves, moving bodies with RigidBodyAPI and the X3D mass, fixed ones as colliders only, gravity, the contact material.
   *  Control 18c: the physics layer written with two stones' masses swapped must be caught. */
  /** Witness 19: X3D GaussianSplats -> UsdVolParticleField3DGaussianSplat (OpenUSD 26.08), read back from a fresh open of
   *  the composed stage against the SPZ: count, SH degree, 2,000 sampled splats' position, opacity, scale, orientation.
   *  Control 19c: the splat layer written with every splat moved 0.5 along x must be caught. */
  async splatBridge(control) {
    if (!S.stage || !S.stage.splats) return;
    const st = control ? await api({ op: 'usdstage', sha: S.usd.sha, x3d: S.doc, corrupt: true }) : S.stage, c = st.splats;
    const layer = (st.layers || []).find((l) => /\.splats\.usdc$/.test(l.name));
    const detail = c.rows.map((r) => r.error || `${r.def}: ${r.readCount?.toLocaleString()} of ${r.count?.toLocaleString()} splats on ${r.prim}, SH degree ${r.readDegree}/${r.degree}; 2,000 sampled: worst position ${r.posErr.toExponential(1)}, opacity ${r.opacityErr.toExponential(1)}, scale ${(r.scaleRelErr * 100).toExponential(1)}%, orientation ${r.quatErr.toExponential(1)}`).join('; ')
      + `; ${c.schema} in ${layer ? (layer.bytes / 1048576).toFixed(1) + ' MiB of .usdc' : 'its own layer'}` + (st.validation ? `; OpenUSD validators: ${st.validation.errors.length} errors of ${st.validation.validators}` : '');
    if (control) return this.add({ control: true, name: '19c · every splat moved 0.5 in the USD layer', pass: !c.ok, verdict: c.ok ? 'MISSED' : 'caught', detail: detail + ' (must be caught)' });
    const ok = c.ok && (!st.validation || st.validation.errors.length === 0);
    this.add({ name: '19 · Splat bridge (X3D GaussianSplats → USD ParticleField, read back)', pass: ok, verdict: ok ? 'AGREE' : 'FAR', detail });
  },
  /** Witness 20: the endpoint package (tile H), hard-linked into a folder of its own and opened by pxr from there alone,
   *  must compose the hub's stage: every layer it uses inside the folder, no sublayer missing, the same prim types, applied
   *  schemas and time-sampled attributes. Control 20c: the same package without x3d.nVidia's base layer must be caught. */
  async packageCheck(control) {
    if (!S.usd || !S.usd.usdOk || !S.stage) return;
    let r; try { r = await api({ op: 'package-check', sha: S.usd.sha, x3d: S.doc, omit: control }); } catch (e) { r = { ok: false, error: e.message }; }
    const name = control ? '20c · package without its base layer' : '20 · Package opens on its own (pxr, own folder)';
    if (r.error) return this.add({ control, name, pass: false, verdict: 'ERROR', detail: r.error });
    const mib = (r.layers.reduce((a, l) => a + l.bytes, 0) / 1048576).toFixed(1);
    const detail = `${r.layers.length} files (${mib} MiB, ${r.layers.map((l) => l.role.replace('usd-', '')).join(' › ')}) opened from ${r.root}: ${r.resolved.filter((u) => !u.anonymous).length} layers used, ${r.outside.length ? 'OUTSIDE the folder: ' + r.outside.join(', ') : 'all inside the folder'}; ${r.missing.length ? 'missing sublayers: ' + r.missing.map((m) => m.sublayer).join(', ') : 'no sublayer missing'}; against the hub's stage: ${r.diff.length ? r.diff.slice(0, 4).join(', ') : `same ${r.counts.prims} prims, schemas and ${r.counts.timeSampled} time-sampled attributes`}`;
    if (control) return this.add({ control: true, name, pass: !r.same, verdict: r.same ? 'MISSED' : 'caught', detail: detail + ' (must be caught)' });
    S.pkgCheck = r; if (S.usdUi) { S.usdUi.mute = r.mute; S.usdUi.full = r.counts; renderUsd($('usd'), S.stage, S.usdUi); }
    this.add({ name, pass: r.same, verdict: r.same ? 'AGREE' : 'FAR', detail });
  },
  async physicsBridge(control) {
    if (!S.stage || !S.stage.physics) return;
    const st = control ? await api({ op: 'usdstage', sha: S.usd.sha, x3d: S.doc, corrupt: true }) : S.stage, c = st.physics.check, X = st.physics.x3d;
    const how = [...new Set(c.bodies.map((b) => b.how.split(' ')[0]))].join(', '), v = st.validation;
    const detail = `${X.bodies.length} X3D RigidBody → ${c.bodies.filter((b) => b.prim).length} prims (linked by ${how}); ${c.bodies.filter((b) => b.rigidBodyAPI).length} with RigidBodyAPI + mass, ${c.bodies.filter((b) => b.fixed && b.colliders).length} static colliders; gravity Δ ${c.gravityErr.toExponential(1)}; contact material ${c.material ? 'friction ' + c.material.dynamicFriction.toFixed(3) + ', restitution ' + c.material.restitution.toFixed(3) : 'none'}${c.bad.length ? '; ' + c.bad.join('; ') : ''}${v ? `; OpenUSD ${st.usd} validators on the composed stage: ${v.errors.length} errors of ${v.validators}` : ''}`;
    if (control) return this.add({ control: true, name: '18c · two stones\' masses swapped in the physics layer', pass: !c.ok, verdict: c.ok ? 'MISSED' : 'caught', detail: detail + ' (must be caught)' });
    const ok = c.ok && (!v || v.errors.length === 0);
    this.add({ name: '18 · Physics bridge (X3D → UsdPhysics, read back)', pass: ok, verdict: ok ? `AGREE ${c.bodies.length}/${c.bodies.length}` : 'FAR', detail });
  },
  async usdRoundTrip(control) {
    if (!S.usd || !S.usd.usdOk) return;
    let rt; try { rt = await api({ op: 'roundtrip', sha: S.usd.sha, corrupt: control }); } catch (e) { rt = { ok: false, error: e.message }; }
    // a splats-only stage has no mesh point to move: 5c is not applicable there, not an error that ends the run
    if (control && !rt.ok && /no static points/.test(rt.error || '')) return this.add({ control: true, name: '5c · one USD point moved 0.25 m', pass: true, verdict: 'SKIP', detail: 'not applicable: the stage has no mesh points to move (splats only). Not counted.' });
    if (!rt.ok) return this.add({ control, name: control ? '5c · one USD point moved' : '5 · USD round trip', pass: false, verdict: 'ERROR', detail: rt.error });
    const d = M3.geomDiff(S.doc, rt.x3d), anim = S.census.behaviour ? `; behaviour: Blender imported frames ${rt.stats.frame_range.join('–')} and exported at frame ${rt.stats.exported_at_frame}, and the re-export ${/CoordinateInterpolator/.test(rt.x3d) ? 'carries' : 'has no'} CoordinateInterpolator` : '';
    const detail = `X3D → USD (x3d.nVidia) → Blender's USD importer → x3d-blender-io: triangles ${d.triangles.join('/')}, area Δ ${(d.areaRel * 100).toFixed(4)}%, bounds Δ ${d.bounds.toExponential(1)} m, worst centroid distance ${d.near.toExponential(1)} m (tolerance 1e-4); lights ${d.lights.join('/')}; materials ${d.colours[0].length}/${d.colours[1].length} distinct${anim}`;
    if (control && d.triangles[0] === 0 && d.triangles[1] === 0) return this.add({ control: true, name: '5c · one USD point moved 0.25 m', pass: true, verdict: 'SKIP', detail: 'not applicable: no mesh point to move (triangles 0/0). Not counted.' });
    if (control) return this.add({ control: true, name: '5c · one USD point moved 0.25 m', pass: !d.ok, verdict: d.ok ? 'MISSED' : 'caught', detail: detail + ' (must be caught)' });
    // nothing to compare when neither side has a triangle (G10: splats only, carried by witness 19 instead); one side empty is still FAR
    if (d.triangles[0] === 0 && d.triangles[1] === 0) return this.add({ name: '5 · USD round trip (geometry)', pass: true, verdict: 'SKIP', detail: 'not applicable: no mesh geometry on either side (triangles 0/0); the splats go through witness 19. Not counted.' });
    this.add({ name: '5 · USD round trip (geometry)', pass: d.ok, verdict: d.ok ? 'AGREE' : 'FAR', detail });
    S.rt = { d, stats: rt.stats };
  },
  /** Witness 9: from `cause()` (a hang or a kill) to the SIMULATED label on screen, which must take at most 2 s. */
  async fallback(name, cause, detail) {
    const shown = () => $('mode').textContent.startsWith('SIMULATED');
    const t0 = performance.now(); await cause();
    while (!shown() && performance.now() - t0 < 6000) await sleep(20);
    const ms = performance.now() - t0, pass = shown() && ms <= 2000;
    this.add({ name, pass, verdict: pass ? 'AGREE' : 'FAR', detail: `${detail}: SIMULATED shown after ${shown() ? Math.round(ms) + ' ms' : 'more than 6 s'} (limit 2000 ms)` });
    return { ms, pass };
  },
  async c1() {
    // where the document draws per-vertex colour, a Color node overrides the material: corrupt what is drawn (rotate R->G->B)
    const lib = !!(S.census && S.census.library), { doc: swapped, perVertex } = colourSwap(S.doc, { all: lib && !/<Color(RGBA)?\s+[^>]*color="/.test(S.doc) });
    const h = await this.honesty(swapped, S.shot);
    this.add({ control: true, name: '1c · colour swapped in the export', pass: h.verdict === 'FAR', verdict: h.verdict, detail: `${perVertex ? 'the per-vertex Color node\'s channels rotated (R→G→B)' : lib ? 'every material colour set to one blue (library control)' : 'the scene\'s first non-ground material recoloured'} in the document after Blender rendered: IoU ${h.iou.toFixed(3)}, p95 |Δ| ${h.p95.toFixed(1)}/255, ${(h.off48 * 100).toFixed(2)}% off by >48, mean ${h.meanDelta.toFixed(1)} (must be FAR)` });
  },
  async controls() {  // each must FAIL; a control that passes is a broken witness
    // keep the controls that run alongside their witnesses (4gc, 12ac, 12gc, 15ac/bc/gc) and the agent's (7c, 8c); redo the rest
    this.rows = this.rows.filter((r) => !r.control || /^([78]|4g|12[abg]|15[abg])c /.test(r.name)); const sid = S.status.scene;
    await this.c1();
    if (S.census.instances > 0) {
      const dr = await exportDoc({ drop: 1 }); S.countCensus = dr.census; await loadAll(dr.x3d); const n = dr.census.instances, c = this.counts(n), caught = c.every((x) => x.count !== n);
      this.add({ control: true, name: '2c · one instance dropped', pass: caught, verdict: caught ? 'caught' : 'MISSED', detail: `Blender evaluated ${n}; engines hold ` + c.map((x) => `${x.engine} ${x.count}`).join(', ') + ' (must differ)' });
      S.countCensus = null; await loadAll(S.doc);
    }
    if (sid === 'G3') {
      const ms = (S.status.params.find((p) => p.name === 'Max Slope') || {}).value, hd = await exportDoc({ scale_heights: 1.05 }), w = M2.slopeWitness(hd.x3d, ms);
      this.add({ control: true, name: '3c · terrain heights +5%', pass: !w.ok, verdict: w.ok ? 'MISSED' : 'caught', detail: `rocks left where Blender put them: off surface ${w.off} of ${w.rocks}, worst |dz| ${w.worstDz.toExponential(1)} (must be caught)` });
    }
    // 4c is the drape's control; G6's behaviour is rigid bodies (no CoordinateInterpolator), whose controls 12ac/12gc run with its witnesses
    if (S.census.behaviour && !S.census.behaviour.rocks) await this.behaviour(M2.shiftKeys(S.doc, 'CI_' + S.census.behaviour.object), true);
    let bad = S.doc.replace(/coordIndex="(\d+)/, 'coordIndex="x$1');
    if (bad === S.doc) this.add({ control: true, name: '6c · malformed coordIndex', pass: true, verdict: 'SKIP', detail: 'not applicable: this document has no coordIndex to corrupt (G5 is splats only). Not counted.' });
    else await this.rust(bad, true); await this.usdRoundTrip(true); await this.usdValidate(true); await this.physicsBridge(true); await this.splatBridge(true); await this.packageCheck(true);
    if (S.m4) { await S.m4.control7(); await S.m4.witness8(); }
  },
});


// ---------- frames for Cosmos and the x3dom ribbon: a short orbit, JPEG 256 px. x3d.wgpu first; X_ITE if wgpu gives blank frames ----------
const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
function grab(src) { const c = new OffscreenCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); const s = Math.min(src.width, src.height); g.drawImage(src, (src.width - s) / 2, (src.height - s) / 2, s, s, 0, 0, 256, 256); const d = g.getImageData(0, 0, 256, 256).data; let lit = 0; for (let i = 0; i < d.length; i += 64) lit += d[i] + d[i + 1] + d[i + 2] > 30; return { c, lit: lit / (d.length / 64) }; }
const toUrl = async (c) => { const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 }); return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); };
async function frames(n, prefer) {
  const xiteCanvas = () => ($('xite').shadowRoot ? $('xite').shadowRoot.querySelector('canvas') : $('xite').querySelector('canvas'));
  const order = prefer === 'X_ITE' || !WGPU.v ? [['X_ITE', xiteCanvas]] : [['x3d.wgpu', () => $('wgpu')], ['X_ITE', xiteCanvas]];
  const yaw0 = CAM.yaw;
  try {
    for (const [engine, get] of order) {
      const out = [];
      for (let i = 0; i < n; i++) { if (n > 1) { CAM.yaw = yaw0 + (i - (n - 1) / 2) * 0.12; CAM.v++; } await raf2(); const g = grab(get()); if (g.lit < 0.01) break; out.push(await toUrl(g.c)); }
      if (out.length === n) return { engine, frames: out };
    }
    return { engine: 'none', frames: [] };
  } finally { CAM.yaw = yaw0; CAM.v++; }
}

// ---------- status from the hub ----------
function applyStatus(s) {
  if (s.cam && (!S.status || S.status.scene !== s.scene)) { Object.assign(CAM, s.cam); CAM.v++; }   // each scene's own framing
  S.status = s; const sel = $('scene-sel'); if (sel && sel.value !== s.scene) sel.value = s.scene; const m = $('mode'); m.className = 'mode ' + s.mode; m.textContent = s.mode === 'live' ? `LIVE · Blender ${s.version || ''}` : 'SIMULATED · baked results';
  $('blender-ver').textContent = s.mode === 'live' ? (s.version || '') : 'not connected: replaying baked presets';
  $('tA').querySelector('.dot').className = 'dot ' + (s.mode === 'live' ? 'ok' : 'near');
  if (s.params && s.params.length) drawParams(s.params, s.mode === 'simulated');
  window.dispatchEvent(new CustomEvent('bz-status', { detail: s }));
}

async function main() {
  const es = new EventSource('/api/events'); let first = true;
  es.addEventListener('status', async (ev) => { const s = JSON.parse(ev.data); const changed = S.status && S.status.mode !== s.mode; applyStatus(s); if (first) { first = false; return; } if (changed) { const p = await api({ op: 'params' }); drawParams(p.params, s.mode === 'simulated'); await refresh(); } });
  for (const e of ENGINES) { try { await e.init(); } catch (err) { $(e.foot).textContent = `${e.name}: ${err.message}`; console.warn(e.name, err); } }
  const loop = () => { for (const e of ENGINES) try { e.cam(); } catch (err) { /* engine not ready */ } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  while (!S.status) await sleep(50);
  const p = await api({ op: 'params' }); drawParams(p.params, p.simulated);
  drawGraph(await api({ op: 'graph' }));
  await refresh();
  $('run-wit').onclick = () => Referee.witnesses(); $('run-ctl').onclick = () => Referee.controls();
  $('scene-sel').onchange = async (e) => { $('verdict').textContent = 'referee: building ' + e.target.value + '…'; Referee.rows = []; Referee.draw(); await api({ op: 'build', scene: e.target.value }); drawGraph(await api({ op: 'graph' })); await refresh(); };
  setupOverlays();
  es.addEventListener('muse', () => dispatchEvent(new Event('bz-muse')));
  initMuse({ api, $ });
  await libraryMenu();
  S.m4 = M4.init({ api, refresh, Referee, S, frames });
  S.tour = TOUR.init({ api, refresh, Referee, S, drawGraph, $ });
  window.BZ.ready = true;
  await S.m4.witness8();
}
// ---------- the library: 84 authored X3D scenes in the scene menu, each routed through Blender ----------
S.libSource = (() => { try { return localStorage.getItem('bz-libsrc') || 'blender'; } catch (e) { return 'blender'; } })();
async function libraryMenu() {
  const lib = await api({ op: 'library' }).catch(() => null); if (!lib || !lib.scenes.length) return; S.library = lib;
  const sel = $('scene-sel'), first = document.createElement('optgroup'); first.label = 'Blender showcases (geometry nodes)';
  while (sel.firstChild) first.append(sel.firstChild); sel.append(first);
  for (const [set, label] of Object.entries(lib.sets)) {
    const g = document.createElement('optgroup'), list = lib.scenes.filter((q) => q.set === set); g.label = `${label} · ${list.length}`;
    for (const q of list) { const o = document.createElement('option'); o.value = q.id; o.textContent = `${q.title}${q.routes ? ` · ${q.routes} ROUTEs` : ''}`; o.title = q.description; g.append(o); }
    sel.append(g);
  }
  if (S.status) sel.value = S.status.scene;
}
function libCard() {
  const card = $('lib-card'), q = S.library && S.library.scenes.find((x) => x.id === S.status.scene); if (!q) return; card.hidden = false; card.textContent = '';
  const h = document.createElement('b'); h.textContent = q.title; const d = document.createElement('p'); d.textContent = q.description || '';
  const c = document.createElement('p'); c.className = 'lib-census'; c.textContent = `${S.library.sets[q.set]} · ${(q.bytes / 1024).toFixed(0)} KiB · ${q.defs} DEFs · ${q.routes} ROUTEs · ${q.types} node types: ` + Object.entries(q.census).map(([k, v]) => `${k} ${v}`).join(', ');
  const sw = document.createElement('div'); sw.className = 'lib-src';
  for (const [v, t] of [['blender', "engines draw Blender's re-export"], ['authored', 'engines draw the authored file']]) { const b = document.createElement('button'); b.textContent = t; b.className = S.libSource === v ? 'on' : ''; b.onclick = async () => { S.libSource = v; try { localStorage.setItem('bz-libsrc', v); } catch (e) { /* per visit */ } Referee.rows = []; await refresh(); }; sw.append(b); }
  const how = document.createElement('p'); how.className = 'lib-how'; how.textContent = S.status.mode === 'live' ? 'Blender imported this file with x3d-blender-io and exported it again; witness 17 lists what survived.' : 'Blender is not connected: the authored file is shown as written.';
  card.append(h, d, c, sw, how);
}
// three.js walk (tile D) and x3d.wgpu capabilities (tile E): overlays on their tiles
let tracker = null;
async function walk() {
  tracker ||= await fetch('/lib/nodes.json').then((r) => r.json());
  const nodes = tracker.nodes || tracker, t = Object.values(nodes).reduce((a, n) => ((a[n.three] = (a[n.three] || 0) + 1), a), {});
  const b = THREEJS.body, seen = new Map();
  for (const n of b.world ? b.world.nodes : []) { const e = seen.get(n.type) || { n: 0, drawn: 0 }; e.n++; const r = b.rec.get(n.id); if (r && r.tn && r.tn.isObject3D) e.drawn++; seen.set(n.type, e); }
  const rows = [...seen.entries()].sort((a, b2) => b2[1].n - a[1].n).map(([type, e]) => [type, e.n, e.drawn, nodes[type] ? nodes[type].three : (/^(Scene|X3D|head|meta|ROUTE)$/.test(type) ? '—' : 'not tracked')]);
  return { totals: t, rows };
}
function setupOverlays() {
  const mk = (tile, label, render) => { const h = $(tile).querySelector('h2'), btn = document.createElement('button'), box = document.createElement('div'); btn.textContent = label; btn.className = 'tab'; box.className = 'overlay'; box.hidden = true; h.append(btn); $(tile).append(box);
    btn.onclick = async () => { box.hidden = !box.hidden; btn.classList.toggle('on', !box.hidden); if (!box.hidden) await render(box); }; };
  const cell = (tr, v, tag = 'td') => { const c = document.createElement(tag); c.textContent = v; tr.append(c); return c; };
  mk('tD', 'walk', async (box) => {
    const w = await walk(); box.textContent = ''; const p = document.createElement('p'); p.textContent = `Bridge tracker (x3d.loom main): ` + Object.entries(w.totals).map(([k, v]) => `${k} ${v}`).join(' · ') + `. Below: this scene's nodes, and how many the bridge built a three.js object for.`; box.append(p);
    const t = document.createElement('table'), hr = document.createElement('tr'); ['node', 'in scene', 'built here', 'tracker'].forEach((x) => cell(hr, x, 'th')); t.append(hr);
    for (const r of w.rows) { const tr = document.createElement('tr'); r.forEach((v, i) => { const c = cell(tr, v); if (i === 3) c.className = 'st ' + String(v).replace(/\W+/g, '-'); }); t.append(tr); } box.append(t);
  });
  LOOK.panel($('tC'), 'bab'); LOOK.panel($('tE'), 'wgpu'); wgpuHud($('tE'), WGPU, () => view('WGPU'));
  const angles = $('angles'), caption = () => { angles.textContent = S.varied ? 'angles: varied' : 'angles: shared'; angles.classList.toggle('on', S.varied);
    for (const [k, t] of [['BAB', 'tC'], ['THREEJS', 'tD'], ['WGPU', 'tE'], ['XITE', 'tB']]) { let b = $(t).querySelector('.view'); if (!b) { b = document.createElement('div'); b.className = 'view'; $(t).append(b); } b.textContent = S.varied ? 'view: ' + VIEWS[k].label : "view: Blender's camera"; } };
  angles.onclick = () => { S.varied = !S.varied; try { localStorage.setItem('bz-angles', S.varied ? 'varied' : 'shared'); } catch (e) { /* per visit */ } CAM.v++; caption(); }; caption();
  mk('tE', 'capabilities', async (box) => {
    box.textContent = ''; const sec = (title, list, cls) => { const h = document.createElement('h3'); h.textContent = title; box.append(h); const ul = document.createElement('ul'); for (const [k, v] of list) { const li = document.createElement('li'); li.className = cls; const b = document.createElement('b'); b.textContent = k + ' '; li.append(b, v); ul.append(li); } box.append(ul); };
    sec('Merged upstream (hagopjay/x3d.wgpu main)', M2.WGPU_CAPS.upstream, 'up'); sec('On the hagsmac fork only, no upstream PR yet', M2.WGPU_CAPS.fork, 'fork');
    const n = document.createElement('p'); n.textContent = 'Live mini-scene per stage: not built yet. This page runs x3d-web built from hagsmac/x3d.wgpu with the splat-aware camera framing (hagopjay/x3d.wgpu#16).'; box.append(n);
  });
}

main().catch((e) => { console.error(e); $('verdict').textContent = 'error: ' + e.message; });
