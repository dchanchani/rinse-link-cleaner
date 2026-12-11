#!/bin/bash
# Puts Rinse.app together from the code here: bash mac/build-app.sh <folder> [--universal]
# install-mac.sh uses it to build for your Mac. GitHub uses it with --universal (Apple Silicon and Intel)
# to build the download. Only needs Apple's Command Line Tools.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:?Say which folder to put Rinse.app in}"
APP="$OUT/Rinse.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/rules"

if [ "${2:-}" = "--universal" ]; then
  # One app that runs natively on both kinds of Mac, back to the oldest macOS in Info.plist.
  oldest=$(/usr/libexec/PlistBuddy -c "Print LSMinimumSystemVersion" mac/Info.plist)
  for arch in arm64 x86_64; do
    xcrun swiftc -O -swift-version 5 -target "$arch-apple-macos$oldest" -o "$OUT/Rinse-$arch" mac/Sources/*.swift
  done
  lipo -create -output "$APP/Contents/MacOS/Rinse" "$OUT/Rinse-arm64" "$OUT/Rinse-x86_64"
  rm "$OUT/Rinse-arm64" "$OUT/Rinse-x86_64"
else
  xcrun swiftc -O -swift-version 5 -o "$APP/Contents/MacOS/Rinse" mac/Sources/*.swift
fi

cp mac/Info.plist "$APP/Contents/Info.plist"
cp core/scrub.js "$APP/Contents/Resources/"
cp core/rules/*.json "$APP/Contents/Resources/rules/"
cp mac/Resources/MenuBarIcon.png mac/Resources/MenuBarIcon@2x.png "$APP/Contents/Resources/"
iconutil -c icns mac/Resources/AppIcon.iconset -o "$APP/Contents/Resources/AppIcon.icns" \
  || echo "(Couldn't make the app icon. Rinse will still work, with a blank icon.)"
xattr -cr "$APP" 2>/dev/null || true   # drop any "downloaded" flag copied from a zip
codesign --force --sign - "$APP" >/dev/null 2>&1 || echo "(Skipped signing; the app will still run.)"
