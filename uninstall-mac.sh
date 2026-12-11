#!/bin/bash
# Removes Rinse (and the earlier "Link Scrubber" test version, if it's still there)
# along with its start-at-login setting.
set -uo pipefail

remove() { # bundle ID, app name, executable
  launchctl bootout "gui/$(id -u)/$1" 2>/dev/null
  pkill -x "$3" 2>/dev/null
  rm -f "$HOME/Library/LaunchAgents/$1.plist"
  rm -rf "/Applications/$2.app" "$HOME/Applications/$2.app"
  defaults delete "$1" 2>/dev/null
}

remove "local.rinse" "Rinse" "Rinse"
remove "local.linkscrubber" "Link Scrubber" "LinkScrubber"
echo "Rinse has been removed."
