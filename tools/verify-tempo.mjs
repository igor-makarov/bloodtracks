// Check the actual Blood scheduler, including tempi with fractional bar
// lengths. Optional native WAV checks every stereo sample for a whole take.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {openEngine,channels} from '../web/rt-stream.mjs';
import {readScore} from '../web/engine.mjs';
import {locate} from '../web/rt-time.mjs';

const module=new WebAssembly.Module(readFileSync('dist/engine.wasm'));
const x=new WebAssembly.Instance(module).exports;
x.__wasm_call_ctors();
const score=readScore(x);
const layout=JSON.parse(readFileSync('dist/rt-score.json'));
const feet=score.tracks.findIndex(t=>t.patch==='Patch.Stomp');
assert(feet>=0);
assert.equal(x.bt_tempo_block,undefined,'Unexpected master time stretch');
for(let bpm=Math.ceil(score.bpm/2);bpm<=score.bpm*1.5;bpm++){
  assert.equal(x.bt_tempo_frames(bpm),Math.round(score.bars*score.beats*60*48000/bpm));
}
for(const bpm of [72,108,125,137,144,173,216]){
  // The first kick after the muted intro falls .016 steps into bar two.
  const mask=1<<feet;
  const {x,handle}=openEngine(module,mask,0,null,null,true,bpm);
  const expected=Math.round(16.016*15*48000/bpm);
  const p=x.blood_alloc(128*4,16);
  locate({x,handle},expected-32,null,true);
  const start=x.bt_rt_allocs();
  assert(x.bt_rt_sources(handle,p,128,128));
  const hit=new Float32Array(x.memory.buffer,p,128).findIndex(v=>v!==0);
  assert(hit>=32&&hit<=34,'Kick missed its score position at '+bpm+' BPM, offset '+hit);
  assert.equal(x.bt_rt_allocs(),start);
  x.bt_rt_close(handle);
}
console.log('Tempo range, instrument onsets, arbitrary BPM jumps and callback allocations passed.');

if(process.argv[2]){
  const bpm=Number(process.argv[3]||125);
  const wav=readFileSync(process.argv[2]);
  const n=x.bt_tempo_frames(bpm);
  assert.equal(wav.length,44+4*n);
  const hash=layout.tempos?.[bpm];
  const seed=hash?Uint8Array.from(gunzipSync(readFileSync('dist/rt-tempo/'+hash+'.bin'))).buffer:null;
  const bank=Uint8Array.from(Buffer.concat(['a2','e3','a3'].map(t=>readFileSync('dist/'+t+'.btv')))).buffer;
  const parts=layout.groups.map(g=>{
    const engine=openEngine(module,g.mask,0,g.sources?bank:null,seed,true,bpm);
    const ids=channels(g.mask),size=ids.length*128;
    const p=engine.x.blood_alloc(size*4,16);
    return {...engine,ids,size,p,rows:ids.map((_,i)=>new Float32Array(engine.x.memory.buffer,p+512*i,128))};
  });
  const master=openEngine(module,layout.mask,layout.mask,null,null,false,bpm);
  const size=layout.tracks.length*128;
  const p=master.x.blood_alloc((size+256)*4,16),l=p+4*size,r=l+512;
  const input=new Float32Array(master.x.memory.buffer,p,size);
  const stereo=new Float32Array(master.x.memory.buffer,l,256);
  const counts=[...parts,master].map(s=>s.x.bt_rt_allocs());
  let error=0;
  for(let at=0;at<n;at+=128){
    for(const s of parts){
      assert(s.x.bt_rt_sources(s.handle,s.p,s.size,128));
      for(let i=0;i<s.ids.length;i++)input.set(s.rows[i],128*s.ids[i]);
    }
    assert(master.x.bt_rt_mix_block(master.handle,layout.mask,p,size,l,128,r,128));
    for(let i=0;i<128&&at+i<n;i++)for(let c=0;c<2;c++){
      error=Math.max(error,Math.abs(stereo[c*128+i]*32767-wav.readInt16LE(44+4*(at+i)+2*c)));
    }
  }
  for(const [i,s] of [...parts,master].entries()){
    assert.equal(s.x.bt_rt_allocs(),counts[i]);
    s.x.bt_rt_close(s.handle);
  }
  console.log('Compared',2*n,'samples at',bpm,'BPM. Maximum PCM error',error);
  assert(error<=.501);
}
