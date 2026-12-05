"""Blenderizer -> Unreal, from outside the editor (prototype; written, not yet run against Unreal).

Watches the hub's manifest; when the scene changes, asks a running Unreal Editor to load it, through the Remote
Control API (Web Remote Control plugin, HTTP on 30010). Unreal runs blenderizer_unreal.load() itself, so the files are
fetched by Unreal from the hub; this script moves no scene data.

    python3 remote_push.py            # watch and push on change
    python3 remote_push.py --once     # push the current scene once
    python3 remote_push.py --dry-run  # print the Remote Control call, send nothing

Both ends are local (127.0.0.1). Nothing goes to a network beyond this machine.
"""
import json
import sys
import time
import urllib.request

HUB = "http://127.0.0.1:8930"
UE = "http://127.0.0.1:30010"
# Remote Control can call any BlueprintCallable function on an object; PythonScriptLibrary's default object runs Python
CALL = {"objectPath": "/Script/PythonScriptPlugin.Default__PythonScriptLibrary", "functionName": "ExecutePythonCommand",
        "parameters": {"PythonCommand": "import blenderizer_unreal as bz; bz.load()"}, "generateTransaction": True}


def manifest():
    with urllib.request.urlopen(HUB + "/api/bridge/manifest", timeout=10) as r:
        return json.loads(r.read())


def push(dry):
    body = json.dumps(CALL).encode()
    if dry:
        print("PUT", UE + "/remote/object/call", body.decode())
        return None
    req = urllib.request.Request(UE + "/remote/object/call", data=body, method="PUT", headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status


def main():
    dry, once = "--dry-run" in sys.argv, "--once" in sys.argv
    last = None
    while True:
        m = manifest()
        key = m.get("ok") and (m["scene"], m["at"])
        if key and key != last:
            print("scene %s (%s): %s" % (m["scene"], m["open"], ", ".join(f["name"] for f in m["files"])))
            print("unreal:", push(dry))
            last = key
        if once:
            return
        time.sleep(2)


if __name__ == "__main__":
    main()
