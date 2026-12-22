#!/usr/bin/env bash
# Copies the app into _site, bundles the sync code and stamps the service worker with the commit.
set -euo pipefail
out=${1:-_site}
rm -rf "$out"
mkdir -p "$out/lib" "$out/ui" "$out/views" "$out/icons" "$out/art" "$out/fonts"
cp index.html boot.js style.css app.js manifest.webmanifest "$out/"
cp lib/*.js "$out/lib/"
cp ui/*.js "$out/ui/"
cp views/*.js "$out/views/"
npx --no-install esbuild cloud/firebase.js --bundle --format=esm --minify --legal-comments=eof --target=es2022 --log-level=warning --outfile="$out/vendor/cloud.js"
cp art/*.webp "$out/art/"
cp fonts/* "$out/fonts/"
cp icons/*.png "$out/icons/"
sed "s/^const VERSION = 'dev';.*/const VERSION = '${GITHUB_SHA:-dev}';/" sw.js > "$out/sw.js"
touch "$out/.nojekyll"
