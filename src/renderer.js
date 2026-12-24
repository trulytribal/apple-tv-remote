const $ = id => document.getElementById(id);
const commandButtons = [...document.querySelectorAll('[data-command]')];
const commandButton = command => document.querySelector(`[data-command="${command}"]`);
let devices = [], selectedId = null, connected = false, busy = false, caps = {}, power = 'Unknown', pairing = false, needsPairing = false;
// The remote shows while the app looks for a known TV. The chooser appears only when a person has to act.
let choosing = false;

function status(message, error = false) {$('status').textContent = message; $('status').classList.toggle('error', error);}
function selected() {return devices.find(d => d.id === selectedId);}
function isPaired(device) {
  return !!device?.services.some(s => s.enabled && s.paired && ['Companion','MRP','DMAP'].includes(s.protocol));
}
function update() {
  const device = selected();
  $('remote').hidden = !connected && choosing;
  $('setup').hidden = connected || !choosing;
  $('chooser').hidden = pairing;
  $('advanced').hidden = pairing;
  $('pairing').hidden = !pairing;
  $('emptyHelp').hidden = busy || devices.length > 0;
  $('connect').hidden = !devices.length;
  $('scan').classList.toggle('primary', !devices.length); $('scan').classList.toggle('plain', devices.length > 0);
  $('pairOptions').hidden = !device || !$('protocol').value;
  $('pair').hidden = isPaired(device) && !pairing && !needsPairing;
  $('deviceName').textContent = connected && device ? device.name : 'Apple TV Remote';
  $('badge').textContent = connected ? 'Connected' : pairing ? 'Pairing' : 'Disconnected';
  document.body.classList.toggle('searching', busy && !connected);
  for (const id of ['scan','scanHost','host','protocol']) $(id).disabled = busy || pairing;
  $('pair').disabled = busy || pairing || !device || !$('protocol').value;
  $('connect').disabled = busy || pairing || !device;
  $('finishPair').disabled = busy; $('cancelPair').disabled = busy;
  $('disconnect').hidden = !connected;
  $('disconnect').disabled = busy;
  // The power button also works while disconnected: it connects first, then wakes the TV.
  $('power').hidden = pairing || (connected ? caps.power !== 'Available' : !isPaired(device));
  document.body.classList.toggle('off', connected && power === 'Off');
  for (const b of commandButtons) {
    if (b === $('power')) {b.disabled = busy; continue;}
    const state = caps[b.dataset.command];
    b.disabled = busy || !connected || !(state === 'Available' || (state === 'Unknown' && !b.dataset.command.startsWith('volume_')));
  }
  $('volume').hidden = connected && !['volume_up','volume_down'].some(c => caps[c] === 'Available');
}
function renderDevices() {
  $('devices').replaceChildren();
  for (const device of devices) {
    const row = document.createElement('label'); row.className = 'device';
    const radio = document.createElement('input'); radio.type = 'radio'; radio.name = 'device'; radio.value = device.id;
    radio.checked = device.id === selectedId;
    radio.onchange = () => {selectedId = device.id; needsPairing = false; renderProtocols(); status('');};
    const text = document.createElement('span');
    const name = document.createElement('strong'); name.textContent = device.name;
    const detail = document.createElement('small'); detail.textContent = `${device.model} · ${device.address}`;
    text.append(name, detail); row.append(radio, text); $('devices').append(row);
  }
  renderProtocols();
}
function renderProtocols() {
  $('protocol').replaceChildren();
  const order = ['Companion','AirPlay','MRP'];
  const pairable = (selected()?.services || [])
    .filter(s => s.enabled && ['Mandatory','Optional'].includes(s.pairing) && order.includes(s.protocol))
    .sort((a, b) => order.indexOf(a.protocol) - order.indexOf(b.protocol));
  for (const s of pairable) {
    const option = document.createElement('option'); option.value = s.protocol;
    option.textContent = s.protocol + (s.paired ? ' (paired)' : ''); $('protocol').append(option);
  }
  update();
}
function errorText(error) {return error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');}
async function run(payload, message) {
  if (busy) return;
  busy = true; update(); if (message) status(message);
  try {return await window.remote.request(payload);}
  catch (e) {status(errorText(e), true); return null;}
  finally {busy = false; update();}
}
async function scan(host) {
  const result = await run({action:'scan', host}, 'Looking for your Apple TV…');
  if (!result) {choosing = true; update(); return;}
  devices = result.devices; needsPairing = false;
  if (!selected()) selectedId = (devices.find(isPaired) || devices[0])?.id ?? null;
  renderDevices();
  if (isPaired(selected())) {await connect(); return;}
  choosing = true; update();
  status(devices.length ? 'Choose your Apple TV' : 'No Apple TV found', false);
}
function showConnection(result) {
  connected = !!result.connected; caps = result.capabilities || {}; power = result.power || 'Unknown';
  if (!connected) choosing = true;
  update();
}
async function connect() {
  queue.cancel();
  const result = await run({action:'connect', device:selectedId}, `Connecting to ${selected()?.name}…`);
  if (!result) {choosing = true; update(); return;}
  needsPairing = !!result.needsPairing;
  if (result.protocol) $('protocol').value = result.protocol;
  showConnection(result);
  status(connected ? '' : needsPairing ? 'This Apple TV needs to be paired.' : 'This Apple TV did not offer compatible remote controls.', !connected && !needsPairing);
}
async function pair() {
  const result = await run({action:'pair', device:selectedId, protocol:$('protocol').value}, 'Starting pairing…');
  pairing = !!result?.pairing; update();
  if (pairing) {status(''); $('pin').focus();}
  else if (result?.cancelled) status('Pairing cancelled.');
}
async function finishPair() {
  const pin = $('pin').value;
  if (!/^\d{4}$/.test(pin)) {status('Enter the four-digit code shown on your TV.', true); return;}
  $('pin').value = '';
  const result = await run({action:'pin', pin}, 'Connecting…');
  pairing = false;
  if (result?.paired) {
    const service = selected()?.services.find(s => s.protocol === result.pairedProtocol);
    if (service) service.paired = true;
    needsPairing = false;
    renderProtocols(); showConnection(result);
    status([connected ? '' : 'Code accepted. Select Connect to try again.', result.remembered === false ? 'This pairing could not be saved.' : ''].filter(Boolean).join(' '));
  }
  update();
}
$('scan').onclick = () => scan();
$('scanHost').onclick = () => scan($('host').value.trim());
$('host').onkeydown = e => {if (e.key === 'Enter') {e.preventDefault(); $('scanHost').click();}};
// One button does the whole job: connect, and start pairing if the TV asks for it.
$('chooser').onsubmit = async e => {e.preventDefault(); await connect(); if (needsPairing) await pair();};
$('pair').onclick = pair;
$('pairing').onsubmit = e => {e.preventDefault(); finishPair();};
$('pin').oninput = () => {$('pin').value = $('pin').value.replace(/\D/g, ''); if ($('pin').value.length === 4) finishPair();};
$('cancelPair').onclick = async () => {await run({action:'cancel_pair'}); pairing = false; $('pin').value = ''; update(); status('Pairing cancelled.');};
$('disconnect').onclick = async () => {
  closeSettings(); queue.cancel();
  await run({action:'disconnect'});
  showConnection({}); status('Disconnected');
};

const queue = new CommandQueue(payload => window.remote.request({action:'command', ...payload}));
async function command(name, keyboard = false) {
  const button = commandButton(name);
  if (!button || button.disabled || button.hidden) return;
  if (name === 'power' && !connected) {
    await connect();
    if (!connected || power === 'On') return;
  }
  try {
    const result = await queue.enqueue({command:name, keyboard});
    if (!result || !connected) return;
    caps = result.capabilities; power = result.power || power; status(name === 'power' && power === 'Off' ? 'Turning off…' : ''); update();
  } catch (e) {
    // A rejected command is not a connection-lost event. Keep the live remote usable.
    if (connected) status(name.startsWith('volume_') ? 'Volume didn’t change. Try again.' : errorText(e), true);
    update();
  }
}
for (const b of commandButtons) {
  b.onclick = () => command(b.dataset.command);
  // A clicked button must not keep focus, or Enter would press it again instead of selecting on the TV.
  b.addEventListener('mousedown', e => e.preventDefault());
  // Every remote button has its own key, so Tab skips them.
  b.tabIndex = -1;
}
const release = () => commandButtons.forEach(b => b.classList.toggle('pressed', false));

let preferences = RemotePreferences.normalize({}), recording = null;
function applyColors() {
  for (const [name, color] of Object.entries(RemotePreferences.themes[preferences.theme].colors)) document.documentElement.style.setProperty('--' + name, color);
}
function renderSettings() {
  $('shortcutList').replaceChildren();
  for (const [name, label] of Object.entries(RemotePreferences.labels)) {
    const row = document.createElement('div'); row.className = 'shortcut-binding';
    const text = document.createElement('span'); text.textContent = label;
    const button = document.createElement('button'); button.textContent = RemotePreferences.display(preferences.shortcuts[name]);
    button.setAttribute('aria-label', `${label}: ${button.textContent}`);
    button.onclick = () => {recording = name; renderSettings(); $('settingsStatus').textContent = 'Press the new key, or esc to cancel.';};
    if (recording === name) {button.className = 'recording'; button.textContent = 'Press a key';}
    row.append(text, button); $('shortcutList').append(row);
  }
  $('themeList').replaceChildren();
  for (const [id, theme] of Object.entries(RemotePreferences.themes)) {
    const button = document.createElement('button'); button.className = 'theme-option';
    button.setAttribute('aria-pressed', String(preferences.theme === id));
    const swatch = document.createElement('span'); swatch.className = 'theme-swatch'; swatch.setAttribute('aria-hidden', 'true');
    for (const [name, color] of Object.entries(theme.colors)) swatch.style.setProperty('--' + name, color);
    const label = document.createElement('span'); label.textContent = theme.label;
    button.append(swatch, label);
    button.onclick = async () => {preferences.theme = id; applyColors(); renderSettings(); await saveSettings();};
    $('themeList').append(button);
  }
  for (const b of commandButtons) b.title = `${RemotePreferences.labels[b.dataset.command]} (${RemotePreferences.display(preferences.shortcuts[b.dataset.command])})`;
}
async function saveSettings() {
  try {preferences = await window.remote.savePreferences(preferences); $('settingsStatus').textContent = 'Saved';}
  catch (e) {$('settingsStatus').textContent = errorText(e);}
}
function openSettings() {
  recording = null; queue.cancel(); renderSettings();
  $('settingsStatus').textContent = 'Click a shortcut to change it.';
  $('settings').showModal();
}
$('settingsButton').onclick = openSettings;
$('setupSettings').onclick = openSettings;
function closeSettings() {
  recording = null; $('settings').close();
  // Closing returns focus to the settings button, which would capture the next Enter.
  document.activeElement?.blur();
}
$('closeSettings').onclick = closeSettings;
$('settings').addEventListener('cancel', e => {e.preventDefault(); closeSettings();});
$('resetSettings').onclick = async () => {preferences = RemotePreferences.normalize({}); recording = null; applyColors(); renderSettings(); await saveSettings();};

document.addEventListener('keydown', e => {
  if (!document.hasFocus()) return;
  if ($('settings').open) {
    if (!recording) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') {recording = null; renderSettings(); $('settingsStatus').textContent = 'Click a shortcut to change it.'; return;}
    const key = RemotePreferences.fromEvent(e); if (!key || e.repeat) return;
    try {
      preferences = RemotePreferences.normalize({...preferences, shortcuts:{...preferences.shortcuts, [recording]:key}});
      recording = null; renderSettings(); saveSettings();
    } catch (error) {$('settingsStatus').textContent = error.message;}
    return;
  }
  if (e.target.closest('input,select,textarea,[contenteditable]') || (e.target.closest('button,summary') && ['Enter',' '].includes(e.key))) return;
  const name = RemotePreferences.match(e, preferences);
  if (name) {e.preventDefault(); commandButton(name).classList.toggle('pressed', true); command(name, true);}
});
document.addEventListener('keyup', release);
window.addEventListener('blur', () => {release(); queue.cancel();});
window.remote.preferences()
  .then(value => {preferences = RemotePreferences.normalize(value); applyColors(); renderSettings();})
  .catch(() => status('Could not load preferences. Defaults are active.', true));
window.remote.onEvent(msg => {
  if (msg.event === 'power') {power = msg.power; status(''); update();}
  if (msg.event !== 'disconnected') return;
  queue.cancel(); showConnection({}); status(msg.message, true);
});
update(); scan();
