// The "look" panels on tiles C (Babylon) and E (x3d.wgpu): filmic tone, bloom, shadows and the rest of each engine's own
// finishing. These change how a tile LOOKS, never what it holds: the referee reads geometry, counts and interpolations
// (12a/12b, 4/4c) and Blender's own render against an off-screen X_ITE with no look at all (witness 1). The two
// witnesses that count tile E's pixels (4g, 12g) only ask whether pixels change over time, which no setting here fakes.
// Each tile's "as authored" switch turns its whole look off. Settings are kept per viewer in localStorage.

const DEF = {
  bab: { on: true, tone: 'aces', exposure: 1.0, contrast: 1.1, bloom: true, bloomWeight: 0.35, bloomThreshold: 0.7, glow: true, shadows: true, ssao: false, fxaa: true, sharpen: false, vignette: true, grain: false, chroma: false },
  wgpu: { on: true, tone: 1, exposure: 1.0, bloom: 0.25, shadows: true, headlight: -1 },
};
const load = () => { try { const s = JSON.parse(localStorage.getItem('bz-look') || '{}'); return { bab: { ...DEF.bab, ...s.bab }, wgpu: { ...DEF.wgpu, ...s.wgpu } }; } catch (e) { return structuredClone(DEF); } };
const save = () => { try { localStorage.setItem('bz-look', JSON.stringify(LOOK.s)); } catch (e) { /* private window: settings last this visit only */ } };

export const LOOK = {
  s: load(),
  bab: null, wgpu: null,   // the engine objects, set by bind()
  bind(bab, wgpu) { this.bab = bab; this.wgpu = wgpu; },

  /** Babylon: rebuild the post-process stack on the current scene and camera (a scene change disposes the old one). */
  applyBab(E = this.bab) {
    if (!E || !E.scene || !E.camera) return; const B = BABYLON, o = this.s.bab, s = E.scene, fx = (E.fx ||= {});
    for (const k of ['pipe', 'glow', 'ssao', 'shadow']) { try { fx[k] && fx[k].dispose(); } catch (e) { /* already gone with its scene */ } fx[k] = null; }
    for (const m of s.meshes) m.receiveShadows = false;
    if (!o.on) return;
    const p = (fx.pipe = new B.DefaultRenderingPipeline('look', true, s, [E.camera]));
    p.samples = 4; p.fxaaEnabled = o.fxaa;
    p.imageProcessingEnabled = true; const ip = p.imageProcessing;
    ip.toneMappingEnabled = o.tone !== 'off';
    ip.toneMappingType = { aces: B.ImageProcessingConfiguration.TONEMAPPING_ACES, neutral: B.ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL ?? B.ImageProcessingConfiguration.TONEMAPPING_STANDARD, standard: B.ImageProcessingConfiguration.TONEMAPPING_STANDARD }[o.tone] ?? B.ImageProcessingConfiguration.TONEMAPPING_ACES;
    // Gaussian splats carry baked, display-ready colour: the mesh look (exposure 2, bloom, contrast) blows them out. A scene
    // with splats keeps tone mapping and FXAA but draws at exposure 1, contrast 1, no bloom.
    const splats = s.meshes.some((m) => m.getClassName && m.getClassName() === 'GaussianSplattingMesh');
    ip.exposure = splats ? 1 : o.exposure; ip.contrast = splats ? 1 : o.contrast;
    ip.vignetteEnabled = o.vignette; ip.vignetteWeight = 1.6; ip.vignetteStretch = 0.4; ip.vignetteColor = new B.Color4(0, 0, 0, 0);
    p.bloomEnabled = o.bloom && !splats; p.bloomWeight = o.bloomWeight; p.bloomThreshold = o.bloomThreshold; p.bloomKernel = 64; p.bloomScale = 0.5;
    p.sharpenEnabled = o.sharpen; if (o.sharpen) p.sharpen.edgeAmount = 0.35;
    p.grainEnabled = o.grain; if (o.grain) { p.grain.intensity = 8; p.grain.animated = true; }
    p.chromaticAberrationEnabled = o.chroma; if (o.chroma) p.chromaticAberration.aberrationAmount = 18;
    if (o.glow) { fx.glow = new B.GlowLayer('glow', s); fx.glow.intensity = 0.6; }
    if (o.ssao && B.SSAO2RenderingPipeline && B.SSAO2RenderingPipeline.IsSupported) {
      fx.ssao = new B.SSAO2RenderingPipeline('ssao', s, { ssaoRatio: 0.5, blurRatio: 1 }, [E.camera]); fx.ssao.radius = 0.6; fx.ssao.totalStrength = 1.1; fx.ssao.samples = 16;
    }
    if (o.shadows && E.sun) {
      const sun = E.sun; sun.position = sun.direction.scale(-12); sun.autoUpdateExtends = true; sun.shadowMinZ = 0.1; sun.shadowMaxZ = 40;
      const g = (fx.shadow = new B.ShadowGenerator(2048, sun)); g.usePercentageCloserFiltering = true; g.filteringQuality = B.ShadowGenerator.QUALITY_HIGH; g.bias = 0.0008; g.normalBias = 0.01;
      for (const m of s.meshes) if (m.getTotalVertices() > 0) { g.addShadowCaster(m, false); m.receiveShadows = true; }
    }
  },

  /** x3d.wgpu: its own options (set_option); the GPU budget may still veto one, which budget() reports. */
  applyWgpu(E = this.wgpu) {
    if (!E || !E.v) return; const o = this.s.wgpu, set = (k, v) => { try { E.v.set_option(k, v); } catch (e) { console.warn('wgpu option', k, e); } };
    set('tone_map', o.on ? o.tone : 0); set('exposure', o.on ? o.exposure : 1); set('bloom', o.on ? o.bloom : 0); set('shadows', o.on && o.shadows ? 1 : 0); set('headlight', o.headlight);
  },

  /** A "look" button in the tile header and a small panel beside the picture (not over it), so the change is visible. */
  panel(tileEl, kind) {
    const h = tileEl.querySelector('h2'), btn = document.createElement('button'), box = document.createElement('div');
    btn.textContent = 'look'; btn.className = 'tab look-btn'; btn.title = kind === 'bab' ? 'Babylon post-processing: tone, bloom, shadows…' : 'x3d.wgpu options: tone map, bloom, shadows…';
    box.className = 'look'; box.hidden = true; h.append(btn); tileEl.append(box);
    btn.onclick = () => { box.hidden = !box.hidden; btn.classList.toggle('on', !box.hidden); if (!box.hidden) draw(); };
    const o = () => this.s[kind], apply = () => { save(); kind === 'bab' ? this.applyBab() : this.applyWgpu(); draw(); };
    const row = (label, el, title) => { const l = document.createElement('label'); if (title) l.title = title; l.append(el, ' ', label); return l; };
    const check = (key, label, title) => { const i = document.createElement('input'); i.type = 'checkbox'; i.checked = !!o()[key]; i.onchange = () => { o()[key] = i.checked; apply(); }; return row(label, i, title); };
    const slide = (key, label, min, max, step) => {
      const l = document.createElement('label'), i = document.createElement('input'), out = document.createElement('output');
      i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = o()[key]; out.textContent = (+o()[key]).toFixed(2);
      i.oninput = () => { out.textContent = (+i.value).toFixed(2); }; i.onchange = () => { o()[key] = +i.value; apply(); };
      l.className = 'sl'; l.append(label, out, i); return l;
    };
    const pick = (key, label, opts) => { const l = document.createElement('label'), sel = document.createElement('select'); for (const [v, t] of opts) { const op = document.createElement('option'); op.value = v; op.textContent = t; sel.append(op); } sel.value = String(o()[key]); sel.onchange = () => { o()[key] = typeof DEF[kind][key] === 'number' ? +sel.value : sel.value; apply(); }; l.className = 'sl'; l.append(label, sel); return l; };
    const draw = () => {
      box.textContent = ''; const on = o().on;
      const master = document.createElement('div'); master.className = 'look-master';
      const b1 = document.createElement('button'); b1.textContent = on ? 'look on' : 'as authored'; b1.className = on ? 'on' : ''; b1.title = 'switch between the finished look and the frame as authored (no post-processing)';
      b1.onclick = () => { o().on = !on; apply(); };
      const b2 = document.createElement('button'); b2.textContent = 'defaults'; b2.onclick = () => { this.s[kind] = structuredClone(DEF[kind]); apply(); };
      master.append(b1, b2); box.append(master);
      const body = document.createElement('div'); body.className = on ? '' : 'off';
      if (kind === 'bab') body.append(
        pick('tone', 'tone', [['aces', 'filmic (ACES)'], ['neutral', 'Khronos PBR neutral'], ['standard', 'standard'], ['off', 'off']]),
        slide('exposure', 'exposure', 0.3, 2.5, 0.05), slide('contrast', 'contrast', 0.6, 1.8, 0.05),
        check('bloom', 'bloom'), slide('bloomWeight', 'bloom weight', 0, 1.5, 0.05), slide('bloomThreshold', 'bloom threshold', 0, 1.2, 0.05),
        check('glow', 'glow layer', 'emissive surfaces glow'), check('shadows', 'sun shadows', 'PCF shadow map from the exported DirectionalLight'),
        check('ssao', 'ambient occlusion (SSAO2)', 'costs frame time'), check('fxaa', 'FXAA'), check('sharpen', 'sharpen'),
        check('vignette', 'vignette'), check('grain', 'film grain'), check('chroma', 'chromatic aberration'));
      else {
        body.append(pick('tone', 'tone map', [['1', 'ACES (filmic)'], ['2', 'AgX'], ['0', 'off']]), slide('exposure', 'exposure', 0.3, 2.5, 0.05), slide('bloom', 'bloom', 0, 1, 0.01),
          check('shadows', 'cascaded sun shadows'), pick('headlight', 'headlight', [['-1', 'as the scene says'], ['1', 'on'], ['0', 'off']]));
        const info = document.createElement('p'); info.className = 'look-info';
        try { info.textContent = this.wgpu.v.adapter() + '. Budget: ' + this.wgpu.v.budget(); } catch (e) { info.textContent = 'adapter: not reported'; }
        body.append(info);
      }
      const n = document.createElement('p'); n.className = 'look-info'; n.textContent = 'Looks only: the referee grades geometry and timing, not these pixels.'; body.append(n);
      box.append(body);
    };
  },
};
