#!/usr/bin/env bash
# Builds dist/simgentic-deploy.zip for Azure App Service: the game, the public
# pages, the server and its production packages. No tests, no dev tools, no docs
# drafts with private notes. Run from the folder that holds package.json.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$here/dist"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$out"
cp -R "$here/index.html" "$here/css" "$here/js" "$here/vendor" "$here/docs" "$here/site" "$here/server" "$here/relay" "$here/package.json" "$here/package-lock.json" "$stage/"
(cd "$stage" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)
rm -f "$out/simgentic-deploy.zip"
(cd "$stage" && zip -qr "$out/simgentic-deploy.zip" .)
echo "Built $out/simgentic-deploy.zip"
