const {app, BrowserWindow, ipcMain, dialog, safeStorage} = require('electron');
const {spawn} = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
// The packaged app carries the bridge as its own program. From source, it runs in the project's Python.
const [bridgeProgram, bridgeArgs] = app.isPackaged
  ? [path.join(process.resourcesPath, 'bridge/bridge'), []]
  : [path.join(__dirname, '../.venv/bin/python'), ['-u', path.join(__dirname, 'bridge.py')]];
const isMac = process.platform === 'darwin';
// Electron only looks for a keyring on desktops it knows, and Hyprland is not one of them.
if (process.platform === 'linux' && !/KDE/.test(process.env.XDG_CURRENT_DESKTOP || '')) app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
// Chromium scales the page by the desktop's text size but leaves the window alone, so they stop matching.
if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') app.commandLine.appendSwitch('force-device-scale-factor', '1');
const {normalize, themes} = require('./preferences.js');
let preferences;
function readPreferences(){try{return normalize(JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'preferences.json'),'utf8')));}catch{return normalize({});}}
let commandTail=Promise.resolve();
let credentials = [];
let credentialSaved = false;

function credentialFile() {return path.join(app.getPath('userData'), 'pairing.enc');}
function loadCredentials() {
  try {
    if (safeStorage.isEncryptionAvailable()) {
      credentials = JSON.parse(safeStorage.decryptString(fs.readFileSync(credentialFile())));
    }
  } catch {}
}
function rememberCredential({device, protocol, credential}) {
  credentials = credentials.filter(entry => entry.device !== device || entry.protocol !== protocol);
  credentials.push({device, protocol, credential});
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    const destination = credentialFile();
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.writeFileSync(destination + '.tmp', safeStorage.encryptString(JSON.stringify(credentials)), {mode:0o600});
    fs.renameSync(destination + '.tmp', destination);
    return true;
  } catch {return false;}
}

let win, bridge, nextId = 0;
const pending = new Map();
let stopping = false;
function request(payload) {
  if(payload.action !== 'command') return rawRequest(payload);
  const result=commandTail.then(()=>{
    if(payload.keyboard && !win?.isFocused())throw new Error('Remote lost focus. No keyboard command was sent.');
    return rawRequest(payload);
  });
  commandTail=result.catch(()=>{});
  return result;
}
function rawRequest(payload) {
  return new Promise((resolve, reject) => {
    if (!bridge || bridge.exitCode !== null || !bridge.stdin.writable) return reject(new Error('Bridge is offline. Restart the app.'));
    const id = ++nextId;
    const timer = setTimeout(() => {pending.delete(id); reject(new Error('Request timed out. Restart the app and retry.'));}, 45000);
    pending.set(id, {resolve, reject, timer, action:payload.action});
    if (payload.action === 'pin') credentialSaved = false;
    bridge.stdin.write(JSON.stringify({...payload, id}) + '\n');
  });
}
function startBridge() {
  bridge = spawn(bridgeProgram, [...bridgeArgs, '--remember-pairing'], {stdio: ['pipe', 'pipe', 'pipe']});
  readline.createInterface({input: bridge.stdout}).on('line', line => {
    let msg; try {msg = JSON.parse(line);} catch {return;}
    if (msg.event === 'credential') {credentialSaved = rememberCredential(msg); return;}
    if (msg.event) {win?.webContents.send('bridge-event', msg); return;}
    const p = pending.get(msg.id); if (!p) return;
    clearTimeout(p.timer); pending.delete(msg.id);
    if (msg.ok) p.resolve(p.action === 'pin' ? {...msg.result, remembered:credentialSaved} : msg.result);
    else p.reject(new Error(msg.error));
  });
  rawRequest({action:'restore_credentials', credentials}).catch(()=>{});
  // Never print library stderr: it can contain sensitive protocol details.
  bridge.stderr.resume();
  const failed = () => {
    for (const p of pending.values()) {clearTimeout(p.timer); p.reject(new Error('Python bridge stopped. Restart the app.'));}
    pending.clear();
    if (!stopping) win?.webContents.send('bridge-event', {event:'disconnected', message:'Python bridge stopped. Restart the app.'});
  };
  bridge.on('error', failed); bridge.on('exit', failed);
}
app.setName('Apple TV Remote');
const ownsInstance=app.requestSingleInstanceLock();
if(!ownsInstance)app.quit();
app.on('second-instance',()=>{if(win){win.show();win.focus();}});
if(ownsInstance)app.whenReady().then(() => {
  preferences=readPreferences();
  win = new BrowserWindow({width:308, height:690, resizable:false, maximizable:false, fullscreenable:false, ...(isMac ? {titleBarStyle:'hiddenInset', trafficLightPosition:{x:18, y:18}} : {frame:false, transparent:true}), title:'Apple TV Remote', backgroundColor:themes[preferences.theme].colors.shell, webPreferences:{preload:path.join(__dirname,'preload.cjs'), contextIsolation:true, nodeIntegration:false, sandbox:true}});
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  win.webContents.on('will-navigate', e => e.preventDefault());
  ipcMain.handle('remote', async (event, payload) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Invalid caller');
    if (!payload || !['scan','connect','disconnect','pair','pin','cancel_pair','command'].includes(payload.action)) throw new Error('Invalid action');
    if (payload.action === 'pair') {
      const answer = await dialog.showMessageBox(win, {type:'question', buttons:['Cancel','Pair Apple TV'], defaultId:0, cancelId:0, message:'Allow this computer to control the selected Apple TV?', detail:'This computer remembers the pairing. You can revoke access in Apple TV Settings > Remotes and Devices > Remote App and Devices.'});
      if (answer.response !== 1) return {cancelled:true};
    }
    if(payload.keyboard && !win.isFocused())throw new Error('Focus the remote to use keyboard controls.');
    return request(payload);
  });
  loadCredentials();
  ipcMain.handle('preferences-get', event => {
    if(event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame)throw new Error('Invalid caller');
    return preferences;
  });
  ipcMain.handle('preferences-save', (event, value) => {
    if(event.sender!==win.webContents || event.senderFrame!==win.webContents.mainFrame)throw new Error('Invalid caller');
    const next=normalize(value),directory=app.getPath('userData');
    fs.mkdirSync(directory,{recursive:true});
    const destination=path.join(directory,'preferences.json');
    fs.writeFileSync(destination+'.tmp',JSON.stringify(next),{mode:0o600});
    fs.renameSync(destination+'.tmp',destination);preferences=next;return preferences;
  });
  startBridge();
  win.loadFile(path.join(__dirname,'index.html'));

});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {stopping = true; bridge?.stdin.end(); setTimeout(()=>bridge?.kill(), 1500).unref();});
