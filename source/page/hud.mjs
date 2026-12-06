// x3d.wgpu info layer: a dense, transparent HUD over tile E. Every figure names its instrument: "viewer" numbers come from
// x3d-web's own API (stats, splat_info, sample_count, adapter, budget, losses, the load summary); "page" numbers from the
// page's requestAnimationFrame clock. Nothing here is graded; it is a window into what the engine says about itself.

const N = 180;   // samples kept for the strips (about 3 s at 60 fps)

export function wgpuHud(tile, eng, cam) {
  const h2 = tile.querySelector('h2'), btn = document.createElement('button');
  btn.className = 'tab'; btn.textContent = 'hud'; btn.title = "info layer: x3d.wgpu's own numbers, live";
  h2.append(btn);
  const cv = document.createElement('canvas'); cv.className = 'hud'; cv.hidden = true; tile.append(cv);
  const ft = new Float32Array(N), cpu = new Float32Array(N), gpu = new Float32Array(N), drawn = new Float32Array(N);
  let i = 0, last = 0, on = false, tick = 0;
  try { on = localStorage.getItem('bz-hud') === 'on'; } catch (e) { /* per visit */ }
  const set = (v) => { on = v; cv.hidden = !on; btn.classList.toggle('on', on); try { localStorage.setItem('bz-hud', on ? 'on' : 'off'); } catch (e) { /* per visit */ } };
  btn.onclick = () => set(!on); set(on);

  const loop = (t) => {
    requestAnimationFrame(loop);
    if (last) { const v = eng.v, s = v && safe(() => v.stats()); ft[i] = t - last; cpu[i] = s ? s[5] : 0; gpu[i] = s ? s[6] : -1; drawn[i] = s ? s[0] : 0; i = (i + 1) % N; }
    last = t;
    if (on && (tick++ % 6 === 0)) draw();
  };
  requestAnimationFrame(loop);

  function draw() {
    const v = eng.v, host = tile.querySelector('canvas#wgpu'); if (!v || !host) return;
    const d = Math.min(devicePixelRatio || 1, 2), W = host.clientWidth, H = host.clientHeight;
    cv.style.left = host.offsetLeft + 'px'; cv.style.top = host.offsetTop + 'px'; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); }
    const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    const s = safe(() => v.stats()) || [], sp = safe(() => v.splat_info()) || [0, 0], msaa = safe(() => v.sample_count()) || 1;
    const ad = eng.adapter ||= String(safe(() => v.adapter()) || '?').replace(/,?\s*driver\s*""/, '').replace(/\(\s*\)/, '').trim(), bud = String(safe(() => v.budget()) || '');
    const losses = String(safe(() => v.losses()) || '').split('\n').filter(Boolean);
    const sum = eng.summary || '', px = Math.round(W * d) * Math.round(H * d);
    const mean = (a) => { let k = 0, n = 0; for (const x of a) if (x > 0) { k += x; n++; } return n ? k / n : 0; };
    const ftm = mean(ft), fps = ftm ? 1000 / ftm : 0, cpum = mean(cpu), gpum = mean(gpu);
    g.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace'; g.textBaseline = 'top';

    const dc = s[0] | 0, sh = s[1] | 0, cu = s[2] | 0, tot = Math.max(1, dc + sh + cu), per = sp[0] / Math.max(1, px);
    const fpsCol = fps >= 55 ? '#4cc38a' : fps >= 30 ? '#e5b84b' : '#e5604b', c = cam();
    const wide = W >= 520, M = 6;

    // ---- top: frame-time strip (page clock) with CPU (amber) and GPU (violet, viewer) under it
    const sw = wide ? Math.min(240, W * 0.42) : W - 2 * M, sx = wide ? W - sw - M : M, sy = wide ? M : M;
    panel(g, sx, sy, sw, 70);
    big(g, sx + 8, sy + 4, fps ? fps.toFixed(0) : '–', fpsCol);
    txt(g, sx + 46, sy + 5, 'fps (page clock)', '#9b978f');
    txt(g, sx + 46, sy + 17, `frame ${ftm.toFixed(1)} · cpu ${cpum.toFixed(2)} · gpu ${gpum > 0 ? gpum.toFixed(2) : 'n/a'} ms`, '#e8e6e1');
    strip(g, sx + 6, sy + 31, sw - 12, 34, ft, i, 50, '#6cb6dc', 16.7);
    strip(g, sx + 6, sy + 31, sw - 12, 34, cpu, i, 50, '#e5b84b');
    if (gpum > 0) strip(g, sx + 6, sy + 31, sw - 12, 34, gpu, i, 50, '#c78bdc');

    // ---- who is drawing (wide: top left; narrow: under the strip)
    const ax = M, ay = wide ? M : sy + 76, aw = wide ? Math.min(230, W - sw - 3 * M) : W - 2 * M;
    panel(g, ax, ay, aw, 30);
    txt(g, ax + 6, ay + 4, clip(`${ad} · MSAA ×${msaa} · ${Math.round(W * d)}×${Math.round(H * d)}`, aw - 12), '#e8e6e1');
    txt(g, ax + 6, ay + 16, clip(bud || 'budget: everything on', aw - 12), '#9b978f');

    // ---- losses: what x3d.wgpu says it could not draw
    let ly = ay + 36;
    if (losses.length) {
      const lw = Math.min(280, W - 2 * M); panel(g, M, ly, lw, 14 + 12 * Math.min(3, losses.length));
      txt(g, M + 6, ly + 3, `could not draw (${losses.length}):`, '#e5604b');
      losses.slice(0, 3).forEach((l, k) => txt(g, M + 6, ly + 15 + 12 * k, clip(l, lw - 12), '#e5a090'));
    }

    // ---- bottom: draws, scene, splats (viewer) and the orbit seen from above (page CAM, this tile's angle)
    const bh = 62, by = H - bh - M, cw = 64, bw = W - 2 * M;
    panel(g, M, by, bw, bh);
    const tx = M + 6, colW = (bw - cw - 18) / (sp[0] && wide ? 2 : 1);
    txt(g, tx, by + 4, clip(`draws ${dc} · shared ${sh} · culled ${cu}`, colW), '#e8e6e1');
    bar(g, tx, by + 17, Math.min(colW - 6, 200), 6, [[dc, '#6cb6dc'], [sh, '#4cc38a'], [cu, '#5a5f69']], tot);
    txt(g, tx, by + 27, clip(`lights ${s[3] | 0} · particles ${(s[4] | 0).toLocaleString()}`, colW), '#9b978f');
    txt(g, tx, by + 39, clip(sum, colW), '#9b978f');
    if (sp[0]) {
      const sx2 = wide ? tx + colW + 6 : tx, sy2 = wide ? by + 4 : by + 51;
      if (wide) {
        txt(g, sx2, sy2, clip(`splats ${sp[0].toLocaleString()} · SH ${sp[1]}`, colW), '#e8e6e1');
        bar(g, sx2, sy2 + 13, Math.min(colW - 6, 200), 6, [[Math.min(per, 4), per > 1 ? '#e5b84b' : '#4cc38a']], 4);
        txt(g, sx2, sy2 + 23, `${per.toFixed(2)} splats / px`, '#9b978f');
        txt(g, sx2, sy2 + 35, 'SH bands ' + '■'.repeat(sp[1] + 1) + '□'.repeat(3 - sp[1]), '#c78bdc');
      } else txt(g, sx2, sy2, clip(`splats ${sp[0].toLocaleString()} · SH ${sp[1]} · ${per.toFixed(2)}/px`, colW), '#c78bdc');
    }
    const cx = W - M - cw / 2 - 2, cy = by + bh / 2 + 4, r = 18;
    g.strokeStyle = '#3a3f48'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    const ex = cx + r * Math.sin(c.yaw) * Math.cos(c.pitch), ey = cy + r * Math.cos(c.yaw) * Math.cos(c.pitch), ang = Math.atan2(cy - ey, cx - ex);
    g.fillStyle = '#6cb6dc33'; g.beginPath(); g.moveTo(ex, ey); g.arc(ex, ey, r * 1.4, ang - c.fov / 2, ang + c.fov / 2); g.closePath(); g.fill();
    g.strokeStyle = '#6cb6dc'; g.beginPath(); g.moveTo(ex, ey); g.lineTo(cx, cy); g.stroke();
    g.fillStyle = '#e5b84b'; g.fillRect(cx - 2, cy - 2, 4, 4);
    txt(g, W - M - cw - 6, by + 3, `d ${c.dist.toFixed(1)} · ${(c.pitch * 57.3).toFixed(0)}°`, '#9b978f');
  }
}


const clip = (s, w) => { const n = Math.max(4, Math.floor(w / 6.1)); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const safe = (f) => { try { return f(); } catch (e) { return null; } };
function panel(g, x, y, w, h) { g.fillStyle = '#0b0d11c8'; g.strokeStyle = '#ffffff14'; roundRect(g, x, y, w, h, 6); g.fill(); g.stroke(); }
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function txt(g, x, y, s, c) { g.fillStyle = c; g.fillText(s, x, y); }
function big(g, x, y, s, c) { g.save(); g.font = '600 22px ui-monospace, Menlo, monospace'; g.fillStyle = c; g.fillText(s, x, y); g.restore(); }
function bar(g, x, y, w, h, parts, total) {
  g.fillStyle = '#ffffff10'; g.fillRect(x, y, w, h); let at = x;
  for (const [v, c] of parts) { const pw = (w * Math.max(0, v)) / total; g.fillStyle = c; g.fillRect(at, y, pw, h); at += pw; }
}
function strip(g, x, y, w, h, a, head, max, c, guide) {
  if (guide) { g.strokeStyle = '#ffffff22'; g.setLineDash([2, 3]); const gy = y + h - (h * guide) / max; g.beginPath(); g.moveTo(x, gy); g.lineTo(x + w, gy); g.stroke(); g.setLineDash([]); }
  g.strokeStyle = c; g.beginPath();
  for (let k = 0; k < N; k++) { const v = a[(head + k) % N]; if (v < 0) continue; const px = x + (w * k) / (N - 1), py = y + h - (h * Math.min(v, max)) / max; k ? g.lineTo(px, py) : g.moveTo(px, py); }
  g.stroke();
}
