// Drop the audio signal while the clock is advancing, then test interruptions.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
async function run(){
  const engine=process.env.WEBKIT?webkit:chromium;
  const browser=await engine.launch({executablePath:engine===webkit?webkit.executablePath():process.env.CHROMIUM});
  try{
    const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    tab.setDefaultTimeout(45000);
    const errors=[];
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.addInitScript(require('./trace-transport.cjs'));
    await tab.addInitScript(()=>{
      const proto=AudioBufferSourceNode.prototype;
      const begin=proto.start;
      window.runs=[];
      proto.start=function(when,offset){
        window.runs.push({when,offset});
        window.source=this;
        return begin.call(this,when,offset);
      };
      // Measure the signal actually sent to the destination, after the master mute.
      const connect=AudioNode.prototype.connect;
      AudioNode.prototype.connect=function(dest,...args){
        if(this instanceof GainNode&&dest instanceof AnalyserNode) window.master=this;
        if(dest===this.context.destination){
          window.tap=this.context.createAnalyser();
          connect.call(this,window.tap);
        }
        return connect.call(this,dest,...args);
      };
      window.loud=()=>{
        const data=new Float32Array(window.tap.fftSize);
        window.tap.getFloatTimeDomainData(data);
        return data.some(x=>Math.abs(x)>.005);
      };
    });
    await tab.goto(process.argv[2]||'http://127.0.0.1:8776/studio/#rally');
    const $=s=>tab.locator(s);
    const audible=()=>tab.waitForFunction(()=>window.loud(),null,{timeout:4000});
    const count=()=>tab.evaluate(()=>window.runs.length);
    await $('#wav:enabled').waitFor();
    await $('#loop').tap();
    await $('#toggle').tap();
    await audible();
    const before=await tab.evaluate(()=>{
      window.source.disconnect();
      return window.source.context.currentTime;
    });
    await tab.waitForFunction(()=>!window.loud());
    await tab.waitForFunction(t=>window.source.context.currentTime>t+.25,before,{timeout:2000});
    console.log('Reproduced advancing Web Audio clock with silent signal.');
    await audible();
    const [first,second]=await tab.evaluate(()=>window.runs);
    assert(second&&Math.abs((second.offset-first.offset)-(second.when-first.when))<.001);
    assert.equal(await $('#loop').getAttribute('aria-pressed'),'true');
    console.log('Recovered on beat.');
    await $('#sound').tap();
    await tab.waitForFunction(()=>!window.loud());
    const muted=await count();
    await tab.waitForTimeout(1800);
    assert.equal(await count(),muted);
    assert(!await tab.evaluate(()=>window.loud()));
    await $('#sound').tap();
    await audible();
    await tab.evaluate(()=>window.master.disconnect());
    await tab.waitForFunction(()=>!window.loud());
    await audible();
    console.log('Reconnected a lost master link.');
    await tab.evaluate(()=>window.source.context.suspend());
    await tab.waitForFunction(()=>window.source.context.state==='running',null,{timeout:4000});
    await audible();
    console.log('Resumed suspended context. Intentional mute respected.');
    await $('#toggle').tap();
    const paused=await $('#current').textContent();
    await tab.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await tab.waitForTimeout(900);
    assert.equal(await $('#toggle').getAttribute('aria-label'),'Play');
    assert.equal(await $('#current').textContent(),paused);
    await $('#toggle').tap();
    await audible();
    // A dormant output route can still have valid PCM and a running clock.
    // Verify a real suspend/resume pair when the page becomes visible again.
    await tab.evaluate(()=>{
      const ctx=window.source.context;
      // WebKit can dispatch both statechange events after resume. Inspect
      // the state when each operation resolves instead.
      const suspend=ctx.suspend.bind(ctx),resume=ctx.resume.bind(ctx);
      ctx.suspend=async()=>{await suspend();window.suspended=ctx.state};
      ctx.resume=async()=>{await resume();window.resumed=ctx.state};
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await tab.waitForFunction(()=>window.suspended==='suspended'&&window.resumed==='running',null,{timeout:4000});
    await audible();
    // A denied background resume must give control back to Play, not
    // leave the UI advancing on a silent output.
    await tab.evaluate(()=>{
      const ctx=window.source.context;
      window.blockedContext=ctx;
      ctx.resume=()=>Promise.reject(new Error('Gesture required'));
      return ctx.suspend();
    });
    await $('#toggle[aria-label="Play"]').waitFor({timeout:4500});
    assert((await $('#state').textContent()).includes('interrupted'));
    const saved=await $('#current').textContent();
    assert.notEqual(saved,'0:00');
    await $('#toggle').tap();
    await audible();
    assert(await tab.evaluate(()=>window.blockedContext!==window.source.context));
    console.log('Reconnected after foregrounding and after denied resume at',saved);
    // The sax has a long written rest at the start. Silence is expected.
    await $('#start').tap();
    await $('[aria-label="Solo Tenor sax"]').tap();
    await $('#wav:enabled').waitFor();
    await tab.waitForFunction(()=>!window.loud());
    await tab.waitForFunction(()=>document.querySelector('#state').textContent==='Playing');
    const rest=await count();
    await tab.waitForTimeout(1800);
    assert.equal(await count(),rest);
    assert.equal(await $('#toggle').getAttribute('aria-label'),'Pause');
    await $('#reset').tap();
    await $('#wav:enabled').waitFor();
    await audible();
    assert(!await tab.evaluate(()=>window.transportFault));
    assert.deepEqual(errors,[]);
    console.log('Pause survived refocus. Solo rest respected. Playback restored.');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
