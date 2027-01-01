import {display} from './display.mjs';
import {viewCode,setSources} from './source.mjs';
import {graph,nextBlock,retire,preload,atTempo} from './rt-graph.mjs';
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
// Keep a replacement independent until its workers and mixer are ready.
// A second drag, pause, or failed build can discard it without touching
// the sound already reaching the speakers.
let pending,upcoming,loopTimer,seekTimer,seeking=false,change=0,handoverLead=1.5;
let tuning,tempoTimer,tempoLead=.27;
function cancelTempo(){
  clearTimeout(tempoTimer);
  tuning?.graph?.dispose();
  tuning=null;
  $('tempo-controls').removeAttribute('aria-busy');
}
function contextForPlayback(){
  if(!ctx||ctx.state==='closed'){
    // Leave the device enough scheduling margin for playback under load.
    // This hint is independent of the instrument lookahead and live mask.
    ctx=new AudioContext({sampleRate:48000,latencyHint:.064});
    if(ctx.state==='running')ctx.suspend().catch(()=>{});
  }
  return ctx;
}
function cancelPending(){
  cancelTempo();
  change++;
  clearTimeout(seekTimer);
  pending?.dispose();
  pending=null;
  delete document.documentElement.dataset.audioReady;
  seeking=false;
}
function cancelLoop(){
  clearTimeout(loopTimer);
  upcoming?.dispose();
  upcoming=null;
}
function graphError(g,e){
  if(g===playing||g===upcoming||g===pending){
    console.warn('Playback interrupted at frame',g.frame,e);
    interrupt('Audio interrupted · retry');
  }
}
function ended(g){
  if(g!==playing)return;
  if(loop&&upcoming?.scheduled){
    cancelTempo();
    playing=upcoming;
    upcoming=null;
    g.dispose();
    scheduleLoop();
    if(playing.release.bpm!==tempoFor(session))requestTempo();
    paint();
    return;
  }
  playing=null;
  g.dispose();
  offset=0;
  if(seeking){queued=true;paint();return}
  if(loop){queued=true;prime(0);return}
  // Let the device drain its final frames.
  const wait=100+1000*((ctx.baseLatency||0)+(ctx.outputLatency||0));
  closeOutput(wait);
  paint();
}
function scheduleLoop(){
  cancelLoop();
  if(!loop||!playing?.release)return;
  const old=playing;
  old.onTiming=()=>{
    if(loop&&playing===old&&!upcoming)scheduleLoop();
  };
  const end=old.endTime();
  loopTimer=setTimeout(async()=>{
    if(!loop||playing!==old)return;
    const g=upcoming=graph(ctx,atTempo(session,tempoFor(session)),0,mask,ended,graphError);
    try{
      await g.ready;
      if(upcoming!==g||playing!==old)return;
      const when=old.endTime();
      if(when<ctx.currentTime){cancelLoop();return}
      g.play(output,when,mask,false,old.clock);
      g.scheduled=true;
    }catch(e){if(g===upcoming){cancelLoop();console.warn(e)}}
  },Math.max(0,(end-ctx.currentTime-3)*1000));
}
function activate(g,when){
  cancelLoop();
  const old=playing;
  pending=null;
  queued=seeking=false;
  offset=g.origin*score.bpm/g.release.bpm/48000;
  g.play(output,when,mask);
  if(old?.release)old.finish(when);
  else if(old)release(when);
  playing=g;
  scheduleLoop();
  paint();
}
function prime(t){
  cancelPending();
  const release=atTempo(session,tempoFor(session));
  const target=Math.round(t*48000*score.bpm/release.bpm);
  const g=pending=graph(contextForPlayback(),release,target>=release.layout.length?0:target,mask,ended,graphError);
  seeking=!!playing;
  if(seeking)paint();
  g.ready.then(()=>{
    if(pending!==g)return;
    document.documentElement.dataset.audioReady='true';
    if(playing||queued)activate(g,playing?nextBlock(ctx.currentTime+.025):ctx.currentTime);
    else paint();
  }).catch(e=>{
    if(pending!==g)return;
    cancelPending();
    if(queued)interrupt('Playback failed · retry');
    else {paint();state('Seek failed · retry')}
    console.warn(e);
  });
}
function playRealtime(){
  if(pending?.initialized)activate(pending,ctx.currentTime);
  else{
    queued=true;
    if(!pending)prime(offset);
    controls();
  }
}
function assignRealtime(next,selection){
  if(next!==session)bindView(next);
  worker?.terminate();
  worker=null;
  buffer={peaks:next.rt.peaks};
  setMix(buffer.peaks);
  ({muted,solo,mask}=selection);
  screen?.monitor(all,muted,solo);
  $('toggle').disabled=$('start').disabled=false;
  mixing=false;
}
async function installRealtime(next){
  if(saving)throw Error('Waiting for WAV export');
  if(!session){
    prepare(next);
    assignRealtime(next,{muted,solo,mask});
    prime(offset);
    paint();
    return;
  }
  if(seeking||queued||tuning)throw Error('Transport is moving');
  const id=change,old=playing,selection=maskFor(next);
  const replacement=atTempo(next,tempoFor(next));
  const oldMask=mask,rate=score.bpm/replacement.bpm;
  const when=old?nextBlock(ctx.currentTime+handoverLead):0;
  const elapsed=old?.release?old.scoreAt(when)*score.bpm/old.release.bpm:old?when-origin:offset;
  if(old&&elapsed>=duration)throw Error('Waiting for the next pass');
  const at=Math.round(elapsed*rate*48000)%replacement.layout.length;
  const g=graph(contextForPlayback(),replacement,at,selection.mask,ended,graphError);
  try{
    await g.ready;
    // Device callbacks can consume many 128-frame blocks at once. Send
    // both ramps and the start message at least two callbacks in advance.
    const margin=Math.max(.1,2*(g.context.baseLatency||0));
    if(old)await new Promise(r=>setTimeout(r,Math.max(0,(when-g.context.currentTime-margin-.1)*1000)));
    const late=old&&g.context.currentTime+margin>when;
    if(late&&old===playing)handoverLead=Math.min(12,handoverLead*2);
    if(id!==change||old!==playing||oldMask!==mask||queued||saving||g.context!==ctx||
       late||!g.initialized)throw Error('Retrying update on a stable beat');
    cancelPending();
    // Schedule both sides of the crossfade before layout or syntax
    // highlighting can hold the UI thread past the scheduled beat.
    if(old){
      cancelLoop();
      g.play(output,when,selection.mask);
      if(old.release)old.finish(when);
      else release(when);
      playing=g;
    }else {pending=g;document.documentElement.dataset.audioReady='true'}
    assignRealtime(next,selection);
    handoverLead=1.5;
    offset=at*score.bpm/replacement.bpm/48000;
    scheduleLoop();
    paint();
  }catch(e){retire(next.rt);g.dispose();throw e}
}
function exportRealtime(){
  const w=new Worker('/worker.mjs?v='+session.id,{type:'module'});
  const finish=()=>w.terminate();
  w.onerror=e=>{finish();fail(Error(e.message||'WAV export failed'))};
  w.onmessage=({data})=>{finish();accept(data)};
  w.postMessage({type:'export',bytes:session.rt.bytes,voices:session.rt.bank,mask,bpm:tempoFor(session),edited:tempoFor(session)!==score.bpm});
}

// Positions, section markers and captions always use the original score
// clock. Only the time labels show seconds at the selected tempo.
let override=0;
const dial=$('tempo'),number=$('bpm'),restore=$('tempo-reset');
function tempoFor(take){
  const base=take.score.bpm;
  if(!take.rt||!take.x.bt_tempo_partition)return base;
  return Math.max(Math.ceil(base/2),Math.min(Math.floor(base*1.5),override||base));
}
function clock(t){
  const seconds=Math.floor(t*score.bpm/tempoFor(session));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function showTempo(){
  const base=score.bpm,bpm=tempoFor(session);
  const enabled=!!(session.rt&&session.x.bt_tempo_partition);
  $('tempo-controls').hidden=$('tempo-help').hidden=!enabled;
  dial.min=number.min=Math.ceil(base/2);
  dial.max=number.max=Math.floor(base*1.5);
  dial.value=bpm;
  dial.setAttribute('aria-valuetext',bpm+' BPM');
  dial.parentElement.style.setProperty('--arc',270*(bpm-dial.min)/(dial.max-dial.min)+'deg');
  if(number.valueAsNumber!==bpm)number.value=bpm;
  restore.disabled=bpm===base;
  restore.title='Reset tempo to '+base+' BPM';
  restore.setAttribute('aria-label',restore.title);
  if(screen)$('meta').firstElementChild.textContent=bpm+' BPM';
  $('total').textContent=$('end').textContent=clock(duration);
  $('scrub').removeAttribute('aria-valuetext');
}
function setTempo(value){
  if(!session?.rt)return;
  const before=tempoFor(session);
  const bpm=Math.max(+dial.min,Math.min(+dial.max,Math.round(value)));
  override=bpm===score.bpm?0:bpm;
  showTempo();
  if(before===bpm)return;
  change++;
  requestTempo();
  paint();
}
// Set the next graph's origin in beats on the outgoing audio clock. A
// slow device can miss the proposed handoff. Keep playing and retry from
// a later beat with the already prepared instrument prototypes.
function requestTempo(){
  cancelTempo();
  const old=playing;
  if(!old||seeking){
    const at=offset;
    cancelPending();
    seeking=!!old;
    seekTimer=setTimeout(()=>prime(at),75);
    return;
  }
  if(old.release.bpm===tempoFor(session)){
    if(upcoming&&upcoming.release!==old.release)scheduleLoop();
    return;
  }
  const request=tuning={};
  $('tempo-controls').setAttribute('aria-busy','true');
  tempoTimer=setTimeout(async()=>{
    try{
      const release=atTempo(session,tempoFor(session));
      await release.preparing;
      while(request===tuning&&playing===old){
        let when,wrap;
        const g=request.graph=graph(ctx,release,0,mask,ended,graphError,(start,limit)=>{
          if(start!==undefined){
            const ratio=old.release.bpm/release.bpm;
            // Keep the switch on the same beat to within half a sample.
            const shift=Math.ceil((ctx.currentTime+.15-when)*48000*ratio/128)*128;
            for(let n=shift;n>0&&n<=limit;n+=128){
              const at=start+n;
              const time=Math.round(old.when*48000+at/ratio-old.origin)/48000;
              if(time+.08>=old.endTime())break;
              if(Math.abs(old.scoreAt(time)*48000*ratio-at)>.5)continue;
              when=time;
              return at;
            }
            return start;
          }
          when=nextBlock(ctx.currentTime+tempoLead);
          wrap=when+.08>=old.endTime();
          return wrap?0:Math.round(old.scoreAt(when)*old.release.bpm/release.bpm*48000);
        });
        await g.ready;
        if(request!==tuning||playing!==old)return;
        const margin=Math.max(.045,ctx.baseLatency||0);
        if(wrap){
          // Preserve an armed loop if there is no time left to replace it.
          if(loop&&old.endTime()>ctx.currentTime+margin){
            cancelLoop();
            g.play(output,old.endTime(),mask,false,old.clock);
            upcoming=g;
            g.scheduled=true;
            request.graph=null;
          }
          cancelTempo();
          return;
        }
        const wait=when-ctx.currentTime-margin-.065;
        if(wait>0)await new Promise(r=>setTimeout(r,wait*1000));
        if(request!==tuning||playing!==old)return;
        if(ctx.currentTime+margin>when){
          g.dispose();
          tempoLead=Math.min(4,Math.max(tempoLead*1.5,ctx.currentTime-when+tempoLead+.1));
          continue;
        }
        tuning=null;
        $('tempo-controls').removeAttribute('aria-busy');
        tempoLead=Math.max(.23,tempoLead*.75);
        g.followBeat=true;
        activate(g,when);
        return;
      }
    }catch(e){
      if(request!==tuning)return;
      cancelTempo();
      override=old.release.bpm===score.bpm?0:old.release.bpm;
      showTempo();
      state('Could not change tempo · retry');
      console.warn(e);
    }
  },turning||holding?130:48);
}
dial.oninput=()=>setTempo(dial.valueAsNumber);
number.onfocus=()=>number.select();
number.oninput=()=>{
  if(number.value&&number.validity.valid)setTempo(number.valueAsNumber);
};
number.onblur=()=>setTempo(number.value?number.valueAsNumber:tempoFor(session));
number.onkeydown=e=>{if(e.key==='Enter')number.blur()};
restore.onclick=dial.ondblclick=()=>setTempo(score.bpm);
let holding=false;
for(const [button,step] of [[$('slower'),-1],[$('faster'),1]]){
  let hold,repeated=false;
  const nudge=()=>setTempo(dial.valueAsNumber+step);
  button.onpointerdown=e=>{
    if(e.button!==0)return;
    button.setPointerCapture(e.pointerId);
    repeated=false;
    hold=setTimeout(function repeat(){
      holding=repeated=true;
      nudge();
      hold=setTimeout(repeat,100);
    },380);
  };
  button.onlostpointercapture=()=>{clearTimeout(hold);holding=false};
  button.onclick=e=>{if(!repeated||!e.detail)nudge();repeated=false};
}
let turning;
dial.onpointerdown=e=>{
  if(e.button!==0||turning)return;
  e.preventDefault();
  dial.focus({preventScroll:true});
  dial.setPointerCapture(e.pointerId);
  turning={id:e.pointerId,x:e.clientX,y:e.clientY,bpm:dial.valueAsNumber};
};
dial.onpointermove=e=>{
  if(turning?.id!==e.pointerId)return;
  const dx=e.clientX-turning.x,dy=turning.y-e.clientY;
  setTempo(turning.bpm+(Math.abs(dx)>Math.abs(dy)?dx:dy)/(e.shiftKey?6:2));
};
dial.onlostpointercapture=()=>{turning=null};
dial.onwheel=e=>{
  if(e.ctrlKey||!e.deltaY||document.activeElement!==dial)return;
  e.preventDefault();
  setTempo(dial.valueAsNumber-Math.sign(e.deltaY));
};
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
  const preparing=pending&&!pending.initialized&&!playing;
  state(saving?'Encoding WAV…':preparing?'Preparing instruments…':seeking?'Seeking…':mixing?'Mixing…':playing?listening:offset>0?'Paused':session?.rt?'Ready to play':'Rendered locally');
}
function position(){
  if(!playing||seeking) return offset;
  if(playing.release){
    // Timelines and captions are indexed in the authored take's frames.
    const at=playing.followBeat&&ctx.currentTime<playing.when?playing.scoreAt(ctx.currentTime):playing.frame/48000;
    return Math.min(duration,Math.max(0,at*score.bpm/playing.release.bpm));
  }
  const t=Math.max(0,ctx.currentTime-origin);
  return loop?t%duration:Math.min(duration,t);
}
let lastPaint;
function update(){
  if(!score) return;
  const t=position();
  // The audio device can deliver multiple blocks at once. Avoid drawing
  // identical frames between clock updates.
  if(playing)frame=requestAnimationFrame(update);
  if(playing&&lastPaint===t)return;
  lastPaint=t;
  if(studio()) updateViewer(t);
  else advance(t,duration,clock);
}
function updateViewer(t){
  const now=clock(t);
  if($('current').textContent!==now)$('current').textContent=now;
  const fraction=t/duration;
  $('cursor').style.left=(100*fraction)+'%';
  const section=score.sections.findLast(m=>m.bar<=fraction*score.bars);
  const label=innerWidth<741&&t>0&&section?section.label:score.tracks.length+' tracks';
  if($('count').textContent!==label) $('count').textContent=label;
  const percent=String(Math.round(fraction*100));
  if(timeline.getAttribute('aria-valuenow')!==percent)timeline.setAttribute('aria-valuenow',percent);
  if(timeline.getAttribute('aria-valuetext')!==now)timeline.setAttribute('aria-valuetext',now);
  if(!reduced.matches) screen.ribbon(t,buffer?buffer.peaks[Math.floor(t*100)]||0:0);
  captions(t);
}
function paint(){
  cancelAnimationFrame(frame);
  lastPaint=undefined;
  controls();
  if(buffer) status();
  update();
}
function release(when=ctx.currentTime){
  if(!playing) return;
  if(playing.release){playing.finish(when);playing=null;return}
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
  if(session?.rt&&buffer){
    cancelPending();
    seeking=!!playing;
    if(playing&&offset===duration)offset=0;
    seekTimer=setTimeout(()=>prime(offset),playing||queued?25:90);
    paint();
  }else if(playing) start(offset);
  else paint();
}
function closeOutput(delay=30){
  cancelPending();cancelLoop();
  queued=false;
  const old=ctx;
  stopWatching?.();
  stopWatching=ctx=output=null;
  // Allow the outgoing fader to finish before releasing the playback device.
  if(old&&old.state!=='closed') setTimeout(()=>old.close().catch(()=>{}),delay);
}
function pause(prepareResume=true){
  offset=position();
  release();
  closeOutput();
  if(prepareResume&&session.rt)prime(offset);
  paint();
}
function expectSound(){
  if(!playing||!mask||mixing||quiet||!volume) return false;
  const end=Math.floor(position()*100);
  // Require a sustained signal across the meter window. Ignore rests,
  // the first attack after a seek and passages silent in the current mix.
  if(end<4||ctx.currentTime-playing.when<.1) return false;
  if(session.rt&&mask!==all){
    const bin=Math.min(4095,Math.floor(position()/duration*4096));
    return session.peaks.some((p,i)=>(mask&(1<<i))&&p[bin]>.001);
  }
  for(let i=end-4;i<end;i++) if(!(buffer.peaks[i]>.001)) return false;
  return true;
}
function interrupt(message){
  notice=message;
  if(playing) pause(false);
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
    const context=contextForPlayback();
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
        if(playing.release){
          // Restore a lost graph link on its own clock.
          playing.reconnect(output);
          return;
        }
        const when=context.currentTime+.025;
        const elapsed=when-origin;
        if(loop||elapsed<duration) start(elapsed%duration,when);
      }
    });
    // Capture the first gesture immediately, even on a cold mobile load.
    if(buffer&&session.rt)playRealtime();
    else if(buffer) start(offset);
    else {queued=true;controls()}
    context.resume().catch(blocked);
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
  mask=next;
  if(session.rt){
    change++;
    playing?.monitor(mask);
    upcoming?.monitor(mask);
    tuning?.graph?.monitor(mask);
    if(pending?.origin)prime(offset);
    paint();
    return;
  }
  mixing=true;controls();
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
  if(session?.rt)scheduleLoop();
  else if(playing) start(t);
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
  if(session.rt)exportRealtime();
  else worker.postMessage({type:'wav',mask});
};
function save(data){
  const url=URL.createObjectURL(new Blob([data.bytes],{type:'audio/wav'}));
  const a=document.createElement('a');
  a.href=url;
  const suffix=data.bpm&&data.bpm!==score.bpm?'-'+data.bpm+'bpm':'';
  a.download=score.title+(data.mask===all?'':'-selection')+suffix+'.wav';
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
  showTempo();
  setSources(session.sources);
  session.peaks.forEach((data,i)=>screen.peaks(i,data));
  if(buffer) screen.monitor(all,muted,solo);
}
function bindView(next){
  screen?.dispose();
  screen=null;
  retire(session?.rt);
  session=next;
  score=next.score;
  duration=score.frames/score.rate;
  $('song').textContent=score.title;
  $('scrub').max=duration;
  showTempo();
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
  cancelPending();cancelLoop();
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
  const elapsed=playing?position()+when-ctx.currentTime:offset;
  const at=(loop?elapsed%oldDuration:elapsed)*oldBpm/score.bpm;
  offset=at>=duration?(loop?at%duration:0):at;
  if(queued){
    queued=false;
    start(offset);
  }else if(playing) start(offset,when);
  else paint();
  old?.terminate();
}
function prepare(next){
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
}
// Start the worklet module and first instrument worker while the
// release downloads. The audio device stays suspended until a gesture.
if(!document.body.dataset.variant&&crossOriginIsolated&&typeof AudioWorkletNode==='function'){
  try{preload(contextForPlayback())}catch{}
}
follow({
  prepare,maskFor,install,installRealtime,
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
