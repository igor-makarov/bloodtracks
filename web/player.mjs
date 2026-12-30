import {display} from './display.mjs';
import {viewCode,setSources} from './source.mjs';
import {follow} from './live.mjs';

const $=id=>document.getElementById(id);
let worker;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const timeline=$('timeline');
let score,screen,buffer,ctx,output,playing;
let duration=0,offset=0,origin=0,loop=false,muted=0,solo=0,all=0,mask=0;
let mixing=false,saving=false,volume=0.8,quiet=false,frame=0;
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t)%60).padStart(2,'0');
function state(text){
  $('state').textContent=text;
  $('state').parentElement.classList.toggle('ready',!!buffer);
}
function status(){
  $('wav').disabled=saving||mixing||!buffer;
  state(saving?'Encoding WAV…':mixing?'Mixing…':playing?'Playing':offset>0?'Paused':'Rendered locally');
}
function position(){
  if(!playing) return offset;
  const t=Math.max(0,ctx.currentTime-origin);
  return loop?t%duration:Math.min(duration,t);
}
function update(){
  const t=position();
  $('current').textContent=clock(t);
  const fraction=t/duration;
  $('cursor').style.left=(100*fraction)+'%';
  const section=score.sections.findLast(m=>m.bar<=fraction*score.bars);
  const label=innerWidth<741&&t>0&&section?section.label:score.tracks.length+' tracks';
  if($('count').textContent!==label) $('count').textContent=label;
  timeline.setAttribute('aria-valuenow',Math.round(fraction*100));
  timeline.setAttribute('aria-valuetext',clock(t));
  if(!reduced.matches){
    const bin=Math.min(score.frames-1,Math.floor(t*score.rate));
    screen.ribbon(t,buffer?Math.abs(buffer.getChannelData(0)[bin]):0);
  }
  captions(t);
  if(playing) frame=requestAnimationFrame(update);
}
function paint(){
  cancelAnimationFrame(frame);
  const label=playing?'Pause':'Play';
  $('toggle').title=label+' (Space)';
  $('toggle').setAttribute('aria-label',label);
  $('toggle').querySelector('use').setAttribute('href','#'+label.toLowerCase());
  if(buffer) status();
  update();
}
function release(when=ctx.currentTime){
  if(!playing) return;
  const {node,fader}=playing;
  playing=null;
  node.onended=null;
  if(fader.gain.cancelAndHoldAtTime) fader.gain.cancelAndHoldAtTime(when);
  else {
    fader.gain.cancelScheduledValues(when);
    fader.gain.setValueAtTime(fader.gain.value,when);
  }
  fader.gain.linearRampToValueAtTime(0,when+.015);
  node.stop(when+.016);
}
function start(t,when=ctx.currentTime){
  const node=ctx.createBufferSource(),fader=ctx.createGain();
  node.buffer=buffer;
  node.loop=loop;
  node.connect(fader).connect(output);
  // Couple the two ramps to one audio clock, even if the UI is busy.
  release(when);
  fader.gain.setValueAtTime(0,when);
  fader.gain.linearRampToValueAtTime(1,when+.015);
  offset=t>=duration?0:t;
  origin=when-offset;
  playing={node,fader};
  node.onended=()=>{
    if(playing?.node!==node) return;
    playing=null; offset=0;
    paint();
  };
  node.start(when,offset);
  paint();
}
function seek(t){
  if(!score) return;
  offset=Math.max(0,Math.min(duration,t));
  if(playing) start(offset);
  else paint();
}
function toggle(){
  if(!buffer) return;
  if(playing){
    offset=position();
    release();
    paint();
    return;
  }
  // Unlock the hardware in the click handler, including on iOS Safari.
  if(!ctx){
    ctx=new AudioContext();
    output=ctx.createGain();
    output.connect(ctx.destination);
    level();
  }
  ctx.resume().catch(fail);
  start(offset);
}
function level(){
  const v=quiet?0:volume;
  if(output) output.gain.setTargetAtTime(v,ctx.currentTime,.012);
  $('sound').querySelector('use').setAttribute('href',v?'#speaker':'#silent');
  $('sound').setAttribute('aria-pressed',!v);
  $('sound').setAttribute('aria-label',v?'Mute output':'Unmute output');
  $('sound').title=(v?'Mute':'Unmute')+' output (M)';
  $('volume').value=v;
  $('volume').style.setProperty('--vol',v*100+'%');
}
function monitor(action,bit){
  if(!buffer) return;
  if(action==='Mute') muted^=bit;
  else if(action==='Solo') solo^=bit;
  else {muted=0;solo=0}
  const next=screen.monitor(all,muted,solo);
  if(next===mask) return;
  mask=next; mixing=true;
  status();
  worker.postMessage({type:'mix',mask});
}
$('toggle').onclick=toggle;
$('start').onclick=()=>seek(0);
$('reset').onclick=()=>monitor('Reset');
$('loop').onclick=()=>{
  const t=position();
  loop=!loop;
  if(playing) start(t);
  $('loop').setAttribute('aria-pressed',loop);
};
$('volume').oninput=e=>{volume=+e.target.value; quiet=false;level()};
$('sound').onclick=()=>{
  if(!volume){volume=.8;quiet=false}
  else quiet=!quiet;
  level();
};
$('wav').onclick=()=>{
  saving=true; status();
  worker.postMessage({type:'wav',mask});
};
function save(data){
  const url=URL.createObjectURL(new Blob([data.bytes],{type:'audio/wav'}));
  const a=document.createElement('a');
  a.href=url;
  a.download=score.title+(data.mask===all?'':'-selection')+'.wav';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  saving=false; status();
}

let drag=false;
function point(e){
  const box=timeline.getBoundingClientRect();
  const pos=Math.min(1,Math.max(0,(e.clientX-box.left)/box.width));
  $('needle').style.left=100*pos+'%';
  $('needle').hidden=drag||e.pointerType==='touch';
  if(drag) seek(duration*pos);
}
timeline.onpointerdown=e=>{
  if(!score||e.button!==0) return;
  drag=true;
  timeline.setPointerCapture(e.pointerId);
  point(e);
};
timeline.onpointermove=point;
timeline.onlostpointercapture=()=>{drag=false};
timeline.onpointerleave=()=>{$('needle').hidden=true};

const dialog=document.querySelector('dialog');
$('help').onclick=()=>dialog.showModal();
$('close').onclick=()=>dialog.close();
document.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||dialog.open||e.target.matches('input,select')) return;
  if(e.code==='Space'&&e.target.matches('button:focus-visible')) return;
  const step=score?duration/score.bars:0;
  const action={
    ' ':toggle, l:()=>$('loop').click(), m:()=>$('sound').click(),
    r:()=>$('reset').click(), c:()=>viewCode($('source').hidden),
    '?':()=>dialog.showModal(), home:()=>seek(0),
    arrowleft:()=>seek(position()-step),arrowright:()=>seek(position()+step)
  }[e.key.toLowerCase()];
  if(action && (!e.repeat||e.key.startsWith('Arrow'))){e.preventDefault();action()}
});

// Follow the same syllables and onset frames that drove the synthesizer.
const words=[];
let lastWord;
function captions(t){
  const now=t*score.rate;
  const hit=words.find(w=>(mask&w.bit)&&w.frame<=now&&now<w.frame+w.duration);
  if(lastWord===hit) return;
  lastWord=hit;
  const caption=$('caption');
  caption.replaceChildren();
  if(!hit) return;
  if(hit.utterance){
    caption.textContent=hit.phone;
    return;
  }
  const radius=innerWidth<740?1:4;
  const from=Math.max(0,hit.index-radius);
  for(const part of hit.phrase.slice(from,hit.index+radius+1)){
    const word=document.createElement(part===hit?'b':'span');
    word.textContent=part.phone.replaceAll('@','uh').replaceAll('S','sh').replaceAll('T','th');
    caption.append(word);
  }
}
function audioBuffer(s,pcm){
  const audio=new AudioBuffer({length:s.frames,sampleRate:s.rate,numberOfChannels:2});
  audio.copyToChannel(pcm.subarray(0,s.frames),0);
  audio.copyToChannel(pcm.subarray(s.frames),1);
  return audio;
}
function accept(data){
  if(data.type==='error') return fail(Error(data.message));
  if(data.type==='wav') return save(data);
  if(data.type==='audio'&&data.mask===mask){
    buffer=audioBuffer(score,data.pcm);
    mixing=false;
    if(playing) start(position());
    else paint();
  }
}
function fail(e){
  mixing=saving=false;
  console.error(e);
  state(e.message||'Audio engine failed.');
}
// Section links open at the start of that part without autoplay.
function jump(){
  if(!score || !screen) return;
  const label=location.hash.slice(1).toLowerCase();
  const marker=score.sections.find(s=>s.label.toLowerCase().replaceAll(' ','-')===label);
  if(marker) seek(duration*marker.bar/score.bars);
  else if(!label) seek(0);
}
addEventListener('hashchange',jump);

function bindView(next){
  screen?.dispose();
  score=next.score;
  screen=next.screen=display(next.x,score,monitor,name=>viewCode(true,name));
  setSources(next.sources);
  duration=score.frames/score.rate;
  $('end').textContent=clock(duration);
  all=(1<<score.tracks.length)-1;
  words.length=0;
  lastWord=null;
  $('caption').replaceChildren();
  score.tracks.forEach((row,i)=>{
    let phrase=[];
    const utterance=['Patch.Speech','Patch.Gang'].includes(row.patch);
    for(const hit of row.hits){
      if(!hit.phone) continue;
      if(!hit.linked) phrase=[];
      const word={...hit,bit:1<<i,phrase,index:phrase.length,utterance};
      words.push(word);
      phrase.push(word);
    }
  });
}
function maskFor(next){
  // Preserve monitoring by track name, even across reordered instruments.
  function remap(bits){
    let result=0;
    if(bits) next.score.tracks.forEach((track,i)=>{
      const old=score.tracks.findIndex(t=>t.name===track.name);
      if(old>=0&&(bits&(1<<old))) result|=1<<i;
    });
    return result;
  }
  const m=remap(muted),s=remap(solo);
  return {muted:m,solo:s,mask:next.x.bt_monitor((1<<next.score.tracks.length)-1,m,s)};
}
function install(next,pcm,selection){
  // The previous output remains audible until all new samples are ready.
  if(saving) throw Error('Waiting for WAV export');
  const audio=audioBuffer(next.score,pcm);
  const old=worker;
  const oldBpm=score.bpm,oldDuration=duration;
  if(!next.screen){
    bindView(next);
    next.peaks.forEach((data,i)=>screen.peaks(i,data));
  }
  worker=next.worker;
  worker.onmessage=({data})=>accept(data);
  worker.onerror=fail;
  buffer=audio;
  ({muted,solo,mask}=selection);
  screen.monitor(all,muted,solo);
  $('toggle').disabled=$('start').disabled=false;
  mixing=false;
  // Sample the transport after rebuilding the timeline. The old audio
  // has kept advancing throughout synthesis and layout.
  const when=playing?ctx.currentTime+.025:0;
  const elapsed=playing?when-origin:offset;
  const at=(loop?elapsed%oldDuration:elapsed)*oldBpm/score.bpm;
  offset=at>=duration?(loop?at%duration:0):at;
  if(playing) start(offset,when);
  else paint();
  old?.terminate();
}
follow({
  prepare(next){
    bindView(next);
    mask=all;
    jump();
  },
  maskFor,install,
  progress:state,
  failed(e,isUpdate){
    if(isUpdate){
      console.warn('Keeping the current take.',e.message);
      state('Update pending · retrying');
    }else state('Waiting for the score · retrying');
  }
});
