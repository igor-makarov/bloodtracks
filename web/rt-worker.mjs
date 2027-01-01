import {produce,openEngine,StreamInput} from './rt-stream.mjs';
import {replay,snapshot} from './rt-time.mjs';

// A worker belongs to one release and one group for its whole lifetime.
// The pristine prototype is never advanced. Reuse its geometry, decoder
// tables and any complete strike simulations on subsequent seeks.
let prototype,spare,clock,cached=false;
function fork({module,mask,bank,seed,cache,tempo}){
  prototype??=openEngine(module,mask,0,bank,seed,true,tempo);
  const {x,handle}=prototype;
  // A background response download may have completed since the first
  // use of this worker. Only update its pristine state between runs.
  if(cache&&!cached){
    const n=x.bt_rt_responses(handle,0,0,0);
    if(cache.byteLength!==n*4)throw Error('Mismatched response cache');
    const p=x.blood_alloc(cache.byteLength,16);
    if(!p)throw Error('No space for strike responses');
    try{
      new Float32Array(x.memory.buffer,p,n).set(new Float32Array(cache));
      if(x.bt_rt_responses(handle,p,n,1)!==n)throw Error('Incomplete response cache');
      cached=true;
    }finally{x.blood_free(p,cache.byteLength)}
  }
  const copy=x.bt_rt_fork(handle,0);
  if(!copy)throw Error('Instrument state unavailable');
  return {x,handle:copy};
}

self.onmessage=({data})=>{
  try{
    if(data.tempo!==clock){
      // Drop the old WASM instance and all its note-specific state together.
      clock=data.tempo;
      prototype=spare=null;
      cached=false;
    }
    if(data.cache&&!cached&&spare){
      spare.x.bt_rt_close(spare.handle);
      spare=null;
    }
    if(data.type==='bus'){
      const {module,mask,history,state}=data;
      const engine=openEngine(module,mask,mask,null,null,false,data.tempo);
      replay(engine,history,state);
      if(data.extra){
        const {streams,count,start,length,tracks}=data.extra;
        const sources=streams.map(s=>new StreamInput(s,length));
        const inputs=new Float32Array(count*tracks);
        for(let i=0;i<count;i+=128){
          const block=inputs.subarray(i*tracks,(i+128)*tracks);
          for(const source of sources){
            if(!source.pull(start+i,block))throw Error('Tempo handoff underrun');
          }
        }
        replay(engine,{base:0,count,inputs,selection:history.selection});
      }
      const bus=snapshot(engine);
      engine.x.bt_rt_close(engine.handle);
      self.postMessage({type:'bus',bus},[bus.buffer]);
    }else if(data.type==='warm'||data.type==='arm'){
      spare??=fork(data);
      if(data.type==='arm')self.postMessage({type:'armed'});
      self.postMessage({type:'warm'});
    }else{
      if(data.keep){
        data.instrument=spare||fork({...data,mask:data.stream.mask});
        spare=null;
      }
      produce(data,()=>self.postMessage({type:'ready'}),()=>self.postMessage({type:'history'}));
    }
  }catch(e){self.postMessage({type:'error',message:e.message})}
};
