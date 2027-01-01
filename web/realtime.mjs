const $=id=>document.getElementById(id);
const play=$('rt-play'), stop=$('rt-stop'), status=$('rt-status'), clock=$('rt-clock'), allocs=$('rt-allocs');
let context,node,interval,length,mask,selection,loading=false,module,bank;
const label=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
async function inspect(){
  const manifest=await (await fetch('/release.json',{cache:'no-store'})).json();
  async function checked(name){
    const res=await fetch('/'+name+'?v='+manifest[name]);
    if(!res.ok)throw Error('Asset unavailable: '+name);
    const bytes=await res.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==manifest[name])throw Error('Release changed; reload the page');
    return bytes;
  }
  const [bytes,...layers]=await Promise.all(['engine.wasm','a2.btv','e3.btv','a3.btv'].map(checked));
  bank=await new Blob(layers).arrayBuffer();
  module=await WebAssembly.compile(bytes);
  const x=new WebAssembly.Instance(module).exports;x.__wasm_call_ctors();
  mask=selection=x.bt_rt_mask();if(!mask)throw Error('No real-time instruments in this score');
  let cap=384*1024,p=x.blood_alloc(cap,16),n=x.bt_view(p,cap);
  if(n>cap){x.blood_free(p,cap);cap=n;p=x.blood_alloc(cap,16);n=x.bt_view(p,cap);}
  const score=JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,p,n)));
  x.blood_free(p,cap);length=score.frames;
  for(const [i,t] of score.tracks.entries()){
    const row=document.createElement('label'),input=document.createElement('input'),name=document.createElement('span');
    input.type='checkbox';input.checked=!!(mask&(1<<i));input.disabled=!input.checked;
    name.textContent=t.name+(input.disabled?' — offline only':'');
    row.append(input,name);$('rt-tracks').append(row);
    input.onchange=()=>{selection=input.checked?selection|(1<<i):selection&~(1<<i);node?.port.postMessage({type:'mask',mask:selection});};
  }
  $('rt-total').textContent=label(length/48000);
  status.textContent='Ready. No tracks have been rendered.';
  play.disabled=false;
}
function fail(e){status.textContent=e.message||String(e);play.textContent='Play';play.disabled=false;loading=false;}
let playing=false;
async function start(){
  if(loading)return;
  if(node){
    if(playing){node.port.postMessage({type:'pause'});playing=false;play.textContent='Resume';status.textContent='Paused';}
    else {await context.resume();node.port.postMessage({type:'play'});playing=true;play.textContent='Pause';status.textContent='Playing directly';}
    return;
  }
  loading=true;play.disabled=true;status.textContent='Starting physical models…';
  try {
    context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
    await context.resume();await context.audioWorklet.addModule('/rt-worklet.mjs');
    node=new AudioWorkletNode(context,'blood-realtime',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{module,mask,length,bank}});
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('AudioWorklet did not become ready')),60000);
      node.onprocessorerror=()=>{clearTimeout(timer);reject(Error('AudioWorklet error'));};
      node.port.onmessage=({data})=>{
        if(data.type==='ready'){clearTimeout(timer);resolve();}
        if(data.type==='error'){clearTimeout(timer);reject(Error(data.message));}
      };
    });
    node.port.onmessage=({data})=>{
      if(data.type!=='status')return;
      clock.textContent=label(data.frame/48000);$('rt-progress').value=data.frame/length;
      allocs.textContent=String(data.allocations);
      if(data.fault){fail(Error(data.fault));reset();}
      else if(data.frame===length){reset();status.textContent='Finished.';}
    };
    node.onprocessorerror=()=>{reset();fail(Error('AudioWorklet error'));};
    node.connect(context.destination);
    node.port.postMessage({type:'mask',mask:selection});
    node.port.postMessage({type:'play'});
    playing=true;play.textContent='Pause';play.disabled=false;stop.disabled=false;
    status.textContent='Playing directly';
    interval=setInterval(()=>node?.port.postMessage({type:'status'}),150);
  }catch(e){reset();fail(e);}
  finally{loading=false;}
}
function reset(){
  clearInterval(interval);
  if(node){node.port.postMessage({type:'dispose'});node.disconnect();node=null;}
  context?.close().catch(()=>{});context=null;
  playing=false;clock.textContent='0:00';$('rt-progress').value=0;play.textContent='Play';play.disabled=false;stop.disabled=true;
}
play.onclick=start;stop.onclick=()=>{reset();status.textContent='Stopped.'};
inspect().catch(fail);
