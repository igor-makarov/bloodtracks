// Usage: node tools/bench-adapter.mjs build/adapter.wasm build/direct.wasm [old-adapter.wasm]
// Both modules must be built with tools/sound/fixture.blood.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {snapshot,locate} from '../web/rt-time.mjs';

const names=['reed','bass','section','tom','ride','rim','kick'];
const now=()=>performance.now();
const median=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)];
function instance(module){
  const x=new WebAssembly.Instance(module).exports;
  x.__wasm_call_ctors();
  return x;
}
function prepare(file,baseline=false){
  const module=new WebAssembly.Module(readFileSync(file)),x=instance(module);
  const mask=x.bt_rt_mask();
  // A pre-one-shot baseline can only play the seven loop lanes.
  assert(mask===2047||(baseline&&mask===127),'Build the full catalog fixture');
  const cap=1024*1024,ptr=x.blood_alloc(cap*8,16);
  const n=x.bt_rt_checkpoint(0,0,ptr,cap);
  assert(n>8&&n<=cap);
  return {module,seed:new Float64Array(x.memory.buffer,ptr,n).slice()};
}
function open({module,seed},mask){
  const x=instance(module),sp=x.blood_alloc(seed.byteLength,16);
  new Float64Array(x.memory.buffer,sp,seed.length).set(seed);
  const t=now(),handle=x.bt_rt_partition(mask,0,0,0,sp,seed.length,1);
  const ms=now()-t;
  assert(handle);
  x.blood_free(sp,seed.byteLength);
  const ptr=x.blood_alloc(4096*4,16);
  return {x,handle,ptr,ms,close(){x.blood_free(ptr,4096*4);x.bt_rt_close(handle)}};
}
function pull({x,handle,ptr},n){
  const samples=new Float32Array(n),allocs=x.bt_rt_allocs();
  for(let at=0;at<n;at+=4096){
    const count=Math.min(n-at,4096);
    assert(x.bt_rt_sources(handle,ptr,count,count));
    samples.set(new Float32Array(x.memory.buffer,ptr,count),at);
  }
  assert.equal(x.bt_rt_allocs(),allocs);
  return Buffer.from(samples.buffer);
}
function rewind({x,handle}){
  const allocs=x.bt_rt_allocs(),memory=x.memory.buffer;
  const t=now();
  const ok=x.bt_rt_rewind_catalog(handle);
  const elapsed=now()-t;
  assert.equal(ok,1);
  assert.equal(x.bt_rt_allocs(),allocs,'rewind allocated');
  assert(memory===x.memory.buffer,'rewind grew memory');
  return elapsed;
}
function same(a,b,label){
  if(a.equals(b))return;
  const at=a.findIndex((v,i)=>v!==b[i]);
  assert.fail(label+' differs at frame '+Math.floor(at/4));
}
function testStreams(module){
  const x=instance(module);
  const n=8192,ptr=x.blood_alloc(n*8,16);
  function probe(id,total,offline,frames){
    const t=now();
    assert.equal(x.bt_adapter_probe(id,total,offline,ptr,frames*2),1);
    const ms=now()-t;
    return {ms,data:Buffer.from(new Uint8Array(x.memory.buffer,ptr,frames*8))};
  }
  for(const [id,name] of ['reed','bass','section','mixed kit','auxiliary kit'].entries()){
    const source=probe(id,n,1,n),single=probe(id,n,0,n);
    assert(single.data.some(x=>x!==0));
    same(single.data,source.data,name+' one pass vs upstream stereo');
    const warm=[],long=[];
    for(let j=0;j<7;j++){
      const small=probe(id,48000,0,64),large=probe(id,48000*600,0,64);
      same(small.data,large.data,name+' first block');
      warm.push(small.ms);
      long.push(large.ms);
    }
    console.log(name,'open + first quantum (ms), 1s / 600s horizon',median(warm).toFixed(2),median(long).toFixed(2));
  }
  x.blood_free(ptr,n*8);
}
testStreams(new WebAssembly.Module(readFileSync(process.argv[3])));
const current=prepare(process.argv[2]),base=process.argv[4]?prepare(process.argv[4],true):null;
const rounds=9;
console.log('Median ms, prepared seed, excludes instantiation and seed copy. Wasm heap in MiB.');
for(const [i,name] of names.entries()){
  const mask=1<<i;
  const a=open(current,mask),b=base&&open(base,mask);
  const first=pull(a,4117),state=snapshot(a),rest=pull(a,196179);
  assert(first.some(x=>x!==0),name+' is silent');
  if(b){
    same(first,pull(b,4117),name+' opening');
    same(rest,pull(b,196179),name+' reference through loop');
    b.close();
  }
  rewind(a);
  locate(a,4117,state);
  same(rest,pull(a,196179),name+' odd seek');
  rewind(a);
  same(first,pull(a,4117),name+' replay');
  same(rest,pull(a,196179),name+' second loop');
  const fresh=[],old=[],reset=[];
  let heap,oldHeap;
  for(let j=0;j<rounds;j++){
    for(const model of j%2?[base,current]:[current,base]){
      if(!model)continue;
      const item=open(model,mask),mb=item.x.memory.buffer.byteLength/1048576;
      if(model===current){fresh.push(item.ms);heap=mb}
      else {old.push(item.ms);oldHeap=mb}
      item.close();
    }
    reset.push(rewind(a));
    same(first,pull(a,4117),name+' repeat '+j);
  }
  a.close();
  console.log(name,JSON.stringify({before:median(old),open:median(fresh),rewind:median(reset),oldHeap,heap}));
}
// The endpoint must reject an externally mixed partition without modifying it.
const x=instance(current.module);
const h=x.bt_rt_partition(2047,2047,0,0,0,0,0);
assert(h);
assert.equal(x.bt_rt_rewind_catalog(h),0);
x.bt_rt_close(h);
// Every lane is Blood Sound. Exercise the entire partition, including
// mixer history, non-looped lanes and an unaligned transport position.
const all=2047;
for(let i=0;i<5;i++)assert.equal(x.bt_rt_group(i),0);
for(let i=0;i<11;i++)assert.equal(x.bt_rt_group(i+5),1<<i);
const group=open(current,all);
function mix({x,handle,ptr},frames){
  assert(frames<=2048);
  assert(x.bt_rt_process(handle,all,ptr,frames,ptr+frames*4,frames));
  return Buffer.from(new Uint8Array(x.memory.buffer,ptr,frames*8));
}
const opening=mix(group,2021);
assert(opening.some(x=>x!==0));
rewind(group);
same(opening,mix(group,2021),'full group with master bus');
const pos=snapshot(group);
mix(group,128);
rewind(group);
locate(group,2021,pos);
const comparison=open(current,all);
locate(comparison,2021,pos);
same(mix(group,128),mix(comparison,128),'full partition restore');
group.close();
comparison.close();
// Verify unlooped score tracks including the release fade against the
// upstream offline implementations for the entire ten seconds.
for(let i=7;i<11;i++){
  const a=open(current,1<<i),{x}=a;
  const n=480000,p=x.blood_alloc(n*4,16),peaks=x.blood_alloc(256,16);
  assert(x.bt_track(i,p,n,peaks,64,0,0));
  const expected=Buffer.from(new Uint8Array(x.memory.buffer,p,n*4));
  same(pull(a,n),expected,'one-shot lane '+i);
  rewind(a);
  same(pull(a,3973),expected.subarray(0,3973*4),'one-shot restart '+i);
  x.blood_free(peaks,256);
  x.blood_free(p,n*4);
  a.close();
}
console.log('All-Blood-Sound group, replay, seek and one-shot parity passed');
