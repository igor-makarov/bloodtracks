import {makeStream,closeStream,runStream,streamClock} from './rt-stream.mjs';

const $=id=>document.getElementById(id);
const play=$('rt-play'),stop=$('rt-stop'),status=$('rt-status'),clock=$('rt-clock'),allocs=$('rt-allocs');
const label=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
const parallel=crossOriginIsolated && typeof SharedArrayBuffer==='function' && !new URLSearchParams(location.search).has('direct');
let module,bank,seed,score,selection,session,playing=false,generation=0;
async function inspect(){
  const {release:manifest,score:layout}=JSON.parse($('rt-release').textContent);
  async function checked(name){
    const res=await fetch('/'+name+'?v='+manifest[name]);
    if(!res.ok)throw Error('Asset unavailable: '+name);
    const bytes=await res.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==manifest[name])throw Error('Release changed; reload the page');
    return bytes;
  }
  if(layout.unavailable){
    status.textContent='This score needs the track viewer. Open it using the link above.';
    return;
  }
  score=layout;
  selection=score.mask;
  const inputs=$('rt-tracks').querySelectorAll('input');
  for(const [i,input] of inputs.entries()){
    input.checked=!!(score.mask&(1<<i));
    input.disabled=!input.checked;
    input.onchange=()=>{
      selection=input.checked?selection|(1<<i):selection&~(1<<i);
      session?.node?.port.postMessage({type:'mask',mask:selection});
    };
  }
  $('rt-total').textContent=label(score.length/48000);
  $('rt-mode').textContent=parallel?'Parallel instruments':'Direct instruments';
  const assets=Promise.all([
    checked('engine.wasm').then(async bytes=>{module=await WebAssembly.compile(bytes)}),
    checked('rt-state.bin').then(bytes=>{seed=bytes}),
    Promise.all((manifest['a2.btv']?['a2.btv','e3.btv','a3.btv']:[]).map(checked)).then(async layers=>{bank=await new Blob(layers).arrayBuffer()})
  ]);
  prepare(assets);
}
function fail(e){
  reset();
  status.textContent=e.message||String(e);
  play.disabled=!(module&&score&&bank&&seed);
}
function prepare(assets=Promise.resolve()){
  const id=++generation;
  // Keep setup off the running audio clock until the first gesture.
  const context=new AudioContext({sampleRate:48000,latencyHint:parallel?0.064:'interactive'});
  const suspend=context.state==='running'?context.suspend():Promise.resolve();
  const processor=suspend.then(()=>context.audioWorklet.addModule('/rt-worklet.mjs'));
  const streams=parallel?score.groups.map(g=>makeStream(g)):[];
  const state=session={context,streams,workers:[],node:null,interval:0,waiting:false};
  status.textContent='Preparing instruments…';
  function updateTime(frame){
    clock.textContent=label(frame/48000);
    $('rt-progress').value=frame/score.length;
    $('rt-device').textContent=String(context.playbackStats?.underrunEvents??'—');
  }
  const position=parallel?streamClock(streams[0]):null;
  state.refresh=()=>{
    if(position)updateTime(Math.min(score.length,position()));
    else state.node.port.postMessage({type:'status'});
  };
  function report(data){
    if(session!==state)return;
    updateTime(data.frame);
    allocs.textContent=String(data.allocations);
    $('rt-underruns').textContent=String(data.underruns);
    if(data.fault)fail(Error(data.fault));
    else if(data.frame===score.length && !state.draining){
      // The last callback has returned, but its output can still be
      // in flight to the device. Keep the context alive until it drains.
      clearInterval(state.interval);
      play.disabled=true;
      const latency=(context.baseLatency||0)+(context.outputLatency||0);
      state.draining=setTimeout(()=>{
        if(state===session){reset();status.textContent='Finished.'}
      },Math.ceil(latency*1000)+100);
    }
  }
  state.ready=(async()=>{
    // Load the code for the audible entrance alongside the engine and
    // source recordings. Other models can initialize during the intro.
    function instrument(index){
      const worker=new Worker('/rt-worker.mjs',{type:'module'});
      state.workers.push(worker);
      const ready=new Promise(resolve=>{
        worker.onmessage=({data})=>{
          if(generation!==id)return;
          if(data.type==='ready')resolve();
          else if(data.type==='error')fail(Error(data.message));
        };
        worker.onerror=e=>{if(generation===id)fail(Error(e.message||'Instrument worker failed'))};
      });
      return {worker,index,ready};
    }
    function begin({worker,index,ready}){
      worker.postMessage({module,stream:streams[index],length:score.length,seed,bank:score.groups[index].sources?bank:null});
      return ready;
    }
    const opening=[],later=[];
    for(const [index,stream] of streams.entries()){
      if(stream.start<48000)opening.push(instrument(index));
      else later.push(index);
    }
    await Promise.all([processor,assets]);
    if(generation!==id)return;
    const required=opening.map(begin);
    // Some browser policies hold worklet construction until a gesture.
    // Keep the transport usable in that case.
    state.unlock=setTimeout(()=>{
      if(session===state&&!state.waiting)play.disabled=false;
    },900);
    const options={module,mask:score.mask,length:score.length,bank:parallel?null:bank,seed:parallel?null:seed,streams};
    const node=state.node=new AudioWorkletNode(context,'blood-realtime',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:options
    });
    const initialized=new Promise((resolve,reject)=>{
      const timer=state.timer=setTimeout(()=>reject(Error('Audio engine did not become ready')),15000);
      node.onprocessorerror=()=>{clearTimeout(timer);reject(Error('Audio processor error'))};
      node.port.onmessage=({data})=>{
        if(generation!==id)return;
        if(data.type==='ready'){clearTimeout(timer);resolve()}
        if(data.type==='error'){clearTimeout(timer);reject(Error(data.message))}
        if(data.type==='status'){
          report(data);
        }
      };
    });
    await Promise.all([initialized,...required]);
    if(generation!==id)return;
    node.onprocessorerror=()=>{if(generation===id)fail(Error('Audio processor error'))};
    node.connect(context.destination);
    state.initialized=true;

    clearTimeout(state.unlock);
    if(!state.waiting){play.disabled=false;status.textContent='Ready to play.'}
    for(const index of later)begin(instrument(index));
  })();
  state.ready.catch(e=>{if(generation===id)fail(e)});
  return state;
}
async function start(){
  if(play.disabled)return;
  let state;
  try{
    state=session||prepare();
    play.disabled=true;
    if(playing){
      clearInterval(state.interval);
      state.node.port.postMessage({type:'pause'});
      state.node.port.postMessage({type:'status'});
      for(const stream of state.streams)runStream(stream,false);
      playing=false;play.textContent='Resume';play.disabled=false;status.textContent='Paused';
      return;
    }
    state.waiting=true;stop.disabled=false;status.textContent='Starting…';
    for(const stream of state.streams)runStream(stream,true);
    // Queue the first block before resuming a prepared context. A browser
    // that needs a user gesture to finish setup has to be resumed first.
    if(!state.initialized){
      await Promise.all([state.context.resume(),state.ready]);
      if(state!==session)return;
    }
    state.node.port.postMessage({type:'mask',mask:selection});
    state.node.port.postMessage({type:'play'});
    if(state.context.state!=='running')await state.context.resume();
    if(state!==session)return;
    state.interval=setInterval(state.refresh,150);
    playing=true;play.textContent='Pause';play.disabled=false;
    status.textContent='Playing';
  }catch(e){if(!state||state===session)fail(e)}
}
function reset(){
  generation++;
  const old=session;session=null;
  if(old){
    clearInterval(old.interval);clearTimeout(old.timer);clearTimeout(old.unlock);clearTimeout(old.draining);
    if(old.node){old.node.port.postMessage({type:'dispose'});old.node.disconnect()}
    for(const s of old.streams)closeStream(s);
    for(const w of old.workers)w.terminate();
    old.context.close().catch(()=>{});
  }
  playing=false;clock.textContent='0:00';$('rt-progress').value=0;
  play.textContent='Play';play.disabled=false;stop.disabled=true;
}
play.onclick=start;stop.onclick=()=>{reset();status.textContent='Stopped.'};
addEventListener('pagehide',reset);
inspect().catch(fail);
