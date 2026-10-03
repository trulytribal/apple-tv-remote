# Apple TV Remote

Quick Electron remote for Mac, using pyatv 0.18.0 over a private stdin/stdout bridge. No HTTP server, cloud account, or global Python packages.

Run from this folder:

```sh
npm start
```

Select your Apple TV. Click Pair and approve the access grant, then enter the PIN shown on the TV. Pair Companion first for navigation. Click Connect. AirPlay pairing can add playback controls. Pairing credentials stay in memory and are never logged or saved. Pair again after quitting. The Apple TV can retain its remote grant; revoke it under Settings > Remotes and Devices > Remote App and Devices.

Keyboard controls work only while the remote window is in the foreground. Arrow keys navigate, Enter selects, Esc goes back, H opens Home, and Space plays or pauses. Use the gear icon to record custom shortcuts and choose gradient colors. Preferences save locally and survive restarts; Reset defaults restores the original shortcuts and palette. Settings and text inputs do not send keyboard commands to the TV. Volume buttons appear only when pyatv reports support and availability. No power controls are included. This version supports modern on-TV PIN pairing. Legacy DMAP pairing is not implemented.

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

## Raycast commands

Add this project's `raycast` directory to Raycast's Script Commands directories. The five scripts send Play/Pause, Back/Menu, Home, Volume Up, and Volume Down through the running app's owner-only `.runtime/remote.sock`. Keep the app running and paired to your TV.

The client sends each command once. Connection waiting is limited to 5 seconds, and the entire client exchange has a 60-second deadline that includes queued response waiting. A timeout, closed connection, or invalid response after sending means the outcome is unknown. The command may still execute or may already have executed. Check the TV before issuing another command; the client never retries automatically.

The server allows 10 seconds to reach the front of the command queue and 55 seconds overall for a response. Expired or disconnected requests are checked before bridge dispatch, so unsent commands are discarded. A command already dispatched cannot be recalled; missing confirmation reports an unknown outcome. These limits leave room for the bridge's 40-second operation limit and 45-second response limit within the client's 60-second deadline. Incomplete socket requests have a 5-second idle limit.

Server and queue changes load when the app next starts. Restarting clears session pairing, so finish or defer re-pairing accordingly. The client loads its changes on each Raycast invocation.

Run the client checks without opening sockets or contacting a TV:

```sh
.venv/bin/python -B -m unittest test_raycast_client.py
node --test test_raycast_server.cjs
```

## Installed Mac app and versions

The local app is installed at `~/Applications/Apple TV Remote.app`. Search Apple TV Remote in Raycast and press Enter. The five Raycast control scripts stay separate and control the same running app. Assign Raycast hotkeys to those scripts; avoid assigning the same key combination as the app's built-in shortcuts.

This Mac-only local bundle includes Electron and a snapshot of the app code. It uses this project's `.venv` and the installed Python 3.13 runtime. Keep this project folder in place. TV credentials are still session-only; pairing is required after quitting.

Git records the source history locally. `v0.1.0` is the pre-installation baseline, `v0.2.0` adds this installer, and `v0.2.1` fixes packaged bridge startup. The private repository is https://github.com/trulytribal/apple-tv-remote. `v0.3.0` adds foreground-only keyboard controls, shortcut customization, and saved gradient colors.

For a future release, edit the source, run `npm test`, then:

```sh
npm version patch --no-git-tag-version
npm run install:mac
git add .
git commit -m "Describe the change"
git tag v0.3.1
git push origin main --tags
```

Use the version that `npm version` prints for the Git tag. `patch` bumps fixes, `minor` bumps new features, and `major` bumps breaking changes. The installer preserves the previous installed bundle under `dist/installed-backup-VERSION` and builds each release under `dist/VERSION`. Quit and reopen the app to load an installed update. Check source history with `git log --oneline` and compare releases with `git diff v0.1.0 v0.2.0`.
