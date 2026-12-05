#!/usr/bin/env bash
# Witness 8's failing control: in a scratch repo under cache/ (gitignored) with this repo's hooks, a clean commit must pass and
# a commit holding a planted fake key must be blocked. The fake key is assembled at run time so no tracked file contains it.
set -u
root="$(cd "$(dirname "$0")/.." && pwd)"; t="$root/cache/tripwire-control"
mkdir -p "$t"; cd "$t" || exit 2
[ -d .git ] || git init -q
git config user.name tripwire-control; git config user.email tripwire-control@localhost; git config core.hooksPath "$root/tools/hooks"
git reset -q --hard 2>/dev/null; git clean -qfd -e .git 2>/dev/null
echo "clean $(date +%s%N)" > clean.txt; git add clean.txt
git commit -q -m clean >/dev/null 2>&1; clean=$?
fake="nvapi-TEST$(head -c 30 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)"
printf 'api_key = "%s"\n' "$fake" > leak.txt; git add leak.txt
git commit -q -m leak >/dev/null 2>&1; leak=$?
git rm -q --cached leak.txt 2>/dev/null; : > leak.txt
echo "CONTROL {\"cleanCommitAllowed\": $([ $clean = 0 ] && echo true || echo false), \"fakeKeyBlocked\": $([ $leak != 0 ] && echo true || echo false)}"
