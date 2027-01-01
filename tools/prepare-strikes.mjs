// Solve reusable percussion presets with the exact worker implementation.
// Keep the larger drum responses separate so they never delay first play.
import {writeFileSync} from 'node:fs';
import {channels,openEngine} from '../web/rt-stream.mjs';

export function prepareStrikes({module,layout,score,seed,dst}){
  const saved=new Set();
  for(const group of layout.groups){
    if(group.sources)continue;
    const patches=channels(group.mask).map(i=>score.tracks[i].patch);
    const name=patches.includes('Patch.Hat')?'rt-strikes.bin':
      patches.some(p=>p==='Patch.Stomp'||p==='Patch.Snare')?'rt-drums.bin':null;
    if(!name||saved.has(name))continue;
    const {x,handle}=openEngine(module,group.mask,0,null,seed,true);
    try{
      const n=x.bt_rt_responses(handle,0,0,0);
      if(!n)continue;
      const warmed=x.bt_rt_fork(handle,1);
      if(!warmed)throw Error('Cannot simulate percussion responses');
      x.bt_rt_close(warmed);
      const p=x.blood_alloc(n*4,16);
      if(!p||x.bt_rt_responses(handle,p,n,0)!==n)throw Error('Invalid percussion response table');
      writeFileSync(dst+'/'+name,new Uint8Array(x.memory.buffer,p,n*4));
      group.responses=name;
      saved.add(name);
    }finally{x.bt_rt_close(handle)}
  }
}
