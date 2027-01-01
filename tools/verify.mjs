// Native vs. WebAssembly regression test. Audio is only created in memory.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {openStudio} from '../web/engine.mjs';
const bytes=readFileSync('dist/engine.wasm');
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
const engine=await openStudio(bytes,Buffer.concat(['a2','e3','a3'].map(name=>readFileSync('dist/'+name+'.btv'))));
const {tracks,frames,bars,rate}=engine.score;
const digest=row=>createHash('sha256').update(row).digest('hex');
const reference=new Map();
const changing=process.argv[4]||'percussion';
assert(['percussion','guitar','piano'].includes(changing),'Choose percussion, guitar or piano');
console.log(engine.score.title,frames,rate,bars);
for (let i=0;i<tracks.length;i++){
  const peaks=engine.track(i);
  const peak=Math.max(...peaks);
  assert(peak>0 && Number.isFinite(peak));
  let energy=0, active=0;
  for(const sample of engine.row(i)) {
    energy+=sample*sample;
    if(Math.abs(sample)>0.0001) active++;
  }
  assert(active>0 && Number.isFinite(energy));
  const hash=digest(engine.row(i));
  const group=tracks[i].percussion?'percussion':
    tracks[i].patch==='Patch.Guitar'?'guitar':tracks[i].patch==='Patch.Piano'?'piano':null;
  if(group||process.env.VERIFY_ALL_STEMS){
    engine.track(i);
    assert.equal(digest(engine.row(i)),hash,'instrument rerender drifted on '+tracks[i].name);
  }
  if(group!==changing)reference.set(tracks[i].name,hash);
  console.log(tracks[i].name,tracks[i].hits.length,'events, peak',peak.toFixed(3),'RMS',Math.sqrt(energy/active).toFixed(4));
}
const all=(1<<tracks.length)-1;
console.time('mix');
const out=engine.mix(all);
console.timeEnd('mix');
assert(out.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
const wav=engine.wav();
assert.equal(wav.length,44+frames*4);
assert(engine.mix(0).every(x=>x===0));
assert(engine.mix(1).some(x=>x!==0));
engine.track(0);
engine.mix(all);
assert(Buffer.from(wav).equals(Buffer.from(engine.wav())), 're-render differs');
if(process.argv[2]){
  const native=readFileSync(process.argv[2]);
  assert.equal(native.length,wav.length);
  const pcm=Buffer.from(wav);
  let delta=0, differences=0;
  for(let i=44;i<wav.length;i+=2) {
    const d=Math.abs(native.readInt16LE(i)-pcm.readInt16LE(i));
    delta=Math.max(delta,d);
    if(d) differences++;
  }
  console.log('Native vs WASM, different PCM samples:',differences,'max delta:',delta);
  assert(delta<=1,'native PCM drifted by more than one least significant bit');
}

// Optional historical build for a single instrument group change. Compare every
// 48 kHz dry sample, including stems whose lane numbers have moved.
if(process.argv[3]){
  const asset=name=>readFileSync(process.argv[3]+'/'+name);
  const old=await openStudio(asset('engine.wasm'),Buffer.concat(['a2','e3','a3'].map(n=>asset(n+'.btv'))));
  for(const [name,hash] of reference){
    const i=old.score.tracks.findIndex(t=>t.name===name);
    assert(i>=0,'missing comparison track '+name);
    old.track(i);
    assert.equal(digest(old.row(i)),hash,'unexpected change on '+name);
  }
  console.log('Unchanged tracks outside '+changing+':',reference.size);
}
