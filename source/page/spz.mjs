// SPZ (versions 2 and 3) in the browser, for the engines that take splats as arrays rather than files (X_ITE's
// GaussianSplats has no url field). Same layout and arithmetic as addon/blenderizer_link/spzlite.py and x3d.wgpu's
// spz.rs: positions 24-bit fixed point, alpha, colour (SH DC), log scales, rotations (v2: x y z bytes; v3: 4-byte
// "smallest three"), then the higher SH bands. Output follows X_ITE's PLY reader: linear scales, opacity 0..1,
// raw SH DC coefficients, quaternions x y z w.

const MAGIC = 0x5053474e;

async function gunzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export async function decodeSpz(bytes) {
  const raw = await gunzip(bytes), dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const magic = dv.getUint32(0, true), version = dv.getUint32(4, true), n = dv.getUint32(8, true);
  const degree = raw[12], fbits = raw[13];
  if (magic !== MAGIC) throw new Error('not SPZ');
  if (version !== 2 && version !== 3) throw new Error(`SPZ version ${version}: 2 and 3 are read here`);
  const k = (degree + 1) ** 2 - 1, rb = version >= 3 ? 4 : 3;
  const sizes = [n * 9, n, n * 3, n * 3, n * rb, n * k * 3];
  if (16 + sizes.reduce((a, b) => a + b, 0) !== raw.length) throw new Error('SPZ body size mismatch');
  let at = 16; const part = sizes.map((s) => { const p = raw.subarray(at, at + s); at += s; return p; });
  const [pb, ab, cb, sb, qb, hb] = part, fx = 1 / (1 << fbits);

  const positions = new Float32Array(n * 3), opacities = new Float32Array(n), dc = new Float32Array(n * 3);
  const scales = new Float32Array(n * 3), orientations = new Float32Array(n * 4);
  for (let i = 0; i < n * 3; i++) {
    let v = pb[i * 3] | (pb[i * 3 + 1] << 8) | (pb[i * 3 + 2] << 16);
    if (v & 0x800000) v -= 1 << 24;
    positions[i] = v * fx;
    dc[i] = (cb[i] / 255 - 0.5) / 0.15;
    scales[i] = Math.exp(sb[i] / 16 - 10);
  }
  for (let i = 0; i < n; i++) opacities[i] = ab[i] / 255;
  if (version >= 3) {
    const r = Math.SQRT1_2 / 511;
    for (let i = 0; i < n; i++) {
      let u = (qb[i * 4] | (qb[i * 4 + 1] << 8) | (qb[i * 4 + 2] << 16) | (qb[i * 4 + 3] << 24)) >>> 0;
      const largest = u >>> 30; let ss = 0;
      for (let c = 3; c >= 0; c--) {
        if (c === largest) continue;
        const mag = u & 511, neg = (u >>> 9) & 1, v = (neg ? -1 : 1) * mag * r;
        orientations[i * 4 + c] = v; ss += v * v; u >>>= 10;
      }
      orientations[i * 4 + largest] = Math.sqrt(Math.max(0, 1 - ss));
    }
  } else {
    for (let i = 0; i < n; i++) {
      let ss = 0;
      for (let c = 0; c < 3; c++) { const v = qb[i * 3 + c] / 127.5 - 1; orientations[i * 4 + c] = v; ss += v * v; }
      orientations[i * 4 + 3] = Math.sqrt(Math.max(0, 1 - ss));
    }
  }
  // higher bands, per coefficient (X_ITE: sphericalHarmonicsDegree{d}Coef{c}, one MFVec3f each)
  const rest = [];
  for (let c = 0; c < k; c++) { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) a[i * 3 + j] = (hb[(i * k + c) * 3 + j] - 128) / 128; rest.push(a); }
  return { n, version, degree, positions, opacities, dc, scales, orientations, rest };
}

/** Fill an X_ITE GaussianSplats node (SAI wrapper) from a decoded cloud. */
export function fillXiteSplats(node, c) {
  const g = node.getValue ? node.getValue() : node;
  g.getField('positions').setValue(c.positions);
  g.getField('orientations').setValue(c.orientations);
  g.getField('scales').setValue(c.scales);
  g.getField('opacities').setValue(c.opacities);
  g.getField('sphericalHarmonicsDegree0Coef0').setValue(c.dc);
  let i = 0;
  for (let d = 1; d <= c.degree; d++) for (let k = 0; k < 2 * d + 1; k++) g.getField(`sphericalHarmonicsDegree${d}Coef${k}`).setValue(c.rest[i++]);
}
