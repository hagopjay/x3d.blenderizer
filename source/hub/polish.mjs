// A presentation layer for library scenes, kept apart from the authored files (which stay byte for byte as the Polys
// Director wrote them). Each entry takes the expanded X3D and returns it with additions, every added node DEF'd
// POLISH_*, and a list of what it added, which the library card shows. Cameras here override library/index.json (the user prefers the better view: 2026-12-06). Known variance: Blender's link
// frames an overridden camera a little differently from the page, so witness 1 may read FAR on these scenes.
// Witness 1 (exporter honesty) leaves out POLISH_STARS (a PointSet: Blender's Workbench shot draws no points) and Fog
// (its unlit probe has no atmosphere); everything else here is geometry and light that every engine and Blender get.

// deterministic stars: an LCG, so every engine and every reload get the same sky
function stars(n, r, seed = 7) {
  let s = seed >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const P = [], C = [];
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, t = rnd() * 2 * Math.PI, q = Math.sqrt(1 - u * u), b = 0.45 + 0.55 * rnd() ** 3, warm = rnd();
    P.push([q * Math.cos(t) * r, u * r, q * Math.sin(t) * r].map((v) => v.toFixed(1)).join(' '));
    C.push((warm < 0.2 ? [b, b * 0.85, b * 0.7] : warm > 0.85 ? [b * 0.75, b * 0.85, b] : [b, b, b]).map((v) => v.toFixed(2)).join(' '));
  }
  return `<Shape DEF="POLISH_STARS"><PointSet><Coordinate point="${P.join(', ')}"/><Color color="${C.join(', ')}"/></PointSet></Shape>`;
}

// a flat ring (annulus) as faces, so Blender's importer and shot draw it too (a line set would be invisible there)
function ring(R, w, seg = 160) {
  const P = [], I = [];
  for (let k = 0; k < seg; k++) { const a = (2 * Math.PI * k) / seg; for (const rr of [R - w / 2, R + w / 2]) P.push(`${(rr * Math.cos(a)).toFixed(3)} 0 ${(rr * Math.sin(a)).toFixed(3)}`); }
  for (let k = 0; k < seg; k++) { const a = 2 * k, b = 2 * ((k + 1) % seg); I.push(`${a} ${b} ${b + 1} ${a + 1} -1`); }
  return `<IndexedFaceSet solid="false" coordIndex="${I.join(' ')}"><Coordinate point="${P.join(', ')}"/></IndexedFaceSet>`;
}

export const POLISH = {
  'clockwork-city': {
    cam: { dist: 30, pitch: 0.42, yaw: 0.4 },
    apply(x) {
      let n = 0;
      const y = x.replace(/<Material diffuseColor="1 1 0.8" emissiveColor="0.5 0.5 0.35" transparency="0.75"\/>(<\/Appearance><Cone )/g, (m, z) => (n++, `<Material diffuseColor="0 0 0" emissiveColor="1 0.97 0.72" transparency="0.68"/>${z}`))
        .replace(/(<DirectionalLight [^>]*\/>)/, '$1<DirectionalLight DEF="POLISH_RIM" direction="0.6 -0.3 0.7" color="0.55 0.5 1" intensity="0.45"/><Fog DEF="POLISH_FOG" color="0.02 0.02 0.06" visibilityRange="160" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: [`${n} searchlights as glowing beams (emissive only, transparency 0.68)`, 'night haze (Fog, 160 m)', 'a violet rim light', 'camera turned for depth'] };
    },
  },
  murmuration: {
    cam: { dist: 33, pitch: 0.1, yaw: 0.12 },
    apply(x) {
      // a sunset sky (gradient to an orange horizon), the key light low from the sun at (-6, 9, -30), warm haze
      const y = x.replace(/<Background skyColor="[^"]*"\/>/, '<Background DEF="POLISH_SKY" skyAngle="0.9 1.3 1.5 1.5708" skyColor="0.10 0.06 0.16 0.32 0.13 0.25 0.78 0.32 0.22 1.0 0.62 0.30 0.98 0.72 0.42" groundAngle="1.5708" groundColor="0.62 0.34 0.25 0.5 0.28 0.22"/>')
        .replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.35" color="0.75 0.7 0.9"/><DirectionalLight DEF="POLISH_SUN" direction="0.19 -0.28 0.94" color="1 0.66 0.38" intensity="1.1"/><Fog DEF="POLISH_FOG" color="0.78 0.42 0.3" visibilityRange="95" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: ['a sunset sky, purple to an orange horizon', 'the key light low and warm from the sun', 'warm haze (Fog, 95 m)', 'camera pulled back'] };
    },
  },
  'gear-cathedral': {
    cam: { dist: 22, pitch: 0.16, yaw: 0.5 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.45"/><DirectionalLight DEF="POLISH_RAKE" direction="0.85 -0.25 -0.45" color="1 0.8 0.55" intensity="1.0"/><PointLight DEF="POLISH_LAMP" location="-6 4 6" color="1 0.75 0.45" intensity="0.6" radius="40"/>');
      return { x3d: y, added: ['a raking warm light across the teeth', 'a lamp in front, left', 'camera at three-quarters so the gears show their thickness'] };
    },
  },
  'dyson-swarm': {
    cam: { dist: 32, pitch: 0.28, yaw: 0.35 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.25"/>')
        .replace(/(<Transform DEF="Star")/, `<PointLight DEF="POLISH_STARLIGHT" location="0 0 0" color="1 0.78 0.5" intensity="1.8" ambientIntensity="0.08" radius="300" attenuation="1 0 0"/>${stars(1600, 90, 11)}$1`);
      return { x3d: y, added: ['the star lights the swarm (warm PointLight; the authored DirectionalLight dimmed to 0.25)', '1,600 background stars', 'camera pulled out of the swarm, turned a quarter'] };
    },
  },
  'robot-factory': {
    cam: { dist: 24, pitch: 0.42, yaw: 0.55 },
    apply(x) {
      const y = x.replace(/(<DirectionalLight [^>]*\/>)/, '$1<DirectionalLight DEF="POLISH_FILL" direction="0.7 -0.35 -0.6" color="0.6 0.75 1" intensity="0.45"/><PointLight DEF="POLISH_LAMP" location="0 9 0" color="1 0.85 0.6" intensity="0.8" radius="40"/><Fog DEF="POLISH_FOG" color="0.03 0.035 0.05" visibilityRange="70" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: ['a cool fill from the windows', 'a warm hall lamp overhead', 'shop-floor haze (Fog, the background colour, 70 m)', 'camera at a three-quarter view from above'] };
    },
  },
  'spiral-galaxy': {
    cam: { dist: 38, pitch: 0.62, yaw: 0.3 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.35"/><PointLight DEF="POLISH_CORE" location="0 0 0" color="1 0.85 0.65" intensity="1.4" ambientIntensity="0.05" radius="200" attenuation="1 0 0"/>' + stars(2200, 95, 23));
      return { x3d: y, added: ['the core lights the worlds (PointLight; the DirectionalLight dimmed to 0.35)', '2,200 background stars', 'camera higher and turned, so the arms read as a spiral'] };
    },
  },
  'grand-orrery': {
    cam: { dist: 25, pitch: 0.42 },
    apply(x) {
      const radii = [...x.matchAll(/<Transform DEF="Orbit\d+"><Transform rotation="[^"]*"><Transform translation="([\d.]+) 0 0">/g)].map((m) => +m[1]);
      const rings = radii.map((R, i) => `<Shape DEF="POLISH_ORBIT${i}"><Appearance><Material diffuseColor="0.16 0.2 0.3" emissiveColor="0.16 0.2 0.3" transparency="0.35"/></Appearance>${ring(R, 0.035)}</Shape>`).join('');
      // the Sun is the light: a PointLight at its centre (planets get a day and a night side); the authored
      // DirectionalLight is dimmed to a faint fill rather than removed, so nothing goes fully black
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.12"/>')
        .replace(/(<Transform DEF="Sun">)/, `<PointLight DEF="POLISH_SUNLIGHT" location="0 0 0" intensity="1.6" ambientIntensity="0.06" radius="400" attenuation="1 0 0"/>${stars(1800, 70)}${rings}$1`);
      return { x3d: y, added: ['the Sun as a PointLight (the authored DirectionalLight dimmed to 0.12)', `${radii.length} orbit rings at the planets' own radii`, '1,800 stars (PointSet, fixed seed)'] };
    },
  },
  'living-reef': {
    cam: { dist: 21, pitch: 0.2, target: [0, 3.4, -0.6] },
    apply(x) {
      const y = x.replace(/(<DirectionalLight [^>]*\/>)/, '$1<DirectionalLight DEF="POLISH_SURFACE" direction="0.25 -1 0.15" color="0.55 0.82 1" intensity="0.45"/><Fog DEF="POLISH_FOG" color="0.02 0.13 0.2" visibilityRange="46" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: ['underwater haze (Fog, the background colour, 46 m)', 'a cool light from the surface'] };
    },
  },
  'galton-board': {
    cam: { dist: 26, pitch: 0.06, yaw: 0.24, target: [0, 1.0, 0] },
    apply(x) {
      const y = x.replace('<Material diffuseColor="0.09 0.08 0.13"/>', '<Material DEF="POLISH_BOARD" diffuseColor="0.03 0.028 0.05" specularColor="0.06 0.06 0.08" shininess="0.2"/>')
        .replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.6"/><DirectionalLight DEF="POLISH_KEY" direction="0.45 -0.55 -0.7" color="1 0.85 0.65" intensity="0.75"/><PointLight DEF="POLISH_LAMP" location="0 11 6" color="1 0.9 0.75" intensity="0.7" radius="40"/>');
      return { x3d: y, added: ['the backboard darker, with a soft sheen, so the balls and the bell curve stand out', 'a warm key from upper right and a lamp over the funnel', 'camera pulled back (the funnel was cut off) and turned a little, so the board has depth'] };
    },
  },
  'domino-galaxy': {
    cam: { dist: 17.5, pitch: 0.6, yaw: 0.55 },
    apply(x) {
      const y = x.replace('<Material diffuseColor="0.12 0.12 0.16"/>', '<Material DEF="POLISH_TABLE" diffuseColor="0.045 0.045 0.06" specularColor="0.15 0.15 0.18" shininess="0.5"/>')
        .replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.55"/><PointLight DEF="POLISH_CORE" location="0 3.5 0" color="1 0.6 0.3" intensity="0.9" radius="16"/><DirectionalLight DEF="POLISH_RIM" direction="-0.5 -0.35 0.8" color="0.55 0.6 1" intensity="0.45"/>');
      return { x3d: y, added: ['a dark polished table, so the spiral is the brightest thing', 'a warm light over the push ball at the centre', 'a cool rim light', 'camera lower and closer, a three-quarter view down the arms'] };
    },
  },
  'wave-pendulum': {
    cam: { dist: 23, pitch: 0.3, yaw: 0.32, target: [0, -2.2, -1.2] },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.6"/><DirectionalLight DEF="POLISH_KEY" direction="0.7 -0.5 -0.5" color="1 0.85 0.65" intensity="0.6"/><DirectionalLight DEF="POLISH_RIM" direction="-0.6 -0.2 0.75" color="0.5 0.6 1" intensity="0.4"/>');
      return { x3d: y, added: ['a warm key and a cool rim light', 'camera down the line of pendulums, where the travelling wave and the braids read best'] };
    },
  },
  'chaos-fan': {
    cam: { dist: 16, pitch: 0.06 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, `<DirectionalLight direction="$1" intensity="0.7"/><PointLight DEF="POLISH_PIVOT" location="0 0.6 2" color="1 0.92 0.8" intensity="0.6" radius="14"/>${stars(1400, 60, 5)}`);
      return { x3d: y, added: ['1,400 background stars', 'a soft light at the pivot'] };
    },
  },
  'hopf-fibration': {
    cam: { dist: 11.2, pitch: 0.42, yaw: 0.3 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, `<DirectionalLight direction="$1"/><DirectionalLight DEF="POLISH_RIM" direction="0.5 0.2 0.85" color="0.6 0.7 1" intensity="0.45"/>${stars(1800, 60, 13)}`);
      return { x3d: y, added: ['1,800 background stars', 'a cool rim light from behind', 'camera closer and turned, so the linked circles fill the frame'] };
    },
  },
  'life-on-a-torus': {
    cam: { dist: 27, pitch: 0.78, yaw: 0.25 },
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, `<DirectionalLight direction="$1" intensity="0.55"/><DirectionalLight DEF="POLISH_KEY" direction="0.5 -0.6 -0.6" color="1 0.86 0.7" intensity="0.6"/><DirectionalLight DEF="POLISH_RIM" direction="-0.3 -0.2 0.95" color="0.5 0.6 1" intensity="0.45"/>${stars(1500, 70, 31)}`);
      return { x3d: y, added: ['camera pulled back: the whole doughnut and all five gliders in frame', 'a warm key and a cool rim light', '1,500 background stars'] };
    },
  },
  'rubik-engine': {
    cam: {},   // the authored view frames the three cubes best (a higher camera tried 2026-12-06 shrank them)
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.6"/><DirectionalLight DEF="POLISH_KEY" direction="0.55 -0.6 -0.55" color="1 0.9 0.78" intensity="0.55"/><PointLight DEF="POLISH_LAMP" location="0 9 6" color="1 0.92 0.8" intensity="0.5" radius="40"/>');
      return { x3d: y, added: ['a warm key and a lamp above the table'] };
    },
  },
  'kinetic-ocean': {
    cam: { dist: 16, pitch: 0.3, yaw: 0.5 },
    apply(x) {
      const y = x.replace('<Background skyColor="0 0 0"/>', '<Background DEF="POLISH_SKY" skyColor="0.02 0.035 0.075"/>')
        .replace(/<DirectionalLight direction="([^"]*)"\/>/, '<DirectionalLight direction="$1" intensity="0.7"/><DirectionalLight DEF="POLISH_MOON" direction="0.25 -0.45 0.86" color="0.8 0.88 1" intensity="1.0"/><Fog DEF="POLISH_FOG" color="0.06 0.1 0.18" visibilityRange="95" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: ['a deep-blue night sky (a gradient read as a tilted wedge in X_ITE at this pitch)', 'moonlight from beyond the swell, so the crests catch it', 'sea haze (Fog, 95 m)', 'camera lower, at a three-quarter view along the wave'] };
    },
  },
  'seven-shell-firework': {
    cam: { dist: 25, pitch: 0.1, target: [0, 3, 0] },
    apply(x) {
      const y = x.replace('<TimeSensor DEF="Show" cycleInterval="7"/>', '<TimeSensor DEF="Show" cycleInterval="7" loop="true"/>')
        .replace(/<DirectionalLight direction="([^"]*)"\/>/, `<DirectionalLight direction="$1"/>${stars(1200, 80, 41)}`);
      return { x3d: y, added: ['the show loops on its own (the click still restarts it): an empty sky until clicked read as a broken scene', '1,200 background stars', 'camera framing the bursts'] };
    },
  },
  'fourier-scribe': {
    cam: {},
    apply(x) {
      const y = x.replace(/<DirectionalLight direction="([^"]*)"\/>/, `<DirectionalLight direction="$1"/>${stars(1400, 60, 53)}`);
      return { x3d: y, added: ['1,400 background stars'] };
    },
  },
  megacity: {
    cam: { dist: 72, pitch: 0.24, target: [0, 7, -1.8] },
    apply(x) {
      const y = x.replace(/(<DirectionalLight [^>]*\/>)/, '$1<DirectionalLight DEF="POLISH_RIM" direction="0.6 -0.25 0.75" color="0.55 0.45 1" intensity="0.55"/><Fog DEF="POLISH_FOG" color="0.02 0.02 0.07" visibilityRange="190" fogType="EXPONENTIAL"/>');
      return { x3d: y, added: ['night haze (Fog, the sky colour, 190 m)', 'a violet rim light'] };
    },
  },
};
