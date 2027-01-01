import {openStudio,scoreWav} from './engine.mjs';
let studio;
function sendMix(mask) {
  const pcm=studio.mix(mask).slice();
  postMessage({type:'audio',mask,pcm},[pcm.buffer]);
}
async function render(bytes,voices) {
  studio=await openStudio(bytes,voices);
  postMessage({type:'score',score:studio.score});
  for(let i=0;i<studio.score.tracks.length;i++){
    const peaks=studio.track(i);
    postMessage({type:'peaks',i,peaks},[peaks.buffer]);
  }
  postMessage({type:'rendered'});
}
function fail(e) { postMessage({type:'error',message:e.message||String(e)}) }
onmessage=({data})=>{
  try{
    if(data.type==='export'){
      const render=data.edited?scoreWav(data.bytes,data.voices,data.bpm,data.mask):openStudio(data.bytes,data.voices).then(session=>{
        session.score.tracks.forEach((_,i)=>{if(data.mask&(1<<i))session.track(i)});
        session.mix(data.mask);
        return session.wav();
      });
      render.then(bytes=>{
        postMessage({type:'wav',bytes,mask:data.mask,bpm:data.bpm},[bytes.buffer]);
      }).catch(fail);
    }
    if(data.type==='init') render(data.bytes,data.voices).catch(fail);
    if(data.type==='mix') sendMix(data.mask);
    if(data.type==='wav'){
      const bytes=studio.wav();
      postMessage({type:'wav',bytes,mask:data.mask,bpm:data.bpm},[bytes.buffer]);
    }
  }catch(e){fail(e)}
};
