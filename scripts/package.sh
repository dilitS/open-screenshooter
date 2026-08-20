#!/usr/bin/env bash
# Package open-screenshooter into open-screenshooter.zip for Chrome Web Store upload.
# Excludes dev-only artifacts (docs, tests, libs, scripts, node_modules, git).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

rm -f open-screenshooter.zip

zip -r open-screenshooter.zip \
  manifest.json \
  content.js \
  popup.html popup.css popup.js \
  capture.html capture.css \
  editor.html editor.css \
  options.html options.css \
  icons \
  js \
  _locales \
  LICENSE \
  privacy-policy.md \
  -x "*/.*" "docs/*" "test/*" "libs/*" "scripts/*" "node_modules/*" "*.log" ".DS_Store" "*.zip" "CHROMEWEBSTORE.md" "store-listing.md" "package.json" "package-lock.json"

echo "Created $(pwd)/open-screenshooter.zip ($(du -h open-screenshooter.zip | cut -f1))"
