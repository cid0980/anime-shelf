#!/usr/bin/env bash
# Copies the app into _site, draws the PNG icons and stamps the service worker with the commit.
set -euo pipefail
out=${1:-_site}
rm -rf "$out"
mkdir -p "$out/lib" "$out/ui" "$out/views" "$out/icons"
cp index.html style.css app.js manifest.webmanifest "$out/"
cp lib/*.js "$out/lib/"
cp ui/*.js "$out/ui/"
cp views/*.js "$out/views/"
npx --no-install esbuild cloud/firebase.js --bundle --format=esm --minify --legal-comments=eof --target=es2022 --log-level=warning --outfile="$out/vendor/cloud.js"
cp icons/*.svg "$out/icons/"
if ! command -v rsvg-convert >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y -qq librsvg2-bin >/dev/null
fi
for size in 180 192 512; do rsvg-convert -w $size -h $size icons/icon.svg -o "$out/icons/icon-$size.png"; done
rsvg-convert -w 512 -h 512 icons/maskable.svg -o "$out/icons/maskable-512.png"
sed "s/^const VERSION = 'dev';.*/const VERSION = '${GITHUB_SHA:-dev}';/" sw.js > "$out/sw.js"
touch "$out/.nojekyll"
