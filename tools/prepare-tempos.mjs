// Only initial conditions and singer alignment cues. No audio blocks.
// Each file is loaded on demand and tied to this build by its digest.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {availableParallelism} from 'node:os';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,unlinkSync} from 'node:fs';
const digest=data=>createHash('sha256').update(data).digest('hex');

if(!isMainThread){
  const {module,bank}=workerData;
  const x=new WebAssembly.Instance(module).exports;
  x.__wasm_call_ctors();
  const p=x.blood_alloc(bank.length,16),capacity=262144;
  const dst=x.blood_alloc(capacity*8,16);
  new Uint8Array(x.memory.buffer,p,bank.length).set(bank);
  parentPort.on('message',bpm=>{
    const n=x.bt_tempo_checkpoint(bpm,p,bank.length,dst,capacity);
    if(!n||n>capacity)throw Error('Invalid tempo state at '+bpm);
    const data=gzipSync(new Uint8Array(x.memory.buffer,dst,n*8));
    parentPort.postMessage({bpm,data});
  });
}

export async function prepareTempos({dst,module,bank,score,layout}){
  const dir=dst+'/rt-tempo';
  mkdirSync(dir,{recursive:true});
  const key=createHash('sha256').update(readFileSync(dst+'/engine.wasm')).update(bank).digest('hex');
  const cache='build/tempo-state/'+key;
  mkdirSync(cache,{recursive:true});
  const files={},queue=[];
  function save(bpm,data){
    const hash=files[bpm]=digest(data);
    writeFileSync(dir+'/'+hash+'.bin',data);
  }
  for(let bpm=Math.ceil(score.bpm/2);bpm<=Math.floor(score.bpm*1.5);bpm++){
    if(bpm===score.bpm)continue;
    try{save(bpm,readFileSync(cache+'/'+bpm+'.bin'))}
    catch(e){if(e.code!=='ENOENT')throw e;queue.push(bpm)}
  }
  console.log('Preparing',queue.length,'tempo states');
  const count=Math.min(queue.length,availableParallelism(),5);
  await Promise.all(Array.from({length:count},()=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{module,bank}});
    const next=()=>{
      if(queue.length)w.postMessage(queue.shift());
      else{w.terminate();resolve()}
    };
    w.on('error',reject);
    w.on('message',({bpm,data})=>{
      writeFileSync(cache+'/'+bpm+'.bin',data);
      save(bpm,data);
      next();
    });
    next();
  })));
  const used=new Set(Object.values(files));
  for(const name of readdirSync(dir)){
    if(/^[a-f0-9]{64}\.bin$/.test(name)&&!used.has(name.slice(0,-4)))unlinkSync(dir+'/'+name);
  }
  layout.tempos=files;
}
