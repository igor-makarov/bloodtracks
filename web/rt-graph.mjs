// A graph owns one generation of producers. Prepare a replacement while
// the old clock keeps playing. Never run seek reconstruction in process().
import {makeStream,runStream,closeStream,bufferedFrames,SLOTS} from './rt-stream.mjs';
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
  if((release.owner||release).retired||idle[i]){worker.terminate();return}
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
    worker.postMessage({type:'warm',cache:responses[i],module:release.module,mask:g.mask,tempo:release.tempo,seed:release.seed,bank:g.sources?release.bank:null});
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
  retire(release.variant);
  clearTimeout(release.warmTimer);
  if(!release.owner)for(const w of release.idle||[])w?.terminate();
}

// The score, worker prototypes and strike responses are tempo-specific.
// Retain at most one edited setup next to the authored release.
export function atTempo(take,bpm){
  const root=take.rt;
  if(bpm===root.bpm)return root;
  if(root.variant?.bpm===bpm)return root.variant;
  retire(root.variant);
  const length=take.x.bt_tempo_frames(bpm);
  if(!length)throw Error('Invalid tempo');
  const groups=root.layout.groups.map(g=>({...g,due:0}));
  // Worker threads are reusable. Each switches out its instrument
  // prototype before accepting work for a different clock.
  const idle=root.idle??=[];
  const variant=root.variant={module:root.module,bank:root.bank,bpm,tempo:bpm,owner:root,idle,
    responses:[],layout:{...root.layout,groups,length,seek:null}};
  // The optional initial conditions are an accelerator. The same Blood
  // partition can calculate them locally if the download is unavailable.
  variant.preparing=root.initialState(bpm).catch(()=>null).then(seed=>{variant.seed=seed});
  return variant;
}

export function graph(context,release,origin,selection,onEnd,onError,chooseOrigin){
  const {module,layout,bank,tempo,bpm}=release;
  const {mask,length,groups}=layout;
  // A jump already prepares a second graph. Don't start background work
  // competing for those same workers, especially under rapid scrubbing.
  clearTimeout(release.warmTimer);
  // Drum bursts can overlap with a costly seek. Give just that producer
  // room to get further ahead without increasing the startup requirement.
  const streams=[];
  const workers=[];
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
    for(const s of streams)closeStream(s);
    for(const [i,w] of workers.entries()){
      if(!w)continue;
      if(api.initialized)storeWorker(release,i,w,false);
      else w.terminate();
    }
  }
  function worker(i){
    if(workers[i])return workers[i];
    const w=release.idle?.[i]||opening||new Worker('/rt-worker.mjs',{type:'module'});
    if(w===opening)opening=null;
    if(release.idle)release.idle[i]=null;
    workers[i]=w;
    w.onerror=e=>fail(Error(e.message||'Instrument worker failed'));
    return w;
  }
  async function setup(){
    const registered=register(context);
    if(chooseOrigin){
      // Build the expensive physical models before committing to a switch
      // frame. Only the short, position-dependent lead-in is timed.
      const prepared=groups.map((g,i)=>{
        const w=worker(i);
        return new Promise((res,rej)=>{
          w.onmessage=({data})=>{
            if(data.type==='armed')res();
            if(data.type==='error')rej(Error(data.message));
          };
          w.postMessage({type:'arm',module,mask:g.mask,tempo,seed:release.seed,
            bank:g.sources?bank:null,cache:release.responses[i]});
        });
      });
      worker(groups.length);
      await Promise.all(prepared);
      if(closed)return;
      origin=api.origin=clock[0]=chooseOrigin();
    }
    for(const g of groups)streams.push(makeStream(g,g.responses==='rt-drums.bin'?2*SLOTS:SLOTS,origin));
    const plan=origin?history(release,origin,selection,true):null;
    const producers=streams.map((s,i)=>origin||s.start<rate?worker(i):null);
    const later=[];
    const mixer=origin?worker(streams.length):null;
    const [past]=await Promise.all([plan,release.preparing]);
    const seed=release.seed;
    if(closed)return;
    const states=past?.states;
    const silent=past?.silent;
    if(past){delete past.states;delete past.silent}
    const required=[],histories=[];
    function begin(w,i){
      let warmed,filled;
      histories.push(new Promise(r=>{warmed=r}));
      const stream=streams[i];
      if(origin||stream.start<rate)required.push(new Promise(r=>{filled=r}));
      w.onmessage=({data})=>{
        if(data.type==='history')warmed();
        if(data.type==='ready')filled?.();
        if(data.type==='error')fail(Error(data.message));
      };
      const muted=silent&&!(selection&stream.mask);
      const open=()=>w.postMessage({keep:true,module,stream,length,tempo,seed,cache:release.responses?.[i],
        bank:groups[i].sources?bank:null,
        history:muted?silent.plan:past,state:muted?silent.states[i]:states?.[i]});
      open();
    }
    producers.forEach((w,i)=>{
      if(w)begin(w,i);
      else later.push(()=>begin(worker(i),i));
    });
    let bus;
    if(origin){
      await Promise.all(histories);
      if(chooseOrigin)await Promise.all(required);
      if(closed)return;
      // A late handoff can still use the prepared notes. Move along
      // complete dry blocks and let the mixer worker replay them too.
      let extra;
      if(chooseOrigin){
        const limit=Math.min(...streams.map(bufferedFrames))-4096;
        const next=chooseOrigin(origin,limit);
        if(next>origin){
          extra={streams,count:next-origin,start:origin,length,tracks:layout.tracks.length};
          origin=api.origin=clock[0]=next;
        }
      }
      bus=await new Promise((res,rej)=>{
        mixer.onmessage=({data})=>data.type==='bus'?res(data.bus):rej(Error(data.message));
        mixer.postMessage({type:'bus',module,mask,tempo,extra,history:past,state:states?.at(-1)});
      });
    }
    await registered;
    if(closed)return;
    node=new AudioWorkletNode(context,'blood-realtime',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:{module,mask,length,streams,origin,bus,clock,bpm,tempo}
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
    resolve(api);
    for(const open of later)open();
  }
  const api={
    ready,dispose,context,origin,selection,release,initialized:false,when:0,
    clock,
    get frame(){return Atomics.load(clock,0)},
    scoreAt(time){return origin/rate+time-api.when},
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
      api.monitor(value);
      node.port.postMessage({type:'play',at:Math.round(when*rate),notify:true,bpm,previous});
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
