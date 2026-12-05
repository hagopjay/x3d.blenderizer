#!/usr/bin/env bash
# Key tripwire (SPEC §9, witness 8). Reads text on stdin; exits 1 if it holds a key-shaped string or the configured key itself.
# The key, when configured, is compared inside this process and never printed.
set -u
root="$(cd "$(dirname "$0")/.." && pwd)"
text="$(cat)"
if printf '%s' "$text" | grep -Eq 'nvapi-[A-Za-z0-9_-]{20,}'; then echo "tripwire: a key-shaped string (nvapi-…) is in the outgoing content; refusing" >&2; exit 1; fi
key="$(python3 -I -c 'import json,sys
try: print(json.load(open(sys.argv[1])).get("nvidia_key","") or "")
except Exception: print("")' "$root/config.local.json" 2>/dev/null)"
if [ -n "$key" ] && printf '%s' "$text" | grep -Fq -- "$key"; then echo "tripwire: the configured key is in the outgoing content; refusing" >&2; exit 1; fi
exit 0
