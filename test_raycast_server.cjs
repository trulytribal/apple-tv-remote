const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');

async function harness() {
  let now=0,next=0,accept;
  const timers=new Map(),calls=[],permissions=[];
  const setTimer=(fn,ms)=>{const id=++next;timers.set(id,{fn,at:now+ms});return id;};
  const clearTimer=id=>timers.delete(id);
  const fakeDate={now:()=>now};
  const main={require:name=>name==='electron' ? {app:{setName(){},requestSingleInstanceLock:()=>true,whenReady:()=>({then(){}}),on(){}}} : require(name),__dirname:__dirname,Date:fakeDate,setTimeout:setTimer,clearTimeout:clearTimer,console};
  vm.createContext(main);vm.runInContext(fs.readFileSync('main.cjs','utf8'),main);
  let resolve;
  main.rawRequest=payload=>{calls.push(payload.command);return new Promise(r=>{resolve=r;});};
  const serverContext={require:name=>name==='node:net' ? {createServer:callback=>{accept=callback;return {once(){},listen(_path,ready){ready();}};}} : name==='node:fs/promises' ? {mkdir:async()=>{},chmod:async(p,mode)=>permissions.push([p,mode]),lstat:async()=>{throw Object.assign(new Error(),{code:'ENOENT'});}} : require(name),module:{exports:{}},AbortController,Date:fakeDate,setTimeout:setTimer,clearTimeout:clearTimer};
  vm.runInNewContext(fs.readFileSync('raycast-server.cjs','utf8'),serverContext);
  await serverContext.module.exports.startRaycastServer('/mock/.runtime/remote.sock',(command,options)=>main.request({action:'command',command},options));
  const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
  function socket(command='volume_up') {
    const s=new EventEmitter();s.timeouts=[];s.responses=[];
    s.setTimeout=ms=>s.timeouts.push(ms);
    s.destroy=()=>s.emit('close');
    s.end=text=>{s.responses.push(JSON.parse(text));s.emit('close');};
    accept(s);s.emit('data',Buffer.from(JSON.stringify({command})+'\n'));return s;
  }
  async function advance(ms) {
    const target=now+ms;
    while(true) {
      const due=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!due)break;
      now=due[1].at;timers.delete(due[0]);due[1].fn();await flush();
    }
    now=target;await flush();
  }
  return {main,socket,calls,permissions,flush,advance,complete:async()=>{resolve({sent:calls.at(-1)});await flush();},block:async()=>{const p=main.request({action:'command',command:'up'});await flush();return {p};}};
}

test('slow server confirmation survives the old 15-second cutoff; owner-only IPC remains',async()=>{
  const h=await harness(),s=h.socket();await h.flush();
  await h.advance(40000);assert.equal(s.responses.length,0);
  await h.complete();assert.deepEqual(s.responses,[{ok:true,command:'volume_up'}]);
  assert.deepEqual(s.timeouts,[5000,0]);assert.deepEqual(h.calls,['volume_up']);
  assert.deepEqual(h.permissions,[['/mock/.runtime',0o700],['/mock/.runtime/remote.sock',0o600]]);
});
test('queue dispatch just before 10 seconds succeeds exactly once',async()=>{
  const h=await harness();await h.block();const s=h.socket();await h.flush();
  await h.advance(9999);await h.complete();assert.deepEqual(h.calls,['up','volume_up']);
  await h.advance(40000);await h.complete();assert.equal(s.responses[0].ok,true);
});
test('at the queue deadline the unsent command expires and cannot fire later',async()=>{
  const h=await harness();await h.block();const s=h.socket();await h.flush();
  await h.advance(10000);assert.match(s.responses[0].error,/expired.*No command was sent/);
  await h.complete();assert.deepEqual(h.calls,['up']);assert.equal(s.responses.length,1);
});
test('client disconnect discards an unsent queue entry',async()=>{
  const h=await harness();await h.block();const s=h.socket();await h.flush();s.destroy();
  await h.complete();assert.deepEqual(h.calls,['up']);assert.equal(s.responses.length,0);
});
test('55-second response deadline reports unknown outcome; no late success or retry',async()=>{
  const h=await harness(),s=h.socket();await h.flush();await h.advance(55000);
  assert.equal(s.responses[0].ok,false);assert.match(s.responses[0].error,/may already have executed/);
  await h.complete();assert.equal(s.responses.length,1);assert.deepEqual(h.calls,['volume_up']);
});
test('invalid command never reaches the shared queue',async()=>{
  const h=await harness(),s=h.socket('turn_off');await h.flush();
  assert.equal(s.responses[0].error,'Invalid command');assert.deepEqual(h.calls,[]);
});

test('Python client consumes actual mocked server replies for slow success and both deadlines',async()=>{
  const {execFileSync}=require('node:child_process');
  const cases=[];
  let h=await harness(),s=h.socket();await h.flush();await h.advance(40000);await h.complete();cases.push([s.responses[0],40,0,'Apple TV volume up']);
  h=await harness();await h.block();s=h.socket();await h.flush();await h.advance(10000);cases.push([s.responses[0],10,1,'No command was sent']);await h.complete();
  h=await harness();s=h.socket();await h.flush();await h.advance(55000);cases.push([s.responses[0],55,1,'No retry was sent']);await h.complete();
  const script=`
import contextlib, importlib.util, io, json, sys
from unittest.mock import MagicMock, patch
spec=importlib.util.spec_from_file_location('client','raycast-client.py')
client=importlib.util.module_from_spec(spec);spec.loader.exec_module(client)
for reply, elapsed, expected, message in json.loads(sys.argv[1]):
    connection=MagicMock();connection.__enter__.return_value=connection
    connection.recv.return_value=(json.dumps(reply)+'\\n').encode()
    output=io.StringIO()
    with patch.object(client.socket,'socket',return_value=connection), patch.object(client.time,'monotonic',side_effect=[0,0,1,elapsed]), contextlib.redirect_stdout(output):
        result=client.main(['volume_up'])
    assert result==expected, output.getvalue()
    assert message in output.getvalue(), output.getvalue()
    connection.sendall.assert_called_once()
    assert connection.settimeout.call_args.args[0]==60-elapsed
print('3 client/server wire cases passed')
`;
  const output=execFileSync('.venv/bin/python',['-B','-c',script,JSON.stringify(cases)],{cwd:__dirname,encoding:'utf8'});
  assert.match(output,/3 client\/server wire cases passed/);
});
