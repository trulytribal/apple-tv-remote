# Verification

- Electron 44.5.1 installed from npm; official Electron binary downloaded using its package installer.
- pyatv 0.18.0 installed from PyPI in project .venv, with frozen requirements.
- Six tests passed: renderer isolation, command allowlist, connection requirement, strict volume gating, successful pairing credential handling, pairing failure, and scan filtering are covered across six test cases.
- Real multicast discovery found Living Room, Apple TV 4K generation 2, at 192.168.1.227.
- Native Electron accessibility and screenshot inspection showed Connected, Companion paired, and Sent play pause. This means the bridge completed real pairing, connection, and a command without reporting an error.
- No agent-initiated playback or power command was sent. Physical TV response to each control was not independently observed.
- The window was left running and connected. Credentials stay in memory until the app quits.
