#!/usr/bin/env bash
# Builds in a private copy, so several people can work on this crate at once without breaking each other's build.
#
#   scripts/dev/sandbox.sh <name> "<owned path> [<owned path>...]" <cargo arguments...>
#   scripts/dev/sandbox.sh music "src-tauri/src/islands/music" test music
#
# The copy (.dev/<name>/) holds the last commit plus your own paths as they are in the working tree right now.
# Results, including the exe, are in .dev/<name>/src-tauri/target/debug.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
name="$1"; owned="$2"; shift 2
box="$root/.dev/$name"
mkdir -p "$box"
head="$(git -C "$root" rev-parse HEAD)"
if [ "$(cat "$box/.commit" 2>/dev/null || true)" != "$head" ]; then
  # Only files that differ are written, so cargo does not rebuild what did not change.
  tmp="$(mktemp -d)"
  git -C "$root" archive HEAD src-tauri ui/src/lib/contract dist-dev 2>/dev/null | tar -x -C "$tmp" \
    || git -C "$root" archive HEAD src-tauri | tar -x -C "$tmp"
  (cd "$tmp" && find . -type f -print0 | while IFS= read -r -d '' f; do
    cmp -s "$f" "$box/$f" || { mkdir -p "$box/$(dirname "$f")"; cp "$f" "$box/$f"; }
  done)
  rm -rf "$tmp"
  echo "$head" > "$box/.commit"
fi
if [ ! -d "$box/src-tauri/target" ]; then
  echo "copying the build cache once..." >&2
  cp -a "$root/src-tauri/target" "$box/src-tauri/target"
fi
mkdir -p "$box/dist"; cp -r "$root/dist/." "$box/dist/"
for path in $owned; do
  if [ -d "$root/$path" ]; then
    mkdir -p "$box/$path"
    (cd "$root/$path" && find . -type f -print0 | while IFS= read -r -d '' f; do
      cmp -s "$f" "$box/$path/$f" || { mkdir -p "$box/$path/$(dirname "$f")"; cp "$f" "$box/$path/$f"; }
    done)
    # Files that were deleted or renamed here must go there as well.
    (cd "$box/$path" && find . -type f -print0 | while IFS= read -r -d '' f; do [ -e "$root/$path/$f" ] || rm "$f"; done)
  else
    mkdir -p "$box/$(dirname "$path")"; cmp -s "$root/$path" "$box/$path" || cp "$root/$path" "$box/$path"
  fi
done
cd "$box/src-tauri"
exec cargo "$@"
