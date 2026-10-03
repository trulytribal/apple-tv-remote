const $ = id => document.getElementById(id);
let devices = [], connected = false, busy = false, caps = {}, pairing = false, pendingCommands = 0;
function status(message, error = false) {$('status').textContent = message; $('status').classList.toggle('error', error);}
function selected() {return devices.find(d => d.id === $('devices').value);}
function update() {
  const device = selected();
  const paired = device?.services.some(s => s.protocol === 'Companion' && s.paired) || device?.services.some(s => s.enabled && s.paired && ['MRP','DMAP'].includes(s.protocol));
  $('setup').hidden = connected;
  $('deviceName').hidden = !connected;
  $('deviceName').textContent = device?.name || 'Apple TV';
  document.body.classList.toggle('is-connected', connected);
  $('pair').hidden = !!paired && !pairing;
  $('protocol').hidden = !!paired && !pairing;
  $('serviceInfo').hidden = !!paired;
  $('badge').textContent = connected ? 'Connected' : pairing ? 'Pairing' : 'Disconnected';
  for (const id of ['scan','scanHost','devices','host','protocol']) $(id).disabled = busy || pairing;
  $('pair').disabled = busy || pairing || !device || !$('protocol').value;
  $('connect').disabled = busy || pairing || !device;
  $('finishPair').disabled = busy; $('cancelPair').disabled = busy;
  $('disconnect').disabled = busy || !connected;
  document.querySelectorAll('[data-command]').forEach(b => {const state = caps[b.dataset.command]; b.disabled = busy || !connected || !(state === 'Available' || (state === 'Unknown' && !b.dataset.command.startsWith('volume_')));});
  $('volume').hidden = !connected || !['volume_up','volume_down'].some(c => caps[c] === 'Available');
  $('pairing').hidden = !pairing;
}
function services() {
  const device = selected();
  $('protocol').replaceChildren();
  const order = ['Companion','AirPlay','MRP','DMAP'];
  const pairable = (device?.services || []).filter(s => ['Mandatory','Optional'].includes(s.pairing) && s.protocol !== 'DMAP').sort((a,b) => order.indexOf(a.protocol)-order.indexOf(b.protocol));
  for (const s of pairable) {const o = document.createElement('option');o.value=s.protocol;o.textContent=s.protocol + (s.paired ? ' · paired' : '');$('protocol').append(o);}
  $('serviceInfo').textContent = device ? `${device.model} · ${device.address}. Pair Companion first for navigation. AirPlay can add playback controls.` : '';
  update();
}
async function run(payload, message) {
  if (busy) return;
  busy = true;update();if(message)status(message);
  try {return await window.remote.request(payload);}
  catch (e) {status(e.message.replace(/^Error invoking remote method '[^']+': Error: /,''),true);return null;}
  finally {busy=false;update();}
}
async function scan(host) {
  const previous = $('devices').value;
  const result = await run({action:'scan',host},'Scanning your network…');
  if (!result) return;
  devices=result.devices;$('devices').replaceChildren();
  for (const d of devices) {const o=document.createElement('option');o.value=d.id;o.textContent=`${d.name} · ${d.address}`;$('devices').append(o);}
  if (devices.some(d=>d.id===previous)) $('devices').value=previous;
  if (!devices.length) {const o=document.createElement('option');o.value='';o.textContent='No Apple TVs found';$('devices').append(o);}
  services();if (devices.some(d => d.services.some(s => s.protocol === 'Companion' && s.paired))) {await connect(); return;}status(devices.length ? 'Select your Apple TV, then pair or connect.' : 'No Apple TVs found. Wake the TV, check your network, or use Scan IP.', !devices.length);
}
async function connect() {
  queue.cancel();
  const result=await run({action:'connect',device:$('devices').value},'Connecting…');
  connected=!!result?.connected;caps=result?.capabilities || {};
  status(result?.needsPairing ? 'Pair Companion, then connect. For older TVs, try AirPlay or MRP.' : connected ? `Connected to ${selected()?.name}. Remote is ready.` : 'Connection failed. Pair the TV or check your network.',!connected);update();
}
$('scan').onclick=()=>scan();$('scanHost').onclick=()=>scan($('host').value.trim());
$('devices').onchange=async()=>{if(connected)await run({action:'disconnect'});connected=false;caps={};services();status('Select Pair or Connect for this Apple TV.');};
$('connect').onclick=connect;
$('pair').onclick=async()=>{const result=await run({action:'pair',device:$('devices').value,protocol:$('protocol').value},'Waiting for pairing approval…');pairing=!!result?.pairing;update();if(pairing){status('Look at the Apple TV screen for a PIN.');$('pin').focus();}else if(result?.cancelled)status('Pairing cancelled.');};
$('finishPair').onclick=async()=>{const pin=$('pin').value;$('pin').value='';if(!/^\d{4}$/.test(pin)){status('Enter the four-digit PIN shown on your TV.',true);return;}const result=await run({action:'pin',pin},'Verifying PIN…');pairing=false;update();if(result?.paired){const s=selected()?.services.find(s=>s.protocol===result.protocol);if(s)s.paired=true;services();await connect();}};
$('pin').onkeydown=e=>{if(e.key==='Enter')$('finishPair').click();};
$('cancelPair').onclick=async()=>{await run({action:'cancel_pair'});pairing=false;$('pin').value='';update();status('Pairing cancelled.');};
$('disconnect').onclick=async()=>{queue.cancel();await run({action:'disconnect'});connected=false;caps={};update();status('Disconnected. Pairing credentials remain in memory until you quit.');};
const queue = new CommandQueue(payload => window.remote.request({action:'command',...payload}), count => {pendingCommands=count;});
async function command(command, keyboard=false) {
  const button=document.querySelector(`[data-command="${command}"]`);
  if(!button || button.disabled)return;
  try {
    const result=await queue.enqueue({command,keyboard});
    if(!result || !connected)return;
    caps=result.capabilities;
    status(command.startsWith('volume_') ? (pendingCommands ? `Adjusting volume · ${pendingCommands} queued` : 'Volume adjusted') : '');
    update();
  } catch(e) {
    // A rejected command is not a connection-lost event. Keep the live remote usable.
    if(connected)status(command.startsWith('volume_') ? 'Volume command failed. The remote is still connected; you can try again.' : e.message.replace(/^Error invoking remote method '[^']+': Error: /,''),true);
    update();
  }
}
document.querySelectorAll('[data-command]').forEach(b=>b.onclick=()=>command(b.dataset.command));
let preferences=RemotePreferences.normalize({}),recording=null;
function applyColors(){for(const [name,color] of Object.entries(RemotePreferences.themes[preferences.theme].colors))document.documentElement.style.setProperty('--'+name,color);}
function renderSettings(){
  $('shortcutList').replaceChildren();
  for(const [name,label] of Object.entries(RemotePreferences.labels)){
    const row=document.createElement('div');row.className='shortcut-binding';
    const text=document.createElement('span');text.textContent=label;
    const button=document.createElement('button');button.textContent=RemotePreferences.display(preferences.shortcuts[name]);
    button.onclick=()=>{recording=name;button.textContent='Press keys…';$('settingsStatus').textContent='Press a new shortcut. Escape cancels recording.';};
    row.append(text,button);$('shortcutList').append(row);
  }
  $('themeList').replaceChildren();
  for(const [id,theme] of Object.entries(RemotePreferences.themes)){
    const button=document.createElement('button');button.className='theme-option';
    button.setAttribute('aria-pressed',String(preferences.theme===id));
    const swatch=document.createElement('span');swatch.className='theme-swatch';swatch.setAttribute('aria-hidden','true');
    for(const [name,color] of Object.entries(theme.colors))swatch.style.setProperty('--'+name,color);
    const label=document.createElement('span');label.textContent=theme.label+(id==='midnight'?' · original':'');
    button.append(swatch,label);button.onclick=async()=>{preferences.theme=id;applyColors();renderSettings();await saveSettings();};
    $('themeList').append(button);
  }
  document.querySelectorAll('[data-command]').forEach(b=>b.title=RemotePreferences.display(preferences.shortcuts[b.dataset.command]));
}
async function saveSettings(){try{preferences=await window.remote.savePreferences(preferences);$('settingsStatus').textContent='Saved';}catch(e){$('settingsStatus').textContent=e.message;}}
$('settingsButton').onclick=()=>{recording=null;queue.cancel();renderSettings();$('settings').showModal();};
$('closeSettings').onclick=()=>{recording=null;$('settings').close();};
$('settings').addEventListener('cancel',()=>{recording=null;});
$('resetSettings').onclick=async()=>{preferences=RemotePreferences.normalize({});recording=null;applyColors();renderSettings();await saveSettings();};
document.addEventListener('keydown',e=>{
  if(!document.hasFocus())return;
  if($('settings').open){
    if(!recording)return;
    e.preventDefault();e.stopPropagation();
    if(e.key==='Escape'){recording=null;renderSettings();$('settingsStatus').textContent='Recording cancelled.';return;}
    const key=RemotePreferences.fromEvent(e);if(!key || e.repeat)return;
    try{const candidate=RemotePreferences.normalize({...preferences,shortcuts:{...preferences.shortcuts,[recording]:key}});preferences=candidate;recording=null;renderSettings();saveSettings();}catch(error){$('settingsStatus').textContent=error.message;}
    return;
  }
  if(e.target.closest('input,select,textarea,[contenteditable]') || (e.target.closest('button') && ['Enter',' '].includes(e.key)))return;
  const key=RemotePreferences.match(e,preferences);
  if(key){e.preventDefault();command(key,true);}
});
window.addEventListener('blur',()=>queue.cancel());
window.remote.preferences().then(value=>{preferences=RemotePreferences.normalize(value);applyColors();renderSettings();}).catch(()=>status('Could not load preferences. Defaults are active.',true));
window.remote.onEvent(msg=>{if(msg.event==='command-result' && connected){caps=msg.capabilities;status(msg.sent.startsWith('volume_') ? 'Volume adjusted' : '');update();}if(msg.event==='disconnected'){queue.cancel();connected=false;caps={};update();status(msg.message,true);}});
update();scan();
