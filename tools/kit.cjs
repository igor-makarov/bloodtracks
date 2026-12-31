// End-to-end audition test. Run after building and serving dist/ locally.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const loops=Number(process.env.KIT_LOOPS||0);
const demo=process.env.SOLO_PIANO==='1'?
  {name:'Piano',path:'piano#chase',bar:32,tracks:['Solo Piano']}:
  process.env.SOLO_GUITAR==='1'?
  {name:'Guitar',path:'guitar#rally',bar:16,tracks:['Solo Guitar']}:
  {name:'Kit',path:'kit#chrome',bar:4,tracks:['Solo Stomp','Solo Snare','Solo Hi-hat','Solo Crash']};

// Compare the signal at the destination with the playing buffer. An
// advancing Web Audio clock alone cannot detect a silent disconnect.
async function observe(tab,label){
  if(!loops) return;
  const data=await tab.evaluate(async passes=>{
    const node=window.source,ctx=node.context,probe=window.probe;
    const {when,offset}=window.starts.at(-1);
    const a=new Float32Array(probe.fftSize);
    const dry=node.buffer.getChannelData(0);
    const end=when+node.buffer.duration*passes+0.5;
    let audible=0,silent=0,gap=0,longest=0,checks=0;
    const start=performance.now();
    while(ctx.currentTime<end){
      await new Promise(resolve=>setTimeout(resolve,120));
      if(performance.now()-start>1000*(passes*node.buffer.duration+30)) throw Error('Playback clock stalled');
      const elapsed=ctx.currentTime-when;
      if(elapsed<.25) continue;
      probe.getFloatTimeDomainData(a);
      const f=Math.floor((offset+elapsed)*node.buffer.sampleRate);
      let expected=0,actual=0;
      for(let i=0;i<a.length;i++){
        expected=Math.max(expected,Math.abs(dry[(f-1-i+dry.length)%dry.length]));
        actual=Math.max(actual,Math.abs(a[i]));
      }
      checks++;
      if(actual>.002){audible++;gap=0}
      else if(expected>.01){silent++;longest=Math.max(longest,++gap)}
      else gap=0;
      if(window.source!==node) throw Error('Unexpected source replacement');
    }
    return {checks,audible,silent,longest};
  },loops);
  console.log(label,loops,'loops',data);
  assert(data.checks>loops*480);
  assert(data.audible>loops*280);
  assert(data.longest<3,'continuous missing output');
}

async function run(){
  const engine=process.env.WEBKIT?webkit:chromium;
  const browser=await engine.launch({executablePath:engine===webkit?webkit.executablePath():process.env.CHROMIUM});
  try{
    const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    tab.setDefaultTimeout(65000);
    const errors=[];
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.addInitScript(measure=>{
      if(measure){
        const connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(dest,...args){
          if(dest===this.context.destination){
            window.probe=this.context.createAnalyser();
            probe.fftSize=8192;
            connect.call(this,probe);
          }
          return connect.call(this,dest,...args);
        };
      }
      const start=AudioBufferSourceNode.prototype.start;
      window.starts=[];
      AudioBufferSourceNode.prototype.start=function(when,offset,...args){
        window.starts.push({when,offset});
        window.source=this;
        return start.call(this,when,offset,...args);
      };
    },loops);
    const url=new URL('/studio/?solo='+demo.path,process.argv[2]||'http://127.0.0.1:8776');
    await tab.goto(url.href);
    const $=s=>tab.locator(s);
    await tab.waitForSelector('#wav:enabled');
    assert.equal(await $('.track').count(),13);
    const selected=()=>$('.solo[aria-pressed="true"]').evaluateAll(nodes=>nodes.map(n=>n.title));
    assert.deepEqual(await selected(),demo.tracks);
    if(loops) await $('#loop').tap();
    await $('#toggle').tap();
    await tab.waitForFunction(()=>window.starts.length>0);
    const leadIn=await tab.evaluate(()=>starts[0].offset);
    assert(Math.abs(leadIn-120*demo.bar/72)<.02);
    // These instruments sit out the first bar and play in the sales pitch.
    const levels=()=>tab.evaluate(()=>{
      const buf=source.buffer;
      const pcm=buf.getChannelData(0);
      function power(sec){
        const at=Math.floor(sec*buf.sampleRate);
        let sum=0;
        for(let i=at;i<at+buf.sampleRate;i++) sum+=pcm[i]*pcm[i];
        return Math.sqrt(sum/buf.sampleRate);
      }
      return [power(0),power(7)];
    });
    const isolated=await levels();
    assert.equal(isolated[0],0);
    assert(isolated[1]>.001);
    await observe(tab,'Isolated '+demo.name);
    await $('#reset').tap();
    await tab.waitForFunction(()=>starts.length>1);
    assert.deepEqual(await selected(),[]);
    const all=await levels();
    assert(all[0]>.001);
    assert(all[1]!==isolated[1]);
    const elapsed=await tab.evaluate(()=>starts[1].offset-starts[0].offset);
    assert(elapsed>0&&elapsed<12);
    assert.equal(await $('#toggle').getAttribute('aria-label'),'Pause');
    await observe(tab,'Full band');
    assert.deepEqual(errors,[]);
    console.log(demo.name,'solo link, section seek and full mix recovery passed in',engine.name());
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
