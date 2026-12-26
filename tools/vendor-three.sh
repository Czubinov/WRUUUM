#!/bin/sh
# Przebudowuje vendor/three.js z podzbioru wymienionego w tools/three-entry.js
set -e
cd "$(mktemp -d)" && npm init -y >/dev/null && npm i --silent esbuild@0.25.0 three@0.187.0
cp "$OLDPWD/tools/three-entry.js" entry.js
npx esbuild entry.js --bundle --minify --format=esm --legal-comments=none --outfile="$OLDPWD/vendor/three.js"
