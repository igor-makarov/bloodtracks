import {LiveMix} from './rt-stream.mjs';

class BloodRealtime extends AudioWorkletProcessor {
  constructor({processorOptions:options}){
    super();
    this.playing=false;
    this.mask=options.mask;
    this.length=options.length;
    try{
      if(sampleRate!==48000)throw Error('The direct engine requires 48 kHz');
      this.mix=new LiveMix(options);
      this.port.onmessage=({data})=>{
        if(data.type==='play')this.playing=true;
        if(data.type==='pause')this.playing=false;
        if(data.type==='mask')this.mask=data.mask&options.mask;
        if(data.type==='status')this.report();
        if(data.type==='dispose'){this.playing=false;this.mix.close()}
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
    if(!this.playing)return true;
    const m=this.mix;
    if(!m.pull(this.mask,outputs[0][0],outputs[0][1])||m.frame>=this.length){
      this.playing=false;
      this.report();
    }
    return true;
  }
}
registerProcessor('blood-realtime',BloodRealtime);
