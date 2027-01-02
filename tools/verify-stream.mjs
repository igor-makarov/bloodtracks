// Verify the production workers, bounded rings, mixer and prepared state.
// Default mode runs as fast as the producers can go for CI. RT_WALL=1
// instead pulls every 128 frames at 48 kHz, without waiting for producers.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {unpack} from '../web/rt-time.mjs';
import {Worker,workerData,isMainThread,parentPort} from 'node:worker_threads';
import {makeStream,runStream,closeStream,LiveMix,produce,QUANTUM} from '../web/rt-stream.mjs';
import {openStudio} from '../web/engine.mjs';

async function run(){
  const dir=process.env.RT_DIR||'dist';
  const {mask,length,groups}=JSON.parse(readFileSync(dir+'/rt-score.json'));
  const module=await WebAssembly.compile(readFileSync(process.env.RT_MODULE||'dist/engine.wasm'));
  const seed=Uint8Array.from(readFileSync(dir+'/rt-state.bin')).buffer;
  const bank=groups.every(g=>g.catalog)?new ArrayBuffer(0):Uint8Array.from(Buffer.concat(['a2','e3','a3'].map(n=>readFileSync('dist/'+n+'.btv')))).buffer;
  const reference=process.argv[2]||'dist/engine.wasm';
  let raw;
  if(reference.endsWith('.f32'))raw=readFileSync(reference);
  else{
    const old=await openStudio(readFileSync(reference),new Uint8Array(bank));
    for(let i=0;i<old.score.tracks.length;i++)old.track(i);
    const data=old.mix(mask);
    raw=Buffer.from(data.buffer,data.byteOffset,data.byteLength);
  }
  assert.equal(raw.length,length*8);
  const expected=new Uint32Array(raw.buffer,raw.byteOffset,length*2);
  const start=performance.now(),streams=groups.map(g=>makeStream(g));
  const initial=groups.some(g=>g.catalog)
    ?unpack(Uint8Array.from(gunzipSync(readFileSync(dir+'/rt-entrances.bin'))).buffer,groups.length):null;
  const workers=streams.map((stream,i)=>new Worker(new URL(import.meta.url),{
    workerData:{module,stream,length,seed,state:initial?.[i],bank:groups[i].sources?bank:null}
  }));
  try{
    const ready=workers.map(w=>new Promise((resolve,reject)=>{
      w.once('message',()=>resolve(performance.now()-start));
      w.on('error',reject);
    }));
    const mix=new LiveMix({module,mask,length,streams});
    const wall=process.env.RT_WALL==='1';
    const times=new Float64Array(Math.ceil(length/QUANTUM));
    const left=new Float32Array(QUANTUM),right=new Float32Array(QUANTUM);
    const l=new Uint32Array(left.buffer),r=new Uint32Array(right.buffer);
    const sleeper=new Int32Array(new SharedArrayBuffer(4));
    const controls=streams.map(s=>new Int32Array(s.buffer,0,5));
    console.log('Mixer setup ms',performance.now()-start,'Worker setup ms',await Promise.all(ready));
    streams.forEach(s=>runStream(s,true));
    const origin=performance.now();
    let late=0,worstWake=0;
    for(let at=0;at<length;at+=QUANTUM){
      const due=origin+at/48;
      if(wall){
        const remaining=due-performance.now();
        if(remaining>0)Atomics.wait(sleeper,0,0,remaining);
      }else{
        // CI may run many times faster than a speaker can consume blocks.
        const expires=performance.now()+10000;
        for(const c of controls)while(Atomics.load(c,1)<at+QUANTUM){
          assert(!Atomics.load(c,3)&&performance.now()<expires,'Producer stalled');
          Atomics.wait(sleeper,0,0,1);
        }
      }
      const begin=performance.now();
      if(!mix.pull(mask,left,right))throw Error(mix.fault+' at '+at);
      const elapsed=performance.now()-begin;
      times[at/QUANTUM]=elapsed;
      if(elapsed>QUANTUM/48)late++;
      worstWake=Math.max(worstWake,begin-due);
      for(let j=0;j<QUANTUM&&at+j<length;j++){
        if(l[j]!==expected[at+j]||r[j]!==expected[length+at+j])
          throw Error('Output changed at frame '+(at+j));
      }
    }
    times.sort();
    console.log({wall,samples:length*2,blocks:times.length,allocations:mix.allocations(),underruns:mix.underruns,
      p50:times[times.length>>1],p99:times[Math.floor(times.length*.99)],worst:times.at(-1),late,
      ...(wall?{worstWake,minimumSpareMs:mix.minimumSpareMs()}:{}),durationMs:performance.now()-origin});
    assert.equal(mix.underruns,0);
    assert.equal(mix.allocations(),0);
    mix.close();
    if(wall)assert(times[Math.floor(times.length*.99)]<QUANTUM/48,'Mixer p99 exceeded an audio quantum');
    if(process.env.RT_STRICT_DEADLINE==='1')assert.equal(late,0,'A synchronous mixer call exceeded its quantum');
  }finally{
    streams.forEach(closeStream);
    await Promise.all(workers.map(w=>w.terminate()));
  }
}
if(isMainThread)await run();
else produce(workerData,()=>parentPort.postMessage('ready'));
