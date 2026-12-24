#!/usr/bin/env bash
# Freeze the Python bridge so the packaged app needs no Python on the user's computer.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build
# uv's own Python runs on older systems than Homebrew's or a distribution's.
uv run --no-project --isolated --managed-python --python 3.13 --with-requirements requirements.txt --with pyinstaller==6.22.3 \
  pyinstaller --noconfirm --log-level WARN --name bridge --onedir --console \
  --collect-submodules pyatv --collect-submodules zeroconf --hidden-import _cffi_backend \
  --distpath build/dist --workpath build/work --specpath build src/bridge.py
