#!/usr/bin/env bash
# Builds every OpenDraw release package from this repository:
#   OpenDraw-Windows-x64-v<ver>.zip, OpenDraw-Mac-AppleSilicon-v<ver>.zip, OpenDraw-Mac-Intel-v<ver>.zip,
#   OpenDraw-Web-v<ver>.zip, OpenDraw-CLI-v<ver>.zip and SHA256SUMS-v<ver>.txt
# Runs on Linux (also used by .github/workflows/release.yml). Needs: node + npm, dotnet SDK 8, curl, unzip, zip, python3 (+venv).
# Also downloads micromamba and the conda-forge xtb / MOPAC packages (scripts/fetch-qm.py).
# Downloads Electron (version from package.json) and rcodesign (ad-hoc Mac signing) from GitHub.
# Usage: scripts/build-release.sh [outdir]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VER="$(node -p "require('$ROOT/package.json').version")"
EV="$(node -p "require('$ROOT/package.json').devDependencies.electron.replace(/^[^0-9]*/,'')")"
OUT="$(mkdir -p "${1:-$ROOT/dist}" && cd "${1:-$ROOT/dist}" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
RCV=0.29.0
echo "OpenDraw $VER, Electron $EV -> $OUT"

# ---- tools ----
dl() { curl -fsSL --retry 4 -o "$2" "$1"; }
for p in win32-x64 darwin-arm64 darwin-x64; do dl "https://github.com/electron/electron/releases/download/v$EV/electron-v$EV-$p.zip" "$WORK/electron-$p.zip" & done; wait
dl "https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign%2F$RCV/apple-codesign-$RCV-x86_64-unknown-linux-musl.tar.gz" "$WORK/rcs.tgz"
tar -xzf "$WORK/rcs.tgz" -C "$WORK"; RC="$WORK/apple-codesign-$RCV-x86_64-unknown-linux-musl/rcodesign"
(mkdir -p "$WORK/node" && cd "$WORK/node" && npm init -y >/dev/null && npm i --no-audit --no-fund resedit@2 pe-library >/dev/null)
dotnet build "$ROOT/ole/ZMOle.csproj" -c Release -nologo -v q -o "$WORK/ole" >/dev/null
# xtb + MOPAC for the 3D window (conda-forge builds, pruned to what the two programs load)
python3 -m venv "$WORK/py" && "$WORK/py/bin/pip" install -q pefile macholib
for p in win-64 osx-arm64 osx-64; do QM_WORK="$WORK/conda" "$WORK/py/bin/python" "$ROOT/scripts/fetch-qm.py" "$p" "$WORK/qm-$p"; done

# app files shared by the desktop builds
APP="$WORK/app"; mkdir -p "$APP"
cp "$ROOT"/{index.html,main.js,preload.js,snip.html,nmrdb.js,nmrml.js,RDKit_minimal.js,rdkit-wasm.js} "$APP/"
cp -r "$ROOT/ocr" "$ROOT/3d" "$APP/"
rm -rf "$APP/3d/build" "$APP/3d/src"
cp "$ROOT/qm.js" "$ROOT/LICENSE" "$ROOT/THIRD_PARTY_NOTICES.txt" "$APP/"
cp "$ROOT/assets/icons/opendraw-256.png" "$APP/opendraw.png"
printf '{"name":"opendraw","productName":"OpenDraw","version":"%s","main":"main.js"}\n' "$VER" > "$APP/package.json"

# ---- Windows ----
W="$WORK/win/OpenDraw"; mkdir -p "$W"
unzip -q "$WORK/electron-win32-x64.zip" -d "$W"
mv "$W/electron.exe" "$W/OpenDraw.exe"; rm -f "$W/resources/default_app.asar"
cp -r "$APP" "$W/resources/app"
cp "$WORK/ole/opendraw-ole.exe" "$WORK/ole/opendraw-ole.exe.config" "$W/resources/"
cp -r "$WORK/qm-win-64" "$W/resources/qm"
cp "$ROOT/scripts/set-exe-info.mjs" "$WORK/node/"
node "$WORK/node/set-exe-info.mjs" "$W/OpenDraw.exe" "$ROOT/assets/icons/opendraw.ico" "$VER"
sed 's/\r$//; s/$/\r/' "$ROOT/docs/INSTALL-Windows-zh.txt" > "$W/使用说明.txt"
(cd "$WORK/win" && zip -qry "$OUT/OpenDraw-Windows-x64-v$VER.zip" OpenDraw)

# ---- Mac (Apple Silicon and Intel) ----
for A in arm64 x64; do
  M="$WORK/mac-$A"; mkdir -p "$M"
  unzip -q "$WORK/electron-darwin-$A.zip" -d "$M/e"
  mv "$M/e/Electron.app" "$M/OpenDraw.app"; rm -rf "$M/e"
  C="$M/OpenDraw.app/Contents"
  python3 - "$C" "$VER" <<'PY'
import sys, os, re, glob
c, v = sys.argv[1], sys.argv[2]
p = os.path.join(c, 'Info.plist'); s = open(p).read()
def setv(k, val):
    global s
    s = re.sub(r'(<key>%s</key>\s*<string>)[^<]*' % k, lambda m: m.group(1) + val, s)
for k in ('CFBundleDisplayName', 'CFBundleName'): setv(k, 'OpenDraw')
setv('CFBundleIdentifier', 'com.opendraw.app'); setv('CFBundleIconFile', 'opendraw.icns')
for k in ('CFBundleShortVersionString', 'CFBundleVersion'): setv(k, v)
if 'CFBundleDevelopmentRegion' not in s:
    s = s.replace('<dict>\n', '<dict>\n\t<key>CFBundleDevelopmentRegion</key>\n\t<string>zh_CN</string>\n', 1)
open(p, 'w').write(s)
# Electron's helper apps have no CFBundleExecutable; without it the signer treats their executables as loose
# Mach-O files and macOS reports the app as "damaged"
for h in glob.glob(os.path.join(c, 'Frameworks', '*Helper*.app')):
    n = os.path.basename(h)[:-4]; hp = os.path.join(h, 'Contents', 'Info.plist'); t = open(hp).read()
    if '<key>CFBundleExecutable</key>' not in t:
        t = t.replace('<dict>\n', '<dict>\n\t<key>CFBundleExecutable</key>\n\t<string>%s</string>\n' % n, 1)
        open(hp, 'w').write(t)
PY
  rm -f "$C/Resources/default_app.asar" "$C/Resources/electron.icns"
  cp "$ROOT/assets/icons/opendraw.icns" "$C/Resources/opendraw.icns"
  cp -r "$APP" "$C/Resources/app"
  if [ "$A" = arm64 ]; then cp -r "$WORK/qm-osx-arm64" "$C/Resources/qm"; else cp -r "$WORK/qm-osx-64" "$C/Resources/qm"; fi
  "$RC" sign "$M/OpenDraw.app" > "$WORK/sign-$A.log" 2>&1 || { cat "$WORK/sign-$A.log"; exit 1; }
  cp "$ROOT/docs/INSTALL-Mac-zh.txt" "$M/使用说明.txt"
done
(cd "$WORK/mac-arm64" && zip -qry "$OUT/OpenDraw-Mac-AppleSilicon-v$VER.zip" OpenDraw.app 使用说明.txt)
(cd "$WORK/mac-x64" && zip -qry "$OUT/OpenDraw-Mac-Intel-v$VER.zip" OpenDraw.app 使用说明.txt)

# ---- Web and command line ----
"$ROOT/cli/scripts/pack.sh" "$OUT" >/dev/null

(cd "$OUT" && sha256sum OpenDraw-Windows-x64-v$VER.zip OpenDraw-Mac-AppleSilicon-v$VER.zip OpenDraw-Mac-Intel-v$VER.zip OpenDraw-Web-v$VER.zip OpenDraw-CLI-v$VER.zip > SHA256SUMS-v$VER.txt && cat SHA256SUMS-v$VER.txt)
