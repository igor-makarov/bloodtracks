// Run the real player at device speed. The test taps Web Audio scheduling
// output and leaves all rendering, scheduling, controls and DSP in production.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');

async function reference(file){
  if(file.endsWith('.f32'))return readFileSync(file);
  const {openStudio}=await import(pathToFileURL(resolve('web/engine.mjs')));
  const voices=Buffer.concat(['a2','e3','a3'].map(n=>readFileSync('dist/'+n+'.btv')));
  const old=await openStudio(readFileSync(file),voices);
  for(let i=0;i<old.score.tracks.length;i++)old.track(i);
  const mix=old.mix((1<<old.score.tracks.length)-1);
  return Buffer.from(mix.buffer,mix.byteOffset,mix.byteLength);
}
async function main(){
  const url=process.argv[2]||'http://127.0.0.1:8000';
  const path=process.env.RT_PATH||'/realtime/';
  const ref=await reference(process.argv[3]||'dist/engine.wasm');
  const digest=createHash('sha256').update(ref).digest('hex');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,ignoreDefaultArgs:['--mute-audio'],args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    // Listen to the existing worklet after it fills each output quantum.
    // Only the test allocates the full capture, once before starting.
    await page.addInitScript(()=>{
      const test=window.test={};
      const add=Worklet.prototype.addModule;
      Worklet.prototype.addModule=async function(url,...args){
        const src=`
          const register=globalThis.registerProcessor.bind(globalThis);
          globalThis.registerProcessor=(id,Player)=>register(id,class extends Player{
            constructor(o){
              super(o);
              this.tap=new Float32Array(o.processorOptions.tap);
            }
            process(inputs,outputs,parameters){
              const at=this.mix.frame;
              const live=super.process(inputs,outputs,parameters);
              if(this.mix.frame!==at){
                this.tap.set(outputs[0][0],at);
                this.tap.set(outputs[0][1],at+this.length);
                if(!at)this.port.postMessage({type:'first'});
              }
              return live;
            }
          });
        `;
        const hook=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
        try{await add.call(this,hook)}finally{URL.revokeObjectURL(hook)}
        return add.call(this,url,...args);
      };
      const watch=new MutationObserver(()=>{
        if(!test.tracks && document.querySelectorAll('#rt-tracks input,.track').length===13)test.tracks=performance.now();
        const play=document.querySelector('#rt-play:enabled');
        if((play||document.documentElement.dataset.audioReady)&&!test.enabled)test.enabled=performance.now();
        if(document.querySelector('#rt-status')?.textContent==='Finished.'&&!test.done)test.done=performance.now();
      });
      watch.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','data-audio-ready']});
      window.AudioWorkletNode=class extends AudioWorkletNode {
        constructor(context,id,o){
          const options=o.processorOptions;
          test.attach=performance.now();
          options.tap=new SharedArrayBuffer(options.length*8);
          // Commit the test storage before audio starts, so faulting pages
          // into memory does not fall on the render thread.
          const pages=new Uint8Array(options.tap);
          for(let offset=0;offset<pages.length;offset+=4096)pages[offset]=0;
          test.tapReady=performance.now();
          super(context,id,o);
          test.context=context;
          test.tap=options.tap;
          test.ctrl=new Int32Array(options.streams[0].buffer,0,1);
          test.groups=options.streams.length;
          test.length=options.length;
          context.addEventListener('statechange',()=>{
            if(context.state==='running'&&!test.running)test.running=performance.now();
          });
          this.port.addEventListener('message',({data})=>{
            if(data.type==='first')test.first=performance.now();
            if(data.type==='error')test.error=data.message;
            if(data.type==='status'){
              test.status=data;
              if(data.frame>=test.length&&!test.done)test.done=performance.now();
              if(data.fault)test.error=data.fault;
            }
          });
        }
      };
      addEventListener('click',e=>{if(e.target.closest('#rt-play,#listen,#toggle'))test.click=performance.now()},true);
    });
    await page.goto(url+path,{waitUntil:'domcontentloaded'});
    if(path!=='/realtime/')await page.waitForSelector('html[data-audio-ready]');
    if(process.env.RT_MODELS){
      await page.waitForSelector('.model');
      await page.locator('[data-original]').click();
      for(const name of process.env.RT_MODELS.split(',')){
        await page.getByRole('button',{name:'Blood Sound for '+name,exact:true}).click();
      }
    }
    await page.locator(path==='/'?'#listen':path.startsWith('/realtime')?'#rt-play':'#toggle').click({timeout:15000});
    await page.waitForFunction(()=>test.first&&test.running||test.error,null,{timeout:10000}).catch(async e=>{
      console.error(errors,await page.evaluate(()=>[test.status,document.querySelector('#rt-status,#state').textContent]));
      throw e;
    });
    const start=await page.evaluate(()=>({
      trackListMs:test.tracks,recorderMs:test.tapReady-test.attach,enabledMs:test.enabled,clickMs:test.click,firstBlockMs:test.first,
      clickToBlockMs:test.first-test.click,clickToRunningMs:test.running-test.click,groups:test.groups,baseLatency:test.context.baseLatency,
      outputLatency:test.context.outputLatency,stats:test.context.playbackStats?.toJSON(),error:test.error
    }));
    console.log('Cold start',start);
    assert(!start.error,start.error);
    assert(start.groups>0,'Shared-memory playback unavailable. Check the isolation headers.');
    assert(start.stats,'Requires Chromium with AudioContext.playbackStats');
    const stress=process.env.RT_STRESS==='1';
    if(stress)await page.evaluate(()=>{
      // Block the UI for much longer than a device callback, deliberately.
      // Neither the audio thread nor the instrument workers use this clock.
      test.stalls=[];
      for(const seconds of [8,28,48,68,88,108])setTimeout(()=>{
        const start=performance.now();
        while(performance.now()-start<250){}
        test.stalls.push(performance.now()-start);
      },seconds*1000);
    });
    for(let i=0;i<16;i++){
      await page.waitForFunction(()=>test.done||test.error,null,{timeout:10000,polling:200})
        .catch(e=>{if(e.name!=='TimeoutError')throw e});
      const result=await page.evaluate(()=>({frame:Atomics.load(test.ctrl,0),error:test.error,done:test.done,
        deviceGaps:test.context.playbackStats.underrunEvents}));
      console.log(result);
      assert(!result.error,result.error);
      if(result.done)break;
    }
    const result=await page.evaluate(async()=>{
      const stats=test.context.playbackStats.toJSON();
      const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(test.tap).slice());
      return {stats,status:test.status,stalls:test.stalls,samples:test.tap.byteLength/4,elapsed:test.done-test.first,
        digest:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')};
    });
    console.log('Full playback',result);
    assert.deepEqual(errors,[]);
    if(stress)assert.equal(result.stalls.length,6);
    assert.equal(result.samples*4,ref.length);
    assert.equal(result.status.frame*2,result.samples);
    assert.equal(result.digest,digest,'Stereo output differs from the offline reference');
    assert.equal(result.status.allocations,0);
    assert.equal(result.status.underruns,0);
    assert(result.status.minimumSpareMs>0,'No safety margin on a live input');
    assert.equal(result.stats.underrunEvents,0,'Device underruns');
    assert.equal(result.stats.underrunDuration,0);
    assert(Math.abs(result.elapsed-result.samples/96)<1000,'Playback drifted from wall time');
    assert(start.enabledMs<1500,'Slow cold startup on local server');
    assert(start.clickToRunningMs<150,'Slow device start');
    assert(start.clickToBlockMs<150,'Slow first audio block');
  }finally{await browser.close()}
}
module.exports={reference};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
