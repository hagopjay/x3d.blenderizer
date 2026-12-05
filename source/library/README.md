# Library: authored X3D scenes routed through Blender

84 hand-authored X3D 4.0 scenes, copied unchanged from the Polys Director demo (public: hagsmac/x3d.director):

- `suite/`: the 55-case bridge suite (`cases/`). Small behaviour probes: clicks (TouchSensor), every interpolator kind,
  Switch, shared materials, clocks with different periods.
- `large/`: the 29 Large scenes of the WebGPU edition (`large/`). Gear cathedral, galaxies, Lorenz butterfly, living reef,
  particle forges (ParticleSystem), up to 1.3 MB each.

`index.json` is built by `node tools/library-index.mjs`: title and description from each file's `<meta>`, a node census,
and the orbit camera taken from the author's first Viewpoint.

In the live page each scene goes X3D → Blender (x3d-blender-io's importer) → X3D (its exporter) → the four engines.
Witness 17 lists what survived the round trip; the header's **library** button sweeps all 84.
