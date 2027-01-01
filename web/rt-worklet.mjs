// Web Audio pulls one quantum at a time. The WASM memory below is scratch space
// for the current quantum only, never a queue or a pre-rendered track.
class BloodRealtime extends AudioWorkletProcessor {
  constructor({processorOptions:{module,mask,length,bank}}){
    super();
    this.playing=false;this.frame=0;this.length=length;this.mask=mask;this.fault=null;
    try {
      if(sampleRate!==48000)throw Error('The direct engine requires 48 kHz');
      const x=this.x=new WebAssembly.Instance(module).exports;
      x.__wasm_call_ctors();
      const bytes=bank?new Uint8Array(bank):new Uint8Array(0);
      const ptr=bytes.length?x.blood_alloc(bytes.length,16):0;
      if(bytes.length && !ptr)throw Error('Source bank allocation failed');
      if(ptr)new Uint8Array(x.memory.buffer,ptr,bytes.length).set(bytes);
      this.handle=x.bt_rt_open_bank?x.bt_rt_open_bank(mask,ptr,bytes.length):x.bt_rt_open(mask);
      if(ptr)x.blood_free(ptr,bytes.length);
      if(!this.handle)throw Error('Unsupported instrument selection');
      this.capacity=1024;
      this.pL=x.blood_alloc(this.capacity*4,16);
      this.pR=x.blood_alloc(this.capacity*4,16);
      if(!this.pL||!this.pR)throw Error('Output scratch allocation failed');
      this.memory=x.memory.buffer;
      this.left=new Float32Array(this.memory,this.pL,this.capacity);
      this.right=new Float32Array(this.memory,this.pR,this.capacity);
      this.allocs=x.bt_rt_allocs();
      this.port.onmessage=({data})=>{
        if(data.type==='play')this.playing=true;
        if(data.type==='pause')this.playing=false;
        if(data.type==='mask')this.mask=data.mask&mask;
        if(data.type==='status')this.port.postMessage({type:'status',frame:this.frame,playing:this.playing,allocations:Number(x.bt_rt_allocs()-this.allocs),fault:this.fault});
        if(data.type==='dispose'){this.playing=false;x.bt_rt_close(this.handle);this.handle=0n;}
      };
      this.port.postMessage({type:'ready'});
    }catch(e){ this.fault=e.message;this.port.postMessage({type:'error',message:this.fault}); }
  }
  process(inputs,outputs){
    if(!this.playing||this.fault||!this.handle)return true;
    const l=outputs[0][0],r=outputs[0][1],n=l.length;
    if(n>this.capacity||!this.x.bt_rt_process(this.handle,this.mask,this.pL,n,this.pR,n)||this.x.memory.buffer!==this.memory){
      this.fault='Real-time engine rejected the audio quantum';this.playing=false;return true;
    }
    // Copy exactly one quantum. The loop does not allocate temporary views.
    for(let i=0;i<n;i++){l[i]=this.left[i];r[i]=this.right[i];}
    this.frame=Math.min(this.length,this.frame+n);
    if(this.frame===this.length)this.playing=false;
    return true;
  }
}
registerProcessor('blood-realtime',BloodRealtime);
