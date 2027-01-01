import {display} from './display.mjs';
import {viewCode,setSources} from './source.mjs';
import {follow} from './live.mjs';
import {watchOutput} from './output.mjs';
import {cue,advance,setMix} from './compact.mjs';

const $=id=>document.getElementById(id);
const studio=()=>document.body.dataset.page==='studio';
let worker,session,queued=false,notice='';
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const timeline=$('timeline');
let score,screen,buffer,ctx,output,playing,stopWatching;
let duration=0,offset=0,origin=0,loop=false,muted=0,solo=0,all=0,mask=0;
let mixing=false,saving=false,volume=0.8,quiet=false,frame=0;
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t)%60).padStart(2,'0');
function controls(){
  const active=!!playing||queued;
  const label=playing?'Pause':queued?'Cancel playback':'Play';
  $('toggle').title=label+' (Space)';
  $('toggle').setAttribute('aria-label',label);
  $('toggle').querySelector('use').setAttribute('href',active?'#pause':'#play');
  cue({playing:!!playing,queued,silent:quiet||!volume||!!buffer&&!mask,
    selection:!!(muted||solo),message:queued?$('state').textContent:notice});
}
function state(text){
  $('state').textContent=text;
  $('state').parentElement.classList.toggle('ready',!!buffer);
  if(queued) controls();
}
function status(){
  $('wav').disabled=saving||mixing||!buffer;
  const listening=quiet||!volume?'Output muted':!mask?'All tracks muted':'Playing';
  state(saving?'Encoding WAV…':mixing?'Mixing…':playing?listening:offset>0?'Paused':'Rendered locally');
}
function position(){
  if(!playing) return offset;
  const t=Math.max(0,ctx.currentTime-origin);
  return loop?t%duration:Math.min(duration,t);
}
function update(){
  if(!score) return;
  const t=position();
  if(studio()) updateViewer(t);
  else advance(t,duration,clock);
  if(playing) frame=requestAnimationFrame(update);
}
function updateViewer(t){
  $('current').textContent=clock(t);
  const fraction=t/duration;
  $('cursor').style.left=(100*fraction)+'%';
  const section=score.sections.findLast(m=>m.bar<=fraction*score.bars);
  const label=innerWidth<741&&t>0&&section?section.label:score.tracks.length+' tracks';
  if($('count').textContent!==label) $('count').textContent=label;
  timeline.setAttribute('aria-valuenow',Math.round(fraction*100));
  timeline.setAttribute('aria-valuetext',clock(t));
  if(!reduced.matches) screen.ribbon(t,buffer?buffer.peaks[Math.floor(t*100)]||0:0);
  captions(t);
}
function paint(){
  cancelAnimationFrame(frame);
  controls();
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
  node.buffer=buffer.audio;
  node.loop=loop;
  node.connect(fader).connect(output);
  // Couple the two ramps to one audio clock, even if the UI is busy.
  release(when);
  fader.gain.setValueAtTime(0,when);
  fader.gain.linearRampToValueAtTime(1,when+.015);
  offset=t>=duration?0:t;
  origin=when-offset;
  node.onended=()=>{
    if(playing?.node!==node) return;
    playing=null; offset=0;
    closeOutput();
    paint();
  };
  node.start(when,offset);
  playing={node,fader,when};
  paint();
}
function seek(t){
  if(!score) return;
  offset=Math.max(0,Math.min(duration,t));
  if(playing) start(offset);
  else paint();
}
function closeOutput(){
  queued=false;
  const old=ctx;
  stopWatching?.();
  stopWatching=ctx=output=null;
  // Allow the outgoing fader to finish before releasing the playback device.
  if(old&&old.state!=='closed') setTimeout(()=>old.close().catch(()=>{}),30);
}
function pause(){
  offset=position();
  release();
  closeOutput();
  paint();
}
function expectSound(){
  if(!playing||!mask||mixing||quiet||!volume) return false;
  const end=Math.floor(position()*100);
  // Require a sustained signal across the meter window. Ignore rests,
  // the first attack after a seek and passages silent in the current mix.
  if(end<4||ctx.currentTime-playing.when<.1) return false;
  for(let i=end-4;i<end;i++) if(!(buffer.peaks[i]>.001)) return false;
  return true;
}
function interrupt(message){
  notice=message;
  if(playing) pause();
  else {closeOutput();paint()}
  state(message);
}
function toggle(){
  notice='';
  if(queued){closeOutput();paint();return}
  if(playing){pause();return}
  // Always bind a fresh device on Play, including after a silent OS route
  // change that an in-page analyser cannot observe.
  try{if(navigator.audioSession) navigator.audioSession.type='playback'}catch{}
  try{
    const context=ctx=new AudioContext();
    output=ctx.createGain();
    level();
    const blocked=()=>{
      if(ctx!==context) return;
      interrupt('Audio interrupted · retry');
    };
    stopWatching=watchOutput(context,output,{
      expected:expectSound,blocked,
      restart(){
        if(ctx!==context||!playing) return;
        const when=context.currentTime+.025;
        const elapsed=when-origin;
        if(loop||elapsed<duration) start(elapsed%duration,when);
      }
    });
    context.resume().catch(blocked);
    // Capture the first gesture immediately, even on a cold mobile load.
    if(buffer) start(offset);
    else {queued=true;controls()}
  }catch(e){
    interrupt('Audio unavailable · retry Play');
    console.warn(e);
  }
}
function level(){
  const v=quiet?0:volume;
  if(output) output.gain.setTargetAtTime(v,ctx.currentTime,.012);
  for(const button of [$('sound'),$('mini-sound')]){
    button.querySelector('use').setAttribute('href',v?'#speaker':'#silent');
    button.setAttribute('aria-pressed',!v);
    button.setAttribute('aria-label',v?'Mute output':'Unmute output');
    button.title=(v?'Mute':'Unmute')+' output (M)';
  }
  controls();
  $('volume').value=v;
  $('volume').style.setProperty('--vol',v*100+'%');
  if(playing) status();
}
function monitor(action,bit){
  if(!buffer) return;
  if(action==='Mute') muted^=bit;
  else if(action==='Solo') solo^=bit;
  else {muted=0;solo=0}
  const next=screen?screen.monitor(all,muted,solo):session.x.bt_monitor(all,muted,solo);
  if(next===mask){controls();return}
  mask=next; mixing=true;controls();
  status();
  worker.postMessage({type:'mix',mask});
}
function enableSound(){
  quiet=false;
  if(!volume) volume=.8;
  if(buffer&&!mask) monitor('Reset');
  level();
}
$('listen').onclick=()=>{
  if(!playing&&!queued) enableSound();
  toggle();
};
$('hint').onclick=()=>{
  if(quiet||!volume||buffer&&!mask) enableSound();
  else if(muted||solo) monitor('Reset');
  if(!playing&&!queued) toggle();
};
$('scrub').oninput=e=>seek(+e.target.value);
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
$('mini-sound').onclick=$('sound').onclick=()=>{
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
  if(e.altKey||e.ctrlKey||e.metaKey||dialog.open||e.target.matches('input:not(#scrub),select')) return;
  if(e.code==='Space'&&e.target.matches('button:focus-visible')) return;
  if(!studio()&&['c','?','l','r'].includes(e.key.toLowerCase())) return;
  const step=score?duration/score.bars:0;
  const action={
    ' ':()=>studio()?toggle():$('listen').click(), l:()=>$('loop').click(), m:()=>$('sound').click(),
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
  // Ten-millisecond mono peaks for the meter and ribbon. Avoid reading
  // back the large AudioBuffer after it has been handed to the audio thread.
  const width=Math.round(s.rate/100),peaks=new Float32Array(Math.ceil(s.frames/width));
  for(let i=0,j=0;i<s.frames;i+=width,j++){
    const end=Math.min(i+width,s.frames);
    let peak=0;
    for(let k=i;k<end;k++) peak=Math.max(peak,Math.abs(pcm[k]+pcm[k+s.frames])*.5);
    peaks[j]=peak;
  }
  return {audio,peaks};
}
function accept(data){
  if(data.type==='error') return fail(Error(data.message));
  if(data.type==='wav') return save(data);
  if(data.type==='audio'&&data.mask===mask){
    buffer=audioBuffer(score,data.pcm);
    setMix(buffer.peaks);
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
// Navigation changes the visible controls, never the audio graph. Only
// explicit section links (including legacy /#rally links) seek the song.
let currentURL;
function route(event){
  if(currentURL===location.href) return;
  const enteringSection=location.pathname==='/';
  const hash=location.hash.slice(1).toLowerCase();
  const marker=score?.sections.find(s=>s.label.toLowerCase().replaceAll(' ','-')===hash);
  if(marker&&enteringSection) history.replaceState(null,'','/studio/'+location.hash);
  const currentPage=document.body.dataset.page;
  currentURL=location.href;
  document.body.dataset.page=(/^\/(studio|comparison)(\/|$)/.test(location.pathname))?'studio':'home';
  document.title=studio()?(score?.title||'Track viewer')+(document.body.dataset.variant==='comparison'?' · Blood Sound':'')+' · Bloodtracks':'Bloodtracks';
  if(studio()) openViewer();
  // Returning to a previously opened section via Back must not rewind it.
  const returning=!enteringSection&&event?.type==='popstate'&&currentPage!==document.body.dataset.page;
  if(marker&&!returning) seek(duration*marker.bar/score.bars);
  else paint();
  if(hash==='how-it-works') $('how-it-works').scrollIntoView();
  else scrollTo(0,0);
}
for(const link of document.querySelectorAll('a[data-route]')){
  link.onclick=e=>{
    if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey) return;
    e.preventDefault();
    if(link.href!==location.href) history.pushState(null,'',link.href);
    currentURL=null;
    route();
  };
}
addEventListener('popstate',route);
addEventListener('hashchange',route);
level();
route();

function openViewer(){
  if(!session||screen) return;
  screen=session.screen=display(session.x,score,monitor,name=>viewCode(true,name));
  setSources(session.sources);
  session.peaks.forEach((data,i)=>screen.peaks(i,data));
  if(buffer) screen.monitor(all,muted,solo);
}
function bindView(next){
  screen?.dispose();
  screen=null;
  session=next;
  score=next.score;
  duration=score.frames/score.rate;
  $('song').textContent=score.title;
  $('scrub').max=duration;
  $('total').textContent=$('end').textContent=clock(duration);
  all=(1<<score.tracks.length)-1;
  if(studio()){
    document.title=score.title+(document.body.dataset.variant==='comparison'?' · Blood Sound':'')+' · Bloodtracks';
    openViewer();
  }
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
  if(next!==session) bindView(next);
  worker=next.worker;
  worker.onmessage=({data})=>accept(data);
  worker.onerror=fail;
  buffer=audio;
  setMix(buffer.peaks);
  ({muted,solo,mask}=selection);
  screen?.monitor(all,muted,solo);
  $('toggle').disabled=$('start').disabled=false;
  mixing=false;
  // Sample the transport after rebuilding the timeline. The old audio
  // has kept advancing throughout synthesis and layout.
  const when=playing?ctx.currentTime+.025:0;
  const elapsed=playing?when-origin:offset;
  const at=(loop?elapsed%oldDuration:elapsed)*oldBpm/score.bpm;
  offset=at>=duration?(loop?at%duration:0):at;
  if(queued){
    queued=false;
    start(offset);
  }else if(playing) start(offset,when);
  else paint();
  old?.terminate();
}
follow({
  prepare(next){
    bindView(next);
    // A direct link can start the viewer with an instrument soloed.
    // Subsequent monitor changes and live takes follow the listener.
    const listenFor=new URLSearchParams(location.search).get('solo');
    const instrument=listenFor==='piano'?'Patch.Piano':listenFor==='guitar'?'Patch.Guitar':null;
    if(studio()&&(listenFor==='kit'||instrument)){
      const match=row=>instrument?row.patch===instrument:row.percussion;
      solo=score.tracks.reduce((bits,row,i)=>match(row)?bits|(1<<i):bits,0);
    }
    mask=solo||all;
    if(location.hash&&location.hash!=='#how-it-works'){
      currentURL=null;
      route();
    }else paint();
  },
  maskFor,install,
  progress:state,
  failed(e,isUpdate){
    if(isUpdate){
      console.warn('Keeping the current take.',e.message);
      state('Update pending · retrying');
    }else{
      // Never surprise someone with delayed playback after a load failure.
      if(queued) interrupt('Load failed · retry Play');
      else state('Waiting for the score · retrying');
    }
  }
});
