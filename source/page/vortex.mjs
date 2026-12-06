// A WebGPU compute-shader vortex, graded against two theorems (witness 23).
//
// The flow: a Lamb–Oseen swirl with an axial updraft, y up,
//     u_θ(r) = Γ/(2πr)·(1 − e^(−r²/a)),   w(r) = W·e^(−r²/a),   a = r_c²
// Any steady axisymmetric field whose components depend on r alone is an exact steady solution of Euler's equations:
// the pressure p(r) balances the centripetal term, and Du/Dt = −u_θ²/r r̂ is a gradient. So, exactly:
//   Kelvin    the circulation ∮u·dl around any material loop is constant in time
//   Liouville the field is divergence-free, so the flow map's Jacobian has det J = 1 for every particle, forever
// The shader integrates a material loop (8,192 points) and probe particles that carry their own 3×3 Jacobian through
// the variational equation dJ/dt = (∇u) J, with ∇u written out analytically. RK4 must keep both theorems to f32 precision.
// Controls: forward Euler (the integrator breaks them), and a radial inflow −δ·(x, 0, z) that makes the field
// compressible (the physics breaks Liouville whatever the integrator).
// Tracers (not graded) swirl up the funnel for the eye, sepia at the bottom, full colour at the top.

const WG = 64;
export const FLOW = { G: 6, rc: 0.5, W: 1.2, top: 3.2 };

const WGSL = /* wgsl */ `
struct P { G: f32, a: f32, W: f32, dt: f32, steps: u32, euler: u32, div: f32, n: u32, nLoop: u32, nProbe: u32, top: f32, frame: u32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read_write> pos: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> jac: array<vec4f>;   // 3 columns per probe

const TAU = 6.283185307179586;
fn fr(r2: f32) -> vec2f {   // f = u_θ/r and df/d(r²), series near the axis where (1 − e)/r² cancels
  let s = r2 / p.a;
  if (s < 1e-3) { return vec2f(p.G / (TAU * p.a) * (1.0 - 0.5 * s), -p.G / (2.0 * TAU * p.a * p.a) * (1.0 - 2.0 * s / 3.0)); }
  let e = exp(-s); let f = p.G / (TAU * r2) * (1.0 - e);
  return vec2f(f, p.G / TAU * (-(1.0 - e) / (r2 * r2) + e / (p.a * r2)));
}
fn vel(x: vec3f) -> vec3f {
  let r2 = x.x * x.x + x.z * x.z; let f = fr(r2).x;
  return vec3f(-x.z * f - p.div * x.x, p.W * exp(-r2 / p.a), x.x * f - p.div * x.z);
}
fn grad(x: vec3f) -> mat3x3f {   // columns are ∂u/∂x, ∂u/∂y, ∂u/∂z; trace = −2δ (0 for the real field)
  let r2 = x.x * x.x + x.z * x.z; let q = fr(r2); let f = q.x; let fp = q.y; let e = exp(-r2 / p.a);
  let dx = vec3f(-2.0 * x.x * x.z * fp - p.div, p.W * e * (-2.0 * x.x / p.a), f + 2.0 * x.x * x.x * fp);
  let dz = vec3f(-f - 2.0 * x.z * x.z * fp, p.W * e * (-2.0 * x.z / p.a), 2.0 * x.x * x.z * fp - p.div);
  return mat3x3f(dx, vec3f(0.0), dz);
}
fn hash(n: u32) -> f32 { var x = n * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return f32((x >> 22u) ^ x) / 4294967295.0; }

@compute @workgroup_size(${WG}) fn step(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= p.n) { return; }
  var x = pos[i].xyz; let probe = i >= p.nLoop && i < p.nLoop + p.nProbe; let k = (i - p.nLoop) * 3u;
  var J = mat3x3f(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0);
  if (probe) { J = mat3x3f(jac[k].xyz, jac[k + 1u].xyz, jac[k + 2u].xyz); }
  let h = p.dt;
  for (var s = 0u; s < p.steps; s++) {
    if (p.euler == 1u) { let A = grad(x); x = x + h * vel(x); J = J + h * (A * J); continue; }
    let k1 = vel(x);                 let A1 = grad(x);                 let L1 = A1 * J;
    let k2 = vel(x + 0.5 * h * k1);  let A2 = grad(x + 0.5 * h * k1);  let L2 = A2 * (J + 0.5 * h * L1);
    let k3 = vel(x + 0.5 * h * k2);  let A3 = grad(x + 0.5 * h * k2);  let L3 = A3 * (J + 0.5 * h * L2);
    let k4 = vel(x + h * k3);        let A4 = grad(x + h * k3);        let L4 = A4 * (J + h * L3);
    x = x + h / 6.0 * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
    J = J + h / 6.0 * (L1 + 2.0 * L2 + 2.0 * L3 + L4);
  }
  // tracers that leave the funnel start again on a ring at the bottom (only tracers: the isLoop and probes never respawn)
  if (i >= p.nLoop + p.nProbe && (x.y > p.top || x.x * x.x + x.z * x.z > 9.0)) {
    let u = hash(i * 7919u + p.frame); let v = hash(i * 104729u + p.frame * 31u); let r = min(2.4, 0.65 * sqrt(-log(max(1e-6, 1.0 - u))));   // Gaussian about the core, where the updraft lives
    x = vec3f(r * cos(TAU * v), 0.02 * hash(i + p.frame * 13u), r * sin(TAU * v));
  }
  pos[i] = vec4f(x, pos[i].w);
  if (probe) { jac[k] = vec4f(J[0], 0.0); jac[k + 1u] = vec4f(J[1], 0.0); jac[k + 2u] = vec4f(J[2], 0.0); }
}

struct V { @builtin(position) p: vec4f, @location(0) c: vec4f };
// the render pass reads the particles through its own read-only binding (vertex stages cannot see read_write storage)
struct View { m: mat4x4f, px: vec4f };   // px.xy = 2 / canvas size in pixels (one pixel in NDC)
@group(0) @binding(3) var<uniform> view: View;
@group(0) @binding(4) var<storage, read> posR: array<vec4f>;
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> V {
  let q = posR[ii]; var o: V;
  let c = view.m * vec4f(q.xyz, 1.0);
  var corners = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1));
  let corner = corners[vi];
  let isLoop = ii < p.nLoop;
  let px = select(2.0, 2.4, isLoop);
  o.p = vec4f(c.xy + corner * px * 0.5 * view.px.xy * c.w, c.z, c.w);
  let t = clamp(q.y / p.top, 0.0, 1.0); let ang = atan2(q.z, q.x);
  let hue = 0.5 + 0.5 * vec3f(cos(ang), cos(ang + 2.094), cos(ang + 4.189));
  let sepia = vec3f(0.44, 0.36, 0.25);
  o.c = select(vec4f(mix(sepia, hue, smoothstep(0.1, 0.9, t)) * 0.5, 0.5), vec4f(1.0, 0.97, 0.9, 0.9), isLoop);
  if (ii >= p.nLoop && ii < p.nLoop + p.nProbe) { o.c = vec4f(0.0); }
  return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f { return vec4f(v.c.rgb * v.c.a, v.c.a); }
`;

// ---------- CPU side: the same field in float64, for the circulation integral and the reference values ----------
function vel64(x, y, z, F, div = 0) {
  const a = F.rc * F.rc, r2 = x * x + z * z, s = r2 / a, f = s < 1e-6 ? F.G / (2 * Math.PI * a) : F.G / (2 * Math.PI * r2) * (1 - Math.exp(-s));
  return [-z * f - div * x, F.W * Math.exp(-s), x * f - div * z];
}
/** ∮ u·dl over a closed polyline (midpoint rule), and the longest segment (the loop's resolution after stretching). */
export function circulation(pts, n, F, div = 0) {
  let g = 0, seg = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = pts[4 * i], ay = pts[4 * i + 1], az = pts[4 * i + 2], bx = pts[4 * j], by = pts[4 * j + 1], bz = pts[4 * j + 2];
    const u = vel64((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, F, div); g += u[0] * (bx - ax) + u[1] * (by - ay) + u[2] * (bz - az);
    seg = Math.max(seg, Math.hypot(bx - ax, by - ay, bz - az));
  }
  return { g, seg };
}
/** Stokes: the vorticity flux through the loop's starting disc, ∬ ω dA with ω = Γ/(π a)·e^(−r²/a), by a polar midpoint
 *  rule about the disc's own centre (float64). It must equal the line integral ∮ u·dl: an independent check of the instrument. */
export function vorticityFlux(F, cx, R, n = 800) {
  const a = F.rc * F.rc; let s2 = 0;
  for (let i = 0; i < n; i++) { const rho = (i + 0.5) * R / n; for (let j = 0; j < n; j++) { const t = (j + 0.5) * 2 * Math.PI / n, x = cx + rho * Math.cos(t), z = rho * Math.sin(t); s2 += F.G / (Math.PI * a) * Math.exp(-(x * x + z * z) / a) * rho; } }
  return s2 * (R / n) * (2 * Math.PI / n);
}
const det3 = (c) => c[0] * (c[5] * c[10] - c[6] * c[9]) - c[4] * (c[1] * c[10] - c[2] * c[9]) + c[8] * (c[1] * c[6] - c[2] * c[5]);

export async function makeVortex() {
  if (!navigator.gpu) throw new Error('no WebGPU in this browser');
  const adapter = await navigator.gpu.requestAdapter(); if (!adapter) throw new Error('no WebGPU adapter');
  const device = await adapter.requestDevice(), mod = device.createShaderModule({ code: WGSL });
  const info = await mod.getCompilationInfo(); const errs = info.messages.filter((m) => m.type === 'error'); if (errs.length) throw new Error('WGSL: ' + errs.map((m) => `${m.lineNum}:${m.message}`).join('; '));
  const U = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const setP = (o) => { const b = new ArrayBuffer(48), f = new Float32Array(b), u = new Uint32Array(b); f[0] = o.G; f[1] = o.rc * o.rc; f[2] = o.W; f[3] = o.dt; u[4] = o.steps; u[5] = o.euler ? 1 : 0; f[6] = o.div || 0; u[7] = o.n; u[8] = o.nLoop; u[9] = o.nProbe; f[10] = o.top; u[11] = o.frame >>> 0; device.queue.writeBuffer(U, 0, b); };
  const bgl = device.createBindGroupLayout({ entries: [
    { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
    { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
    { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }] });
  const compute = device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [bgl] }), compute: { module: mod, entryPoint: 'step' } });

  /** One graded run: a fresh loop and probes, `steps` steps of `dt`, read back; Kelvin and Liouville measured. */
  async function run({ steps = 360, dt = 1 / 120, euler = false, div = 0, nLoop = 8192, nProbe = 1024, F = FLOW } = {}) {
    const n = nLoop + nProbe, P = new Float32Array(n * 4), Jm = new Float32Array(nProbe * 12);
    const c = [0.45, 0.4, 0], R = 0.35;   // a horizontal circle beside the axis, through the core
    for (let i = 0; i < nLoop; i++) { const t = 2 * Math.PI * i / nLoop; P.set([c[0] + R * Math.cos(t), c[1], c[2] + R * Math.sin(t), 1], 4 * i); }
    let s = 12345; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < nProbe; i++) { const r = 1.2 * Math.sqrt(rnd()), t = 2 * Math.PI * rnd(); P.set([r * Math.cos(t), 0.2 + rnd(), r * Math.sin(t), 1], 4 * (nLoop + i)); Jm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], 12 * i); }
    const g0 = circulation(P, nLoop, F, div);
    const pb = device.createBuffer({ size: P.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const jb = device.createBuffer({ size: Jm.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(pb, 0, P); device.queue.writeBuffer(jb, 0, Jm);
    setP({ ...F, dt, steps, euler, div, n, nLoop, nProbe, frame: 0 });
    const bg = device.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: U } }, { binding: 1, resource: { buffer: pb } }, { binding: 2, resource: { buffer: jb } }] });
    const rp = device.createBuffer({ size: P.byteLength, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }), rj = device.createBuffer({ size: Jm.byteLength, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const t0 = performance.now(), enc = device.createCommandEncoder(), pass = enc.beginComputePass();
    pass.setPipeline(compute); pass.setBindGroup(0, bg); pass.dispatchWorkgroups(Math.ceil(n / WG)); pass.end();
    enc.copyBufferToBuffer(pb, 0, rp, 0, P.byteLength); enc.copyBufferToBuffer(jb, 0, rj, 0, Jm.byteLength); device.queue.submit([enc.finish()]);
    await rp.mapAsync(GPUMapMode.READ); await rj.mapAsync(GPUMapMode.READ); const ms = performance.now() - t0;
    const out = new Float32Array(rp.getMappedRange().slice(0)), J = new Float32Array(rj.getMappedRange().slice(0)); rp.unmap(); rj.unmap();
    for (const b of [pb, jb, rp, rj]) b.destroy();
    const g1 = circulation(out, nLoop, F, div);
    let detMax = 0; for (let i = 0; i < nProbe; i++) detMax = Math.max(detMax, Math.abs(det3(J.subarray(12 * i, 12 * i + 12)) - 1));
    let len0 = 0, len1 = 0; for (let i = 0; i < nLoop; i++) { const j = (i + 1) % nLoop; len0 += Math.hypot(P[4 * j] - P[4 * i], P[4 * j + 1] - P[4 * i + 1], P[4 * j + 2] - P[4 * i + 2]); len1 += Math.hypot(out[4 * j] - out[4 * i], out[4 * j + 1] - out[4 * i + 1], out[4 * j + 2] - out[4 * i + 2]); }
    const flux = div ? null : vorticityFlux(F, c[0], R);
    return { steps, dt, T: steps * dt, euler, div, nLoop, nProbe, ms, flux, stokes: flux === null ? null : Math.abs(g0.g - flux) / Math.abs(flux), g0: g0.g, g1: g1.g, kelvin: Math.abs(g1.g - g0.g) / Math.abs(g0.g), liouville: detMax, stretch: len1 / len0, seg: g1.seg, adapter: adapter.info ? `${adapter.info.vendor} ${adapter.info.architecture}`.trim() : '' };
  }

  /** The live twister on a canvas: tracers + the loop, stepped one frame at a time, drawn as additive glow points. */
  function show(canvas, getView) {
    const ctx = canvas.getContext('webgpu'), fmt = navigator.gpu.getPreferredCanvasFormat(); ctx.configure({ device, format: fmt, alphaMode: 'premultiplied' });
    const nLoop = 8192, nProbe = 0, nT = 131072, n = nLoop + nT, P = new Float32Array(n * 4);
    for (let i = 0; i < nLoop; i++) { const t = 2 * Math.PI * i / nLoop; P.set([0.45 + 0.35 * Math.cos(t), 0.4, 0.35 * Math.sin(t), 1], 4 * i); }
    for (let i = nLoop; i < n; i++) { const r = Math.min(2.4, 0.65 * Math.sqrt(-Math.log(1 - Math.random() * 0.999999))), t = 2 * Math.PI * Math.random(); P.set([r * Math.cos(t), FLOW.top * Math.random(), r * Math.sin(t), 1], 4 * i); }
    const pb = device.createBuffer({ size: P.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(pb, 0, P);
    const jb = device.createBuffer({ size: 48, usage: GPUBufferUsage.STORAGE });
    const VU = device.createBuffer({ size: 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const vbgl = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
      { binding: 4, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }] });
    const add = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
    const rpipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [vbgl] }), vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: fmt, blend: add }] }, primitive: { topology: 'triangle-list' } });
    const cbg = device.createBindGroup({ layout: bgl, entries: [{ binding: 0, resource: { buffer: U } }, { binding: 1, resource: { buffer: pb } }, { binding: 2, resource: { buffer: jb } }] });
    const vbg = device.createBindGroup({ layout: vbgl, entries: [{ binding: 0, resource: { buffer: U } }, { binding: 3, resource: { buffer: VU } }, { binding: 4, resource: { buffer: pb } }] });
    let frame = 0, on = true, loopAge = 0;
    const tick = () => {
      if (!on) return; requestAnimationFrame(tick);
      const W = canvas.clientWidth, H = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
      if (++loopAge > 60 * 6) { loopAge = 0; const L = new Float32Array(nLoop * 4); for (let i = 0; i < nLoop; i++) { const t = 2 * Math.PI * i / nLoop; L.set([0.45 + 0.35 * Math.cos(t), 0.4, 0.35 * Math.sin(t), canvas.height], 4 * i); } device.queue.writeBuffer(pb, 0, L); }
      device.queue.writeBuffer(VU, 0, getView(canvas.width / canvas.height)); device.queue.writeBuffer(VU, 64, new Float32Array([2 / canvas.width, 2 / canvas.height, 0, 0]));
      setP({ ...FLOW, dt: 1 / 120, steps: 2, euler: false, div: 0, n, nLoop, nProbe, frame: frame++ });
      const enc = device.createCommandEncoder(), cp = enc.beginComputePass(); cp.setPipeline(compute); cp.setBindGroup(0, cbg); cp.dispatchWorkgroups(Math.ceil(n / WG)); cp.end();
      const rp = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0.02, g: 0.02, b: 0.035, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
      rp.setPipeline(rpipe); rp.setBindGroup(0, vbg); rp.draw(6, n); rp.end(); device.queue.submit([enc.finish()]);
    };
    // w = canvas height in pixels, so a splat is ~2 px whatever the resolution
    { const B = new Float32Array(P); for (let i = 0; i < n; i++) B[4 * i + 3] = canvas.height || 600; device.queue.writeBuffer(pb, 0, B); }
    requestAnimationFrame(tick);
    return { stop() { on = false; pb.destroy(); jb.destroy(); VU.destroy(); }, particles: n };
  }
  return { run, show, device };
}

/** Column-major view-projection for the twister from the page's orbit (yaw, pitch, dist), looking at the funnel's middle. */
export function viewMatrix(CAM, aspect) {
  const t = [0, 1.5, 0], d = 3.4 * Math.min(1.4, Math.max(0.7, CAM.dist / 6)), cp = Math.cos(CAM.pitch), e = [t[0] + d * cp * Math.sin(CAM.yaw), t[1] + d * Math.sin(CAM.pitch), t[2] + d * cp * Math.cos(CAM.yaw)];
  const f = [t[0] - e[0], t[1] - e[1], t[2] - e[2]], fl = Math.hypot(...f); f.forEach((v, i) => (f[i] = v / fl));
  const up = [0, 1, 0], s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]], sl = Math.hypot(...s); s.forEach((v, i) => (s[i] = v / sl));
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const V = [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -(s[0] * e[0] + s[1] * e[1] + s[2] * e[2]), -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), f[0] * e[0] + f[1] * e[1] + f[2] * e[2], 1];
  const fov = 0.9, n = 0.05, fa = 50, k = 1 / Math.tan(fov / 2);
  const Pm = [k / aspect, 0, 0, 0, 0, k, 0, 0, 0, 0, fa / (n - fa), -1, 0, 0, (n * fa) / (n - fa), 0];
  const M = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let v = 0; for (let k2 = 0; k2 < 4; k2++) v += Pm[k2 * 4 + r] * V[c * 4 + k2]; M[c * 4 + r] = v; }
  return M;
}
