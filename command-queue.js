/* One protocol call at a time. UI taps remain available while calls are pending. */
(function(root) {
  class CommandQueue {
    constructor(send, onPending = () => {}) {this.send=send;this.onPending=onPending;this.items=[];this.running=false;this.epoch=0;}
    enqueue(command) {return new Promise((resolve,reject)=>{this.items.push({command,resolve,reject,epoch:this.epoch});this.onPending(this.items.length + Number(this.running));this.drain();});}
    cancel() {this.epoch++;for(const item of this.items.splice(0)) item.resolve(null);this.onPending(Number(this.running));}
    async drain() {
      if(this.running)return;
      this.running=true;
      while(this.items.length) {
        const item=this.items.shift();
        try {const result=await this.send(item.command);item.resolve(item.epoch===this.epoch ? result : null);}
        catch(error) {item.reject(error);}
        this.onPending(this.items.length);
      }
      this.running=false;this.onPending(0);
    }
  }
  if(typeof module !== 'undefined')module.exports=CommandQueue;
  else root.CommandQueue=CommandQueue;
})(globalThis);
