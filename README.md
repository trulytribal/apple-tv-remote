# Apple TV Remote

A slim Apple TV remote for your Mac. Control your TV with the mouse or, better, the keyboard.

![The remote in two finishes, the TV chooser, and settings](docs/screenshot.png)

- **Keyboard first.** Arrow keys move, Return selects, and the on-screen buttons respond as you type.
- **Pairs once.** Enter the code from your TV the first time. After that, the app connects when you open it.
- **Yours to adjust.** Change any shortcut and pick from five finishes.
- **Local only.** The app talks to your Apple TV over your own network. There is no account and no server.

## Requirements

- A Mac with Python 3.13 and Node.js 24
- An Apple TV on the same network that shows a pairing code on screen

These are the versions the app is developed on. Others may work.

## Install

```sh
git clone https://github.com/trulytribal/apple-tv-remote.git
cd apple-tv-remote
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npx install-electron
npm run install:mac
```

This puts **Apple TV Remote** in `~/Applications`, so you can open it from Spotlight, Raycast, or Finder. The installed app uses the Python environment in this folder, so keep the folder where it is.

To run it without installing, use `npm start`.

## First connection

1. Open the app and allow Local Network access if macOS asks.
2. Choose your Apple TV and click **Connect**.
3. Approve pairing, then enter the four-digit code shown on the TV.

If your TV doesn't appear, wake it and check that both devices are on the same network. You can also enter its IP address under **More options**. The address is on the Apple TV in Settings → Network.

## Shortcuts

| Control | Key |
| --- | --- |
| Move | Arrow keys |
| Select | Return |
| Back | Esc |
| Home | H |
| Play or pause | Space |
| Volume down / up | - / = |

Shortcuts work while the remote is the active window. Change them in Settings, the bottom-left button on the remote.

Volume buttons appear when your Apple TV reports that it can control volume.

## Pairing data

Pairing credentials are encrypted with a key held in your macOS Keychain and stored in `~/Library/Application Support/Apple TV Remote`. macOS may ask for Keychain access after you install an update, because each build is signed locally.

To revoke access, open Settings → Remotes and Devices → Remote App and Devices on the Apple TV.

## Development

The app is an Electron window that sends commands to a small Python process, which controls the TV through [pyatv](https://pyatv.dev). They communicate over standard input and output.

| Path | Contents |
| --- | --- |
| `src/` | The app: window, interface, and Python bridge |
| `tests/` | App logic, bridge, and keyboard tests |
| `scripts/` | macOS build and install script |
| `assets/` | App icon |

```sh
npm start            # run from source
npm test             # run every test
npm run install:mac  # build and install to ~/Applications
```

The tests use a simulated Apple TV, so you don't need a real one. `npm run install:mac` moves the previously installed version to `dist/`. Quit and reopen the app to load an update.

## Limitations

- macOS only.
- No power control.
- Older Apple TVs that use the legacy DMAP pairing method are not supported.

## License

[MIT](LICENSE)

This project is not affiliated with Apple. Apple TV is a trademark of Apple Inc.
