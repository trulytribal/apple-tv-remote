#!/usr/bin/env bash
# Build the signed, notarized .dmg. NOTARY_PROFILE names credentials saved with `xcrun notarytool store-credentials`.
set -euo pipefail
cd "$(dirname "$0")/.."
export APPLE_KEYCHAIN_PROFILE="${NOTARY_PROFILE:?Set NOTARY_PROFILE to your notarytool profile}"
npm run build:mac
dmg="dist/apple-tv-remote-$(node -p 'require("./package.json").version')-mac-arm64.dmg"
xcrun notarytool submit "$dmg" --keychain-profile "$NOTARY_PROFILE" --wait
xcrun stapler staple "$dmg"
spctl --assess --type open --context context:primary-signature --verbose "$dmg"
shasum -a 256 "$dmg"
