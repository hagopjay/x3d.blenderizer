// Witness 25: the physics a library scene's own description claims, graded from its authored keyframes by
// tools/scene_laws.py (hub op 'scenelaws'), and for the pendulum scenes re-run in MuJoCo from the document's lengths and
// starting state. The grade is the claim; what the physics says beyond the claim (a drawn length that could not swing
// at the stated rate, a wave faster than real dominoes) is reported as a finding, not folded into pass/fail.
export const LAW_SCENES = new Set(['G15', 'G16', 'G19', 'G20', 'G21', 'galton-board', 'domino-galaxy', 'wave-pendulum', 'chaos-fan', 'hopf-fibration', 'life-on-a-torus', 'rubik-engine', 'kinetic-ocean', 'seven-shell-firework', 'fourier-scribe']);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '?' : v.toFixed(d));
const OR = '#e5843b', BL = '#6cb6dc', GR = '#4cc38a', GY = '#7d8592';

/** -> { pass, verdict, detail, finding } */
export function grade(r) {
  if (r.kind === 'g20-dome') {
    const rigid = r.rank === r.dof, col = r.graded ? r.agree / r.graded : 0, ok = rigid && col >= 0.95 && r.hubs > 0;
    const t0 = r.hoop_comp_max_deg, t1 = r.hoop_tens_min_deg;
    return { pass: ok, verdict: ok ? `AGREE · rigid, ${r.agree}/${r.graded} colours` : 'FAR',
      detail: `Read back from the exported tubes: ${r.hubs} hubs on a sphere of radius ${f(r.R, 3)} m, ${r.struts} struts, ${r.supports} hubs pinned on the ground ring. Fuller's omnitriangulation, graded: the rigidity matrix of the free hubs has rank ${r.rank} of ${r.dof} (${rigid ? 'no mechanism: the dome cannot move without stretching a strut' : 'a mechanism remains'}; ${r.maxwell >= 0 ? r.maxwell + ' struts more than Maxwell\'s count' : -r.maxwell + ' short of Maxwell\'s count'}). `
        + `The witness solves the truss itself (pin joints, uniform EA, each strut's weight in proportion to its length, the mean strut = 1, total ${f(r.weight, 1)}): strongest compression ${f(r.max_compression)}, strongest tension ${f(r.max_tension)} strut weights. The colours Blender drew agree with that solve on ${r.agree} of ${r.graded} struts (warm = compression; struts under 10 % of the peak not graded).`,
      finding: `Hoops: near-horizontal struts are compressed up to ${f(t0, 1)}° from the crown and in tension from ${f(t1, 1)}° down. A continuous membrane shell under its own weight turns at ${f(r.phi_membrane, 1)}° (where cos φ = 1/(1 + cos φ), i.e. cos φ = 1/golden ratio). The pinned 4-frequency truss turns ${t1 < r.phi_membrane ? 'higher' : 'lower'} than the membrane; reported, not graded, and not explained here.` };
  }
  if (r.kind === 'g15-chladni') {
    const fr = r.frac, end = fr[fr.length - 1], mid = fr[fr.length >> 1], eig = Math.abs(r.lam_mean / r.k2 - 1) < 1e-3 && r.edge_slope < 0.05;
    const ok = eig && r.whole && r.inside && end > 3 * r.uniform && end > mid && mid > fr[0];
    return { pass: ok, verdict: ok ? `AGREE · ${f(end * 100, 0)} % on the lines` : 'FAR',
      detail: `The mode the scene names, f = cos(nX)cos(mY) − cos(mX)cos(nY) with (n, m) = (${r.n}, ${r.m}), is checked as a free-edge plate mode by finite differences on a 1 cm grid: −∇²f/f = ${f(r.lam_mean, 4)} everywhere it is measured (spread ${r.lam_spread.toExponential(1)}), against π²(n² + m²)/16 = ${f(r.k2, 4)}; slope across the edges ${f(r.edge_slope * 100, 2)} % of the steepest inside${r.whole ? '' : ' (n or m is not whole: the edges are not free)'}. `
        + `The sand: ${r.grains} grains in ${r.keys} keys over ${r.cycle} s. Share within |f| < ${f(r.band, 2)} (the nodal band): ${f(fr[0] * 100, 1)} % at the start, ${f(mid * 100, 1)} % half way, ${f(end * 100, 1)} % at the end; an even spread would put ${f(r.uniform * 100, 1)} % there. ${r.inside ? 'No grain leaves the plate.' : 'Some grains left the plate.'}`,
      finding: `Model, labelled: each grain hops at random by a length in proportion to the plate's local amplitude |f| (the plate throws it), so grains stall where the plate is still. That alone gathers ${f(end / r.uniform, 1)}× the even share onto the nodal lines in ${r.cycle} s; no contact mechanics, no air.` };
  }
  if (r.kind === 'g19-tesseract') {
    const ok = r.hubs === 16 && r.edges === 32 && r.degree.length === 1 && r.degree[0] === 4 && r.edge_err < 0.005 && r.cos_max < 0.005 && r.rigid_err < 0.005;
    return { pass: ok, verdict: ok ? 'AGREE · a true 4-cube' : 'FAR',
      detail: `From the drawn 3D shadow alone: ${r.hubs} hubs, ${r.edges} tubes, every hub meeting ${r.degree.join('/')} tubes. Each hub's fourth coordinate w comes back from the projection the scene declares (p = 1.3 x / (D − w) + 1.5 ẑ, D = ${f(r.D, 2)}) and from |x|² + w² = 4, which every corner of a ±1 hypercube satisfies; the two roots are told apart by walking the edges. `
        + `In ${r.checked} of the ${r.keys} keys: every edge is 2 ± ${r.edge_err.toExponential(1)} long in 4D, every corner square to |cos| ≤ ${r.cos_max.toExponential(1)}, and each key is a rigid 4D rotation of the first to ${(r.rigid_err * 1000).toFixed(2)} mm. The turn closes every ${r.cycle} s.`, finding: null };
  }
  if (r.kind === 'g16-ripple') {
    const ok = r.rel < 1e-3 && r.rel_flat > 20 * r.rel && Math.abs(r.lam / r.lam_set - 1) < 0.01 && Math.abs(r.sep - r.sep_set) < 0.02;
    return { pass: ok, verdict: ok ? 'AGREE · two coherent sources' : 'FAR',
      detail: `A blind fit to ${r.sampled} of the ${r.points} drawn heights finds two in-phase circular sources: wavelength ${f(r.lam, 4)} m (slider ${f(r.lam_set, 3)}), separation ${f(r.sep, 4)} m (slider ${f(r.sep_set, 3)}), amplitude ${f(r.A, 4)} (slider ${f(r.A_set, 3)}); what is left over is ${r.rel.toExponential(1)} of the amplitude. The same fit without the 1/√r fall-off of 2D waves leaves ${f(r.rel_flat * 100, 0)} %: the spreading is in the surface.`,
      finding: `Between the sources the nodal lines are hyperbolas, |r₁ − r₂| = (k + ½) λ: ${r.nodal} of them for a separation of ${f(r.sep / r.lam, 2)} wavelengths.` };
  }
  if (r.kind === 'g21-harmonograph') {
    const fx = r.freqs.x, fy = r.freqs.y, rat = fx[1] / fx[0];
    const ok = Math.abs(r.damping / r.damping_set - 1) < 0.05 && Math.abs(r.dx / r.dy - 1) < 0.15 && Math.abs(rat / r.ratio_set - 1) < 0.01;
    return { pass: ok, verdict: ok ? 'AGREE · damped, two frequencies' : 'FAR',
      detail: `The pen's line, ${r.points} points (centre of each 4-point ring of the tube; time read from the pen's height). Its envelope decays at ${r.damping.toFixed(5)} per radian (slider ${r.damping_set.toFixed(4)}); x on its own ${r.dx.toFixed(5)}, y ${r.dy.toFixed(5)}: one friction for all four pendulums. Undamped and transformed, x swings at ${f(fx[0], 4)} and ${f(fx[1], 4)} (ratio ${f(rat, 4)}, slider ${f(r.ratio_set, 4)}), y at ${f(fy[0], 4)} and ${f(fy[1], 4)}.`,
      finding: `The y pendulums are tuned 0.3 % off the x ones (1.003 and 0.997 in the scene): that small mistuning is what slowly turns the figure as it shrinks.` };
  }
  if (r.kind === 'galton') {
    const ok = r.p > 0.01 && Math.abs(r.var_bin / r.var_want - 1) < 0.25 && Math.abs(r.mean_bin - r.mean_want) < 0.5;
    return { pass: ok, verdict: ok ? 'AGREE (bell curve)' : 'FAR',
      detail: `${r.balls} balls land in ${r.bins} bins: ${r.counts.join(' ')}. Against ${r.balls} × Binomial(${r.rows}, ½): χ² ${f(r.chi2)} on ${r.df} df (tails merged to ≥ 5 expected), p = ${f(r.p, 3)}; mean bin ${f(r.mean_bin)} (want ${f(r.mean_want, 1)}), variance ${f(r.var_bin)} (want n/4 = ${f(r.var_want)}).`,
      finding: r.peg_rows !== r.rows ? `The board draws ${r.peg_rows} rows of pegs and ${r.bins} bins, and the landings fit ${r.rows} fair left/right choices; ${r.peg_rows} choices would need ${r.peg_rows + 1} bins.` : null };
  }
  if (r.kind === 'hopf') {
    const ok = r.start.linked === r.start.pairs && r.mid.linked === r.mid.pairs;
    return { pass: ok, verdict: ok ? `AGREE ${r.start.linked}/${r.start.pairs} linked` : 'FAR',
      detail: `Every pair of the ${r.fibres} circles has Gauss linking number |Lk| = 1, as the fibres of the Hopf fibration must: ${r.start.linked} of ${r.start.pairs} pairs at the first key and ${r.mid.linked} of ${r.mid.pairs} half-way through the turn (exact polygon formula, Klenin & Langowski 2000, ${r.segments} segments per circle; worst |Lk| − 1 = ${r.start.worst.toExponential(1)}). Topology, not physics: the animation is a rotation of the 3-sphere, so it must never unlink a pair, and it does not.`, finding: null };
  }
  if (r.kind === 'wave-pendulum') {
    const m = r.mj, ok = r.claim_err < 1e-3 && Math.abs(m.realign_keys[0] - 60) < 0.5 && m.realign_keys[1] > 0.99;
    return { pass: ok, verdict: ok ? 'AGREE (claim) · lengths FAR' : 'FAR',
      detail: `Claim: pendulum i swings 40 + i times a minute. The ${r.n} clocks hold it to ${(r.claim_err * 100).toFixed(3)} %, and the keys realign at t = ${f(m.realign_keys[0], 1)} s (order ${f(m.realign_keys[1], 4)}). `
        + `MuJoCo (${m.engine}, hinge joints, ${m.integrator}, dt ${m.dt * 1000} ms, ${m.ms} ms) swung the drawn pendulums from the keys' amplitude ${f(r.amplitude_deg, 1)}°.`,
      finding: `The drawn lengths cannot swing at those rates: a period goes as √L, so with pendulum 0 at ${f(m.L_first, 1)} m the last one should be ${f(m.L_physical_last)} m long; it is drawn ${f(m.L_drawn_last)} m (implied g varies ${(r.g_spread * 100).toFixed(0)} % along the row). Built as drawn, MuJoCo's row never realigns (best order ${f(m.realign_mujoco[1])} in 64 s). Built with physical lengths it realigns at ${f(m.realign_physical[0], 1)} s, not 60: the keys are pure sines at the small-angle period, and at ${f(r.amplitude_deg, 1)}° a real pendulum is ${((r.small_angle_factor - 1) * 100).toFixed(2)} % slower (2K(sin A/2)/π; MuJoCo measured ${((m.period_ratio_physical - 1) * 100).toFixed(2)} %). At pendulum 0's scale g = ${f(m.g0, 0)} m/s², a ${f(m.g0 / 9.80665, 1)}× Earth model, or Earth at ${f(Math.sqrt(m.g0 / 9.80665), 2)}× speed.` };
  }
  if (r.kind === 'chaos-fan') {
    const m = r.mj, ok = r.reverse_err < 1e-3 && r.back_err < 1e-3 && r.lyap > 0 && Math.abs(r.start_sep - 2e-4) < 5e-5 && m.agree_until >= 0.6 * m.self_until;
    return { pass: ok, verdict: ok ? 'AGREE 4/4' : 'FAR',
      detail: `${r.n} double pendulums, ${r.keys} keys over ${f(r.cycle, 1)} s. Fan: neighbours start ${r.start_sep.toExponential(1)} rad apart (the claim: two ten-thousandths; the keys hold 4 decimals, so 25 % of that is rounding). Chaos: the spread grows at λ ≈ ${f(r.lyap)} /s (fit over ${r.lyap_points} keys between 1 mrad and 0.3 rad), so the fan opens to 0.3 rad after ≈ ${f(r.horizon, 1)} s. `
        + `Reversal: the second half is the first played backwards to ${r.reverse_err.toExponential(1)} rad, and every pendulum ends where it began (${r.back_err.toExponential(1)} rad). `
        + `MuJoCo: equal masses (fitted m₂/m₁ = ${f(r.mass_ratio, 4)}) on 3 m rods with g = ${f(r.g_implied, 3)} m/s² reproduce pendulum 0's keys to ${f(r.fit_rms_6s * 1000, 1)} mrad RMS over 6 s; it then follows the keys to 0.05 rad until t = ${f(m.agree_until, 1)} s, while its own twin started ${r.start_sep.toExponential(0)} rad away parts at ${f(m.self_until, 1)} s.`,
      finding: `The engines agree for as long as chaos allows and no longer: past ≈ ${f(m.self_until, 0)} s no integrator, MuJoCo's or the Director's, can be compared pendulum by pendulum, only in distribution (the same horizon witness 24 measures for G6's rock pile).` };
  }
  if (r.kind === 'domino') {
    const ok = r.arms.every((a) => a.res < 0.1);
    return { pass: ok, verdict: ok ? 'AGREE (steady wave)' : 'FAR',
      detail: `${r.arms.length} arms of ${r.arms[0].n} dominoes (height ${f(r.h, 1)} m, spacing ${f(r.d_over_h)} h). The topple front moves at a steady ${f(r.v)} m/s (each domino timed where it has turned 0.3 rad; straight-line fit residual ${r.arms.map((a) => f(a.res * 100, 1) + ' cm').join(', ')}).`,
      finding: `In units of a domino's own fall speed that is v/√(gh) = ${f(r.froude)} at Earth gravity. Real domino waves at spacings near half a height are reported at roughly 1 to 2 √(gh) (McLachlan et al. 1983; Efthimiou & Johnson 2007; a band quoted from memory, not re-checked here), so this wave runs fast for 1 m dominoes on Earth: the same picture at about ${f((r.froude / 1.5) ** 2, 1)}× gravity, or played ${f(r.froude / 1.5, 1)}× fast.` };
  }
  if (r.kind === 'life') {
    const ok = r.violations === 0 && r.closes;
    return { pass: ok, verdict: ok ? `AGREE ${r.transitions}/${r.transitions} generations` : `FAR (${r.violations} cells break the rules)`,
      detail: `Every cell's scale keys read as alive or dead at the middle of each of the ${r.gens} generations (${r.cycle / r.gens} s each) on the ${r.w} × ${r.h} torus; each generation recomputed from the one before by B3/S23 with wrap-around neighbours: ${r.violations} cells differ${r.first_bad != null ? ` (first at generation ${r.first_bad})` : ''}, including the step from generation ${r.gens - 1} back to 0, so the loop closes exactly as claimed. ${r.live0} cells alive at every generation (${r.live_min}–${r.live_max}: five gliders of five), ${r.cells_ever} of ${r.w * r.h} cells ever alive.`, finding: null };
  }
  if (r.kind === 'rubik') {
    const ok = r.cubes.every((c) => !c.bad_turns && !c.lattice_bad && !c.slot_bad && c.palindrome && c.solved && c.turns === 36);
    return { pass: ok, verdict: ok ? `AGREE ${r.cubes.length}/${r.cubes.length} cubes` : 'FAR',
      detail: r.cubes.map((c) => `${c.size}×${c.size}×${c.size} (${c.cubies} cubies): ${c.turns} turns over ${c.keys} key times, ${c.turns - c.bad_turns} of them one whole slice turned a multiple of 90° about its own axis; every key a cube rotation (${c.lattice_bad} off), no two cubies ever in one slot (${c.slot_bad}); the second 18 are the first 18 inverted in reverse: ${c.palindrome ? 'yes' : 'NO'}; solved at the end: ${c.solved ? 'yes' : 'NO'}`).join('. ') + '. Group theory, not physics: the claim "eighteen real slice turns, the same turns reversed solve them" holds move by move.', finding: null };
  }
  if (r.kind === 'ocean') {
    const ok = r.amp1_cv < 0.01 && r.amp2_cv < 0.01 && r.max_step < 1;
    return { pass: ok, verdict: ok ? 'AGREE (columns) · not one profile' : 'FAR',
      detail: `${r.columns} columns (${r.grid.join(' × ')}), ${r.keys} keys per ${r.cycle} s cycle. Each column carries the same two components, ${f(r.amp1)} m at the clock's frequency and ${f(r.amp2)} m at twice it (amplitude spread ${(r.amp1_cv * 100).toExponential(0)} % and ${(r.amp2_cv * 100).toExponential(0)} %), each delayed smoothly from column to column (largest phase step ${f(r.max_step)} rad), mirror-symmetric about the middle row: travelling fronts, bent (${f(r.front_curve_rms)} rad from the best plane).`,
      finding: `Not one wave: if every column ran one profile, the second component's phase would be twice the first's plus one constant everywhere; it strays by up to ${f(r.lock_dev)} rad, so the surface is two travelling waves at ω and 2ω with different fronts. Dispersion: at the median local wavenumber (λ ≈ ${f(r.wavelength, 1)} m, ${f(r.speed)} m/s) a deep-water wave of this period needs g ≈ ${f(r.g_deep)} m/s²; on Earth that wavelength would swing every ${f(r.period_deep_earth)} s, not ${r.cycle}.` };
  }
  if (r.kind === 'firework') {
    const ok = r.g_spread < 0.1 && r.drag_spread < 0.1 && r.rms < 0.1;
    return { pass: ok, verdict: ok ? 'AGREE (ballistic with drag)' : 'FAR',
      detail: `${r.sparks} of ${r.sparks_total} sparks have ≥ 4 keys of flight after their burst (5 per arc; the rest are fitted out). Model: ballistic with linear drag, c from the horizontal keys, then g and the launch speed from the vertical ones. One g for all: ${f(r.g)} m/s² (spread ${(r.g_spread * 100).toFixed(1)} %), drag ${f(r.drag)} /s (spread ${(r.drag_spread * 100).toFixed(1)} %), residual ${f(r.rms * 100, 1)} cm per key (worst ${f(r.rms_worst * 100, 1)} cm).`,
      finding: `The sparks fall under g ≈ ${f(r.g, 1)} m/s² (about ${f(r.g / 9.80665, 2)} Earth gravity: a slow-motion show). The ${r.shells} shells do not fly ballistically: each rises ${f(r.shell.rise, 1)} m between ${r.shell.keys_in_rise + 1} keys, a constant ${f(r.shell_v_keys, 1)} m/s for ${f(r.shell.t, 2)} s; under the sparks' own g a shell coasting to that apex would leave at ${f(r.shell_v0, 1)} m/s and take ${f(r.shell_t_ballistic, 2)} s.` };
  }
  if (r.kind === 'fourier') {
    const ok = r.closes && r.distinct && r.slerp_safe && r.chains === 3 && r.per_chain.every((n) => n === 28);
    return { pass: ok, verdict: ok ? `AGREE ${r.chains} × ${r.per_chain[0]} harmonics` : 'FAR',
      detail: `${r.arms} arms in ${r.chains} chains of ${r.per_chain.join(', ')}. Each arm turns relative to its parent; summed down the chain, the arms turn at ${r.harmonics.join(', ')} times the ${r.cycle} s base frequency (whole numbers to ${r.harm_err.toExponential(0)}): a Fourier series of 28 distinct harmonics (the constant term is the fixed base), so every tip closes its letter exactly once a cycle. Keys step at most ${f(r.max_key_step)} rad, under π: an OrientationInterpolator takes the short way round, so a larger step would turn the arm the wrong way, and none does (the 15-turn arm is written with 61 keys for that reason).`, finding: null };
  }
  return { pass: false, verdict: 'n/a', detail: 'no physics model for this scene', finding: null };
}

function canvas(W = 520, H = 150) { const cv = document.createElement('canvas'); cv.width = W * 2; cv.height = H * 2; cv.className = 'xechart'; cv.style.width = W + 'px'; const g = cv.getContext('2d'); g.scale(2, 2); g.fillStyle = '#101317'; g.fillRect(0, 0, W, H); g.font = '9px system-ui'; return [cv, g, W, H]; }
function lines(g, W, H, xs, series, { lo, hi, log, xlab }) {
  const x0 = Math.min(...xs), x1 = Math.max(...xs), X = (v) => 40 + (W - 50) * (v - x0) / (x1 - x0 || 1);
  const tr = (v) => (log ? Math.log10(Math.max(v, 10 ** lo)) : v), Y = (v) => 18 + (H - 34) * (hi - tr(v)) / (hi - lo);
  g.strokeStyle = '#232830'; g.fillStyle = GY;
  const ticks = log ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : [lo, (lo + hi) / 2, hi];
  for (const e of ticks) { const v = log ? 10 ** e : e; g.beginPath(); g.moveTo(40, Y(v)); g.lineTo(W - 10, Y(v)); g.stroke(); g.fillText(log ? (e === 0 ? '1' : '1e' + e) : String(+e.toFixed(2)), 4, Y(v) + 3); }
  for (const [ys, col] of series) { g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); ys.forEach((v, k) => (k ? g.lineTo(X(xs[k]), Y(v)) : g.moveTo(X(xs[k]), Y(v)))); g.stroke(); }
  g.fillStyle = GY; g.fillText(`${+x0.toFixed(1)}`, 40, H - 4); g.fillText(`${+x1.toFixed(1)} ${xlab}`, W - 50, H - 4);
  return { X, Y };
}
const legend = (g, items) => { let x = 48; g.fillStyle = '#101317'; g.fillRect(40, 0, 480, 13); for (const [t, c] of items) { g.fillStyle = c; g.fillText(t, x, 10); x += g.measureText(t).width + 16; } };

export function chart(r) {
  if (r.kind === 'wave-pendulum') {
    const [cv, g, W, H] = canvas(); const c = r.curve, i0 = c.t.findIndex((v) => v >= 54), cut = (a) => a.slice(i0);   // the realignment window
    const { X, Y } = lines(g, W, H, cut(c.t), [[cut(c.physical), GR], [cut(c.mujoco), '#c0504d'], [cut(c.keys), OR]], { lo: 0, hi: 1, xlab: 's' });
    for (const [[t], col] of [[r.mj.realign_keys, OR], [r.mj.realign_physical, GR]]) { g.fillStyle = col; g.fillText(`${t.toFixed(1)} s`, X(t) - 12, Y(1) + 22 + (col === GR ? 10 : 0)); }
    legend(g, [['keys: how aligned the row is (1 = all in phase)', OR], ['MuJoCo, physical lengths', GR], ['MuJoCo, lengths as drawn', '#c0504d']], H); return cv;
  }
  if (r.kind === 'chaos-fan') {
    const [cv, g, W, H] = canvas(); const c = r.curve;
    lines(g, W, H, c.t, [[c.mj_vs_self, BL], [c.mj_vs_keys, GR], [c.fan, OR]], { lo: -5, hi: 1, log: true, xlab: 's' });
    legend(g, [['keys: neighbour spread (rad)', OR], ['MuJoCo vs the keys', GR], ['MuJoCo vs its 2e-4 twin', BL]], H); return cv;
  }
  if (r.kind === 'galton') {
    const [cv, g, W, H] = canvas(); const n = r.counts.length, top = Math.max(...r.counts, ...r.expected) * 1.1, bw = (W - 60) / n;
    r.counts.forEach((v, i) => { g.fillStyle = OR; const h = (H - 34) * v / top; g.fillRect(44 + i * bw + 2, H - 22 - h, bw - 4, h); });
    g.fillStyle = BL; r.expected.forEach((v, i) => { const y = H - 22 - (H - 34) * v / top; g.beginPath(); g.arc(44 + i * bw + bw / 2, y, 2.5, 0, 7); g.fill(); });
    legend(g, [['balls per bin (the keys)', OR], [`expected, Binomial(${r.rows}, ½)`, BL]]); return cv;
  }
  if (r.kind === 'g15-chladni') {
    const [cv, g, W, H] = canvas(); const t = r.frac.map((_, i) => i * r.cycle / (r.frac.length - 1));
    lines(g, W, H, t, [[r.frac.map(() => r.uniform), GY], [r.frac, OR]], { lo: 0, hi: 1, xlab: 's' });
    legend(g, [['share of the sand on the nodal lines', OR], ['an even spread', GY]]); return cv;
  }
  if (r.kind === 'domino') {
    const [cv, g, W, H] = canvas(); g.fillStyle = GY;
    g.fillText(`steady front: ${f(r.v)} m/s  ·  v/√(gh) = ${f(r.froude)}  ·  real dominoes ≈ 1–2 (literature band, from memory)`, 44, 30);
    const X = (v) => 44 + (W - 80) * v / 4, y0 = 70; g.strokeStyle = '#232830'; g.beginPath(); g.moveTo(44, y0); g.lineTo(W - 36, y0); g.stroke();
    for (const [v, c, t] of [[1, GY, '1'], [2, GY, '2'], [r.froude, OR, 'this scene']]) { g.fillStyle = c; g.beginPath(); g.arc(X(v), y0, 4, 0, 7); g.fill(); g.fillText(t, X(v) - 8, y0 + 16); }
    g.fillStyle = 'rgba(108,182,220,0.25)'; g.fillRect(X(1), y0 - 6, X(2) - X(1), 12); return cv;
  }
  return null;
}

export function panel(box, name, r, ctl) {
  box.textContent = ''; box.hidden = false;
  const gr = grade(r);
  box.append(el('h3', null, `Scene physics · ${name} (witness 25)`));
  const v = el('div', 'note'); v.append(el('b', gr.pass ? 'y' : 'n', gr.verdict + '  '), document.createTextNode(gr.detail)); box.append(v);
  const cv = chart(r); if (cv) box.append(cv);
  if (gr.finding) { const fnd = el('div', 'note finding'); fnd.append(el('b', 'm', 'Finding  '), document.createTextNode(gr.finding)); box.append(fnd); }
  if (ctl) box.append(el('div', 'note', `Control 25c (${ctl.what}): ${ctl.caught ? 'caught' : 'MISSED'} (${ctl.verdict}).`));
  if (r.key && /wave|chaos/.test(r.kind)) { const a = el('a', null, 'MJCF'); a.href = '/api/mjcf25/' + r.key; a.target = '_blank'; const n = el('div', 'note', 'The MuJoCo model this ran: '); n.append(a); box.append(n); }
}

// ---- witness 26: the same pendulums as a UsdPhysics twin, read back by OpenUSD's own physics parser, run in MuJoCo ----
export const TWIN_SCENES = new Set(['wave-pendulum', 'chaos-fan']);
export function gradeTwin(r) {
  const u = r.usd, run = r.run, want = u.bodyCount, parsedOk = u.parsed.RigidBody === want && u.parsed.RevoluteJoint === u.jointCount && u.parsed.Scene === 1;
  const usdOk = parsedOk && u.errors.length === 0 && u.frames_meet < 1e-5 && run.planar;
  let simOk, sim;
  if (r.name === 'wave-pendulum') { simOk = run.period_diff < 1e-4 && Math.abs(run.realign[1] - r.ref.realign[1]) < 0.01; sim = `every period within ${(run.period_diff * 100).toExponential(1)} % of witness 25's own MuJoCo run, best realignment ${run.realign[1].toFixed(3)} (witness 25: ${r.ref.realign[1].toFixed(3)}), released from ${run.start_deg.toFixed(1)}° at rest`; }
  else { simOk = Math.abs(run.agree_until - r.ref.agree_until) <= 0.2 && Math.abs(run.lyap / r.ref.lyap - 1) < 0.05; sim = `pendulum 0 follows the keys to 0.05 rad until ${run.agree_until.toFixed(1)} s (witness 25: ${r.ref.agree_until.toFixed(1)} s); the twin's own fan grows at λ ${run.lyap.toFixed(3)} /s (keys: ${r.ref.lyap.toFixed(3)}); m₂/m₁ ${run.mass_ratio.toFixed(4)}, fan ${run.start_sep.toExponential(1)} rad, all read from USD`; }
  const ok = usdOk && simOk;
  return { pass: ok, verdict: ok ? 'AGREE 2/2' : 'FAR ' + [usdOk ? '' : 'usd', simOk ? '' : 'sim'].filter(Boolean).join(' '),
    detail: `pxr wrote ${r.twin} over x3d.nVidia's stage (the stage file untouched): a PhysicsScene (g ${run.g.toFixed(3)} m/s²), RigidBodyAPI + MassAPI on ${want} bodies, ${u.jointCount} PhysicsRevoluteJoints about Z, each body's start pose as a default stronger than the keys (${u.write_ms} ms). `
      + `Read back from the saved file by OpenUSD ${u.usd}'s own physics parser (${u.parser}): ${Object.entries(u.parsed).map(([k, v]) => `${v} ${k}`).join(', ')}; joint frames meet to ${u.frames_meet.toExponential(1)} m; ${u.validators} validators, ${u.errors.length} errors${u.errors.length ? ': ' + u.errors[0] : ''}. `
      + `MuJoCo built only from what the parser returned (${run.chains} chains, ${run.links} hinges, ${run.ms} ms): ${sim}. What this does not show: PhysX or Isaac Sim running the layer (not run here).` };
}
export function twinPanel(box, r, ctl) {
  const gr = gradeTwin(r), d = el('div', 'note twin');
  d.append(el('b', gr.pass ? 'y' : 'n', 'UsdPhysics twin (witness 26): ' + gr.verdict + '  '), document.createTextNode(gr.detail + ' '));
  const a = el('a', null, 'the twin layer (.usda)'); a.href = '/api/usdlayer/' + r.twin; a.target = '_blank'; d.append(a);
  if (ctl) d.append(document.createTextNode(` · Control 26c (one joint pivot moved 5 cm in the USD): ${ctl.caught ? 'caught' : 'MISSED'} (${ctl.verdict}).`));
  box.querySelector('.twin')?.remove(); box.append(d);
}

// ---- witness 27: G20's six-strut tensegrity as a UsdPhysics twin (rigid halves, prismatic drive as the strut's force
// gauge, distance joints as cables), read back by OpenUSD's parser, run in MuJoCo: hold (no gravity) and drop ----
export function gradeTeg(r) {
  const u = r.usd, run = r.run, h = run.hold, d = run.drop, sq = run.sqrt6;
  const parsedOk = u.parsed.RigidBody === 12 && u.parsed.PrismaticJoint === 6 && u.parsed.DistanceJoint === 24 && u.errors.length === 0;
  const statics = run.self_stress_dim === 1 && run.q_strut.every((q) => Math.abs(q + 1.5) < 1e-3);
  const hold = h.drift_mm < 3 && Math.abs(h.ratio / sq - 1) < 0.01;
  const ok = parsedOk && statics && hold;
  return { pass: ok, verdict: ok ? 'AGREE 3/3' : 'FAR ' + [parsedOk ? '' : 'usd', statics ? '' : 'statics', hold ? '' : 'hold'].filter(Boolean).join(' '),
    detail: `pxr wrote ${r.twin} over x3d.nVidia's stage of Blender's export (stage untouched), finding everything itself: 12 half-struts by DEF, their nodes from their own frames, the cables as the 24 node pairs at one length. Authored in standard UsdPhysics: RigidBodyAPI + MassAPI + CollisionAPI on each half (${run.mass / 12} kg), a PrismaticJoint with a linear DriveAPI inside each strut (k ${(run.k_strut / 1000).toFixed(0)} kN/m: the strut's own force gauge), a DistanceJoint per cable (maxDistance = rest length, ${r.spec.tension} N prestress; spring k ${run.k_cable} N/m in PhysX's PhysxPhysicsDistanceJointAPI attributes, authored by name, not validated here), a ground. `
      + `OpenUSD ${u.usd}'s parser read back ${Object.entries(u.parsed).map(([k, v]) => `${v} ${k}`).join(', ')}; ${u.validators} validators, ${u.errors.length} errors. `
      + `Statics (numpy, from the parsed nodes): the equilibrium matrix has ${run.self_stress_dim} self-stress state, every strut at force density ${run.q_strut[0].toFixed(4)} × the cables' (exact: −3/2), so a strut carries √6 = ${sq.toFixed(5)} × a cable's tension. `
      + `MuJoCo ${run.engine.split(' ')[1]} built only from the parse (capsules, slide joints with the drive's stiffness, tension-only spatial tendons: springlength "0 rest"), 2 s without gravity: nodes drift ${h.drift_mm.toFixed(2)} mm; cables at ${h.tension[0].toFixed(2)}–${h.tension[1].toFixed(2)} N, the strut gauges at ${h.compression[0].toFixed(2)}–${h.compression[1].toFixed(2)} N: ratio ${h.ratio.toFixed(5)} (√6 ${sq.toFixed(5)}).` };
}
export function tegPanel(box, r, ctl) {
  const gr = gradeTeg(r), d = el('div', 'note twin'), dr = r.run.drop;
  d.append(el('b', gr.pass ? 'y' : 'n', 'Tensegrity twin (witness 27): ' + gr.verdict + '  '), document.createTextNode(gr.detail + ' '));
  for (const [t, href] of [['the twin layer (.usda)', '/api/usdlayer/' + r.twin], ['MJCF', r.mjcf]]) { const a = el('a', null, t); a.href = href; a.target = '_blank'; d.append(a, document.createTextNode(' ')); }
  if (ctl) d.append(document.createTextNode(` · Control 27c (one cable's rest length 8 % short in the USD): ${ctl.caught ? 'caught' : 'MISSED'} (${ctl.verdict}).`));
  box.querySelector('.twin')?.remove(); box.append(d);
  const [cv, g, W, H] = canvas(); const tr = dr.trace, top = Math.max(...tr.tmax, ...tr.cmax) * 1.05;
  lines(g, W, H, tr.t, [[tr.cmax.map((v) => v / top), OR], [tr.tmax.map((v) => v / top), BL], [tr.tmin.map((v) => v / top), GY], [tr.h.map((v) => v / Math.max(...tr.h)), GR]], { lo: 0, hi: 1, xlab: 's' });
  legend(g, [[`strut force (peak ${dr.peak_compression.toFixed(0)} N)`, OR], [`most taut cable (${dr.peak_tension.toFixed(0)} N)`, BL], ['slackest cable', GY], ['height of the centre', GR]]);
  const n = el('div', 'note'); n.append(el('b', 'm', 'Drop (simulation, MuJoCo)  '), document.createTextNode(`From the stage's pose (centre ${dr.start_h.toFixed(2)} m up), the parsed gravity on: it lands and comes to rest ${dr.rests_on_cable_triangle ? 'on one of its eight cable triangles' : 'not on a cable triangle'}, centre at ${dr.rest_h.toFixed(2)} m${dr.settle_s ? `, still after ${dr.settle_s.toFixed(1)} s` : ''}. Peak cable tension ${(dr.peak_tension / r.spec.tension).toFixed(1)}× the prestress; at impact the slackest cable reads ${dr.min_tension.toFixed(0)} N (${dr.min_tension <= 0 ? 'it goes slack, and the structure still holds' : 'none goes slack'}); struts shorten at most ${(dr.strut_strain_max * 100).toFixed(3)} %. ${dr.slack_cables_at_rest} cables slack at rest. What this does not show: PhysX or Isaac Sim running the layer.`));
  box.append(cv, n);
}
