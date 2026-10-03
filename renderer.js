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
const queue = new CommandQueue(command => window.remote.request({action:'command',command}), count => {pendingCommands=count;});
async function command(command) {
  const button=document.querySelector(`[data-command="${command}"]`);
  if(!button || button.disabled)return;
  try {
    const result=await queue.enqueue(command);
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
document.addEventListener('keydown',e=>{if(e.target.closest('input,select') || (e.target.closest('button') && ['Enter',' '].includes(e.key)) || e.metaKey || e.ctrlKey || e.altKey || e.repeat)return;const map={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Enter:'select',Escape:'menu',' ':'play_pause',h:'home',H:'home'};if(map[e.key]){e.preventDefault();command(map[e.key]);}});
window.remote.onShortcut(key => {if(connected)command(key); else status('Connect to your Apple TV to use background shortcuts.',true);});
window.remote.shortcuts().then(bindings => {
  const failed=bindings.filter(b=>!b.registered);
  $('shortcutStatus').textContent=failed.length ? `· ${failed.length} unavailable` : '· active';
  $('shortcutStatus').classList.toggle('error',!!failed.length);
  for(const b of bindings) {
    const row=document.createElement('div');row.className='shortcut-binding';
    const label=document.createElement('span');label.textContent=b.label;
    const key=document.createElement('kbd');key.textContent=b.display + (b.registered ? '' : ' · conflict');
    row.append(label,key);$('shortcutList').append(row);
  }
  if(failed.length){$('shortcutHelp').open=true;status('Some background shortcuts could not register. Another app may be using them.',true);}
}).catch(()=>{$('shortcutStatus').textContent='· unavailable';});
window.remote.onEvent(msg=>{if(msg.event==='command-result' && connected){caps=msg.capabilities;status(msg.sent.startsWith('volume_') ? 'Volume adjusted' : '');update();}if(msg.event==='raycast-error')status(msg.message,true);if(msg.event==='disconnected'){queue.cancel();connected=false;caps={};update();status(msg.message,true);}});
update();scan();
