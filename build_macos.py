"""Build and install a local Mac bundle using the project's official Electron runtime."""
import argparse
import json
from pathlib import Path
import plistlib
import shutil
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--install', action='store_true')
args = parser.parse_args()
root = Path(__file__).resolve().parent
package = json.loads((root / 'package.json').read_text())
version = package['version']
bundle = root / 'dist' / version / 'Apple TV Remote.app'
source = root / 'node_modules/electron/dist/Electron.app'
if not source.is_dir() or not (root / '.venv/bin/python').exists():
    raise SystemExit('Install the project dependencies first. See README.md.')
if bundle.exists():
    marker = bundle / 'Contents/Resources/evolution-local-install.json'
    if not marker.exists():
        raise SystemExit('Build destination already exists without the project marker.')
    shutil.rmtree(bundle)
bundle.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(['/usr/bin/ditto', str(source), str(bundle)], check=True)
resources = bundle / 'Contents/Resources'
app = resources / 'app'
app.mkdir()
files = ['package.json','main.cjs','preload.cjs','index.html','renderer.js','style.css','command-queue.js','preferences.js','bridge.py']
for name in files:
    shutil.copy2(root / name, app / name)
(app / 'backend-root.json').write_text(json.dumps({'path': str(root)}) + '\n')
(resources / 'evolution-local-install.json').write_text(json.dumps({'project':str(root),'version':version})+'\n')
(resources / 'default_app.asar').unlink(missing_ok=True)
(resources / 'electron.icns').unlink(missing_ok=True)
shutil.copy2(root / 'icon.icns', resources / 'icon.icns')
plist_path = bundle / 'Contents/Info.plist'
with plist_path.open('rb') as stream:
    plist = plistlib.load(stream)
(bundle / 'Contents/MacOS/Electron').rename(bundle / 'Contents/MacOS/Apple TV Remote')
plist.pop('ElectronAsarIntegrity', None)
plist.update(CFBundleExecutable='Apple TV Remote', CFBundleIconFile='icon.icns', CFBundleDisplayName='Apple TV Remote', CFBundleName='Apple TV Remote', CFBundleIdentifier='com.evolution.apple-tv-remote', CFBundleShortVersionString=version, CFBundleVersion=version, NSLocalNetworkUsageDescription='Discover and control your Apple TV on the local network.')
with plist_path.open('wb') as stream:
    plistlib.dump(plist, stream)
for helper in (bundle / 'Contents/Frameworks').glob('*.app/Contents/Info.plist'):
    with helper.open('rb') as stream:
        info = plistlib.load(stream)
    info['CFBundleIdentifier'] = info['CFBundleIdentifier'].replace('com.github.Electron','com.evolution.apple-tv-remote')
    info['CFBundleDisplayName'] = info.get('CFBundleDisplayName','Electron Helper').replace('Electron','Apple TV Remote')
    info['CFBundleName'] = info.get('CFBundleName','Electron Helper').replace('Electron','Apple TV Remote')
    with helper.open('wb') as stream:
        plistlib.dump(info, stream)
subprocess.run(['/usr/bin/codesign','--force','--deep','--sign','-',str(bundle)], check=True)
subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(bundle)], check=True)
print('Built ' + str(bundle))
if args.install:
    destination = Path.home() / 'Applications/Apple TV Remote.app'
    if destination.exists():
        marker = destination / 'Contents/Resources/evolution-local-install.json'
        if not marker.exists():
            raise SystemExit('Existing app is not managed by this project. It was left unchanged.')
        existing = json.loads(marker.read_text())
        if existing.get('project') != str(root):
            raise SystemExit('Existing app belongs to another project. It was left unchanged.')
        archive = root / 'dist' / ('installed-backup-' + existing['version']) / destination.name
        if archive.exists():
            raise SystemExit('Backup already exists. Move it before installing another update.')
        archive.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(destination), str(archive))
    destination.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['/usr/bin/ditto',str(bundle),str(destination)], check=True)
    subprocess.run(['/usr/bin/codesign','--verify','--deep','--strict',str(destination)], check=True)
    print('Installed ' + str(destination))
