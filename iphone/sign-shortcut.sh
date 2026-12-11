#!/bin/bash
# Adds the iPhone version of Rinse to the Shortcuts app on this Mac, which
# syncs it to your iPhone through iCloud. You only need this to make the iCloud
# link for a new version. Everyone else adds Rinse from that link.
#
# iPhones only open shortcut files that Apple has signed. This asks Apple to
# sign iphone/Rinse-unsigned.shortcut, using the "shortcuts" command built into
# macOS 12 and later. You need to be signed in to iCloud on this Mac.
#
# Usage: bash iphone/sign-shortcut.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v shortcuts >/dev/null 2>&1; then
  echo "This needs a Mac with macOS 12 or later (it uses Apple's shortcuts command)."
  exit 1
fi

mkdir -p dist
OUT="dist/Rinse.shortcut"
rm -f "$OUT"
shortcuts sign --mode anyone --input iphone/Rinse-unsigned.shortcut --output "$OUT"

if [ ! -s "$OUT" ]; then
  echo "That didn't work. Make sure you're signed in to iCloud, then try again."
  exit 1
fi

echo
echo "Click Add Shortcut in the window that opens. It'll show up on your iPhone once iCloud syncs."
echo "If you had an older Rinse in Shortcuts, delete that one."
echo "To share it, Control-click Rinse in Shortcuts and choose Share → Copy iCloud Link."
open "$OUT"
