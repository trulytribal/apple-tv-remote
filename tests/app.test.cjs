const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('renderer stays isolated and no HTTP service exists',()=>{
  const main=fs.readFileSync('src/main.cjs','utf8');
  assert.match(main,/contextIsolation:true/);assert.match(main,/nodeIntegration:false/);assert.match(main,/sandbox:true/);
  assert.doesNotMatch(main,/createServer|listen\(/);
  assert.match(fs.readFileSync('src/index.html','utf8'),/connect-src 'none'/);
});
const Queue=require('../src/command-queue.js');
const Preferences=require('../src/preferences.js');
test('rapid taps are all sent sequentially, including after a command error',async()=>{
  let active=0,maxActive=0;const sent=[];
  const q=new Queue(async command=>{active++;maxActive=Math.max(maxActive,active);sent.push(command);await new Promise(r=>setTimeout(r,5));active--;if(sent.length===1)throw new Error('notification timeout');return {sent:command};});
  const result=await Promise.allSettled([q.enqueue('volume_down'),q.enqueue('volume_down'),q.enqueue('volume_down')]);
  assert.equal(maxActive,1);assert.deepEqual(sent,['volume_down','volume_down','volume_down']);assert.equal(result[0].status,'rejected');assert.equal(result[1].status,'fulfilled');assert.equal(result[2].status,'fulfilled');
});
test('genuine disconnect discards unsent taps and ignores stale response',async()=>{
  let release;const sent=[];
  const q=new Queue(command=>{sent.push(command);return new Promise(r=>{release=r;});});
  const first=q.enqueue('volume_down'),second=q.enqueue('volume_down');q.cancel();release({sent:'volume_down'});
  assert.equal(await first,null);assert.equal(await second,null);assert.deepEqual(sent,['volume_down']);
});
test('preferences validate unique shortcuts and preset themes and match exact modifiers',()=>{
  const prefs=Preferences.normalize({});
  assert.equal(Preferences.match({key:'ArrowUp'},prefs),'up');
  assert.equal(Preferences.match({key:'ArrowUp',ctrlKey:true},prefs),null);
  assert.equal(Preferences.match({key:'ArrowUp',repeat:true},prefs),null);
  assert.throws(()=>Preferences.normalize({shortcuts:{up:'H'}}),/unique/);
  assert.throws(()=>Preferences.normalize({theme:'custom'}),/available/);
  assert.equal(Preferences.normalize({colors:{start:'#ffffff'},shortcuts:{home:'Ctrl+K'}}).theme,'midnight');
  assert.equal(Preferences.normalize({theme:'ocean'}).theme,'ocean');
  assert.equal(Preferences.normalize({shortcuts:{up:'Ctrl+K'}}).shortcuts.up,'Ctrl+K');
  assert.equal(Preferences.fromEvent({key:'k',ctrlKey:true}),'Ctrl+K');
});
test('settings saved before the power button keep their shortcuts',()=>{
  const {power,...shortcuts}=Preferences.defaults.shortcuts;
  assert.equal(Preferences.normalize({shortcuts}).shortcuts.power,'P');
  const old=Preferences.normalize({shortcuts:{...shortcuts,play_pause:'P'}}).shortcuts;
  assert.equal(old.play_pause,'P');assert.equal(old.power,'Shift+P');
});
const vm=require('node:vm');
function rendererHarness({paired = true, pinReply, power} = {}) {
  const elements=new Map(),buttons=new Map();let event,keydown,focused=true;
  class Element {
    constructor(id=''){this.id=id;this.value='';this.children=[];this.disabled=false;this.hidden=false;this.textContent='';this.dataset={};this.classList={toggle(){}};this.style={setProperty(){}};this.attributes={};}
    replaceChildren(){this.children=[];this.value='';}
    append(...children){this.children.push(...children);if(this.id==='protocol' && !this.value)this.value=children[0]?.value||'';}
    setAttribute(name,value){this.attributes[name]=value;}
    focus(){}
    addEventListener(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
  }
  const ids=['badge','devices','protocol','scan','scanHost','host','pair','connect','finishPair','cancelPair','disconnect','volume','pairing','remote','chooser','advanced','emptyHelp','pairOptions','setupSettings','pin','status','setup','deviceName','shortcutList','settings','settingsButton','closeSettings','resetSettings','settingsStatus','themeList'];
  for(const id of ids)elements.set(id,new Element(id));
  for(const cmd of ['up','down','left','right','select','menu','home','play_pause','volume_up','volume_down','power']){const b=new Element();b.dataset.command=cmd;buttons.set(cmd,b);}
  elements.set('power',buttons.get('power'));
  const caps=Object.fromEntries([...buttons.keys()].map(c=>[c,'Available']));
  let failures=0;const sent=[], requests=[];
  const remote={request:async payload=>{requests.push(payload.action);if(payload.action==='scan')return {devices:[{id:'tv',name:'Living Room',model:'TV',address:'192.0.2.1',services:[{protocol:'Companion',pairing:'Mandatory',enabled:true,paired}]}]};if(payload.action==='pair')return {pairing:true};if(payload.action==='pin')return {...pinReply,capabilities:pinReply?.connected ? caps : undefined};if(payload.action==='connect')return paired ? {connected:true,capabilities:caps,power} : {connected:false,needsPairing:true,protocol:'Companion'};if(payload.action==='command'){sent.push(payload.command);await new Promise(r=>setTimeout(r,3));if(failures-->0)throw new Error('timeout');return {sent:payload.command,capabilities:caps};}},onEvent:cb=>{event=cb;},preferences:async()=>Preferences.normalize({}),savePreferences:async value=>Preferences.normalize(value)};
  const document={getElementById:id=>elements.get(id),querySelectorAll:()=>[...buttons.values()],querySelector:selector=>buttons.get(selector.match(/"([^"\\]+)"/)[1]),createElement:()=>new Element(),addEventListener:(name,cb)=>{if(name==='keydown')keydown=cb;},hasFocus:()=>focused,documentElement:{style:{setProperty(){}}},body:{classList:{toggle(){}}}};
  vm.runInNewContext(fs.readFileSync('src/renderer.js','utf8'),{document,window:{remote,addEventListener(){}},CommandQueue:Queue,RemotePreferences:Preferences});
  return {elements,buttons,sent,requests,key:(key)=>keydown({key,target:{closest:()=>false},preventDefault(){},stopPropagation(){}}),focus:value=>{focused=value;},failOnce:()=>{failures=1;},disconnect:()=>event({event:'disconnected',message:'TV connection lost'})};
}
test('connected UI hides setup; command errors retain connection and rapid volume taps remain usable',async()=>{
  const h=rendererHarness();await new Promise(r=>setTimeout(r,10));
  assert.equal(h.elements.get('setup').hidden,true);assert.equal(h.elements.get('pair').hidden,true);
  h.failOnce();
  await Promise.all([h.buttons.get('volume_down').onclick(),h.buttons.get('volume_down').onclick(),h.buttons.get('volume_down').onclick()]);
  assert.deepEqual(h.sent,['volume_down','volume_down','volume_down']);assert.equal(h.elements.get('badge').textContent,'Connected');assert.equal(h.buttons.get('volume_down').disabled,false);
  h.disconnect();assert.equal(h.elements.get('badge').textContent,'Disconnected');assert.equal(h.elements.get('setup').hidden,false);assert.equal(h.elements.get('pair').hidden,true);assert.equal(h.buttons.get('volume_down').disabled,true);
});
test('keyboard cannot control TV without focus or while editing settings',async()=>{
  const h=rendererHarness();await new Promise(r=>setTimeout(r,10));
  h.focus(false);h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,[]);
  h.focus(true);h.elements.get('settingsButton').onclick();h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,[]);
  h.elements.get('closeSettings').onclick();h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,['up']);
  const main=fs.readFileSync('src/main.cjs','utf8');assert.doesNotMatch(main,/globalShortcut/);assert.match(main,/payload.keyboard && !win\?\.isFocused/);
});

test('theme buttons preview only predefined palettes and keep shortcuts',async()=>{
  const h=rendererHarness();await new Promise(r=>setTimeout(r,10));
  h.elements.get('settingsButton').onclick();
  const buttons=h.elements.get('themeList').children;
  assert.equal(buttons.length,5);assert.equal(buttons[0].attributes['aria-pressed'],'true');
  await buttons[1].onclick();
  assert.equal(h.elements.get('themeList').children[1].attributes['aria-pressed'],'true');
  assert.equal(h.elements.get('shortcutList').children[6].children[1].textContent,'H');
  assert.doesNotMatch(fs.readFileSync('src/index.html','utf8'),/type="color"/);
});

test('an accepted PIN reports the connection outcome without starting another connect',async()=>{
  for(const connected of [true,false]){
    const h=rendererHarness({paired:false,pinReply:{paired:true,pairedProtocol:'Companion',connected,remembered:true}});
    await new Promise(resolve=>setImmediate(resolve));
    await h.elements.get('pair').onclick();
    h.elements.get('pin').value='0123';
    await h.elements.get('pin').oninput();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(h.requests,['scan','pair','pin']);
    assert.equal(h.elements.get('badge').textContent,connected ? 'Connected' : 'Disconnected');
    assert.equal(h.elements.get('remote').hidden,!connected);
    if(connected)assert.equal(h.elements.get('deviceName').textContent,'Living Room');
    else assert.match(h.elements.get('status').textContent,/Code accepted/);
    assert.equal(h.elements.get('pair').hidden,true);
  }
});

test('Connect starts pairing when the TV asks for it, then opens the remote',async()=>{
  const h=rendererHarness({paired:false,pinReply:{paired:true,pairedProtocol:'Companion',connected:true,remembered:true}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.elements.get('setup').hidden,false);
  await h.elements.get('chooser').onsubmit({preventDefault(){}});
  assert.equal(h.elements.get('pairing').hidden,false);
  h.elements.get('pin').value='0123';h.elements.get('pin').oninput();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(h.requests,['scan','connect','pair','pin']);
  assert.equal(h.elements.get('remote').hidden,false);assert.equal(h.buttons.get('select').disabled,false);
});

test('power reconnects first, then turns the TV on, and never turns off a TV that is on',async()=>{
  for(const [power,expected] of [['Off',['power']],['On',[]]]){
    const h=rendererHarness({power});await new Promise(r=>setTimeout(r,10));
    h.disconnect();assert.equal(h.elements.get('power').hidden,false);
    h.key('p');await new Promise(r=>setTimeout(r,20));
    assert.equal(h.requests.filter(r=>r==='connect').length,2);assert.deepEqual(h.sent,expected);
  }
});
