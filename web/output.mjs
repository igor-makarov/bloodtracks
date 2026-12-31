// The audio clock can keep running after the signal disappears. Compare the
// master against the mix we actually sent, including any soloed tracks.
export function watchOutput(context,master,{expected,restart,blocked}){
  const meter=context.createAnalyser();
  meter.fftSize=2048;
  function connect(){
    master.connect(meter).connect(context.destination);
  }
  connect();
  const samples=new Float32Array(meter.fftSize);
  const session=navigator.audioSession;
  const events=new AbortController();
  const listen=(target,event,fn)=>target?.addEventListener(event,fn,{signal:events.signal});
  let previous=context.currentTime,missing=0,stalled=0;
  let retriedClock=false,retriedSignal=false;
  let waking=false,background=document.hidden,interrupted=false;

  async function wake(reopen){
    if(waking||events.signal.aborted||document.hidden||session?.state==='interrupted') return;
    waking=true;
    missing=stalled=0;
    let timer;
    const resume=async()=>{
      // A foregrounded browser can report "running" with a dead hardware
      // route. Reopen that route without moving or replacing the transport.
      if(reopen&&context.state==='running') await context.suspend();
      if(!events.signal.aborted) await context.resume();
    };
    try{
      await Promise.race([resume(),new Promise((_,reject)=>{timer=setTimeout(reject,2500)})]);
    }catch{
      if(!events.signal.aborted&&!document.hidden) blocked();
    }finally{
      clearTimeout(timer);
      previous=context.currentTime;
      waking=false;
    }
  }
  function foreground(){
    if(document.hidden){background=true;return}
    if(background||interrupted||context.state!=='running'){
      const reopen=background||interrupted;
      background=interrupted=false;
      wake(reopen);
    }
  }
  listen(document,'visibilitychange',foreground);
  listen(window,'pageshow',e=>{if(e.persisted){background=true;foreground()}});
  listen(window,'focus',foreground);
  listen(navigator.mediaDevices,'devicechange',()=>wake(true));
  listen(session,'statechange',()=>{
    if(session.state==='interrupted') interrupted=true;
    else if(interrupted) foreground();
  });
  listen(context,'statechange',()=>{
    if(context.state==='interrupted') interrupted=true;
    if(context.state==='running'&&interrupted&&session?.state!=='interrupted') foreground();
  });
  const timer=setInterval(()=>{
    if(waking||document.hidden||session?.state==='interrupted') return;
    const now=context.currentTime;
    if(context.state==='closed'){blocked();return}
    if(context.state!=='running'||now===previous){
      if(++stalled===3){
        if(retriedClock){blocked();return}
        retriedClock=true;
        wake(true);
      }
      return;
    }
    previous=now;
    stalled=0;
    retriedClock=false;
    meter.getFloatTimeDomainData(samples);
    if(samples.some(x=>Math.abs(x)>1e-7)||!expected()){
      missing=0;
      retriedSignal=false;
    }else if(++missing===3){
      missing=0;
      if(retriedSignal){blocked();return}
      retriedSignal=true;
      // Restore a lost connection as well as a lost source. Connecting
      // the same nodes twice does not sum another copy of the signal.
      connect();
      restart();
    }
  },250);
  return ()=>{
    clearInterval(timer);
    events.abort();
  };
}
