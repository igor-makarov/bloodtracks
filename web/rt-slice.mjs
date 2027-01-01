// Deterministic random access for analysis and regression tests. Callers
// supply the same release and checkpoint loader as the live transport.
import {openEngine,channels} from './rt-stream.mjs';
import {fillHistory,historyPlan,replay} from './rt-time.mjs';

export async function history(release,frame,selection,live=false){
  const {layout,load}=release;
  if(release.tempo){
    // The edited score has its own notes and circuit history. Rebuild a
    // short lead-in at the new tempo, independently of the original take.
    const count=Math.min(frame,12000);
    const inputs=new Float32Array(new SharedArrayBuffer(count*release.layout.tracks.length*4));
    return {base:frame-count,count,inputs,selection,fresh:true};
  }
  const plan=historyPlan({layout,frame,selection,live});
  const interval=layout.seek.interval;
  const nearest=Math.floor(frame/interval)*interval;
  // Muted groups still need to be ready for an immediate unmute. Restore
  // their closest state without contributing to the longer mixer preroll.
  const silent=live&&nearest>plan.base&&layout.groups.some(g=>!(g.mask&selection));
  const [states,muted]=await Promise.all([plan.base?load(plan.base/interval-1):null,silent?load(nearest/interval-1):null]);
  plan.states=states;
  if(silent)plan.silent={plan:{base:nearest,count:frame-nearest},states:muted};
  return plan;
}

export function renderer(release){
  const {module,layout,bank,seed}=release;
  return async function audio(t,duration,selection=layout.mask){
    const frame=Math.round(t*48000),n=Math.round(duration*48000);
    if(!Number.isSafeInteger(frame)||frame<0||frame>=layout.length||
       !Number.isSafeInteger(n)||n<=0||frame+n>layout.length)throw RangeError('Invalid audio range');
    const plan=await history(release,frame,selection);
    const skip=plan.count;
    plan.count+=n;
    plan.inputs=new Float32Array(plan.count*layout.tracks.length);
    for(const [i,g] of layout.groups.entries()){
      if(!(selection&g.mask))continue;
      const ids=channels(g.mask);
      const instrument=openEngine(module,g.mask,0,g.sources?bank:null,seed,true);
      const {x,handle}=instrument;
      try{
        const p=x.blood_alloc(ids.length*512,16);
        fillHistory(instrument,ids,p,plan,plan.states?.[i]);
      }finally{x.bt_rt_close(handle)}
    }
    const master=openEngine(module,layout.mask,layout.mask);
    const output=[new Float32Array(plan.count),new Float32Array(plan.count)];
    try{
      replay(master,plan,plan.states?.at(-1),output);
      return output.map(row=>row.slice(skip));
    }finally{master.x.bt_rt_close(master.handle)}
  };
}
