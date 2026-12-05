// The tour: every scene, rebuilt by the real Blender (or replayed from bakes when it is down), graded by every witness and
// every failing control, into one scene × witness matrix. The matrix is the claim the demo makes, in one picture:
// "this many verdicts, this many engines, this many scenes, and each control shown able to fail".
// Each finished tour is saved by the hub (cache/tour-latest.json), so the last one can be shown without rerunning.

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const idOf = (name) => name.split(' · ')[0];
// natural order: 1, 2, 4, 4b, 4c, 4g, 4gc, 12a … with witnesses first, then their controls
const ord = (id) => { const m = id.match(/^(\d+)([a-z]*)$/) || [0, 99, id]; return +m[1] * 100 + (m[2] ? m[2].charCodeAt(0) - 96 + (m[2].length > 1 ? m[2].charCodeAt(1) / 1000 : 0) : 0); };

/** What a cell means. For a witness, pass = the engines agree; for a control, pass = the planted fault was caught. */
function tone(r) {
  if (!r) return 'none';
  if (/^SKIP|LOGGED|not graded/i.test(r.verdict)) return 'skip';
  if (r.pass) return /NEAR/.test(r.verdict) ? 'near' : 'ok';
  return 'far';
}

/** The scoreboard as HTML (every value escaped). Used by the live drawer and by the static replay. */
export function scoreboard(tour, { closable = true } = {}) {
  const sids = tour.scenes.map((s) => s.scene), ids = new Map();
  for (const s of tour.scenes) for (const r of s.rows) if (!ids.has(r.id)) ids.set(r.id, { name: r.name, control: r.control });
  const rows = [...ids.entries()].sort((a, b) => (a[1].control - b[1].control) || ord(a[0]) - ord(b[0]));
  const all = tour.scenes.flatMap((s) => s.rows), wit = all.filter((r) => !r.control && tone(r) !== 'skip'), ctl = all.filter((r) => r.control && tone(r) !== 'skip');
  const tally = (xs, t) => xs.filter((r) => tone(r) === t).length;
  const engines = new Set(); for (const r of all) for (const e of ['X_ITE', 'three.js', 'Babylon', 'x3d.wgpu', 'Blender', 'USD']) if (r.detail.includes(e)) engines.add(e);
  const cell = (s, id) => { const r = s.rows.find((x) => x.id === id); return `<td class="c ${tone(r)}" title="${r ? esc(r.name + ' — ' + r.detail) : 'not run on this scene'}">${r ? esc(r.verdict.replace(/^AGREE /, '').replace(/^caught /, '')) : '·'}</td>`; };
  const lab = tour.mode === 'live' ? `live Blender ${esc(tour.blender || '')}` : 'SIMULATED: baked presets, Blender not connected';
  return `
    <div class="tour-head"><b>Tour</b> <span class="mode ${esc(tour.mode)}">${lab}</span>
      <span class="tour-when">${esc(new Date(tour.started).toLocaleString())}${tour.finished ? ` · ${((tour.finished - tour.started) / 60000).toFixed(1)} min` : ' · running…'}</span>${closable ? '<button id="tour-x">close</button>' : ''}</div>
    <div class="tour-big">
      <div><b>${tour.scenes.length}</b><span>scenes</span></div>
      <div><b>${engines.size}</b><span>engines &amp; lanes named</span></div>
      <div><b class="${tally(wit, 'far') ? 'far' : 'ok'}">${tally(wit, 'ok') + tally(wit, 'near')}/${wit.length}</b><span>witness verdicts agree</span></div>
      <div><b class="${tally(ctl, 'far') ? 'far' : 'ok'}">${ctl.length - tally(ctl, 'far')}/${ctl.length}</b><span>planted faults caught</span></div>
    </div>
    <div class="tour-scroll"><table><thead><tr><th></th>${sids.map((s) => `<th>${esc(s)}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(([id, m]) => `<tr class="${m.control ? 'tctl' : ''}"><th title="${esc(m.name)}">${esc(m.name.length > 34 ? m.name.slice(0, 33) + '…' : m.name)}</th>${tour.scenes.map((s) => cell(s, id)).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="tour-note">Hover a cell for the witness's own numbers. Green: engines agree (witness) or the fault was caught (control). Amber: NEAR, inside a tolerance stated before the run. Grey: logged or skipped, not graded. Red: FAR, or a control MISSED. ${tour.scenes.map((s) => `${esc(s.scene)} ${(s.ms / 1000).toFixed(0)} s`).join(' · ')}</p>`;
}

export function init({ api, refresh, Referee, S, drawGraph, $ }) {
  const box = document.createElement('aside'); box.id = 'tour'; box.hidden = true; document.body.append(box);
  let tour = null, running = false;

  function draw() {
    if (!tour) { box.innerHTML = '<div class="tour-head"><b>Tour</b><button id="tour-x">close</button></div><p class="tour-note">No tour yet. Press <b>run tour</b> in the header.</p>'; $('tour-x').onclick = () => (box.hidden = true); return; }
    box.innerHTML = scoreboard(tour);
    $('tour-x').onclick = () => (box.hidden = true);
  }

  async function show() { if (!box.hidden) { box.hidden = true; return; } box.hidden = false;   // the header button toggles
    if (!tour) { const r = await api({ op: 'tour-latest' }).catch(() => null); tour = r && r.tour; } draw(); }

  async function run() {
    if (running) return; running = true; S.touring = true; $('tour-run').disabled = true; box.hidden = false;   // S.touring holds the agent's timer
    const start = S.status.scene, scenes = [...S.status.scenes];
    tour = { started: Date.now(), mode: S.status.mode, blender: S.status.version || null, scenes: [] }; draw();
    try {
      for (const sid of scenes) {
        const t0 = performance.now(); $('scene-sel').value = sid; $('verdict').textContent = `tour: building ${sid}…`;
        Referee.rows = []; Referee.draw(); let error = null;
        try {
          await api({ op: 'build', scene: sid }); drawGraph(await api({ op: 'graph' }));
          await refresh();                 // export, four engines load, witnesses
          await Referee.controls();        // the failing controls
          if (S.m4) { try { await S.m4.ribbon(); } catch { /* x3dom census is shown, not graded */ } }
          try { await api({ op: 'replay-save', stamp: tour.started, scene: sid, x3d: S.doc, shot: S.shot }); } catch (e) { console.warn('replay-save', sid, e); }   // for the static replay
        } catch (e) { error = String(e && e.message || e).slice(0, 300); console.warn('tour', sid, e); }
        // a scene that throws is a red row of its own, never a silently shorter tour
        const rows = Referee.rows.map((r) => ({ id: idOf(r.name), name: r.name, verdict: String(r.verdict), pass: !!r.pass, control: !!r.control, detail: String(r.detail || '').slice(0, 600) }));
        if (error) rows.push({ id: '0', name: '0 · tour step', verdict: 'ERROR', pass: false, control: false, detail: error });
        tour.scenes.push({ scene: sid, ms: performance.now() - t0, rows, error });
        draw();
      }
      tour.finished = Date.now(); draw();
    } finally {
      try { await api({ op: 'tour-save', tour }); } catch (e) { console.warn('tour save', e); }
      S.touring = false;
      $('scene-sel').value = start; await api({ op: 'build', scene: start }); drawGraph(await api({ op: 'graph' })); await refresh();
      running = false; $('tour-run').disabled = false;
    }
  }

  $('tour-run').onclick = run; $('tour-show').onclick = show;
  return { run, show };
}
