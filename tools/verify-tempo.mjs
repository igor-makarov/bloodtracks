// Exercise the real WASM kernel without audio-device jitter. A speed-only
// change would shift this 440 Hz tone and fail at both ends of the dial.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Tempo,tempoSize} from '../web/tempo.mjs';
const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync('dist/engine.wasm'));
x.__wasm_call_ctors();
const tempoPtr=x.blood_alloc(tempoSize*4,16);
const memory=x.memory.buffer;
const origin=5213,length=origin+48000*4+51;
const tone=i=>Math.fround(.7*Math.sin(i*Math.PI*440/24000));
const mix={x,tempoPtr,memory,frame:origin,pull(mask,l,r){
  for(let i=0;i<128;i++){
    l[i]=this.frame<length?tone(this.frame):0;
    r[i]=-l[i];
    this.frame++;
  }
  return true;
}};
const left=new Float32Array(128),right=new Float32Array(128);
for(const bpm of [144,72,108,125,143,145,180,216]){
  mix.frame=origin;
  const tempo=new Tempo(mix,length,144);
  tempo.set(bpm);
  const expected=Math.round((length-origin)*144/bpm);
  let samples=0,previous=0,crossings=0,peakStep=0;
  const start=x.bt_rt_allocs();
  while(tempo.remaining){
    const count=Math.min(128,tempo.remaining);
    assert(tempo.pull(1,left,right));
    for(let i=0;i<count;i++,samples++){
      if(bpm===144)assert.equal(left[i],tone(samples+origin));
      assert.equal(left[i]+right[i],0);
      if(previous<=0&&left[i]>0)crossings++;
      if(samples>0&&samples<expected-2048)peakStep=Math.max(peakStep,Math.abs(left[i]-previous));
      previous=left[i];
    }
    if(count<128)assert(left.subarray(count).every(v=>v===0));
  }
  assert.equal(x.bt_rt_allocs(),start);
  assert.equal(tempo.frame,length);
  assert.equal(samples,expected);
  const hz=crossings*48000/samples;
  console.log(bpm+' BPM:',samples,'frames,',hz.toFixed(2)+' Hz, peak step',peakStep.toFixed(4));
  assert(Math.abs(hz-440)<3);
  assert(peakStep<.055);
}
mix.frame=origin;
const live=new Tempo(mix,length,144);
let ticks=origin*144,previous=0;
for(let block=0;block<1000;block++){
  const bpm=block<80||block>890?144:72+block*109%145;
  live.set(bpm);
  assert(live.pull(1,left,right));
  ticks+=bpm*128;
  assert.equal(live.frame,ticks/144);
  for(const sample of left){
    if(previous)assert(Math.abs(previous-sample)<.055);
    previous=sample;
  }
}
assert.equal(left[127],tone(Math.round(live.frame)-1));
assert.equal(memory,x.memory.buffer);
console.log('Passed dial changes every 128 frames, reset, stereo phase and allocation checks.');
