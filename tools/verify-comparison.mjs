// Compare the two render profiles, never two independently authored scores.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {openStudio} from '../web/engine.mjs';
const replacements={
  'Brass':'brass_section','Bass':'upright_bass','Tenor sax':'tenor_sax',
  'Stomp':'kick','Snare':'snare','Hi-hat':'hat_closed','Crash':'crash'
};
const voices=Buffer.concat(['a2','e3','a3'].map(n=>readFileSync('dist/'+n+'.btv')));
const hash=arr=>createHash('sha256').update(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)).digest('hex');
async function render(path){
  const bytes=readFileSync(path);
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
  const engine=await openStudio(bytes,voices);
  const rows=[];
  for(let i=0;i<engine.score.tracks.length;i++){
    const start=performance.now();
    engine.track(i);
    const samples=engine.row(i);
    let energy=0,peak=0;
    for(const x of samples){assert(Number.isFinite(x));energy+=x*x;peak=Math.max(peak,Math.abs(x));}
    assert(peak>0);
    rows.push({hash:hash(samples),rms:Math.sqrt(energy/samples.length)});
    console.log(path,engine.score.tracks[i].name,'RMS',rows[i].rms.toFixed(4),'seconds',((performance.now()-start)/1000).toFixed(2));
  }
  const all=(1<<rows.length)-1;
  const pcm=engine.mix(all);
  assert(pcm.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
  const wav=Buffer.from(engine.wav());
  assert(engine.mix(0).every(x=>x===0));
  // Verify solo selection and a second mix/export.
  assert(engine.mix(1).some(x=>x!==0));
  engine.mix(all);
  assert(wav.equals(Buffer.from(engine.wav())));
  return {score:engine.score,rows,wav,engine:process.env.RT_MIXED_REFERENCE?engine:null};
}
const a=await render('dist/engine.wasm');
const b=await render('build/comparison-engine.wasm');
assert.equal(a.score.credit+' · Blood Sound',b.score.credit);
const strip=s=>({...s,credit:'',tracks:s.tracks.map(({patch,...t})=>t)});
assert.deepEqual(strip(a.score),strip(b.score),'Arrangement was changed');
let changed=0,retained=0;
for(let i=0;i<a.rows.length;i++){
  const name=a.score.tracks[i].name, replacement=replacements[name];
  if(replacement){
    assert.equal(b.score.tracks[i].patch,replacement);
    assert.notEqual(a.rows[i].hash,b.rows[i].hash);
    changed++;
  }else{
    assert.equal(a.score.tracks[i].patch,b.score.tracks[i].patch);
    assert.equal(a.rows[i].hash,b.rows[i].hash,'Specific instrument changed: '+name);
    retained++;
  }
}
assert.equal(changed,Object.keys(replacements).length);
assert.equal(retained,6);
const reference=process.env.RT_MIXED_REFERENCE;
if(reference){
  // Assemble the oracle from already verified, independently rendered rows.
  for(const name of ['Bass','Stomp','Tenor sax']){
    const i=a.score.tracks.findIndex(t=>t.name===name);
    a.engine.row(i).set(b.engine.row(i));
  }
  writeFileSync(reference+'.f32',a.engine.mix((1<<a.rows.length)-1));
  writeFileSync(reference+'.wav',a.engine.wav());
}
if(process.argv[2]){
  // The native and WASM engines may round the final PCM by one LSB.
  const native=readFileSync(process.argv[2]);
  assert.equal(native.length,b.wav.length);
  assert(native.subarray(0,44).equals(b.wav.subarray(0,44)));
  let max=0,changed=0;
  for(let i=44;i<native.length;i+=2){
    const d=Math.abs(native.readInt16LE(i)-b.wav.readInt16LE(i));
    max=Math.max(max,d);if(d)changed++;
  }
  console.log('Native comparison PCM:',changed,'different samples; max delta',max);
  assert(max<=1);
}
console.log(changed,'replaced stems;',retained,'sample-exact retained stems; score, mix and WAV validated');
