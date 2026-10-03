#!/bin/bash
# @raycast.schemaVersion 1
# @raycast.title Apple TV Volume Down
# @raycast.mode compact
# @raycast.packageName Apple TV Remote
# @raycast.description Control the connected Apple TV through the running remote app

remote_project="$(cd "$(dirname "$0")/.." && pwd)"
exec "$remote_project/.venv/bin/python" "$remote_project/raycast-client.py" volume_down
