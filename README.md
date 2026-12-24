# Apple TV Remote

A slim Apple TV remote for macOS and Linux. Control your TV with the mouse or, better, the keyboard.

![The remote in two finishes, the TV chooser, and settings](docs/screenshot.png)

- **Keyboard first.** Arrow keys move, Return selects, and the on-screen buttons respond as you type.
- **Turns the TV on.** Wake your Apple TV, or put it to sleep, with the power button.
- **Pairs once.** Enter the code from your TV the first time. After that, the app connects when you open it.
- **Yours to adjust.** Change any shortcut and pick from five finishes.
- **Local only.** The app talks to your Apple TV over your own network. There is no account and no server.

## Install

You need an Apple TV on the same network that shows a pairing code on screen.

**Mac (Apple silicon):** download the `.dmg` from [Releases](https://github.com/trulytribal/apple-tv-remote/releases), open it, and drag the app to Applications.

**Omarchy and Arch Linux:** download [`linux/PKGBUILD`](linux/PKGBUILD) into an empty folder and run `makepkg -si` there.

**Other Linux:** download the `.tar.gz` from [Releases](https://github.com/trulytribal/apple-tv-remote/releases), unpack it, and run `apple-tv-remote`.

## First connection

1. Open the app. On a Mac, allow Local Network access if asked.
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
| Turn the TV on or off | P |

Shortcuts work while the remote is the active window. Change them in Settings, the bottom-left button on the remote.

Volume buttons appear when your Apple TV reports that it can control volume.

## Pairing data

Pairing credentials are encrypted with a key held in the macOS Keychain or your Linux keyring. On Linux, a keyring such as GNOME Keyring must be running, or you will need to pair each time.

To revoke access, open Settings → Remotes and Devices → Remote App and Devices on the Apple TV.

## Development

The app is an Electron window that sends commands to a small Python process, which controls the TV through [pyatv](https://pyatv.dev). They communicate over standard input and output.

| Path | Contents |
| --- | --- |
| `src/` | The app: window, interface, and Python bridge |
| `tests/` | App logic, bridge, and keyboard tests |
| `scripts/` | Packaging scripts |
| `linux/` | Desktop entry and Arch package recipe |
| `assets/` | App icon |

Running from source needs Node.js 24 and Python 3.13:

```sh
git clone https://github.com/trulytribal/apple-tv-remote.git
cd apple-tv-remote
python3.13 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npx install-electron
npm start
```

| Command | Result |
| --- | --- |
| `npm test` | Run every test |
| `npm run build:mac` | Build the `.dmg` |
| `npm run release:mac` | Build, sign, and notarize the `.dmg` |
| `npm run build:linux` | Build the `.tar.gz`, on Linux |
| `npm run install:mac` | Build and install to `~/Applications` |

Packaging also needs [uv](https://docs.astral.sh/uv/), which supplies the Python that ships inside the app.

The tests use a simulated Apple TV, so you don't need a real one.

## Limitations

- No Windows version.
- Older Apple TVs that use the legacy DMAP pairing method are not supported.

## License

[MIT](LICENSE)

This project is not affiliated with Apple. Apple TV is a trademark of Apple Inc.
