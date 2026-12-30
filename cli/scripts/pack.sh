#!/usr/bin/env bash
# Builds the two release zips from the repository:
#   OpenDraw-Web-v<ver>.zip  the web editor as static files (put on any web server, or embed with embed/opendraw-embed.js)
#   OpenDraw-CLI-v<ver>.zip  command line + HTTP API + MCP server (needs Node.js 20.19+; Windows, macOS, Linux x64/arm64)
# Usage: cli/scripts/pack.sh [outdir]     (needs node, npm, zip)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VER="$(node -p "require('$ROOT/cli/package.json').version")"
OUT="$(mkdir -p "${1:-$ROOT/dist}" && cd "${1:-$ROOT/dist}" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
APPFILES=(index.html RDKit_minimal.js rdkit-wasm.js nmrdb.js nmrml.js opendraw.png LICENSE THIRD_PARTY_NOTICES.txt)

# ---- web ----
W="$WORK/OpenDraw-Web-v$VER"; mkdir -p "$W"
for f in "${APPFILES[@]}" snip.html; do cp "$ROOT/$f" "$W/"; done
cp -r "$ROOT/ocr" "$ROOT/embed" "$ROOT/assets" "$ROOT/3d" "$W/"
rm -rf "$W/3d/build" "$W/3d/src"
cp "$ROOT/embed/README.md" "$W/README-embed.md"
cp "$ROOT/docs/README-Web-zh.txt" "$W/README.txt"
(cd "$WORK" && rm -f "$OUT/OpenDraw-Web-v$VER.zip" && zip -qr -X "$OUT/OpenDraw-Web-v$VER.zip" "OpenDraw-Web-v$VER")

# ---- cli ----
C="$WORK/OpenDraw-CLI-v$VER"; mkdir -p "$C/cli" "$C/app"
for f in "${APPFILES[@]}"; do cp "$ROOT/$f" "$C/app/"; done
cp -r "$ROOT/embed" "$C/app/"
cp -r "$ROOT/cli/bin" "$ROOT/cli/lib" "$ROOT/cli/fonts" "$ROOT/cli/package.json" "$ROOT/cli/package-lock.json" "$ROOT/cli/README.md" "$C/cli/"
(cd "$C/cli" && npm ci --omit=dev --no-audit --no-fund --ignore-scripts >/dev/null)
# picture renderer: native binaries for every common platform (npm installs only the current one)
RV="$(node -p "require('$C/cli/node_modules/@resvg/resvg-js/package.json').version")"
for p in win32-x64-msvc win32-arm64-msvc darwin-x64 darwin-arm64 linux-x64-gnu linux-x64-musl linux-arm64-gnu linux-arm64-musl; do
  d="$C/cli/node_modules/@resvg/resvg-js-$p"
  [ -d "$d" ] && continue
  (cd "$WORK" && t="$(npm pack "@resvg/resvg-js-$p@$RV" --silent | tail -n1)" && mkdir -p "$d" && tar -xzf "$t" -C "$d" --strip-components=1 && rm "$t")
done
printf '@echo off\r\nnode "%%~dp0cli\\bin\\opendraw.js" %%*\r\n' > "$C/opendraw.cmd"
printf '#!/bin/sh\nexec node "$(dirname "$0")/cli/bin/opendraw.js" "$@"\n' > "$C/opendraw"; chmod +x "$C/opendraw"
cp "$ROOT/cli/README.md" "$C/README.md"
(cd "$WORK" && rm -f "$OUT/OpenDraw-CLI-v$VER.zip" && zip -qr -X "$OUT/OpenDraw-CLI-v$VER.zip" "OpenDraw-CLI-v$VER")
ls -l "$OUT"/OpenDraw-*-v"$VER".zip
