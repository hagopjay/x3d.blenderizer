---
title: Blenderizer
emoji: 🧊
colorFrom: indigo
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
license: other
short_description: Real Blender, four X3D engines, USD and physics witnesses
---

# Blenderizer v2: live edition

A real Blender 5.3 (headless, in this container) builds geometry-node scenes and the X3D library; four engines draw what
it exports (X_ITE, Babylon through glTF, three.js, x3d.wgpu); x3d.nVidia turns it into OpenUSD; and witnesses grade each
step: the exporter against Blender's own render, the physics each scene claims, UsdPhysics twins read back by OpenUSD's
own parser and run in MuJoCo. Every number names its instrument; simulations are labelled.

Start with: **G15** (Chladni sand gathering on the nodal lines), **G19** (a tesseract turning in 4D), **G20** (Fuller's
geodesic dome as a truss, with a six-strut tensegrity in a UsdPhysics twin), and the **library** scenes with tile P.

What to know about this Space:
- **One Blender for everyone.** The scene and sliders are shared by every open page: if someone else changes the scene,
  yours follows. It is a room, not a private session.
- **Cold start.** The first export of each scene runs in Blender on 2 CPUs (seconds to a minute); results are cached
  until the Space restarts.
- **No NVIDIA agent unless the owner opts in.** The agent and muse calls are off on the public hub; the owner can turn
  them on with an `NVIDIA_API_KEY` secret and `BLENDERIZER_ALLOW_AGENT=1` (they spend that key). Code reload, the
  tripwire and writes to disk are never public; each visitor gets 60 commands a minute.
- **Not here:** the captured splat scenes G5, G10, G11 (their files are not redistributed), Unity and X3D-Edit
  bridges, PhysX / Isaac Sim.

Source: https://github.com/hagsmac/x3d.blenderizer (MIT). Built with x3d-blender-io (GPL-3.0-or-later, shipped here as
an extension zip), x3d.nVidia, OpenUSD (pxr from Blender), MuJoCo (Apache-2.0), Blender (GPL). The project README is
`README-project.md`.
