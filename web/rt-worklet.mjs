import {LiveMix} from './rt-stream.mjs';
import {Tempo} from './tempo.mjs';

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
      this.tempo=new Tempo(this.mix,options.length,options.bpm||1);
      this.clock=options.clock;
      this.port.onmessage=({data})=>{
        if(data.type==='play'){
          this.start=data.at||0;
          this.previous=data.previous;
          this.tempo.set(data.bpm);
          this.playing=true;
          this.notify=!!data.notify;
        }
        if(data.type==='tempo'&&!this.draining){
          this.tempo.set(data.bpm);
          this.changed=true;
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
    this.port.postMessage({type:'status',frame:Math.round(this.tempo.frame),playing:this.playing,
      allocations:m.allocations(),minimumSpareMs:m.minimumSpareMs(),underruns:m.underruns,fault:m.fault});
  }
  process(inputs,outputs){
    if(this.disposed)return false;
    const output=outputs[0],n=output[0].length;
    if(!this.playing)return true;
    // A dial move can retime an already armed loop. Follow its live
    // deadline on the audio thread until the very first sample.
    if(this.previous)this.start=Atomics.load(this.previous,1)||this.start;
    if(currentFrame+n<=this.start)return true;
    const t=this.tempo;
    if(this.notify||this.changed){
      if(this.notify)this.delay=Math.max(0,this.start-currentFrame);
      const at=currentFrame+this.delay;
      if(this.clock)Atomics.store(this.clock,1,at+t.remaining);
      this.port.postMessage({type:this.notify?'started':'timing',at,frame:t.frame,bpm:t.bpm});
      this.notify=this.changed=false;
      this.previous=null;
    }
    const remaining=t.remaining;
    const ok=!remaining||t.pull(this.mask,output[0],output[1]);
    if(this.clock)Atomics.store(this.clock,0,Math.round(t.frame));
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
      else if(remaining<=n)this.draining=true;
    }
    if(!ok||remaining+this.delay<=n){
      this.playing=false;
      this.report();
    }
    return true;
  }
}
registerProcessor('blood-realtime',BloodRealtime);
