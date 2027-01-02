import assert from 'node:assert/strict';
import {ModelMixer,FADE_FRAMES} from '../web/rt-models.mjs';
import {historyPlan} from '../web/rt-time.mjs';

const lanes=new Float32Array(3*128);
let caughtUp=false,followed=0;
const input={
  mask:7,buffered:()=>caughtUp,follow(){followed++},
  pull(_,dst){dst.fill(1);return true}
};
// A non-switchable channel shares the alternate producer's partition.
const mixer=new ModelMixer(lanes.length,5,[input]);
function block(){
  lanes.fill(0);
  assert(mixer.pull(0,lanes));
  assert(lanes.subarray(128,256).every(x=>!x));
}
assert.equal(FADE_FRAMES,720);
mixer.select(7);
block();
assert.equal(followed,1);
assert(lanes.every(x=>!x));
caughtUp=true;
block();
for(let i=0;i<128;i++)assert.equal(lanes[i],Math.fround((i+1)/720));
mixer.select(4);
block();
for(let i=0;i<128;i++){
  assert.equal(lanes[i],Math.fround((127-i)/720));
  assert.equal(lanes[i+256],Math.fround((129+i)/720));
}
for(let i=0;i<4;i++)block();
assert.equal(lanes[256+78],Math.fround(719/720));
assert(lanes.subarray(256+79).every(x=>x===1));
assert.equal(mixer.active,4);
mixer.select(1,true);
block();
assert(lanes.subarray(0,128).every(x=>x===1));
assert(lanes.subarray(128).every(x=>x===0));
const args={layout:{mask:7,seek:{interval:48000}},selection:7,frame:480017,live:false};
assert.equal(historyPlan(args).count,17);
assert.equal(historyPlan({...args,hybrid:true}).count,192017);
console.log('15 ms fades, reversal, shared partitions, late attachment and mixed seek preroll passed.');
