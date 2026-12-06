// Gaussian splats for the three.js tile. The x3d.threejs bridge has no GaussianSplats node, so the page draws the
// capture itself: one instanced quad per splat, the 3D covariance (from scale and rotation) projected to a 2D ellipse
// per vertex (EWA splatting, as in Kerbl et al. 2023 and antimatter15/splat), alpha-blended back to front.
// Data sits in float textures; only a sorted index buffer changes when the camera moves (16-bit counting sort).
// Colour is SH degree 0 (view-independent); higher bands are not evaluated here, and the tile footer says so.

const TW = 2048;   // texture width; rows = ceil(n / TW)
const C0 = 0.28209479177387814;

const VERT = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D tCenter, tColor, tCovA, tCovB; uniform vec2 viewport;
in vec3 position; in float aIndex;
uniform mat4 modelViewMatrix, projectionMatrix;
out vec4 vColor; out vec2 vPos;
ivec2 uv(int i) { return ivec2(i % ${TW}, i / ${TW}); }
void main() {
  int i = int(aIndex);
  vec3 c = texelFetch(tCenter, uv(i), 0).xyz;
  vec4 cam = modelViewMatrix * vec4(c, 1.0), clip = projectionMatrix * cam;
  float b = 1.2 * clip.w;
  if (cam.z > -0.05 || clip.x < -b || clip.x > b || clip.y < -b || clip.y > b) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  vec4 A = texelFetch(tCovA, uv(i), 0), B = texelFetch(tCovB, uv(i), 0);
  mat3 Vrk = mat3(A.x, A.y, A.z, A.y, A.w, B.x, A.z, B.x, B.y);
  float fx = projectionMatrix[0][0] * viewport.x * 0.5, fy = projectionMatrix[1][1] * viewport.y * 0.5, tz = -cam.z;
  mat3 J = mat3(fx / tz, 0.0, fx * cam.x / (tz * tz), 0.0, fy / tz, fy * cam.y / (tz * tz), 0.0, 0.0, 0.0);
  mat3 T = transpose(mat3(modelViewMatrix)) * J;
  mat3 cov = transpose(T) * Vrk * T;
  float d1 = cov[0][0] + 0.3, d2 = cov[1][1] + 0.3, o = cov[0][1];
  float mid = 0.5 * (d1 + d2), r = length(vec2(0.5 * (d1 - d2), o));
  float l1 = mid + r, l2 = max(mid - r, 0.1);
  vec2 dg = normalize(vec2(o, l1 - d1) + vec2(1e-9, 0.0));
  vec2 major = min(sqrt(2.0 * l1), 1024.0) * dg, minor = min(sqrt(2.0 * l2), 1024.0) * vec2(dg.y, -dg.x);
  vColor = texelFetch(tColor, uv(i), 0); vPos = position.xy;
  vec2 ndc = clip.xy / clip.w;
  gl_Position = vec4(ndc + position.x * major / viewport + position.y * minor / viewport, clip.z / clip.w, 1.0);
}`;
const FRAG = /* glsl */ `
precision highp float;
in vec4 vColor; in vec2 vPos; out vec4 fragColor;
void main() {
  float a = -dot(vPos, vPos);
  if (a < -4.0) discard;
  float alpha = exp(a) * vColor.a;
  if (alpha < 1.0 / 255.0) discard;
  fragColor = vec4(vColor.rgb, alpha);
}`;

function tex(THREE, data) {
  const t = new THREE.DataTexture(data, TW, data.length / 4 / TW, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
}

/** A THREE.Mesh drawing a decoded SPZ cloud (page/spz.mjs decodeSpz output) in the cloud's own frame. */
export function splatMesh(THREE, c) {
  const n = c.n, rows = Math.ceil(n / TW), cap = rows * TW * 4;
  const cen = new Float32Array(cap), col = new Float32Array(cap), ca = new Float32Array(cap), cb = new Float32Array(cap);
  for (let i = 0; i < n; i++) {
    const p = i * 3, q = i * 4;
    cen[q] = c.positions[p]; cen[q + 1] = c.positions[p + 1]; cen[q + 2] = c.positions[p + 2];
    for (let k = 0; k < 3; k++) col[q + k] = Math.min(1, Math.max(0, 0.5 + C0 * c.dc[p + k]));
    col[q + 3] = c.opacities[i];
    // Sigma = R S S^T R^T from the unit quaternion (x y z w) and the linear scales
    const x = c.orientations[q], y = c.orientations[q + 1], z = c.orientations[q + 2], w = c.orientations[q + 3];
    const sx = c.scales[p], sy = c.scales[p + 1], sz = c.scales[p + 2];
    const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - w * z), r02 = 2 * (x * z + w * y);
    const r10 = 2 * (x * y + w * z), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - w * x);
    const r20 = 2 * (x * z - w * y), r21 = 2 * (y * z + w * x), r22 = 1 - 2 * (x * x + y * y);
    const m00 = r00 * sx, m01 = r01 * sy, m02 = r02 * sz, m10 = r10 * sx, m11 = r11 * sy, m12 = r12 * sz, m20 = r20 * sx, m21 = r21 * sy, m22 = r22 * sz;
    ca[q] = m00 * m00 + m01 * m01 + m02 * m02; ca[q + 1] = m00 * m10 + m01 * m11 + m02 * m12; ca[q + 2] = m00 * m20 + m01 * m21 + m02 * m22;
    ca[q + 3] = m10 * m10 + m11 * m11 + m12 * m12; cb[q] = m10 * m20 + m11 * m21 + m12 * m22; cb[q + 1] = m20 * m20 + m21 * m21 + m22 * m22;
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const order = new Float32Array(n); for (let i = 0; i < n; i++) order[i] = i;
  const ia = new THREE.InstancedBufferAttribute(order, 1); ia.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aIndex', ia);
  g.instanceCount = n;
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending, side: THREE.DoubleSide,
    uniforms: { tCenter: { value: tex(THREE, cen) }, tColor: { value: tex(THREE, col) }, tCovA: { value: tex(THREE, ca) }, tCovB: { value: tex(THREE, cb) }, viewport: { value: new THREE.Vector2(1, 1) } },
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.name = 'splats'; mesh.renderOrder = 10;

  // back-to-front order for the current view: view-space depth of each centre, 16-bit counting sort
  const mv = new THREE.Matrix4(), last = new Float32Array(16), depth = new Int32Array(n), counts = new Uint32Array(65536), size = new THREE.Vector2();
  let lastSort = 0;
  mesh.sorts = 0; mesh.sortMs = 0;
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getDrawingBufferSize(size); m.uniforms.viewport.value.copy(size);
    mv.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    const e = mv.elements; let moved = false;
    for (let k = 0; k < 16; k++) if (Math.abs(e[k] - last[k]) > 1e-4) { moved = true; break; }
    const now = performance.now(); if (!moved || now - lastSort < 60) return;
    lastSort = now; last.set(e); const t0 = now;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const q = i * 4, d = e[2] * cen[q] + e[6] * cen[q + 1] + e[10] * cen[q + 2] + e[14]; depth[i] = d * 4096 | 0; if (depth[i] < lo) lo = depth[i]; if (depth[i] > hi) hi = depth[i]; }
    const sc = 65535 / Math.max(1, hi - lo); counts.fill(0);
    for (let i = 0; i < n; i++) { depth[i] = (depth[i] - lo) * sc | 0; counts[depth[i]]++; }
    // view z is negative in front of the camera: smallest (most negative) = farthest, drawn first
    for (let k = 1; k < 65536; k++) counts[k] += counts[k - 1];
    for (let i = n - 1; i >= 0; i--) order[--counts[depth[i]]] = i;
    ia.needsUpdate = true; mesh.sorts++; mesh.sortMs = performance.now() - t0;
  };
  mesh.dispose = () => { g.dispose(); m.dispose(); for (const u of ['tCenter', 'tColor', 'tCovA', 'tCovB']) m.uniforms[u].value.dispose(); };
  return mesh;
}
