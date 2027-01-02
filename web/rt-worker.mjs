import {produce,openEngine} from './rt-stream.mjs';
import {replay,snapshot} from './rt-time.mjs';

// A worker belongs to one release and one group for its whole lifetime.
// The pristine prototype is never advanced. Reuse its geometry, decoder
// tables and any complete strike simulations on subsequent seeks.
let prototype,spare,cached=false;
function fork({module,mask,bank,seed,cache,catalog}){
  // A full jazz kit has many resident modal tables. Keep one instance
  // per worker, with no extra copy of the pristine instrument.
  if(catalog)return openEngine(module,mask,0,bank,seed,true);
  prototype??=openEngine(module,mask,0,bank,seed,true);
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
    if(data.cache&&!cached&&spare){
      spare.x.bt_rt_close(spare.handle);
      spare=null;
    }
    if(data.type==='bus'){
      const {module,mask,history,state}=data;
      const engine=openEngine(module,mask,mask);
      replay(engine,history,state);
      const bus=snapshot(engine);
      engine.x.bt_rt_close(engine.handle);
      self.postMessage({type:'bus',bus},[bus.buffer]);
    }else if(data.type==='warm'){
      spare??=fork(data);
      self.postMessage({type:'warm'});
    }else{
      if(data.keep){
        data.instrument=spare||fork({...data,mask:data.stream.mask});
        spare=null;
      }
      const recycle=data.keep&&data.catalog ? engine=>{spare=engine} : null;
      produce(data,()=>self.postMessage({type:'ready'}),()=>self.postMessage({type:'history'}),recycle);
    }
  }catch(e){self.postMessage({type:'error',message:e.message})}
};
