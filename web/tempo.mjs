// Keep score time in integer ticks, including after repeated dial changes.
// The producer may be a few milliseconds ahead of the audible beat.
// Two 8192-sample channels, two output blocks and two read heads.
export const tempoSize=2*(8192+128+1);
export class Tempo {
  constructor(mix,length,base){
    this.mix=mix;
    this.base=this.bpm=base;
    this.length=length;
    this.ticks=mix.frame*base;
    this.phase=0;
    this.active=false;
    this.written=0;
    this.left=new Float32Array(128);
    this.right=new Float32Array(128);
    if(mix.tempoPtr){
      this.ring=new Float32Array(mix.memory,mix.tempoPtr,tempoSize);
      this.ring.fill(0);
    }
  }
  get frame(){return this.ticks/this.base}
  get remaining(){return Math.round((this.length*this.base-this.ticks)/this.bpm)}
  set(value){
    if(this.ring&&Number.isInteger(value)&&value*2>=this.base&&value*2<=3*this.base)this.bpm=value;
  }
  pull(mask,l,r){
    const m=this.mix;
    const count=Math.min(this.remaining,l.length);
    if(!this.active&&this.bpm===this.base){
      // No lookahead or signal processing at the authored tempo.
      if(!m.pull(mask,l,r))return false;
    }else{
      const first=!this.active;
      if(first){this.active=true;this.origin=m.frame}
      const target=Math.round(this.frame)-this.origin;
      // Grow the window gradually over the first hop. Never try to fill
      // the entire ring on one callback, even at the highest setting.
      for(let i=0;i<3&&this.written<target+1792;i++){
        const at=this.written%8192;
        if(m.frame<this.length){
          if(!m.pull(mask,this.left,this.right))return false;
          if(m.frame>this.length){
            const valid=128-(m.frame-this.length);
            this.left.fill(0,valid);this.right.fill(0,valid);
          }
          this.ring.set(this.left,at);
          this.ring.set(this.right,8192+at);
        }else{
          this.ring.fill(0,at,at+128);
          this.ring.fill(0,8192+at,8192+at+128);
        }
        this.written+=128;
      }
      const mode=first?0:this.bpm===this.base?2:1;
      if(!m.x.bt_tempo_block(m.tempoPtr,tempoSize,target%8192,this.phase,mode)){
        m.fault='Tempo processor rejected the audio block';
        return false;
      }
      this.phase=(this.phase+128)%1024;
      for(let i=0;i<count;i++){l[i]=this.ring[16384+i];r[i]=this.ring[16512+i]}
    }
    if(count<l.length){l.fill(0,count);r.fill(0,count)}
    this.ticks+=count*this.bpm;
    if(this.remaining===0)this.ticks=this.length*this.base;
    return true;
  }
}
