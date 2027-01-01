// The manifest is written last. A tab only replaces the current session once
// every part of a newer release has passed validation and rendered off-screen.
const fingerprints=new Map();
async function fetchFile(url){
  const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!res.ok) throw Error('Asset unavailable ('+res.status+')');
  return res;
}
async function asset(name,hash){
  const previous=fingerprints.get(name);
  if(previous?.hash===hash) return previous.data;
  const res=await fetchFile('/'+name+'?v='+hash);
  const data=await res.arrayBuffer();
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  const actual=Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  if(actual!==hash) throw Error('Deployment in progress');
  fingerprints.set(name,{hash,data});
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
export function follow({prepare,maskFor,install,progress,failed}){
  const base=document.body.dataset.variant==='comparison'?'comparison/':'';
  // The two profiles share the exact same bank files.

  let checking=false,revision='';
  async function check(){
    if(checking || (document.hidden && revision)) return;
    checking=true;
    let worker;
    try{
      const manifest=await (await fetchFile('/'+base+'release.json')).json();
      if(manifest.id===revision) return;
      progress(revision?'Updating score…':'Loading instruments…');
      const [bytes,text,...layers]=await Promise.all([
        engineBytes(base,manifest),asset(base+'sources.json',manifest['sources.json']),
        ...['a2.btv','e3.btv','a3.btv'].map(name=>asset(name,manifest[name]))
      ]);
      const voices=await new Blob(layers).arrayBuffer();
      const sources=JSON.parse(new TextDecoder().decode(text));
      const {instance:{exports:x}}=await WebAssembly.instantiate(bytes);
      x.__wasm_call_ctors();
      worker=new Worker('/worker.mjs?v='+manifest.id,{type:'module'});
      const next={x,sources,worker,peaks:[],id:manifest.id};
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
    }finally{checking=false}
  }
  check();
  setInterval(check,['localhost','127.0.0.1','[::1]'].includes(location.hostname)?2000:15000);
  addEventListener('online',check);
  addEventListener('focus',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) check()});
}
