// Produce the first, read-only view from exactly the same score and peak
// data as the interactive viewer. No music or score parser in the template.
import {readFileSync} from 'node:fs';
import {readScore} from '../web/engine.mjs';
import {colors} from '../web/display.mjs';

const {instance:{exports:x}}=await WebAssembly.instantiate(readFileSync(process.argv[2]||'dist/engine.wasm'));
x.__wasm_call_ctors();
const {title,credit,frames,rate,bpm,beats,bars,tracks}=readScore(x);
const bins=4096,width=160;
const peaks=readFileSync(process.argv[3]||'dist/rt-peaks.bin');
const offset=Math.ceil(frames/480)*4;
if(peaks.length!==offset+4*bins*tracks.length)throw Error('Preview and score differ');
const src=x.blood_alloc(4*bins,16),dst=x.blood_alloc(4*width,16);
const rows=tracks.map(({name},i)=>{
  new Uint8Array(x.memory.buffer,src,4*bins).set(peaks.subarray(offset+i*4*bins,offset+(i+1)*4*bins));
  x.bt_scope(src,bins,dst,width);
  const heights=new Float32Array(x.memory.buffer,dst,width);
  const path=Array.from(heights,(height,j)=>{
    const h=Math.round(height*20);
    return h?'M'+j+' -'+h+'v'+2*h:'';
  }).join('');
  return {name,color:colors[i%colors.length],path};
});
console.log(JSON.stringify({title,credit,bpm,beats,bars,seconds:Math.floor(frames/rate),width,rows}));
