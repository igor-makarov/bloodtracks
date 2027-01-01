import {LiveMix} from './rt-stream.mjs';

class BloodRealtime extends AudioWorkletProcessor {
  constructor({processorOptions:options}){
    super();
    this.playing=false;
    this.mask=options.mask;
    this.length=options.length;
    // A loop after a sample-accurate seek may wrap inside a quantum.
    this.delay=0;this.point=0;this.draining=false;
    this.carry=[new Float32Array(128),new Float32Array(128)];
    try{
      if(sampleRate!==48000)throw Error('The direct engine requires 48 kHz');
      this.mix=new LiveMix(options);
      this.port.onmessage=({data})=>{
        if(data.type==='play'){
          this.start=data.at||0;
          this.playing=true;
          this.notify=!!data.notify;
        }
        if(data.type==='pause')this.playing=false;
        if(data.type==='mask')this.mask=data.mask&options.mask;
        if(data.type==='status')this.report();
        if(data.type==='dispose'){this.disposed=true;this.playing=false;this.mix.close()}
      };
      this.port.postMessage({type:'ready'});
    }catch(e){this.port.postMessage({type:'error',message:e.message})}
  }
  report(){
    const m=this.mix;
    this.port.postMessage({type:'status',frame:Math.min(this.length,m.frame),playing:this.playing,
      allocations:m.allocations(),minimumSpareMs:m.minimumSpareMs(),underruns:m.underruns,fault:m.fault});
  }
  process(inputs,outputs){
    if(this.disposed)return false;
    const output=outputs[0],n=output[0].length;
    if(!this.playing||currentFrame+n<=this.start)return true;
    if(this.notify){
      this.notify=false;
      this.delay=Math.max(0,this.start-currentFrame);
      this.port.postMessage({type:'started',at:currentFrame+this.delay});
    }
    const m=this.mix;
    const ok=m.frame>=this.length||m.pull(this.mask,output[0],output[1]);
    if(this.delay){
      // Shift by a fixed fraction of a block. Save the tail in a circular
      // delay so the next processor begins exactly after the final sample.
      for(let ch=0;ch<2;ch++){
        const row=output[ch],ring=this.carry[ch];
        let pos=this.point;
        for(let i=0;i<n;i++){
          const sample=row[i];
          row[i]=ring[pos];
          ring[pos]=sample;
          if(++pos===this.delay)pos=0;
        }
        if(ch===1)this.point=pos;
      }
      // A final partial block can leave a short tail to drain.
      if(this.draining)this.delay=0;
      else if(m.frame>=this.length)this.draining=true;
    }
    if(!ok||m.frame>=this.length+this.delay){
      this.playing=false;
      this.report();
    }
    return true;
  }
}
registerProcessor('blood-realtime',BloodRealtime);
