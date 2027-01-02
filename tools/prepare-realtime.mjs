// Freeze the physical initial conditions and lightweight transport metadata
// with this exact build. Repeated strikes are cached independently of the score.
import {readFileSync,writeFileSync} from 'node:fs';
import {prepareStrikes} from './prepare-strikes.mjs';
import {prepareSeeks} from './prepare-seeks.mjs';
import assert from 'node:assert/strict';
const file=process.argv[2]||'dist/engine.wasm';
const dst=process.argv[3]||'dist';
const module=new WebAssembly.Module(readFileSync(file));
const x=new WebAssembly.Instance(module).exports;
x.__wasm_call_ctors();
let cap=384*1024,p=x.blood_alloc(cap,16),n=x.bt_view(p,cap);
if(n>cap){x.blood_free(p,cap);cap=n;p=x.blood_alloc(cap,16);n=x.bt_view(p,cap)}
const score=JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,p,n)));
x.blood_free(p,cap);
const mask=x.bt_rt_mask(),length=score.frames,tracks=score.tracks.map(t=>t.name);
assert(tracks.length<=24,'At most 24 real-time score lanes are supported');
// Preserve studio builds with older recordings or offline-only effects.
const probe=mask&&x.bt_rt_partition(mask,mask,0,0,0,0,0);
if(probe)x.bt_rt_close(probe);
function offline(){
  writeFileSync(dst+'/rt-state.bin',new Uint8Array(0));
  writeFileSync(dst+'/rt-score.json',JSON.stringify({unavailable:true})+'\n');
  console.log('This score needs the offline studio');
  process.exit(0);
}
if(!probe||mask!==(1<<tracks.length)-1)offline();
const groups=[];
let used=0;
for(let i=0;i<5+tracks.length;i++){
  const group=x.bt_rt_group(i);
  if(!group)continue;
  assert.equal(group&used,0);
  groups.push({mask:group,due:x.bt_rt_due(group),sources:i===0,...(i>=5?{catalog:true}:{})});
  used|=group;
}
assert.equal(used,mask);
// A catalog-only score has no recorded voices or native source group.
const catalogOnly=groups.length>0&&groups.every(g=>g.catalog);
const bank=catalogOnly?Buffer.alloc(0):Buffer.concat(['a2','e3','a3'].map(name=>readFileSync((process.argv[4]||dst)+'/'+name+'.btv')));
if(!catalogOnly&&bank.toString('ascii',0,4)!=='BTV4')offline();
const bp=bank.length?x.blood_alloc(bank.length,16):0;
if(bp)new Uint8Array(x.memory.buffer,bp,bank.length).set(bank);
let capacity=524288,seed=x.blood_alloc(capacity*8,16);
let count=x.bt_rt_checkpoint(bp,bank.length,seed,capacity);
if(count>capacity){
  x.blood_free(seed,capacity*8);
  capacity=count;
  seed=x.blood_alloc(capacity*8,16);
  count=x.bt_rt_checkpoint(bp,bank.length,seed,capacity);
  assert.equal(count,capacity);
}
writeFileSync(dst+'/rt-state.bin',new Uint8Array(x.memory.buffer,seed,count*8));
const layout={mask,length,tracks,groups};
const bundle={dst,module,seed:readFileSync(dst+'/rt-state.bin'),bank,layout,score};
prepareStrikes(bundle);
layout.seek=prepareSeeks(bundle);
writeFileSync(dst+'/rt-score.json',JSON.stringify(layout)+'\n');
console.log('Frame-zero state',count*8,'bytes,',tracks.length,'tracks');
