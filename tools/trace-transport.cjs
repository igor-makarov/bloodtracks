// Observe production scheduling and actual worklet starts. Legacy tests
// continue to instrument AudioBufferSourceNode on non-isolated hosts.
module.exports=()=>{
  if(!window.AudioWorkletNode)return;
  window.AudioWorkletNode=class extends AudioWorkletNode{
    constructor(context,id,options){
      super(context,id,options);
      const {origin,length}=options.processorOptions;
      const port=this.port,post=port.postMessage.bind(port);
      const record={length:length/48000,offset:origin/48000,worklet:true};
      this.record=record;
      port.postMessage=(message,...args)=>{
        if(message.type==='play'){
          record.at=record.when=message.at/48000;
          record.now=context.currentTime;
          (window.runs||window.starts).push(record);
          window.source=this;
        }
        return post(message,...args);
      };
      port.addEventListener('message',({data})=>{
        if(data.type==='started'){
          record.when=record.at=data.at/48000;
          record.started=true;
        }
        if(data.type==='error'||data.fault)window.transportFault=data.message||data.fault;
      });
    }
    connect(dest,...args){
      const original=super.connect(dest,...args);
      if(this.fader===dest){
        const now=this.context.currentTime;
        Object.assign(this.record,{when:now,at:now,offset:this.record.offset+now-this.record.when});
        (window.runs||window.starts).push(this.record);
      }else{
        this.fader=dest;
        const ramp=dest.gain.linearRampToValueAtTime.bind(dest.gain);
        dest.gain.linearRampToValueAtTime=(v,t)=>{
          if(v===0)this.record.stop=t;
          return ramp(v,t);
        };
      }
      return original;
    }
  };
};
