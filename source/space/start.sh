#!/bin/sh
# The Space's entry point: Blender (no window, under a virtual X display for Workbench's OpenGL) runs the link; the hub
# serves the page on $BLENDERIZER_HTTP_PORT (7860 on Hugging Face) and relays to Blender.
set -e
cd "$(dirname "$0")/.."
xvfb-run -a -s "-screen 0 1280x1024x24" "$BLENDERIZER_BLENDER" -b --python space/headless_link.py > /tmp/blender.log 2>&1 &
exec node hub/hub.mjs
