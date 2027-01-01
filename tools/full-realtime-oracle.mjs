// Full-score regression against the previous, established offline engine.
// Invoke: node tools/full-realtime-oracle.mjs OLD.wasm NEW.wasm [mask] [seconds]
// Individual instrument checks, including BTV4 singers, use the same score.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {openStudio} from '../web/engine.mjs';
const [oldFile,newFile,maskArg,secondsArg]=process.argv.slice(2);
assert(oldFile&&newFile,'Expected OLD.wasm NEW.wasm');
const voices=Buffer.concat(['a2','e3','a3'].map(n=>fs.readFileSync('web/brackaday/assets/'+n+'.btv')));
const old=await openStudio(fs.readFileSync(oldFile),voices);
const x=new WebAssembly.Instance(await WebAssembly.compile(fs.readFileSync(newFile))).exports;
x.__wasm_call_ctors();
const all=(1<<old.score.tracks.length)-1,mask=maskArg?Number(maskArg):all;
assert.equal(x.bt_rt_mask()&mask,mask);
const n=old.score.frames,to=secondsArg?Math.min(n,Number(secondsArg)*48000):n;
for(let i=0;i<old.score.tracks.length;i++)if(mask&(1<<i)){
  const t=performance.now();old.track(i);console.log('Oracle',old.score.tracks[i].name,+(performance.now()-t).toFixed(2),'ms');
}
const expected=old.mix(mask).slice(),bp=x.blood_alloc(voices.length,16);
new Uint8Array(x.memory.buffer,bp,voices.length).set(voices);
let t=performance.now();
const h=x.bt_rt_open_bank(mask,bp,voices.length);
assert(h,'Direct engine rejected score');
console.log('Opened all selected physical states in',+(performance.now()-t).toFixed(2),'ms; heap',x.memory.buffer.byteLength/1048576,'MiB');
const capacity=1024,pl=x.blood_alloc(capacity*4,16),pr=x.blood_alloc(capacity*4,16),mem=x.memory.buffer,l=new Float32Array(mem,pl,capacity),r=new Float32Array(mem,pr,capacity);
const allocs=x.bt_rt_allocs(),times=[];
let maximum=0,changed=0,first=0,missed=0,i=0,j=0;
const sizes=process.env.RT_PARTITIONS==='1'?[16,64,128,256,1024,193]:[128];
while(i<to){
 const block=Math.min(sizes[j++%sizes.length],to-i),start=performance.now();
 assert.equal(x.bt_rt_process(h,mask,pl,block,pr,block),1);
 const ms=performance.now()-start;times.push(ms);if(ms>block/48)missed++;
 for(let k=0;k<block;k++){
  const err=Math.max(Math.abs(l[k]-expected[i+k]),Math.abs(r[k]-expected[n+i+k]));
  assert(Number.isFinite(err),'Nonfinite sample');
  if(err!==0)changed++;
  if(err>maximum){maximum=err;first=i+k;}
  if(err>1e-6)throw Error('Sample drift '+err+' at frame '+(i+k)+' ['+l[k]+', '+r[k]+'] expected ['+expected[i+k]+', '+expected[n+i+k]+']');
 }
 i+=block;
 if(j%3750===0)console.log('Compared',i/48000,'seconds; maxError',maximum);
}
assert.equal(x.bt_rt_allocs(),allocs,'Callback heap allocations');
assert.equal(x.memory.buffer,mem,'Heap changed');
times.sort((a,b)=>a-b);
const p99=times[Math.floor((times.length-1)*.99)],worst=times.at(-1);
console.log(JSON.stringify({mask,frames:to,stereoSamples:to*2,changedFrames:changed,maximum,first,p50:times[Math.floor(times.length/2)],p99,worst,missed,blocks:times.length,allocations:0}));
x.bt_rt_close(h);
if(process.env.RT_STRICT_DEADLINE==='1')assert.equal(missed,0,'Real-time deadline regression');
if(process.env.RT_P99_GATE==='1'&&sizes.length===1)assert(p99<=128/48,'p99 exceeds deadline');
