// Run after building the module. The established offline renderer is the oracle.
// No playback prerendering is involved in the direct renderer or worklet.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {openStudio} from '../web/engine.mjs';
const bytes=readFileSync(process.argv[2]||'dist/engine.wasm');
const module=await WebAssembly.compile(bytes);
const oracle=await openStudio(bytes,Buffer.concat(['a2','e3','a3'].map(n=>readFileSync('web/brackaday/assets/'+n+'.btv'))));
const x=new WebAssembly.Instance(module).exports;
x.__wasm_call_ctors();
const catalog=x.bt_rt_mask(), all=(1<<oracle.score.tracks.length)-1, n=oracle.score.frames;
const names=new Set(["Brass","Bass","Starter","Car horn","Tenor sax"]);
const mask=oracle.score.tracks.reduce((m,t,i)=>names.has(t.name)?m|(1<<i):m,0)&catalog;
assert(mask>0,'No supported tracks');
// Full-score recorded voice banks use bt_rt_open_bank; this compact
// regression deliberately exercises the previous five-patch subset.
const lanes=oracle.score.tracks.filter((_,i)=>mask&(1<<i));
console.log('Supported:',lanes.map(t=>t.name).join(', '));
for(let i=0;i<oracle.score.tracks.length;i++) if(mask&(1<<i)) oracle.track(i);
const expected=oracle.mix(mask).slice();
const capacity=1024, pl=x.blood_alloc(capacity*4,16),pr=x.blood_alloc(capacity*4,16);
assert(pl&&pr);
let comparisons=0;
function run(sizes,from=0,to=n,timing=false,active=mask,reference=expected){
  const start=performance.now(), h=x.bt_rt_open(mask);
  assert.notEqual(h,0n);
  if(from)assert.equal(x.bt_rt_advance(h,active,BigInt(from)),1);
  const init=performance.now()-start, m=x.memory.buffer;
  const l=new Float32Array(m,pl,capacity), r=new Float32Array(m,pr,capacity);
  const allocs=x.bt_rt_allocs(), ms=[];
  let i=from,j=0,maxError=0,missed=0;
  while(i<to){
    const count=Math.min(sizes[j++%sizes.length],to-i);
    const start=performance.now();
    assert.equal(x.bt_rt_process(h,active,pl,count,pr,count),1);
    const elapsed=performance.now()-start;
    if(timing){ms.push(elapsed);if(elapsed>count/48)missed++;}
    for(let k=0;k<count;k++){
      const e=Math.max(Math.abs(l[k]-reference[i+k]),Math.abs(r[k]-reference[n+i+k]));
      if(!Number.isFinite(e)||e>1e-6)throw Error('Sample drift at '+(i+k)+' ('+e+'; L '+l[k]+' expected '+reference[i+k]+', R '+r[k]+' expected '+reference[n+i+k]+')');
      maxError=Math.max(maxError,e);comparisons+=2;
    }
    i+=count;
  }
  assert.equal(x.bt_rt_allocs(),allocs,'Callback heap allocations');
  assert.equal(x.memory.buffer,m,'WASM heap grew during rendering');
  assert.equal(x.bt_rt_close(h),1);
  ms.sort((a,b)=>a-b);
  console.log({sizes,from,to,maxError,setupMs:+init.toFixed(2),...(timing?{p99Ms:+ms[Math.floor((ms.length-1)*.99)].toFixed(4),maxMs:+ms.at(-1).toFixed(4),deadlineMisses:missed,blocks:ms.length}:{})});
  // Isolated host benchmark, not a hard real-time guarantee on arbitrary hardware.
  if(timing&&ms[Math.floor((ms.length-1)*.99)]>128/48)throw Error('99th percentile exceeds 128-frame deadline');
  if(timing&&process.env.RT_STRICT_DEADLINE==='1')assert.equal(missed,0,'Strict deadline: at least one quantum arrived late');
}
run([128],0,n,true);
run([16,64,128,256,1024,193]);
for(const from of [19,Math.floor(n/3)+19, n-1234])run([257],from,Math.min(n,from+1024));
for(let i=0;i<oracle.score.tracks.length;i++)if(mask&(1<<i)){
  const solo=1<<i;
  run([128,193],0,Math.min(n,48000),false,solo,oracle.mix(solo).slice());
}
console.log('Stereo sample comparisons:',comparisons);
