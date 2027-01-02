// A graph owns one generation of producers. Prepare a replacement while
// the old clock keeps playing. Never run seek reconstruction in process().
import {makeStream,runStream,closeStream} from './rt-stream.mjs';
import {history} from './rt-slice.mjs';

const processors=new WeakMap();
let opening;
export function preload(context){
  register(context).catch(()=>{processors.delete(context)});
  opening=new Worker('/rt-worker.mjs',{type:'module'});
}
export function register(context){
  if(!processors.has(context))processors.set(context,context.audioWorklet.addModule('/rt-worklet.mjs'));
  return processors.get(context);
}
const rate=48000;
export const nextBlock=time=>Math.ceil(time*rate/128)*128/rate;

// At most one spare per group. Reuse it only within this exact release.
function storeWorker(release,i,worker,precompute=true){
  const idle=release.idle??=[];
  if(release.retired||idle[i]){worker.terminate();return}
  idle[i]=worker;
  const discard=()=>{
    if(idle[i]===worker)idle[i]=null;
    worker.terminate();
  };
  worker.onerror=discard;
  const {responses}=release;
  worker.onmessage=({data})=>{
    if(data.type==='error')discard();
  };
  if(i===release.layout.groups.length)return;
  const g=release.layout.groups[i];
  const prepare=()=>{
    if(idle[i]!==worker||release.retired)return;
    worker.postMessage({type:'warm',catalog:g.catalog,cache:responses[i],module:release.module,mask:g.mask,seed:release.seed,bank:g.sources?release.bank:null});
  };
  if(precompute||responses[i])prepare();
  else setTimeout(prepare,3200);
}
// Stagger background preparation so it never competes with the whole
// rhythm section at once. It is optional and never gates the first play.
function warm(release,i=0){
  if(release.retired||i>release.layout.groups.length)return;
  if(!release.idle?.[i])storeWorker(release,i,new Worker('/rt-worker.mjs',{type:'module'}));
  if(i<release.layout.groups.length)release.warmTimer=setTimeout(()=>warm(release,i+1),850);
}
export function retire(release){
  if(!release)return;
  release.retired=true;
  retire(release.peer);
  clearTimeout(release.warmTimer);
  for(const w of release.idle||[])w?.terminate();
}

export function graph(context,release,origin,selection,onEnd,onError){
  const {module,layout,other=0}=release;
  const {mask,length,groups}=layout;
  // A jump already prepares a second graph. Don't start background work
  // competing for those same workers, especially under rapid scrubbing.
  clearTimeout(release.warmTimer);
  const streams=groups.map(g=>makeStream(g,undefined,origin));
  const workers=[],additional=[];
  let attachment,cancelAttachment;
  function models(at,selected){
    const extra=[];
    release.peer.layout.groups.forEach((g,i)=>{
      if(!(g.mask&release.available))return;
      const stream=makeStream(g,undefined,at);
      additional.push({stream,i});
      extra.push(stream);
    });
    return {streams:extra,selected,available:release.available};
  }
  const clock=new Int32Array(new SharedArrayBuffer(8));
  clock[0]=origin;
  const fader=context.createGain();
  let node,closed=false,started=false,resolve,reject;
  const ready=new Promise((res,rej)=>{resolve=res;reject=rej});
  const timer=setTimeout(()=>fail(Error('Instrument setup timed out')),30000);
  function fail(error){
    if(closed)return;
    if(started||api.initialized)onError(api,error);
    else reject(error);
    dispose();
  }
  function dispose(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    reject(new DOMException('Playback was replaced','AbortError'));
    if(node){node.port.postMessage({type:'dispose'});node.disconnect();node.port.close()}
    fader.disconnect();
    cancelAttachment?.();
    for(const s of streams)closeStream(s);
    for(const {stream} of additional)closeStream(stream);
    for(const {source,i,w} of workers){
      if(api.initialized)storeWorker(source,i,w,false);
      else w.terminate();
    }
  }
  function worker(i,source=release){
    const w=source.idle?.[i]||opening||new Worker('/rt-worker.mjs',{type:'module'});
    if(w===opening)opening=null;
    if(source.idle)source.idle[i]=null;
    workers.push({source,i,w});
    w.onerror=e=>fail(Error(e.message||'Instrument worker failed'));
    return w;
  }
  function send(w,source,i,stream,history,state){
    const g=source.layout.groups[i];
    w.postMessage({keep:true,catalog:g.catalog,module:source.module,stream,length,seed:source.seed,
      cache:source.responses?.[i],bank:g.sources?source.bank:null,history,
      state:history?state:source.entrances?.[i]});
  }
  // Bring the alternate models up to the running clock without holding up
  // first play or using any of their samples before they have caught up.
  async function attach(){
    await ready;
    if(closed||other||!release.peer)return;
    const source=release.peer;
    const at=api.frame;
    if(at>=length)return;
    const interval=source.layout.seek.interval,base=Math.floor(at/interval)*interval;
    const states=base?await source.load(base/interval-1):null;
    if(closed)return;
    const past=at?{base,count:at-base}:null;
    const options=models(at,0);
    node.port.postMessage({type:'attach',...options});
    await new Promise((res,rej)=>{
      let left=additional.length,aborted=false;
      const error=e=>{
        if(closed||aborted)return;
        if(api.attached&&release.other){fail(e);return}
        aborted=true;
        clearTimeout(timeout);
        // A failed background load must leave the primary graph playable.
        // Discard only the failed set so a retry can start with fresh rings.
        for(const {stream} of additional)closeStream(stream);
        additional.length=0;
        for(let j=workers.length-1;j>=0;j--){
          if(workers[j].source===source)workers.splice(j,1)[0].w.terminate();
        }
        if(api.attached){
          api.attached=false;
          attachment=null;
          api.onUnavailable?.(e);
        }else rej(e);
      };
      const timeout=setTimeout(()=>error(Error('Alternate instruments timed out')),30000);
      cancelAttachment=()=>{clearTimeout(timeout);res()};
      for(const {stream,i} of additional){
        const w=worker(i,source);
        w.onerror=e=>error(Error(e.message||'Instrument worker failed'));
        w.onmessage=({data})=>{
          if(data.type==='ready'&&!--left)cancelAttachment();
          if(data.type==='error')error(Error(data.message));
        };
        if(started)runStream(stream,true);
        send(w,source,i,stream,past,states?.[i]);
      }
    });
    if(!closed){
      api.attached=true;
      api.select();
    }
  }
  async function setup(){
    const registered=register(context);
    const plan=origin?history(release,origin,selection,true,other):null;
    const options=other?models(origin,other):null;
    const producers=streams.map((s,i)=>other||origin||s.start<rate?worker(i):null);
    const later=[];
    const mixer=origin?worker(streams.length):null;
    const past=await plan;
    if(closed)return;
    const states=past?.states;
    const peer=past?.peer;
    const silent=past?.silent;
    if(past){delete past.states;delete past.silent;delete past.peer}
    const required=[],histories=[];
    function begin(w,i,stream=streams[i],source=release){
      let warmed,filled;
      histories.push(new Promise(r=>{warmed=r}));
      if(other||origin||stream.start<rate)required.push(new Promise(r=>{filled=r}));
      w.onmessage=({data})=>{
        if(data.type==='history')warmed();
        if(data.type==='ready')filled?.();
        if(data.type==='error')fail(Error(data.message));
      };
      const alternate=source!==release;
      const include=alternate?other:mask&~other;
      const muted=silent&&!(selection&stream.mask&include);
      const snapshots=muted?(alternate?silent.peer:silent.states):alternate?peer:states;
      send(w,source,i,stream,muted?silent.plan:past&&{...past,include},snapshots?.[i]);
    }
    for(const {stream,i} of additional)begin(worker(i,release.peer),i,stream,release.peer);
    producers.forEach((w,i)=>{
      if(w)begin(w,i);
      else later.push(()=>begin(worker(i),i));
    });
    let bus;
    if(origin){
      await Promise.all(histories);
      if(closed)return;
      bus=await new Promise((res,rej)=>{
        mixer.onmessage=({data})=>data.type==='bus'?res(data.bus):rej(Error(data.message));
        mixer.postMessage({type:'bus',module,mask,history:past,state:(other&&other===release.available?peer:states)?.at(-1)});
      });
    }
    await registered;
    if(closed)return;
    node=new AudioWorkletNode(context,'blood-realtime',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:{module,mask,length,streams,models:options,origin,bus,clock,bpm:release.bpm}
    });
    node.onprocessorerror=()=>fail(Error('Audio processor failed'));
    required.push(new Promise(res=>{
      node.port.onmessage=({data})=>{
        if(closed)return;
        if(data.type==='ready')res();
        if(data.type==='started'){
          api.when=data.at/rate;
          api.onTiming?.();
        }
        if(data.type==='error'||data.fault)fail(Error(data.message||data.fault));
        else if(data.type==='status'&&data.frame>=length)onEnd(api);
      };
    }));
    await Promise.all(required);
    if(closed)return;
    clearTimeout(timer);
    node.connect(fader);
    api.initialized=true;
    if(options){api.attached=true;api.select()}
    resolve(api);
    for(const open of later)open();
  }
  const api={
    ready,dispose,context,origin,selection,release,initialized:false,when:0,
    clock,
    attach(){
      return attachment??=attach().catch(e=>{attachment=null;throw e});
    },
    select(){
      if(api.attached&&!closed)node.port.postMessage({type:'select',bits:release.other});
    },
    get frame(){return Atomics.load(clock,0)},
    endTime(){return api.when+(length-origin)/rate},
    reconnect(output){node.connect(fader);fader.connect(output)},
    monitor(value){node?.port.postMessage({type:'mask',mask:value})},
    play(output,when,value,fade=true,previous){
      if(closed||!api.initialized)throw Error('Playback is no longer available');
      started=true;
      clearTimeout(release.warmTimer);
      release.warmTimer=setTimeout(()=>warm(release),2200);
      api.when=when;
      fader.connect(output);
      if(fade){
        fader.gain.setValueAtTime(0,when);
        fader.gain.linearRampToValueAtTime(1,when+.015);
      }
      for(const s of streams)runStream(s,true);
      for(const {stream} of additional)runStream(stream,true);
      api.monitor(value);
      node.port.postMessage({type:'play',at:Math.round(when*rate),notify:true,previous});
    },
    finish(when){
      if(closed)return;
      fader.gain.cancelScheduledValues(when);
      fader.gain.setValueAtTime(1,when);
      fader.gain.linearRampToValueAtTime(0,when+.015);
      setTimeout(dispose,Math.max(0,when-context.currentTime)*1000+45);
    }
  };
  setup().catch(fail);
  return api;
}
