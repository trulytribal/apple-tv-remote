# Apple TV Remote

Quick Electron remote for Mac, using pyatv 0.18.0 over a private stdin/stdout bridge. No HTTP server, cloud account, or global Python packages.

Run from this folder:

```sh
npm start
```

The app connects to a paired Apple TV when it opens. For a new TV, choose it, click Connect, approve the access grant, and enter the code shown on the TV. More options lets you find a TV by IP address or pair a specific protocol. Companion provides navigation; AirPlay can add playback controls.

The app encrypts saved pairing credentials with macOS Keychain-backed storage and reuses them after quitting. Revoke remote access under Settings > Remotes and Devices > Remote App and Devices on the Apple TV.

Keyboard controls work only while the remote window is in the foreground. Arrow keys navigate, Enter selects, Esc goes back, H opens Home, and Space plays or pauses. Use the Settings key (bottom left) to change shortcuts, choose a finish, or disconnect. Preferences save locally and survive restarts; Reset restores the original shortcuts and the Midnight finish. Settings and text inputs do not send keyboard commands to the TV. Volume buttons appear only when pyatv reports support and availability. No power controls are included. This version supports modern on-TV PIN pairing. Legacy DMAP pairing is not implemented.

Both devices must be on the same local network. Wake the TV with its physical remote if needed. If multicast discovery fails, use Scan IP with the TV's address from Settings > Network. If macOS asks for Local Network permission, approve it yourself for discovery to work.

## Install from scratch

```sh
/opt/homebrew/bin/python3.13 -m venv .venv
.venv/bin/python -m pip install --index-url https://pypi.org/simple -r requirements.txt
PATH=/Users/bryant/.nvm/versions/node/v24.3.0/bin:$PATH npm ci --registry=https://registry.npmjs.org
/Users/bryant/.nvm/versions/node/v24.3.0/bin/node node_modules/electron/install.js
npm test
npm start
```

API references: https://pyatv.dev/development/scan_pair_and_connect/ and https://pyatv.dev/development/features/.

## Installed Mac app and versions

The local app is installed at `~/Applications/Apple TV Remote.app`. Open it from Finder or Spotlight. There are no Raycast control scripts, global shortcuts, or control socket.

This Mac-only local bundle includes Electron and a snapshot of the app code. It uses this project's `.venv` and the installed Python 3.13 runtime. Keep this project folder in place.

Git records the source history locally. `v0.1.0` is the pre-installation baseline, `v0.2.0` adds this installer, and `v0.2.1` fixes packaged bridge startup. The private repository is https://github.com/trulytribal/apple-tv-remote. `v0.3.0` adds foreground-only keyboard controls, shortcut customization, and saved gradient colors. `v0.3.1` replaces color pickers with Midnight (original), Ocean, Forest, Sunset, and Graphite themes. Older color preferences revert to Midnight while custom keyboard shortcuts are kept.

For a future release, edit the source, run `npm test`, then:

```sh
npm version patch --no-git-tag-version
npm run install:mac
git add .
git commit -m "Describe the change"
git tag v0.3.3
git push origin main --tags
```

Use the version that `npm version` prints for the Git tag. `patch` bumps fixes, `minor` bumps new features, and `major` bumps breaking changes. The installer preserves the previous installed bundle under `dist/installed-backup-VERSION` and builds each release under `dist/VERSION`. Quit and reopen the app to load an installed update. Check source history with `git log --oneline` and compare releases with `git diff v0.1.0 v0.2.0`.

`v0.3.2` removes the Raycast control integration entirely.

`v0.3.3` saves encrypted pairing credentials between launches. `v0.3.4` adds the remote app icon. `icon.svg` is the source; `icon.icns` is the version the installer bundles.

`v0.4.0` redesigns the window as a remote and fixes Enter repeating the last clicked button. `ui-test.cjs` checks keyboard control in a real Electron window with a fake Apple TV.
