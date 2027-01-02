// The manifest is written last. A tab only replaces the current session once
// every part of a newer release has passed validation and is ready to play.
import {readScore} from "./engine.mjs";
import {unpack} from "./rt-time.mjs";
const fingerprints=new Map();
async function fetchFile(url,cache='no-store',priority='auto'){
  const res=await fetch(url,{cache,priority,signal:AbortSignal.timeout(30000)});
  if(!res.ok) throw Error('Asset unavailable ('+res.status+')');
  return res;
}
async function asset(name,hash,priority,retry=false){
  const previous=fingerprints.get(name);
  if(previous?.hash===hash) return previous.data;
  const res=await fetchFile('/'+name+'?v='+hash,retry?'reload':'default',priority);
  const data=await res.arrayBuffer();
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  const actual=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  // A tab can straddle two deployments. Bypass a stale cached response
  // once before deferring the update to the next manifest poll.
  if(actual!==hash){
    if(!retry)return asset(name,hash,priority,true);
    throw Error('Deployment in progress');
  }
  if(!name.includes('rt-seek/'))fingerprints.set(name,{hash,data});
  return data;
}
async function engineBytes(base,manifest){
  if(!manifest.engine_parts) return asset(base+'engine.wasm',manifest['engine.wasm']);
  const parts=await Promise.all(manifest.engine_parts.map(p=>asset(base+p.name,p.hash)));
  const stream=new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'));
  const bytes=await new Response(stream).arrayBuffer();
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')!==manifest['engine.wasm'])
    throw Error('Deployment in progress');
  return bytes;
}
// Immutable responses are shared between generations without copying a
// multi-megabyte file through postMessage for every drag of the playhead.
function shared(bytes){
  if(!bytes)return null;
  const copy=new Uint8Array(new SharedArrayBuffer(bytes.byteLength));
  copy.set(new Uint8Array(bytes));
  return copy.buffer;
}
async function states(data,count){
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return unpack(await new Response(stream).arrayBuffer(),count);
}
async function realTime(base,next,bytes,voices,module,[meta,seed,bins,hits,initial],drums){
  const layout=JSON.parse(new TextDecoder().decode(meta));
  const score=readScore(next.x);
  if(layout.length!==score.frames||layout.mask!==(1<<score.tracks.length)-1||
    bins.byteLength!==4*(Math.ceil(score.frames/480)+score.tracks.length*4096))throw Error('Inconsistent release');
  const peaks=new Float32Array(bins,0,Math.ceil(score.frames/480));
  next.score=score;
  next.peaks=score.tracks.map((_,i)=>new Float32Array(bins,peaks.byteLength+i*4096*4,4096));
  const responses=layout.groups.map(g=>g.responses==='rt-strikes.bin'?shared(hits):null);
  const kit=layout.groups.findIndex(g=>g.responses==='rt-drums.bin');
  if(kit!==-1)drums.then(table=>{responses[kit]=table});
  const entrances=initial?await states(initial,layout.groups.length):null;
  next.rt={layout,other:0,module,bpm:score.bpm,bank:voices,seed:shared(seed),peaks,bytes,responses,entrances,async load(index){
    const hash=layout.seek.hashes[index];
    const data=await asset(base+'rt-seek/'+hash+'.bin',hash);
    return states(data,layout.groups.length+1);
  }};
}

const files=['rt-score.json','rt-state.bin','rt-peaks.bin','rt-strikes.bin','rt-entrances.bin'];
const initialFiles=(base,manifest)=>Promise.all(files.map(n=>manifest[n]?asset(base+n,manifest[n]):null));
const drumCache=(base,manifest)=>manifest['rt-drums.bin']
  ?asset(base+'rt-drums.bin',manifest['rt-drums.bin'],'low').then(shared).catch(()=>null):Promise.resolve(null);

// Both presets have the same score, voice bank and track order. Do not
// combine checkpoints or tracks across a rolling deployment.
export async function loadPeer(next){
  const rt=next.rt;
  if(rt.peer)return;
  const base=next.comparison?'':'comparison/';
  const manifest=await (await fetchFile('/'+base+'release.json')).json();
  const [original,catalog]=next.comparison?[manifest,next.manifest]:[next.manifest,manifest];
  if(catalog.original!==original.id||original.comparison!==catalog['engine.wasm'])
    throw Error('Waiting for matching instruments');
  const engine=engineBytes(base,manifest);
  const drums=drumCache(base,manifest);
  const [bytes,{instance:{exports:x},module},initial]=await Promise.all([
    engine,engine.then(data=>WebAssembly.instantiate(data)),initialFiles(base,manifest)
  ]);
  x.__wasm_call_ctors();
  const peer={x};
  await realTime(base,peer,bytes,rt.bank,module,initial,drums);
  const groups=(next.comparison?rt:peer.rt).layout.groups;
  const available=groups.reduce((m,g)=>g.catalog?m|g.mask:m,0);
  const a=next.score,b=peer.score;
  if(!available||a.rate!==b.rate||a.frames!==b.frames||a.bpm!==b.bpm||
     rt.layout.seek.interval!==peer.rt.layout.seek.interval||a.tracks.length!==b.tracks.length||
     a.tracks.some(({name,patch,samples},i)=>name!==b.tracks[i].name||samples!==b.tracks[i].samples||
       (patch!==b.tracks[i].patch)!==!!(available&(1<<i))))throw Error('Incompatible scores');
  next.peerPeaks=peer.peaks;
  next.peerScore=peer.score;
  rt.available=available;
  rt.peer=peer.rt;
}

export function follow({prepare,maskFor,install,installRealtime,progress,failed}){
  const base=document.body.dataset.variant==='comparison'?'comparison/':'';
  // The page and its preload URLs describe the same release. Use it once,
  // then fetch a fresh manifest on every retry and live update.
  let first=document.getElementById('initial-release');
  let retry,failures=0;

  let checking=false,revision='';
  async function check(){
    if(checking || (document.hidden && revision)) return;
    clearTimeout(retry);
    checking=true;
    let worker;
    try{
      const embedded=first;
      first=null;
      const manifest=embedded?JSON.parse(embedded.textContent):await (await fetchFile('/'+base+'release.json')).json();
      if(manifest.id===revision) return;
      progress(revision?'Updating score…':'Loading instruments…');
      const supported=manifest['rt-peaks.bin']&&crossOriginIsolated&&typeof SharedArrayBuffer==='function'
        &&typeof AudioWorkletNode==='function'&&typeof DecompressionStream==='function';
      // Compile as soon as the verified engine arrives, in parallel with
      // the remaining downloads and voice bank assembly.
      const engine=engineBytes(base,manifest);
      // These hits start later. On a slow or unavailable connection the
      // drum worker computes them locally, exactly as it does for new hits.
      const drums=supported?drumCache(base,manifest):null;
      const [bytes,{instance:{exports:x},module},text,initial,voices]=await Promise.all([
        engine,engine.then(data=>WebAssembly.instantiate(data)),asset(base+'sources.json',manifest['sources.json']),
        supported?initialFiles(base,manifest):null,
        Promise.all((manifest['a2.btv']?['a2.btv','e3.btv','a3.btv']:[]).map(name=>asset(name,manifest[name])))
          .then(layers=>new Blob(layers).arrayBuffer())
      ]);
      const sources=JSON.parse(new TextDecoder().decode(text));
      x.__wasm_call_ctors();
      const next={x,sources,peaks:[],id:manifest.id,manifest,comparison:!!base};
      if(supported){
        await realTime(base,next,bytes,voices,module,initial,drums);
        await installRealtime(next);
        revision=manifest.id;
        document.documentElement.dataset.revision=revision;
        document.documentElement.dataset.engine='realtime';
        return;
      }
      worker=next.worker=new Worker('/worker.mjs?v='+manifest.id,{type:'module'});
      await new Promise((resolve,reject)=>{
        let limit;
        const arm=()=>{
          clearTimeout(limit);
          limit=setTimeout(()=>reject(Error('Render timed out')),base?300000:120000);
        };
        arm();
        const stop=e=>{clearTimeout(limit);reject(e)};
        worker.onerror=e=>stop(Error(e.message||'Audio worker failed'));
        worker.onmessage=({data})=>{
          try{
            if(data.type==='error') throw Error(data.message);
            if(data.type==='score'){
              next.score=data.score;
              if(!revision) prepare(next);
            }
            if(data.type==='peaks'){
              if(base) arm();
              next.peaks[data.i]=data.peaks;
              if(!revision) next.screen?.peaks(data.i,data.peaks);
              progress((revision?'Updating ':'Rendering ')+(data.i+1)+' / '+next.score.tracks.length);
            }
            if(data.type==='rendered'||data.type==='audio'){
              // A mute or solo may have changed during synthesis.
              const selection=maskFor(next);
              if(data.type==='rendered'||data.mask!==selection.mask){
                worker.postMessage({type:'mix',mask:selection.mask});
              }else{
                clearTimeout(limit);
                install(next,data.pcm,selection);
                resolve();
              }
            }
          }catch(e){stop(e)}
        };
        // The decompressed comparison buffer is not cached; transfer it rather than copying it.
        worker.postMessage({type:'init',bytes,voices},base?[voices,bytes]:[voices]);
      });
      revision=manifest.id;
      document.documentElement.dataset.engine='offline';
      if(base){
        // Keep only the current catalog chunks across live rebuilds.
        const keep=new Set((manifest.engine_parts||[]).map(p=>base+p.name));
        for(const name of fingerprints.keys())
          if(name.startsWith(base+'engine-')&&!keep.has(name)) fingerprints.delete(name);
      }
      document.documentElement.dataset.revision=revision;
    }catch(e){
      worker?.terminate();
      failed(e,!!revision);
      // Retry transient startup failures promptly, then let polling take over.
      if(!revision&&failures<3)retry=setTimeout(check,1000*2**failures++);
    }finally{checking=false}
  }
  check();
  setInterval(check,['localhost','127.0.0.1','[::1]'].includes(location.hostname)?2000:15000);
  addEventListener('online',check);
  addEventListener('focus',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) check()});
}
