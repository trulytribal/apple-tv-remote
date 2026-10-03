const net=require('node:net');
const fs=require('node:fs/promises');
const path=require('node:path');
const allowed=new Set(['play_pause','menu','home','volume_up','volume_down']);
const QUEUE_WAIT_MS=10000, RESPONSE_WAIT_MS=55000;
const unknown='No confirmation from Apple TV Remote. The command may still execute or may already have executed. No retry was sent. Check the TV before issuing it again.';
async function startRaycastServer(socketPath,send) {
  const directory=path.dirname(socketPath);
  await fs.mkdir(directory,{recursive:true,mode:0o700});await fs.chmod(directory,0o700);
  try {const existing=await fs.lstat(socketPath);if(!existing.isSocket())throw new Error('Remote socket path is occupied by another file.');await fs.unlink(socketPath);}catch(error){if(error.code!=='ENOENT')throw error;}
  const server=net.createServer(socket=>{
    let input='',handled=false,finished=false,started=false,queueTimer,responseTimer;
    const controller=new AbortController();
    const cleanup=()=>{clearTimeout(queueTimer);clearTimeout(responseTimer);};
    const finish=result=>{if(finished)return;finished=true;cleanup();socket.end(JSON.stringify(result)+'\n');};
    socket.setTimeout(5000,()=>socket.destroy());
    socket.on('error',()=>socket.destroy());
    socket.on('close',()=>{finished=true;cleanup();controller.abort();});
    socket.on('data',async chunk=>{
      if(handled)return;input+=chunk.toString('utf8');
      if(input.length>1024){handled=true;finish({ok:false,error:'Invalid command'});return;}
      if(!input.includes('\n'))return;handled=true;
      try {
        const req=JSON.parse(input.split('\n')[0]);
        if(!allowed.has(req.command))throw new Error('Invalid command');
        // Incomplete requests have a short idle limit. Accepted requests use explicit deadlines.
        socket.setTimeout(0);
        const deadline=Date.now()+QUEUE_WAIT_MS;
        queueTimer=setTimeout(()=>{if(!started){controller.abort();finish({ok:false,error:'Command expired in the queue. No command was sent.'});}},QUEUE_WAIT_MS);
        responseTimer=setTimeout(()=>{controller.abort();finish({ok:false,error:unknown});},RESPONSE_WAIT_MS);
        await send(req.command,{signal:controller.signal,deadline,onDispatch:()=>{started=true;clearTimeout(queueTimer);}});
        finish({ok:true,command:req.command});
      } catch(error) {finish({ok:false,error:started ? unknown : error.message||'Remote command failed'});}
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socketPath,resolve);});
  await fs.chmod(socketPath,0o600);
  return server;
}
module.exports={startRaycastServer,QUEUE_WAIT_MS,RESPONSE_WAIT_MS};
