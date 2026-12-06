"""Tile F: OpenUSD's own renderer (Hydra Storm, through UsdAppUtils.FrameRecorder, the engine inside usdrecord/usdview)
draws the composed stage, headless.

    python tools/usd_render.py <root-layer> <out-dir> [width]

On macOS Storm runs on Metal (Hgi), so no OpenGL window or Qt is needed. The pxr here is the one Blender ships
(UsdImagingGL is in it). A camera is authored in the SESSION layer only, framing the stage's world bounding box from
three directions; nothing is written to the package. Prints one JSON line: the views, their files, the bbox, the time.
"""
import json
import math
import os
import sys
import time

from pxr import Gf, Sdf, Usd, UsdAppUtils, UsdGeom

VIEWS = [("three-quarter", 35.0, 22.0), ("front", 0.0, 6.0), ("top", 0.0, 80.0)]


def main():
    root, out, width = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 480
    os.makedirs(out, exist_ok=True)
    t0 = time.time()
    stage = Usd.Stage.Open(root)
    up = UsdGeom.GetStageUpAxis(stage)
    cache = UsdGeom.BBoxCache(Usd.TimeCode.EarliestTime(), [UsdGeom.Tokens.default_, UsdGeom.Tokens.render])
    box = cache.ComputeWorldBound(stage.GetPseudoRoot()).ComputeAlignedRange()
    if box.IsEmpty():
        print(json.dumps({"ok": False, "error": "empty stage: nothing imageable"}))
        return
    c, size = box.GetMidpoint(), box.GetSize()
    radius = max(0.5 * size.GetLength(), 1e-3)
    stage.SetEditTarget(stage.GetSessionLayer())   # the camera lives in the session layer: the package is untouched
    cam = UsdGeom.Camera.Define(stage, Sdf.Path("/__TileF_Camera"))
    fov = 40.0
    cam.CreateFocalLengthAttr(18.0)
    cam.CreateHorizontalApertureAttr(2 * 18.0 * math.tan(math.radians(fov / 2)))
    cam.CreateVerticalApertureAttr(2 * 18.0 * math.tan(math.radians(fov / 2)) * 0.75)
    dist = radius / math.sin(math.radians(fov / 2)) * 0.8   # the bbox sphere is loose for flat scenes: frame a little tighter
    cam.CreateClippingRangeAttr(Gf.Vec2f(dist * 0.01, dist * 4.0))
    xf = UsdGeom.Xformable(cam.GetPrim())
    op = xf.AddTransformOp()
    rec = UsdAppUtils.FrameRecorder()
    rec.SetImageWidth(width)
    rec.SetComplexity(1.0)
    rec.SetColorCorrectionMode("sRGB")
    views = []
    for name, yaw, pitch in VIEWS:
        y, p = math.radians(yaw), math.radians(pitch)
        if up == UsdGeom.Tokens.z:
            eye = c + Gf.Vec3d(math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)) * dist
            upv = Gf.Vec3d(0, 0, 1)
        else:
            eye = c + Gf.Vec3d(math.sin(y) * math.cos(p), math.sin(p), math.cos(y) * math.cos(p)) * dist
            upv = Gf.Vec3d(0, 1, 0)
        if pitch > 75:   # looking almost straight down: keep "up" off the view axis
            upv = Gf.Vec3d(0, 1, 0) if up == UsdGeom.Tokens.z else Gf.Vec3d(0, 0, -1)
        m = Gf.Matrix4d().SetLookAt(eye, c, upv).GetInverse()
        op.Set(m)
        f = os.path.join(out, "storm-%s.png" % name)
        t = time.time()
        ok = rec.Record(stage, cam, Usd.TimeCode.EarliestTime(), f)
        views.append({"view": name, "file": os.path.basename(f), "ok": bool(ok), "ms": round((time.time() - t) * 1000)})
    # the stage carries the keyframes as xformOp timeSamples (x3d.nVidia phase 3): one more three-quarter frame part-way
    # through the clip, so a scene that starts at rest (a pendulum fan, a domino spiral) shows that it moves in USD too
    t0c, t1c = stage.GetStartTimeCode(), stage.GetEndTimeCode()
    if stage.HasAuthoredTimeCodeRange() and t1c > t0c:
        name, yaw, pitch = VIEWS[0]
        y, p = math.radians(yaw), math.radians(pitch)
        if up == UsdGeom.Tokens.z:
            eye, upv = c + Gf.Vec3d(math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)) * dist, Gf.Vec3d(0, 0, 1)
        else:
            eye, upv = c + Gf.Vec3d(math.sin(y) * math.cos(p), math.sin(p), math.cos(y) * math.cos(p)) * dist, Gf.Vec3d(0, 1, 0)
        op.Set(Gf.Matrix4d().SetLookAt(eye, c, upv).GetInverse())
        tc = round(t0c + 0.45 * (t1c - t0c))
        f = os.path.join(out, "storm-motion.png")
        t = time.time()
        ok = rec.Record(stage, cam, Usd.TimeCode(tc), f)
        views.append({"view": "motion", "file": os.path.basename(f), "ok": bool(ok), "ms": round((time.time() - t) * 1000),
                      "timeCode": tc, "seconds": round(tc / (stage.GetTimeCodesPerSecond() or 24), 3)})
    print(json.dumps({"ok": all(v["ok"] for v in views), "renderer": rec.GetCurrentRendererId(), "up": str(up),
                      "bbox": [list(box.GetMin()), list(box.GetMax())], "width": width, "views": views,
                      "ms": round((time.time() - t0) * 1000), "usd": ".".join(map(str, Usd.GetVersion()))}))


if __name__ == "__main__":
    main()
