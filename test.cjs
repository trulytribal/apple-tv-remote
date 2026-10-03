const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('renderer stays isolated and no HTTP service exists',()=>{
  const main=fs.readFileSync('main.cjs','utf8');
  assert.match(main,/contextIsolation:true/);assert.match(main,/nodeIntegration:false/);assert.match(main,/sandbox:true/);
  assert.doesNotMatch(main,/createServer|listen\(/);
  assert.match(fs.readFileSync('index.html','utf8'),/connect-src 'none'/);
});
const Queue=require('./command-queue.js');
const Preferences=require('./preferences.js');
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
test('preferences validate unique shortcuts and colors and match exact modifiers',()=>{
  const prefs=Preferences.normalize({});
  assert.equal(Preferences.match({key:'ArrowUp'},prefs),'up');
  assert.equal(Preferences.match({key:'ArrowUp',ctrlKey:true},prefs),null);
  assert.equal(Preferences.match({key:'ArrowUp',repeat:true},prefs),null);
  assert.throws(()=>Preferences.normalize({shortcuts:{up:'H'}}),/unique/);
  assert.throws(()=>Preferences.normalize({colors:{start:'red'}}),/valid/);
  assert.equal(Preferences.normalize({shortcuts:{up:'Ctrl+K'}}).shortcuts.up,'Ctrl+K');
  assert.equal(Preferences.fromEvent({key:'k',ctrlKey:true}),'Ctrl+K');
});
const vm=require('node:vm');
function rendererHarness() {
  const elements=new Map(),buttons=new Map();let event,keydown,focused=true;
  class Element {
    constructor(id=''){this.id=id;this.value='';this.children=[];this.disabled=false;this.hidden=false;this.textContent='';this.dataset={};this.classList={toggle(){}};}
    replaceChildren(){this.children=[];this.value='';}
    append(...children){this.children.push(...children);if(['devices','protocol'].includes(this.id) && !this.value)this.value=children[0]?.value||'';}
    focus(){}
    addEventListener(){}
    showModal(){this.open=true;}
    close(){this.open=false;}
  }
  const ids=['badge','devices','protocol','scan','scanHost','host','pair','connect','finishPair','cancelPair','disconnect','volume','pairing','serviceInfo','pin','status','setup','deviceName','shortcutList','settings','settingsButton','closeSettings','resetSettings','settingsStatus',...Object.keys(Preferences.defaults.colors).map(name=>'color-'+name)];
  for(const id of ids)elements.set(id,new Element(id));
  for(const cmd of ['up','down','left','right','select','menu','home','play_pause','volume_up','volume_down']){const b=new Element();b.dataset.command=cmd;buttons.set(cmd,b);}
  const caps=Object.fromEntries([...buttons.keys()].map(c=>[c,'Available']));
  let failures=0;const sent=[];
  const remote={request:async payload=>{if(payload.action==='scan')return {devices:[{id:'tv',name:'Living Room',model:'TV',address:'192.168.1.227',services:[{protocol:'Companion',pairing:'Mandatory',enabled:true,paired:true}]}]};if(payload.action==='connect')return {connected:true,capabilities:caps};if(payload.action==='command'){sent.push(payload.command);await new Promise(r=>setTimeout(r,3));if(failures-->0)throw new Error('timeout');return {sent:payload.command,capabilities:caps};}},onEvent:cb=>{event=cb;},preferences:async()=>Preferences.normalize({}),savePreferences:async value=>Preferences.normalize(value)};
  const document={getElementById:id=>elements.get(id),querySelectorAll:()=>[...buttons.values()],querySelector:selector=>buttons.get(selector.match(/"([^"\\]+)"/)[1]),createElement:()=>new Element(),addEventListener:(name,cb)=>{if(name==='keydown')keydown=cb;},hasFocus:()=>focused,documentElement:{style:{setProperty(){}}},body:{classList:{toggle(){}}}};
  vm.runInNewContext(fs.readFileSync('renderer.js','utf8'),{document,window:{remote,addEventListener(){}},CommandQueue:Queue,RemotePreferences:Preferences});
  return {elements,buttons,sent,key:(key)=>keydown({key,target:{closest:()=>false},preventDefault(){},stopPropagation(){}}),focus:value=>{focused=value;},failOnce:()=>{failures=1;},disconnect:()=>event({event:'disconnected',message:'TV connection lost'})};
}
test('connected UI hides setup; command errors retain connection and rapid volume taps remain usable',async()=>{
  const h=rendererHarness();await new Promise(r=>setTimeout(r,10));
  assert.equal(h.elements.get('setup').hidden,true);assert.equal(h.elements.get('pair').hidden,true);
  h.failOnce();
  await Promise.all([h.buttons.get('volume_down').onclick(),h.buttons.get('volume_down').onclick(),h.buttons.get('volume_down').onclick()]);
  assert.deepEqual(h.sent,['volume_down','volume_down','volume_down']);assert.equal(h.elements.get('badge').textContent,'Connected');assert.equal(h.buttons.get('volume_down').disabled,false);
  h.disconnect();assert.equal(h.elements.get('badge').textContent,'Disconnected');assert.equal(h.elements.get('setup').hidden,false);assert.equal(h.elements.get('pair').hidden,true);assert.equal(h.buttons.get('volume_down').disabled,true);
});
const os=require('node:os');const path=require('node:path');const net=require('node:net');
const {startRaycastServer}=require('./raycast-server.cjs');
test('Raycast socket permits only named actions and is restricted to the owner',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'atv-raycast-test-'));const socketPath=path.join(directory,'remote.sock');const sent=[];
  const server=await startRaycastServer(socketPath,async command=>{sent.push(command);});
  function send(command){return new Promise((resolve,reject)=>{const socket=net.createConnection(socketPath,()=>socket.write(JSON.stringify({command})+'\n'));let text='';socket.on('data',chunk=>text+=chunk);socket.on('error',reject);socket.on('end',()=>resolve(JSON.parse(text)));});}
  try {
    assert.equal((await send('volume_down')).ok,true);assert.equal((await send('turn_off')).ok,false);assert.deepEqual(sent,['volume_down']);
    assert.equal(fs.statSync(directory).mode&0o777,0o700);assert.equal(fs.statSync(socketPath).mode&0o777,0o600);
  }finally{await new Promise(resolve=>server.close(resolve));fs.rmSync(directory,{recursive:true,force:true});}
});

test('keyboard cannot control TV without focus or while editing settings',async()=>{
  const h=rendererHarness();await new Promise(r=>setTimeout(r,10));
  h.focus(false);h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,[]);
  h.focus(true);h.elements.get('settingsButton').onclick();h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,[]);
  h.elements.get('closeSettings').onclick();h.key('ArrowUp');await new Promise(r=>setTimeout(r,5));assert.deepEqual(h.sent,['up']);
  const main=fs.readFileSync('main.cjs','utf8');assert.doesNotMatch(main,/globalShortcut/);assert.match(main,/payload.keyboard && !win\?\.isFocused/);
});
