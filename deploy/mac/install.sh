#!/bin/sh
# Installs the launchd service so SK Chicken starts with the Mac.
set -e
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NODE_BIN="$(dirname "$(command -v node)")"
mkdir -p "$REPO/.local" "$HOME/Library/LaunchAgents"
DEST="$HOME/Library/LaunchAgents/com.skchicken.app.plist"
sed -e "s#__REPO__#$REPO#g" -e "s#__NODE_BIN__#$NODE_BIN#g" "$REPO/deploy/mac/com.skchicken.app.plist" > "$DEST"
launchctl bootout "gui/$(id -u)/com.skchicken.app" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DEST"
echo "Installed. Logs: $REPO/.local/production.log"
echo "Stop: launchctl bootout gui/$(id -u)/com.skchicken.app"
