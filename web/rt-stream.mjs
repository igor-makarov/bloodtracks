import {ModelMixer} from './rt-models.mjs';
import {fillHistory,locate} from './rt-time.mjs';
// A single producer per instrument group. The audio thread never waits, takes
// locks, or allocates packet objects. The cursor is in absolute frames, so
// wrapping the storage cannot be confused with a producer catching up.
export const QUANTUM=128;
export const SLOTS=192;
const HEADER=64,READ=0,WRITTEN=1,CLOSED=2,ERROR=3,ALLOCS=4,RUNNING=5;
export function channels(mask){
  const ids=[];
  for(let i=0;i<24;i++)if(mask&(1<<i))ids.push(i);
  return ids;
}
// Leave extra space for overlapping physical releases during a jump.
// This does not increase the first-play requirement or delay monitor changes.
export function makeStream({mask,due,responses,catalog},slots=catalog||responses==='rt-drums.bin'?2*SLOTS:SLOTS,origin=0){
  const ids=channels(mask);
  const start=origin||Math.floor(due/QUANTUM)*QUANTUM;
  const buffer=new SharedArrayBuffer(HEADER+4*slots*ids.length*QUANTUM);
  const ctrl=new Int32Array(buffer,0,HEADER/4);
  Atomics.store(ctrl,WRITTEN,start);
  Atomics.store(ctrl,READ,origin);
  return {mask,ids,start,buffer,slots};
}
// The user interface can read the consumer position without periodically
// interrupting the audio thread with status requests and object creation.
export function streamClock(stream){
  const control=new Int32Array(stream.buffer,0,HEADER/4);
  return ()=>Atomics.load(control,READ);
}
// Only the control thread wakes sleeping producers. While playing they
// refill in bursts on their own clocks, with staggered wake-up times.
export function runStream(stream,playing){
  const c=new Int32Array(stream.buffer,0,HEADER/4);
  Atomics.store(c,RUNNING,Number(playing));
  if(playing)Atomics.notify(c,RUNNING);
}
export function closeStream(stream){
  const c=new Int32Array(stream.buffer,0,HEADER/4);
  Atomics.store(c,CLOSED,1);
  runStream(stream,true);
  Atomics.notify(c,READ);
}

export function openEngine(module,mask,external,bank,seed,worker=false,tempo=0){
  const x=new WebAssembly.Instance(module).exports;
  x.__wasm_call_ctors();
  const copy=bytes=>{
    if(!bytes?.byteLength)return 0;
    const p=x.blood_alloc(bytes.byteLength,16);
    if(!p)throw Error('Insufficient memory for the instrument state');
    new Uint8Array(x.memory.buffer,p,bytes.byteLength).set(new Uint8Array(bytes));
    return p;
  };
  const bp=copy(bank),sp=copy(seed);
  const handle=tempo
    ?x.bt_tempo_partition(tempo,mask,external,bp,bank?.byteLength||0,sp,(seed?.byteLength||0)/8,Number(worker))
    :x.bt_rt_partition(mask,external,bp,bank?.byteLength||0,sp,(seed?.byteLength||0)/8,Number(worker));
  if(bp)x.blood_free(bp,bank.byteLength);
  if(sp)x.blood_free(sp,seed.byteLength);
  if(!handle)throw Error('Unsupported instrument selection');
  return {x,handle};
}

export function produce({module,stream,length,seed,bank,history,state,instrument,tempo},ready,prepared=()=>{},recycle){
  const {mask,buffer,start,ids,slots}=stream;
  const ctrl=new Int32Array(buffer,0,HEADER/4);
  try{
    const {x,handle}=instrument||openEngine(module,mask,0,bank,seed,true,tempo);
    const size=ids.length*QUANTUM,ptr=x.blood_alloc(size*4,16);
    if(!ptr)throw Error('Cannot allocate instrument scratch space');
    // A cold jump can land directly on the busiest beat. Fill the
    // bounded input ring before switching off the outgoing graph.
    const required=Math.min(history&&!history.fresh?SLOTS:96,slots);
    if(history){
      fillHistory({x,handle},ids,ptr,history,state);
      prepared();
      history=state=null;
    }else if(start && state){
      locate({x,handle},start,state);
    }else if(start && !x.bt_rt_advance(handle,mask,BigInt(start)))throw Error('Invalid entrance time');
    const scratch=new Float32Array(x.memory.buffer,ptr,size);
    const samples=new Float32Array(buffer,HEADER);
    const allocs=x.bt_rt_allocs();
    const waitMs=Math.min(slots*QUANTUM/192,25+2*ids[0]);
    let at=start,announced=false;
    while(at<length && !Atomics.load(ctrl,CLOSED)){
      const read=Atomics.load(ctrl,READ);
      // Late instruments can prepare before their first audible frame.
      if(at>=Math.max(read,start)+slots*QUANTUM){
        if(!announced){ready();announced=true}
        if(!Atomics.load(ctrl,RUNNING))Atomics.wait(ctrl,RUNNING,0);
        else Atomics.wait(ctrl,READ,read,waitMs);
        continue;
      }
      if(!x.bt_rt_sources(handle,ptr,size,QUANTUM)||x.memory.buffer!==scratch.buffer)
        throw Error('Instrument processor fault');
      samples.set(scratch,((at-start)/QUANTUM%slots)*size);
      at+=QUANTUM;
      if(at>=length)Atomics.store(ctrl,ALLOCS,Number(x.bt_rt_allocs()-allocs));
      Atomics.store(ctrl,WRITTEN,at);
      if(!announced && at>=Math.max(start,read)+required*QUANTUM){ready();announced=true}
    }
    if(!announced)ready();
    x.blood_free(ptr,size*4);
    // The ring owns its samples now. Only return a clean, complete
    // instrument to its owning worker, never a partially failed one.
    if(recycle && x.bt_rt_rewind_catalog?.(handle))recycle({x,handle});
    else x.bt_rt_close(handle);
  }catch(e){
    Atomics.store(ctrl,ERROR,1);
    throw e;
  }
}

// Allocate each view once. Only one 128-frame block is copied to WASM at
// a time. The worklet applies the current live mask and master effects.
export class StreamInput {
  constructor(stream,length){
    const {buffer,start,ids,slots}=stream;
    this.ctrl=new Int32Array(buffer,0,HEADER/4);
    this.mask=stream.mask;
    this.start=start;
    this.length=length;
    this.spare=Infinity;
    this.slots=slots;
    this.ids=ids;
    this.views=Array.from({length:slots},(_,slot)=>ids.map((_,j)=>
      new Float32Array(buffer,HEADER+4*(slot*ids.length+j)*QUANTUM,QUANTUM)));
  }
  buffered(at){
    const end=Atomics.load(this.ctrl,WRITTEN);
    return !Atomics.load(this.ctrl,ERROR)&&(at<this.start||end>=Math.min(this.length,at+4096));
  }
  follow(at){Atomics.store(this.ctrl,READ,at+QUANTUM)}
  pull(at,dst){
    const c=this.ctrl;
    if(Atomics.load(c,ERROR))return false;
    if(at>=this.start){
      const end=Atomics.load(c,WRITTEN);
      if(end<at+QUANTUM)return false;
      // Once the final input is published there are no further deadlines.
      if(end<this.length)this.spare=Math.min(this.spare,end-at-QUANTUM);
      const rows=this.views[(at-this.start)/QUANTUM%this.slots];
      for(let j=0;j<rows.length;j++)dst.set(rows[j],this.ids[j]*QUANTUM);
    }
    const next=at+QUANTUM;
    Atomics.store(c,READ,next);
    // Producers sleep on their own threads. Never wake them with a syscall
    // from the real-time thread.
    return true;
  }
  allocations(){return Atomics.load(this.ctrl,ALLOCS)}
}

export class LiveMix {
  constructor({module,mask,bank,seed,length,streams=[],origin=0,bus,tempo}){
    this.length=length;
    this.inputs=streams.map(stream=>new StreamInput(stream,length));
    const outside=streams.reduce((m,s)=>m|s.mask,0);
    const {x,handle}=openEngine(module,mask,outside,outside===mask?null:bank,outside===mask?null:seed,false,tempo);
    this.x=x;this.handle=handle;
    if(origin)locate(this,origin,bus);
    this.capacity=1024;
    this.pL=x.blood_alloc(this.capacity*4,16);
    this.pR=x.blood_alloc(this.capacity*4,16);
    this.size=channels(mask).length*QUANTUM;
    this.pIn=x.blood_alloc(this.size*4,16);
    if(!this.pL||!this.pR||!this.pIn)throw Error('Output scratch allocation failed');
    this.memory=x.memory.buffer;
    this.input=new Float32Array(this.memory,this.pIn,this.size);
    this.input.fill(0);
    this.left=new Float32Array(this.memory,this.pL,this.capacity);
    this.right=new Float32Array(this.memory,this.pR,this.capacity);
    this.allocs=x.bt_rt_allocs();
    this.frame=origin;
    this.underruns=0;
    this.fault=null;
  }
  attach({streams,available,selected}){
    this.models=new ModelMixer(this.size,available,streams.map(s=>new StreamInput(s,this.length)),selected);
  }
  pull(mask,l,r){
    const n=l.length,x=this.x;
    if(n>this.capacity || (this.inputs.length && n!==QUANTUM)){
      this.fault='Unsupported audio block size';
      return false;
    }
    for(let i=0;i<this.inputs.length;i++){
      if(!this.inputs[i].pull(this.frame,this.input)){
        this.underruns++;
        this.fault='Instrument group '+i+' missed its playback deadline at frame '+this.frame;
        return false;
      }
    }
    if(this.models&&!this.models.pull(this.frame,this.input)){
      this.underruns++;
      this.fault='Alternate instrument missed its playback deadline at frame '+this.frame;
      return false;
    }
    const ok=this.inputs.length?
      x.bt_rt_mix_block(this.handle,mask,this.pIn,this.size,this.pL,n,this.pR,n):
      x.bt_rt_process(this.handle,mask,this.pL,n,this.pR,n);
    if(!ok||x.memory.buffer!==this.memory){
      this.fault='Real-time engine rejected the audio block';
      return false;
    }
    for(let i=0;i<n;i++){l[i]=this.left[i];r[i]=this.right[i]}
    this.frame+=n;
    return true;
  }
  minimumSpareMs(){
    let frames=Infinity;
    for(const stream of this.inputs)frames=Math.min(frames,stream.spare);
    if(this.models)for(const s of this.models.inputs)frames=Math.min(frames,s.spare);
    return Number.isFinite(frames)?frames/48:null;
  }
  allocations(){
    let a=Number(this.x.bt_rt_allocs()-this.allocs);
    for(const s of this.inputs)a+=s.allocations();
    if(this.models)for(const s of this.models.inputs)a+=s.allocations();
    return a;
  }
  close(){if(this.handle)this.x.bt_rt_close(this.handle);this.handle=0n}
}
