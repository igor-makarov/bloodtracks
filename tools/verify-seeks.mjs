import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {renderer} from '../web/rt-slice.mjs';
import {unpack} from '../web/rt-time.mjs';
import {openStudio} from '../web/engine.mjs';

const dir=process.env.RT_DIR||'dist';
const read=name=>readFileSync(dir+'/'+name);
const layout=JSON.parse(read('rt-score.json'));
const seed=read('rt-state.bin'),bank=Buffer.concat(['a2','e3','a3'].map(n=>readFileSync('dist/'+n+'.btv')));
const module=await WebAssembly.compile(readFileSync(process.env.RT_MODULE||'dist/engine.wasm'));
function load(i){
  const hash=layout.seek.hashes[i],bytes=read('rt-seek/'+hash+'.bin');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hash);
  return unpack(Uint8Array.from(gunzipSync(bytes)).buffer,layout.groups.length+1);
}
const audio=renderer({layout,seed,bank,module,load});
const file=process.argv[2]||'dist/engine.wasm';
let expected,studio;
if(file.endsWith('.f32')){
  const raw=readFileSync(file);
  expected=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
}else{
  studio=await openStudio(readFileSync(file),bank);
  studio.score.tracks.forEach((_,i)=>studio.track(i));
  expected=studio.mix(layout.mask);
}
let samples=0;
const {interval}=layout.seek;
const offsets=[0,1,interval-1,interval,79760,1279997,5111003,2560001,96000,4799971,3200000,240001,80001,layout.length-129];
if(process.env.ALL_SEEKS)layout.seek.hashes.forEach((_,i)=>offsets.push((i+1)*interval));
for(const frame of offsets){
  if(frame>=layout.length)continue;
  const count=Math.min(8193,layout.length-frame);
  const start=performance.now();
  const out=await audio(frame/48000,count/48000);
  for(let ch=0;ch<2;ch++){
    for(let j=0;j<count;j++){
      const a=out[ch][j],b=expected[ch*layout.length+frame+j];
      if(!Object.is(a,b))throw Error('Seek to '+frame+' differed at '+j+' channel '+ch+': '+a+' vs '+b);
      samples++;
    }
  }
  console.log('Exact at frame',frame,Math.round(performance.now()-start),'ms (serial)');
}
console.log(samples,'stereo channel samples verified');

await assert.rejects(audio(-1,1),RangeError);
await assert.rejects(audio(layout.length/48000,1),RangeError);
if(studio){
  // In a custom mix the old room state must not leak muted instruments.
  for(const mask of [0,1,8,24,256,layout.mask^1]){
    const reference=studio.mix(mask);
    let worst=0;
    for(const frame of [1279997,3500177,5211113]){
      if(frame+8193>layout.length)continue;
      const out=await audio(frame/48000,8193/48000,mask);
      for(let ch=0;ch<2;ch++)for(let i=0;i<8193;i++){
        const error=Math.abs(out[ch][i]-reference[ch*layout.length+frame+i]);
        worst=Math.max(worst,error);
      }
    }
    console.log('Selection',mask,'maximum absolute error',worst);
    assert(worst<1e-9,'Unexpected room history after a masked seek');
  }
}
