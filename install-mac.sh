#!/bin/bash
# Builds Rinse on this Mac, puts it in Applications and starts it at login.
# Run it again any time to update. Nothing leaves your Mac.
set -euo pipefail
cd "$(dirname "$0")"

APP_NAME="Rinse"
BUNDLE_ID="local.rinse"
EXECUTABLE="Rinse"

# The earlier test version of this app, which this one replaces.
OLD_APP_NAME="Link Scrubber"
OLD_BUNDLE_ID="local.linkscrubber"
OLD_EXECUTABLE="LinkScrubber"

if ! xcrun --find swiftc >/dev/null 2>&1; then
  echo "Rinse needs Apple's free Command Line Tools to build."
  echo "A window will open to install them. When that finishes, run this script again."
  xcode-select --install 2>/dev/null || true
  exit 1
fi

echo "Building…"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
bash mac/build-app.sh "$WORK"
BUILT="$WORK/$APP_NAME.app"

# Replace the earlier "Link Scrubber" version, keeping its two on/off settings.
OLD_AGENT="$HOME/Library/LaunchAgents/$OLD_BUNDLE_ID.plist"
if [ -e "$OLD_AGENT" ] || [ -d "/Applications/$OLD_APP_NAME.app" ] || [ -d "$HOME/Applications/$OLD_APP_NAME.app" ]; then
  echo "Replacing the earlier $OLD_APP_NAME version…"
  for key in cleanLinks expandShortLinks; do
    value="$(defaults read "$OLD_BUNDLE_ID" "$key" 2>/dev/null || true)"
    if [ "$value" = "0" ]; then defaults write "$BUNDLE_ID" "$key" -bool false; fi
  done
  launchctl bootout "gui/$(id -u)/$OLD_BUNDLE_ID" 2>/dev/null || true
  pkill -x "$OLD_EXECUTABLE" 2>/dev/null || true
  rm -f "$OLD_AGENT"
  rm -rf "/Applications/$OLD_APP_NAME.app" "$HOME/Applications/$OLD_APP_NAME.app"
  defaults delete "$OLD_BUNDLE_ID" 2>/dev/null || true
fi

# Install to /Applications, or your own Applications folder if that isn't writable.
DEST_DIR="/Applications"
[ -w "$DEST_DIR" ] || DEST_DIR="$HOME/Applications"
mkdir -p "$DEST_DIR"
DEST="$DEST_DIR/$APP_NAME.app"

# Stop the running copy, if any, and swap in the new one.
launchctl bootout "gui/$(id -u)/$BUNDLE_ID" 2>/dev/null || true
pkill -x "$EXECUTABLE" 2>/dev/null || true
rm -rf "$DEST"
ditto "$BUILT" "$DEST"
touch "$DEST"   # so Finder shows the new icon right away

# Start at login (and now), unless you turned that off in Rinse's menu.
# If it ever crashes, macOS restarts it; if you quit it, it stays quit.
AGENT="$HOME/Library/LaunchAgents/$BUNDLE_ID.plist"
if [ "$(defaults read "$BUNDLE_ID" loginSetUp 2>/dev/null || true)" = "1" ] && [ ! -e "$AGENT" ]; then
  open "$DEST"
else
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$BUNDLE_ID</string>
  <key>ProgramArguments</key><array><string>$DEST/Contents/MacOS/$EXECUTABLE</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Interactive</string>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
</dict>
</plist>
PLIST
  launchctl bootstrap "gui/$(id -u)" "$AGENT" 2>/dev/null || open "$DEST"
fi

echo
echo "Done. Rinse is in $DEST_DIR and running: look for the link with a drop in your menu bar."
echo "If macOS asks whether Rinse can paste from other apps, choose Always Allow."
echo "On an iPhone too? See https://github.com/dchanchani/rinse-link-cleaner#iphone"
