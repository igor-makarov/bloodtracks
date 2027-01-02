// The same score frame reaches both models. Blend dry inputs so the room,
// limiter, monitor controls and device clock have exactly one history.
export const FADE_FRAMES=720; // 15 ms at 48 kHz
export class ModelMixer {
  constructor(size,available,inputs,selected=0){
    this.available=available;
    this.inputs=inputs;
    this.samples=new Float32Array(size);
    this.levels=new Uint16Array(size/128);
    this.select(selected,true);
  }
  select(bits,immediate=false){
    this.target=bits&this.available;
    if(immediate){
      for(let i=0;i<this.levels.length;i++)this.levels[i]=(this.target&(1<<i))?FADE_FRAMES:0;
      this.active=this.target;
    }
  }
  pull(frame,dst){
    let ready=this.available;
    for(let i=0;i<this.inputs.length;i++){
      const input=this.inputs[i];
      // An optional producer can join an already running session. Keep
      // playing the current instrument until the new one has caught up.
      if(!(input.mask&this.active)&&(!(input.mask&this.target)||!input.buffered(frame))){
        input.follow(frame);
        ready&=~input.mask;
        continue;
      }
      if(!input.pull(frame,this.samples))return false;
    }
    for(let i=0;i<this.levels.length;i++){
      const bit=1<<i;
      if(!(ready&bit))continue;
      let level=this.levels[i];
      const on=this.target&bit;
      if(!on&&!level)continue;
      const end=(i+1)*128;
      if(on&&level===FADE_FRAMES){
        for(let j=i*128;j<end;j++)dst[j]=this.samples[j];
        continue;
      }
      for(let j=i*128;j<end;j++){
        if(on&&level<FADE_FRAMES)level++;
        else if(!on&&level>0)level--;
        if(level===FADE_FRAMES)dst[j]=this.samples[j];
        else if(level)dst[j]+=(this.samples[j]-dst[j])*(level/FADE_FRAMES);
      }
      this.levels[i]=level;
      if(level)this.active|=bit;
      else this.active&=~bit;
    }
    return true;
  }
}
