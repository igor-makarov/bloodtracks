// Start before the score arrives and monitor the actual destination through
// navigation, a deliberate disconnection and (optionally) a new Blood build.
const {chromium,webkit}=require('playwright');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');

async function run(){
  const engine=process.env.WEBKIT?webkit:chromium;
  const browser=await engine.launch({executablePath:engine===webkit?webkit.executablePath():process.env.CHROMIUM});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    page.setDefaultTimeout(Number(process.env.BLOODTRACKS_TEST_TIMEOUT_MS||60000));
    const errors=[];
    page.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text())});
    page.on('pageerror',e=>errors.push(e.message));
    let release,alternate=false,banks=0;
    const gate=new Promise(resolve=>{release=resolve});
    await page.route('**/*',async route=>{
      const path=new URL(route.request().url()).pathname.slice(1);
      if(path.endsWith('.btv')) banks++;
      if(alternate&&path.startsWith('rt-seek/'))return route.fulfill({body:readFileSync(join(process.argv[2],path))});
      if(path==='engine.wasm') await gate;
      if(alternate&&['release.json','engine.wasm','sources.json','rt-state.bin','rt-score.json','rt-peaks.bin','rt-strikes.bin','rt-drums.bin'].includes(path)){
        return route.fulfill({body:readFileSync(join(process.argv[2],path))});
      }
      return route.continue();
    });
    await page.addInitScript(require('./trace-transport.cjs'));
    await page.addInitScript(()=>{
      const proto=AudioBufferSourceNode.prototype;
      const start=proto.start,stop=proto.stop,connect=AudioNode.prototype.connect;
      window.runs=[];
      proto.start=function(at,offset){
        this.run={at,offset,length:this.buffer.duration};
        window.runs.push(this.run);
        window.source=this;
        return start.call(this,at,offset);
      };
      proto.stop=function(at){
        this.run.stop=at;
        return stop.call(this,at);
      };
      AudioNode.prototype.connect=function(node,...args){
        if(node===this.context.destination){
          window.tap=this.context.createAnalyser();
          connect.call(this,window.tap);
        }
        return connect.call(this,node,...args);
      };
      window.audible=()=>{
        const data=new Float32Array(window.tap.fftSize);
        window.tap.getFloatTimeDomainData(data);
        return data.some(x=>Math.abs(x)>.003);
      };
    });
    const $=s=>page.locator(s);
    const loud=()=>page.waitForFunction(()=>window.audible(),null,{timeout:5000});
    const count=()=>page.evaluate(()=>window.runs.length);
    await page.goto('http://127.0.0.1:8776/',{waitUntil:'domcontentloaded'});
    await $('#hint').tap();
    await $('#listen[aria-label="Cancel playback"]').tap();
    assert.equal(await count(),0);
    await $('#listen').tap();
    release();
    await $('#scrub:enabled').waitFor();
    await loud();
    assert.equal(await $('.lane').count(),0);
    assert.equal(await count(),1);
    await $('#mini-sound').tap();
    await page.waitForFunction(()=>!window.audible());
    assert.equal(await $('#hint').textContent(),'Unmute');
    await page.waitForTimeout(1100);
    await $('#hint').tap();
    await loud();
    assert.equal(await count(),1);
    const box=await $('#scrub').boundingBox();
    await page.touchscreen.tap(box.x+box.width*.35,box.y+box.height/2);
    await page.waitForFunction(()=>+document.getElementById('scrub').value>30);
    await loud();
    await page.waitForFunction(()=>window.runs.length>1);
    await loud();
    const before=await count();
    await page.evaluate(()=>window.source.disconnect());
    await page.waitForFunction(n=>window.runs.length>n,before,{timeout:5000});
    await loud();
    console.log(engine.name(),'First tap, cancellation, mute, unmute, seek and recovery passed.');
    if(process.argv[2]){
      const old=await $('#song').textContent();
      alternate=true;
      await page.waitForFunction(name=>document.querySelector('#song').textContent!==name,old);
      await loud();
      // Measure the block that actually started, including scheduling delays.
      await page.waitForFunction(()=>{const take=window.runs.at(-1);return !take.worklet||take.started});
      const [a,b]=await page.evaluate(()=>window.runs.slice(-2));
      assert(a.stop>b.at);
      assert(Math.abs((a.offset+b.at-a.at)*b.length/a.length-b.offset)<.001);
      assert.equal(await $('.lane').count(),0);
      console.log('Live homepage swap retained the beat. Overlap',Math.round((a.stop-b.at)*1000),'ms.');
    }
    const runs=await count();
    await $('.primary').tap();
    await $('.lane').first().waitFor();
    assert.equal(new URL(page.url()).pathname,'/studio/');
    assert.equal(await $('#title').textContent(),await $('#song').textContent());
    assert.notEqual(await $('#current').textContent(),'0:00');
    await loud();
    await page.goBack();
    await $('#listen').waitFor();
    await loud();
    await page.goForward();
    await $('#toggle').waitFor();
    await loud();
    await $('.to-home').tap();
    await loud();
    assert.equal(await count(),runs,'A page change must not replace the playing source');
    await $('#listen').tap();
    const paused=await $('#scrub').inputValue();
    await $('.primary').tap();
    assert.equal(await $('#toggle').getAttribute('aria-label'),'Play');
    await $('.to-home').tap();
    assert.equal(await $('#scrub').inputValue(),paused);
    await page.evaluate(()=>{location.hash='gears'});
    await page.waitForURL('**/studio/#gears');
    await $('#toggle').waitFor();
    assert.notEqual(await $('#current').textContent(),'0:00');
    await $('#toggle').tap();
    await $('#toggle[aria-label=Pause]').waitFor();
    await loud();
    const jumps=await count();
    await $('.to-home').tap();
    await page.goBack();
    await $('#toggle').waitFor();
    await loud();
    assert.equal(await count(),jumps);
    assert.equal(banks,3);
    assert(!await page.evaluate(()=>window.transportFault));
    assert.deepEqual(errors,[]);
    console.log('One source across navigation. Playback, pause, position and bank cache retained.');
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
