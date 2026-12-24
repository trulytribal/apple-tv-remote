// Drives the real page in Electron with a fake Apple TV. This file is also its own preload.
const fakeTV = () => {
  const {contextBridge} = require('electron');
  const commands = ['up','down','left','right','select','menu','home','play_pause','volume_up','volume_down','power'];
  const capabilities = Object.fromEntries(commands.map(c => [c, 'Available']));
  const sent = [];
  let power = 'On';
  const services = [{protocol:'Companion', pairing:'Mandatory', enabled:true, paired:true}];
  contextBridge.exposeInMainWorld('sent', () => sent.splice(0));
  contextBridge.exposeInMainWorld('remote', {
    request: async payload => {
      if (payload.action === 'scan') return {devices:[{id:'tv', name:'Living Room', model:'Apple TV 4K', address:'192.0.2.1', services}]};
      if (payload.action === 'connect') return {connected:true, capabilities, power};
      if (payload.action === 'command') {sent.push(payload.command); if (payload.command === 'power') power = power === 'On' ? 'Off' : 'On'; return {sent:payload.command, capabilities, power};}
      return {};
    },
    preferences: async () => ({}), savePreferences: async value => value, onEvent: () => {}
  });
};

async function run() {
  const {app, BrowserWindow} = require('electron');
  const assert = require('node:assert/strict');
  const path = require('node:path');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await app.whenReady();
  const win = new BrowserWindow({width:308, height:690, show:false, webPreferences:{preload:__filename, sandbox:false}});
  const page = win.webContents;
  await win.loadFile(path.join(__dirname, '../src/index.html'));
  page.debugger.attach();
  await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', {enabled:true});
  const js = code => page.executeJavaScript(code);
  while (!await js("badge.textContent === 'Connected'")) await wait(50);
  const press = async key => {
    page.sendInputEvent({type:'keyDown', keyCode:key});
    if (key === 'Return') page.sendInputEvent({type:'char', keyCode:'\r'});
    page.sendInputEvent({type:'keyUp', keyCode:key});
    await wait(60);
    return js('sent()');
  };
  const click = async selector => {
    await js('Promise.allSettled(document.getAnimations().map(a => a.finished)).then(() => {})');
    const point = await js(`(() => {const r = document.querySelector('${selector}').getBoundingClientRect(); return {x:Math.round(r.x + r.width / 2), y:Math.round(r.y + r.height / 2)};})()`);
    for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({type, ...point, button:'left', clickCount:1});
    await wait(60);
    return js('sent()');
  };

  assert.deepEqual(await press('Return'), ['select'], 'Enter selects');
  for (const command of ['menu', 'home', 'play_pause', 'volume_up']) {
    assert.deepEqual(await click(`[data-command=${command}]`), [command], `clicking ${command} works`);
    assert.deepEqual(await press('Return'), ['select'], `Enter selects after clicking ${command}`);
    assert.deepEqual(await press('Space'), ['play_pause'], `Space plays or pauses after clicking ${command}`);
  }
  await click('#settingsButton');
  assert.equal(await js('settings.open'), true);
  await click('#closeSettings');
  assert.deepEqual(await press('Return'), ['select'], 'Enter selects after closing settings');
  assert.equal(await js('settings.open'), false, 'Enter does not reopen settings');
  await click('#settingsButton');
  await press('Escape');
  assert.equal(await js('settings.open'), false, 'Escape closes settings');
  assert.deepEqual(await press('Return'), ['select'], 'Enter selects after escaping settings');
  const off = () => js("document.body.classList.contains('off')");
  assert.deepEqual(await click('#power'), ['power'], 'the power button turns the TV off');
  assert.equal(await off(), true, 'the remote shows that the TV is off');
  assert.equal(await js('document.getElementById("status").textContent'), 'Turning off…');
  assert.deepEqual(await press('Return'), ['select'], 'Enter selects after clicking power');
  assert.deepEqual(await press('P'), ['power'], 'P turns the TV back on');
  assert.equal(await off(), false);
  console.log('ui-test: keyboard controls pass');
}

if (process.type === 'renderer') fakeTV();
else run().then(() => process.exit(0), error => {console.error(error?.message ?? error); process.exit(1);});
