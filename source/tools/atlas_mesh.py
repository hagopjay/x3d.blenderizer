"""World Labs Atlas splats2Mesh on a local .spz: the Pantheon capture in, a GLB mesh out.

    python3 tools/atlas_mesh.py                 # dry run: checks the file and key, prints the plan, sends nothing
    python3 tools/atlas_mesh.py --go            # uploads the .spz, submits splats2Mesh once, waits, downloads the GLB
    python3 tools/atlas_mesh.py --go --texture vertex_color --faces 400000

Key: `worldlabs_key` in the gitignored config.local.json, or WLT_API_KEY in the environment. It is sent only to
api.atlas.worldlabs.ai in the WLT-Api-Key header and never printed. The upload URL Atlas returns is fetched without it.

Spend: splats2Mesh's price is not on the public docs (checked 2026-12-05; credits are 1,000 per US$1, and a refined
posedImages2Splats is 5,000). One --go is one submission. The Idempotency-Key is derived from the file's sha256 and the
options, so re-running after a network failure resumes the same operation instead of paying twice.

Out: cache/atlas/<name>-<sha12>.glb and a record .json beside it (operation id, asset ids, options, sha256 of input
and output, timings, Atlas's anchor positions). The record is written before the download, so a failed download
still says what was paid for.

API shapes from docs.atlas.worldlabs.ai (assets: create, :createUploadUrl, :completeUpload, :createReadUrl;
tasks:splats2Mesh; operations/{id}:wait). Stdlib only."""
import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
API = "https://api.atlas.worldlabs.ai/api/v2"
DEFAULT_SPZ = os.environ.get("BLENDERIZER_PANTHEON") or os.path.expanduser("~/Downloads/ancient-roman-pantheon-interior.spz")


def key():
    k = os.environ.get("WLT_API_KEY")
    if not k:
        try:
            with open(os.path.join(ROOT, "config.local.json")) as f:
                k = json.load(f).get("worldlabs_key")
        except FileNotFoundError:
            k = None
    return k


def call(method, path, body=None, k=None, headers=None, timeout=120):
    h = {"WLT-Api-Key": k, "Content-Type": "application/json", **(headers or {})}
    req = urllib.request.Request(API + path, method=method, headers=h, data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:800]
        raise SystemExit("Atlas %s %s -> HTTP %d: %s" % (method, path, e.code, detail))


def put(url, method, headers, data):
    # the signed upload URL: no API key here, by Atlas's rule
    req = urllib.request.Request(url, method=method or "PUT", headers=headers or {}, data=data)
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.status


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spz", nargs="?", default=DEFAULT_SPZ)
    ap.add_argument("--go", action="store_true", help="actually upload and submit (spends credits)")
    ap.add_argument("--texture", default="image_texture", choices=["image_texture", "vertex_color", "none"])
    ap.add_argument("--texture-size", type=int, default=4096)
    ap.add_argument("--faces", type=int, default=None, help="decimate to at most this many faces")
    ap.add_argument("--colliders", action="store_true", help="also fit collider boxes (a second GLB)")
    a = ap.parse_args()

    data = open(a.spz, "rb").read()
    sha = hashlib.sha256(data).hexdigest()
    name = os.path.splitext(os.path.basename(a.spz))[0]
    opts = {"textureMode": a.texture}
    if a.texture == "image_texture":
        opts["textureSize"] = a.texture_size
    if a.faces:
        opts["targetFaces"] = a.faces
    if a.colliders:
        opts["colliderBoxes"] = {}
    idem = "blenderizer-s2m-" + hashlib.sha256((sha + json.dumps(opts, sort_keys=True)).encode()).hexdigest()[:40]
    out_dir = os.path.join(ROOT, "cache", "atlas")
    stem = os.path.join(out_dir, "%s-%s" % (name, sha[:12]))
    k = key()

    print("input   %s (%s bytes, sha256 %s…)" % (a.spz, format(len(data), ","), sha[:16]))
    print("options %s" % json.dumps(opts))
    print("key     %s" % ("present (not shown)" if k else "MISSING: add \"worldlabs_key\" to config.local.json or set WLT_API_KEY"))
    print("spend   splats2Mesh's price is not published; check the Atlas dashboard. One --go = one submission.")
    if not a.go or not k:
        print("dry run: nothing sent" + ("" if k else " (no key)"))
        return 0 if (k or not a.go) else 2

    os.makedirs(out_dir, exist_ok=True)
    rec = {"schema": "blenderizer.atlas-splats2mesh/1", "input": {"file": os.path.basename(a.spz), "bytes": len(data), "sha256": sha},
           "options": opts, "idempotencyKey": idem, "started": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    t0 = time.time()

    asset = call("POST", "/assets", {"asset": {"displayName": os.path.basename(a.spz)}}, k)
    up = call("POST", "/assets/%s:createUploadUrl" % asset["id"], {"contentType": "application/octet-stream", "contentLength": len(data)}, k)
    put(up["uploadUrl"], up.get("method"), up.get("headers"), data)
    ready = call("POST", "/assets/%s:completeUpload" % asset["id"], {}, k)
    rec["splatAsset"] = {"id": asset["id"], "state": ready.get("state"), "mimeType": ready.get("mimeType")}
    print("uploaded asset %s (%s) in %.1f s" % (asset["id"], ready.get("state"), time.time() - t0))

    op = call("POST", "/tasks:splats2Mesh", {"splatAsset": {"assetId": asset["id"]}, **opts}, k, {"Idempotency-Key": idem})
    rec["operation"] = op.get("id")
    print("operation %s submitted" % op.get("id"))
    while not op.get("done"):
        op = call("POST", "/operations/%s:wait" % op["id"], {"timeoutSecs": 30}, k, timeout=90)
        prog = (op.get("metadata") or {}).get("progress")
        print("  … %s%s" % ("running" if not op.get("done") else "done", (" %s" % prog) if prog else ""))
    if op.get("error"):
        rec["error"] = op["error"]
        json.dump(rec, open(stem + ".json", "w"), indent=2)
        raise SystemExit("splats2Mesh failed: %s (record: %s.json)" % (op["error"], stem))

    resp = op["response"]
    rec["response"] = {"mesh": (resp.get("mesh") or {}).get("assetId"), "colliderBoxes": (resp.get("colliderBoxes") or {}).get("assetId"),
                       "anchorPositions": resp.get("anchorPositions"), "metadata": resp.get("metadata")}
    rec["seconds"] = round(time.time() - t0, 1)
    json.dump(rec, open(stem + ".json", "w"), indent=2)   # written before the download: what was paid for is on disk

    for role, suffix in (("mesh", ".glb"), ("colliderBoxes", ".colliders.glb")):
        aid = rec["response"][role]
        if not aid:
            continue
        url = call("POST", "/assets/%s:createReadUrl" % aid, None, k)["readUrl"]
        with urllib.request.urlopen(url, timeout=600) as r:
            glb = r.read()
        open(stem + suffix, "wb").write(glb)
        rec.setdefault("outputs", {})[role] = {"file": os.path.basename(stem + suffix), "bytes": len(glb), "sha256": hashlib.sha256(glb).hexdigest()}
        print("%s -> %s (%s bytes)" % (role, stem + suffix, format(len(glb), ",")))
    rec["finished"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    json.dump(rec, open(stem + ".json", "w"), indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
