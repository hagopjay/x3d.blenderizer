"""Witness 20 (tile H): does an endpoint package compose the same stage on its own?

    python tools/usd_package.py <package-dir> <root-layer-name>

The hub assembles a package as a folder of hard links (the files an endpoint would receive, under the names it would
receive them by) and this opens the root layer from that folder alone, with nothing else on the resolver's path.
It prints one JSON line:
  resolved   every layer the stage used, and whether it lies inside the package folder
  missing    sublayer paths named by a layer in the package that did not open
  counts     prims, prim types, applied schemas, time-sampled attributes (the same counts usd_stage.py reports)
  mute       per non-root layer: the same counts with that one layer muted (UsdStage.MuteLayer), so tile F can say
             what each layer alone contributes. Measured by pxr, not modelled.
"""
import json
import os
import sys

from pxr import Sdf, Usd


def counts(stage):
    c = {"prims": 0, "types": {}, "schemas": {}, "timeSampled": 0, "props": 0}
    for p in stage.Traverse():
        c["prims"] += 1
        t = p.GetTypeName() or "(untyped)"
        c["types"][t] = c["types"].get(t, 0) + 1
        for s in p.GetAppliedSchemas():
            c["schemas"][s] = c["schemas"].get(s, 0) + 1
        for a in p.GetAuthoredAttributes():
            c["props"] += 1
            c["timeSampled"] += int(a.GetNumTimeSamples() > 0)
    return c


def main():
    pkg, root_name = sys.argv[1], sys.argv[2]
    pkg = os.path.realpath(pkg)
    root = os.path.join(pkg, root_name)
    out = {"package": os.path.basename(pkg), "root": root_name, "files": sorted(os.listdir(pkg))}
    if not os.path.exists(root):
        out.update(ok=False, error="root layer not in the package: " + root_name)
        print(json.dumps(out))
        return
    # every sublayer named anywhere in the package's own layers, opened by the path it is written with
    missing = []
    for n in out["files"]:
        if not n.endswith((".usda", ".usdc", ".usd")):
            continue
        lay = Sdf.Layer.FindOrOpen(os.path.join(pkg, n))
        if lay is None:
            missing.append({"layer": n, "sublayer": "(the layer itself did not open)"})
            continue
        for sp in lay.subLayerPaths:
            full = os.path.normpath(os.path.join(pkg, sp)) if not os.path.isabs(sp) else sp
            if Sdf.Layer.FindOrOpen(full) is None:
                missing.append({"layer": n, "sublayer": sp})
    stage = Usd.Stage.Open(root)
    used = []
    for lay in stage.GetUsedLayers():
        rp = lay.realPath or lay.identifier
        inside = bool(lay.realPath) and os.path.realpath(rp).startswith(pkg + os.sep)
        used.append({"name": os.path.basename(rp) if lay.realPath else lay.identifier[:60], "inside": inside, "anonymous": lay.anonymous})
    out["resolved"] = used
    out["missing"] = missing
    out["counts"] = counts(stage)
    mute = []
    root_id = stage.GetRootLayer().identifier
    # names first: a muted layer may be released, and its Python handle goes stale with it
    subs = [(l.identifier, os.path.basename(l.realPath)) for l in stage.GetLayerStack(includeSessionLayers=False) if l.identifier != root_id and l.realPath]
    for ident, name in subs:
        stage.MuteLayer(ident)
        mute.append({"layer": name, **counts(stage)})
        stage.UnmuteLayer(ident)
    out["mute"] = mute
    outside = [u["name"] for u in used if not u["inside"] and not u["anonymous"]]
    out["outside"] = outside
    out["ok"] = not missing and not outside
    print(json.dumps(out))


if __name__ == "__main__":
    main()
