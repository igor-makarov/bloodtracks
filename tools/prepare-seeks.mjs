// Build the waveform overview and the cross-note memories in one forward
// pass. Never store/export completed dry channels or stereo playback audio.
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {mkdirSync,writeFileSync,readdirSync,unlinkSync} from 'node:fs';
import {openEngine,channels} from '../web/rt-stream.mjs';
import {entrances,saveEntrances,captureEntrances} from './prepare-entrances.mjs';
import {snapshot} from '../web/rt-time.mjs';

export function prepareSeeks({dst,module,seed,bank,layout,score}){
  const {groups,length,mask}=layout;
  const interval=48000;
  const block=128;
  const dir=dst+'/rt-seek';
  mkdirSync(dir,{recursive:true});
  const parts=groups.map(g=>{
    const state=openEngine(module,g.mask,0,g.sources?bank:null,seed,true);
    const ids=channels(g.mask),size=ids.length*block;
    const p=state.x.blood_alloc(size*4,16);
    return {...state,ids,size,p};
  });
  const master=openEngine(module,mask,mask);
  const {x,handle}=master;
  const size=score.tracks.length*block;
  const p=x.blood_alloc(size*4,16),left=x.blood_alloc(block*4,16),right=x.blood_alloc(block*4,16);
  const bins=4096;
  const envelope=new Float32Array(Math.ceil(length/480));
  const peakCount=bins*score.tracks.length,preview=x.blood_alloc(peakCount*4,16);
  new Float32Array(x.memory.buffer,preview,peakCount).fill(0);
  const hashes=[];
  const starts=groups.some(g=>g.catalog)?entrances(groups):null;
  const initial=[];
  for(let frame=0;frame<length;frame+=block){
    if(starts)captureEntrances(frame,parts,starts,initial);
    if(frame%interval===0&&frame){
      const states=[...parts,master].map(snapshot);
      const header=Float64Array.of(states.length,...states.map(s=>s.length));
      const body=gzipSync(Buffer.concat([header,...states].map(s=>Buffer.from(s.buffer))));
      const hash=createHash('sha256').update(body).digest('hex');
      writeFileSync(dir+'/'+hash+'.bin',body);
      hashes.push(hash);
    }
    const input=new Float32Array(x.memory.buffer,p,size);
    for(const part of parts){
      if(!part.x.bt_rt_sources(part.handle,part.p,part.size,block))throw Error('Cannot render checkpoint');
      for(const [i,id] of part.ids.entries()){
        const src=new Float32Array(part.x.memory.buffer,part.p+i*block*4,block);
        input.set(src,id*block);
      }
    }
    if(!x.bt_rt_preview(handle,p,size,preview,peakCount))throw Error('Cannot measure instrument peaks');
    if(!x.bt_rt_mix_block(handle,mask,p,size,left,block,right,block))throw Error('Cannot mix checkpoint');
    const l=new Float32Array(x.memory.buffer,left,block),r=new Float32Array(x.memory.buffer,right,block);
    for(let j=0;j<block&&frame+j<length;j++){
      const k=Math.floor((frame+j)/480);
      envelope[k]=Math.max(envelope[k],Math.abs(l[j]+r[j])*.5);
    }
  }
  if(starts)saveEntrances(dst,initial);
  const peaks=new Float32Array(x.memory.buffer,preview,peakCount).slice();
  for(const part of [...parts,master])part.x.bt_rt_close(part.handle);
  for(const name of readdirSync(dir))if(/^[0-9a-f]{64}\.bin$/.test(name)&&!hashes.includes(name.slice(0,-4)))unlinkSync(dir+'/'+name);
  writeFileSync(dst+'/rt-peaks.bin',Buffer.concat([Buffer.from(envelope.buffer),Buffer.from(peaks.buffer)]));
  return {interval,hashes};
}
