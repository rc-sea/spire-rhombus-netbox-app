#!/usr/bin/env bash
# Build the Windows release zip for the collector.
#
#   collector/scripts/package-windows.sh [--no-node] [--out DIR] [--node-zip PATH]
#
# Produces  <out>/spire-collector-windows-x64-<version>.zip  containing
#   app/                 compiled collector + production node_modules (pnpm deploy)
#   node/node.exe        Node.js 26 for Windows x64 (from nodejs.org, checksum-verified)
#   collector.env.example, install.ps1, uninstall.ps1, DEPLOY-WINDOWS.md
#
# Runs on macOS, Linux or CI. Needs pnpm, curl, zip (or python3 as a fallback).
# --no-node omits node/ (the installer then requires a system Node.js 26);
# --node-zip reuses an already-downloaded node-v26.x-win-x64.zip.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/dist-windows"
WITH_NODE=1
NODE_ZIP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --no-node) WITH_NODE=0 ;;
    --out) OUT="$2"; shift ;;
    --node-zip) NODE_ZIP="$2"; shift ;;
    *) echo "unknown arg $1" >&2; exit 2 ;;
  esac
  shift
done

NODE_VERSION="$(tr -d '[:space:]' < "$ROOT/.nvmrc")"
VERSION="$(node -p "require('$ROOT/collector/package.json').version")"
SHA="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo nogit)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
PKG="$STAGE/spire-collector"
mkdir -p "$PKG" "$OUT"

echo "==> building collector $VERSION ($SHA) for Node $NODE_VERSION"
(cd "$ROOT" && pnpm --filter @spire/collector build >/dev/null)

echo "==> pnpm deploy (production dependencies, hoisted: no symlinks, so the zip unpacks cleanly on Windows)"
(cd "$ROOT" && pnpm --filter @spire/collector deploy --prod --legacy --config.node-linker=hoisted "$PKG/app" >/dev/null)
# pnpm deploy copies the whole package directory; keep only what runs. .bin holds symlinks.
(cd "$PKG/app" && rm -rf src test Dockerfile docker-compose.yml DEPLOY.md DEPLOY-WINDOWS.md README.md \
  tsconfig.json tsconfig.build.json vitest.config.ts windows scripts .env.example node_modules/.bin)
if [ "$(find "$PKG/app" -type l | wc -l)" != 0 ]; then echo "symlinks left in package" >&2; exit 1; fi
echo "{\"version\":\"$VERSION\",\"commit\":\"$SHA\",\"node\":\"$NODE_VERSION\",\"builtAt\":\"$(date -u +%FT%TZ)\"}" > "$PKG/app/build.json"

if [ "$WITH_NODE" = 1 ]; then
  if [ -z "$NODE_ZIP" ]; then
    NODE_ZIP="$STAGE/node-v$NODE_VERSION-win-x64.zip"
    echo "==> downloading Node.js $NODE_VERSION for Windows x64"
    curl -fsSL -o "$NODE_ZIP" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-win-x64.zip"
    curl -fsSL -o "$STAGE/SHASUMS256.txt" "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt"
    (cd "$STAGE" && grep " node-v$NODE_VERSION-win-x64.zip\$" SHASUMS256.txt | sha256sum -c - >/dev/null) \
      || { echo "checksum mismatch for node zip" >&2; exit 1; }
  fi
  echo "==> adding node/node.exe"
  mkdir -p "$PKG/node"
  if command -v unzip >/dev/null; then
    unzip -q -j "$NODE_ZIP" "node-v$NODE_VERSION-win-x64/node.exe" "node-v$NODE_VERSION-win-x64/LICENSE" -d "$PKG/node"
  else
    python3 - "$NODE_ZIP" "$PKG/node" "$NODE_VERSION" <<'EOF'
import sys, zipfile, os
z, out, v = sys.argv[1:]
with zipfile.ZipFile(z) as f:
    for name in (f"node-v{v}-win-x64/node.exe", f"node-v{v}-win-x64/LICENSE"):
        with f.open(name) as src, open(os.path.join(out, os.path.basename(name)), 'wb') as dst:
            dst.write(src.read())
EOF
  fi
fi

cp "$ROOT/collector/windows/install.ps1" "$ROOT/collector/windows/uninstall.ps1" \
   "$ROOT/collector/windows/collector.env.example" "$ROOT/collector/DEPLOY-WINDOWS.md" "$PKG/"

ZIP="$OUT/spire-collector-windows-x64-$VERSION.zip"
rm -f "$ZIP"
echo "==> zipping $ZIP"
if command -v zip >/dev/null; then
  (cd "$STAGE" && zip -qr "$ZIP" spire-collector)
else
  python3 -c "import shutil,sys; shutil.make_archive(sys.argv[1][:-4], 'zip', sys.argv[2], 'spire-collector')" "$ZIP" "$STAGE"
fi
du -h "$ZIP" | cut -f1 | xargs -I{} echo "    {}"
echo "done"
