// Native vs. WebAssembly regression test. Audio is only created in memory.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {openStudio} from '../web/engine.mjs';
const bytes=readFileSync('dist/engine.wasm');
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
const engine=await openStudio(bytes,Buffer.concat(['a2','e3','a3'].map(name=>readFileSync('dist/'+name+'.btv'))));
const {tracks,frames,bars,rate}=engine.score;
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
