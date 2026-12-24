#!/usr/bin/env bash
# Build the app and move it to ~/Applications.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build:bridge
npx electron-builder --mac dir --publish never
target="$HOME/Applications/Apple TV Remote.app"
mkdir -p "$HOME/Applications"
rm -rf "$target"
# Moving, not copying, leaves one copy for Spotlight and Raycast to find.
mv "dist/mac-arm64/Apple TV Remote.app" "$target"
echo "Installed $target"
