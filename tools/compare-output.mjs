// Compare two fully rendered browser compositions, including metadata, every stem,
// solo/mute mixes and PCM. No audio device, browser or song recordings required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openStudio} from '../web/engine.mjs';
const [before, after, allowance='0'] = process.argv.slice(2);
if (!before || !after || !['0','1'].includes(allowance)) throw Error('usage: compare-output.mjs BEFORE.wasm AFTER.wasm [0|1]');
const voices=Buffer.concat(['a2','e3','a3'].map(n=>readFileSync(`web/brackaday/assets/${n}.btv`)));
const start=path=>openStudio(readFileSync(path),voices);
const old=await start(before), next=await start(after);
assert.deepEqual(next.score,old.score,'Score/transport metadata drift');
const digest=arr=>createHash('sha256').update(Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength)).digest('hex');
const all=(1<<old.score.tracks.length)-1;
for(let lane=0;lane<old.score.tracks.length;lane++) {
  old.track(lane); next.track(lane);
  const a=old.row(lane),b=next.row(lane);
  assert.equal(a.length,b.length);
  if(allowance==='0') assert.equal(digest(a),digest(b),`changed stem: ${old.score.tracks[lane].name}`);
  else {
    let max=0;
    for(let i=0;i<a.length;i++)max=Math.max(max,Math.abs(a[i]-b[i]));
    assert(max<1/32767,`changed stem by more than a PCM step: ${old.score.tracks[lane].name} (${max})`);
  }
  console.log('Stem',old.score.tracks[lane].name,'OK');
}
for(const mask of [0,1,all,all^1]) {
  const a=old.mix(mask), b=next.mix(mask);
  if(allowance==='0') assert.equal(digest(a),digest(b),`changed mix mask ${mask}`);
  const wa=Buffer.from(old.wav()), wb=Buffer.from(next.wav());
  assert.equal(wa.length,wb.length); assert(wa.subarray(0,44).equals(wb.subarray(0,44)));
  let changed=0,max=0;
  for(let i=44;i<wa.length;i+=2) {const d=Math.abs(wa.readInt16LE(i)-wb.readInt16LE(i)); if(d)changed++;max=Math.max(max,d);}
  assert(max<=Number(allowance),`PCM drift for mask ${mask}: ${max}`);
  console.log('Mask',mask,'changed PCM samples',changed,'maximum delta',max);
}
