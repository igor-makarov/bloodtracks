// Run with the packaged viewer served by serve-realtime.py. An optional
// reference contains the planar stereo mix with catalog bass, kick and sax.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const url=process.argv[2]||'http://127.0.0.1:8776';
const remote=url.startsWith('https:');
const reference=process.argv[3]&&readFileSync(process.argv[3]);
const expected=reference&&new Float32Array(reference.buffer,reference.byteOffset,reference.byteLength/4);

async function check(browser,route){
  const comparison=route==='/comparison/';
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,ignoreHTTPSErrors:remote});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='warning')console.log(m.text().slice(0,150))});
  // Observe the production worklet. Report the exact frame at each switch
  // and capture the first stereo blocks on each new graph.
  await page.addInitScript(()=>{
    window.test={events:[],graphs:[],faults:[]};
    const add=Worklet.prototype.addModule;
    Worklet.prototype.addModule=async function(url,...args){
      const hook=URL.createObjectURL(new Blob([`
        const register=globalThis.registerProcessor.bind(globalThis);
        globalThis.registerProcessor=(id,Base)=>register(id,class extends Base{
          constructor(o){
            super(o);
            this.samples=new Float32Array(o.processorOptions.capture);
            this.origin=o.processorOptions.origin;
            this.last=-1;
          }
          process(input,outputs,...args){
            const frame=this.mix.frame;
            const live=super.process(input,outputs,...args);
            if(this.mix.frame!==frame){
              const n=frame-this.origin;
              if(n<4096){
                this.samples.set(outputs[0][0],n);
                this.samples.set(outputs[0][1],4096+n);
                if(n===3968)this.port.postMessage({type:'capture'});
              }
              const m=this.mix.models;
              if(m&&m.active===m.target&&m.target!==this.last){
                for(let i=0;i<m.levels.length;i++)if(m.levels[i]!==((m.target>>i)&1)*720)return live;
                this.last=m.target;
                this.port.postMessage({type:'switched',bits:m.target,frame});
              }
            }
            return live;
          }
        });
      `],{type:'text/javascript'}));
      try{await add.call(this,hook)}finally{URL.revokeObjectURL(hook)}
      return add.call(this,url,...args);
    };
    window.AudioWorkletNode=class extends AudioWorkletNode{
      constructor(c,id,opts){
        const o=opts.processorOptions;
        o.capture=new SharedArrayBuffer(8192*4);
        super(c,id,opts);
        const graph={origin:o.origin,clock:o.clock};
        test.graphs.push(graph);
        this.port.addEventListener('message',({data})=>{
          if(data.type==='switched')test.events.push(data);
          if(data.type==='capture')graph.capture=o.capture;
          if(data.type==='error'||data.fault)test.faults.push(data.message||data.fault);
        });
      }
    };
  });
  const $=selector=>page.locator(selector);
  const click=selector=>$(selector).tap();
  const wait=bits=>page.waitForFunction(b=>test.events.at(-1)?.bits===b,bits);
  async function seek(time){
    const frame=Math.round(time*48000);
    await page.evaluate(t=>{
      const el=document.querySelector('#scrub');
      el.value=t;
      el.dispatchEvent(new Event('input'));
    },time);
    await page.waitForFunction(f=>test.graphs.some(g=>g.origin===f&&g.capture),frame);
    if(!expected)return;
    const samples=await page.evaluate(f=>Array.from(new Float32Array(test.graphs.find(g=>g.origin===f).capture)),frame);
    let error=0;
    for(let i=0;i<8192;i++){
      const j=frame+i%4096+(i>=4096?expected.length/2:0);
      error=Math.max(error,Math.abs(expected[j]-samples[i]));
    }
    console.log(route,'Mixed seek',time,'max error',error);
    assert(error<1e-9);
  }
  try{
    await page.goto(url+route,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForSelector('html[data-audio-ready]');
    await click('#toggle');
    await page.waitForSelector('.model',{timeout:60000});
    assert.equal(await $('.model').count(),7);
    const bass='[aria-label="Blood Sound for Bass"]';
    await wait(0);
    await page.waitForFunction(()=>Atomics.load(test.graphs[0].clock,0)>96000);
    await click('[aria-label="Solo Bass"]');
    await click('[aria-label="Mute Snare"]');
    await click(bass);
    await wait(32);
    assert.equal(await $('[aria-label="Solo Bass"]').getAttribute('aria-pressed'),'true');
    assert.equal(await $('[aria-label="Mute Snare"]').getAttribute('aria-pressed'),'true');
    await click(bass);
    await wait(0);
    await click('#reset');
    for(const [i,bit] of [4,32,64,128,256,2048,4096].entries()){
      const control=$('.model').nth(i);
      await control.tap();
      await wait(bit);
      await control.tap();
      await wait(0);
    }
    await click('[data-comparison]');
    await wait(comparison?0:6628);
    assert.equal(await $('.model[aria-pressed=true]').count(),7);
    for(const width of [320,375,390,1024,390]){
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
        [...document.querySelectorAll('.model')].every(b=>b.scrollWidth<=b.clientWidth+1)));
    }
    await click('[data-original]');
    await wait(comparison?6628:0);
    for(const name of ['Bass','Stomp','Tenor sax'])await click('[aria-label="Blood Sound for '+name+'"]');
    await wait(comparison?6628^2144:2144);
    assert.equal(await $('.model[aria-pressed=true]').count(),3);
    assert.equal(await page.evaluate(()=>test.graphs.length),1,'Switch restarted playback');
    assert.equal(page.url(),url+route);
    await seek(66.37);
    await click('#toggle');
    await click('#toggle');
    await page.waitForFunction(()=>test.graphs.at(-1)?.capture);
    await seek(94.21);
    await click('#loop');
    await seek(117.23);
    await page.waitForFunction(()=>test.graphs.at(-1)?.origin===0&&test.graphs.at(-1).capture);
    assert.equal(await $('.model[aria-pressed=true]').count(),3);
    await click('#toggle');
    if(process.env.CHECK_WAV){
      const file=page.waitForEvent('download',{timeout:240000});
      await click('#wav');
      const actual=readFileSync(await (await file).path());
      assert(actual.equals(readFileSync(process.env.CHECK_WAV)),'WAV differs from the selected mix');
    }
    assert.deepEqual(await page.evaluate(()=>test.faults),[]);
    assert.deepEqual(errors,[]);
    console.log(route,'Live toggles, both presets, mute/solo, mobile widths, seek, pause and loop passed.');
  }catch(e){
    console.error(await page.evaluate(()=>[test.events.slice(-3),test.faults,document.querySelector('#state').textContent,
      [...document.querySelectorAll('.model')].map(b=>[b.clientWidth,b.scrollWidth])]));
    throw e;
  }finally{await page.close()}
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,ignoreDefaultArgs:['--mute-audio'],
    proxy:remote?{server:process.env.HTTPS_PROXY}:undefined});
  try{for(const path of ['/studio/','/comparison/'])await check(browser,path)}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
