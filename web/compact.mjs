// The compact player observes the same clock and rendered mix as the viewer.
// It never owns an AudioContext or a second copy of the audio.
const $=id=>document.getElementById(id);
const trace=$('trace'),scrub=$('scrub'),ink=trace.getContext('2d');
let peaks,bars,progress=0,cursor=-1,played=-1;

function measure(){
  const width=trace.clientWidth;
  if(!width) return;
  const scale=Math.min(devicePixelRatio,3);
  trace.width=Math.round(width*scale);
  trace.height=Math.round(trace.clientHeight*scale);
  const count=Math.floor(width/4);
  // RMS of the same 10 ms peaks used by the output monitor.
  bars=new Float32Array(count);
  if(peaks){
    for(let i=0;i<count;i++){
      const begin=Math.floor(i*peaks.length/count),end=Math.floor((i+1)*peaks.length/count);
      let sum=0;
      for(let j=begin;j<end;j++) sum+=peaks[j]**2;
      bars[i]=Math.sqrt(sum/Math.max(1,end-begin));
    }
    const high=Math.max(.01,...bars);
    for(let i=0;i<count;i++) bars[i]/=high;
  }
  cursor=-1;
  draw();
}
function draw(){
  if(!bars?.length) return;
  const w=trace.width,h=trace.height,step=w/bars.length;
  const x=Math.min(w-step/2,Math.round(progress*w));
  const count=Math.ceil(progress*bars.length);
  if(x===cursor&&count===played)return;
  cursor=x;
  played=count;
  ink.clearRect(0,0,w,h);
  for(let i=0;i<bars.length;i++){
    const x=i*step,height=Math.max(step*.85,bars[i]*h*.84);
    ink.fillStyle=i<played?'#fa2c43':'#a3a1a1';
    ink.fillRect(Math.round(x),(h-height)/2,Math.round(step*.6),height);
  }
  ink.fillStyle='#fa2c43';
  ink.fillRect(cursor,0,step/2,h);
}
new ResizeObserver(measure).observe(trace);

export function setMix(data){
  peaks=data;
  scrub.disabled=false;
  scrub.removeAttribute('aria-valuetext');
  measure();
}
export function advance(t,duration,clock){
  const stamp=clock(t);
  if($('elapsed').textContent!==stamp||!scrub.hasAttribute('aria-valuetext')){
    $('elapsed').textContent=stamp;
    scrub.setAttribute('aria-valuetext',stamp+' of '+clock(duration));
  }
  scrub.value=t;
  progress=t/duration;
  draw();
}
export function cue({playing,queued,silent,selection,message}){
  document.body.classList.toggle('invite',!playing&&!queued&&!silent);
  document.body.classList.toggle('is-playing',playing);
  document.body.classList.toggle('needs-sound',silent);
  const button=$('listen'),hint=$('hint'),status=$('progress');
  const action=playing?'Pause':queued?'Cancel playback':'Play with sound';
  button.setAttribute('aria-label',action);
  button.title=action+' (Space)';
  button.querySelector('use').setAttribute('href',playing||queued?'#pause':'#play');
  hint.hidden=queued||(playing&&!silent&&!selection);
  hint.textContent=silent?'Unmute':selection?'Full mix':'Play with sound';
  status.hidden=!queued&&!message;
  status.textContent=message||'';
  if(message) hint.hidden=true;
}

let copied;
$('copy').onclick=async()=>{
  const code=$('example');
  const name=$('copy').firstChild;
  try{
    await navigator.clipboard.writeText(code.textContent);
    name.nodeValue='Copied';
  }catch{
    getSelection().selectAllChildren(code);
    name.nodeValue='Selected';
  }
  clearTimeout(copied);
  copied=setTimeout(()=>name.nodeValue='Copy',2000);
};
