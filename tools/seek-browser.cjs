// Compare samples *after* every browser transport switch, including reuse
// of previously active workers. Keep the worklet capture short and bounded.
const {chromium}=require('playwright');
const {reference}=require('./realtime-playback.cjs');
const assert=require('node:assert/strict');

(async()=>{
  const raw=await reference(process.argv[3]||'dist/engine.wasm');
  const master=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,ignoreDefaultArgs:['--mute-audio']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const errors=[],requests=[];
    if(process.env.RT_NO_DRUM_CACHE==='1'){
      await page.route('**/rt-drums.bin*',r=>r.abort());
    }
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>requests.push(new URL(r.url()).pathname));
    await page.addInitScript(()=>{
      window.captures=[];
      const add=Worklet.prototype.addModule;
      Worklet.prototype.addModule=async function(url,...args){
        const hook=URL.createObjectURL(new Blob([`
          const register=globalThis.registerProcessor.bind(globalThis);
          globalThis.registerProcessor=(id,Base)=>register(id,class extends Base{
            constructor(o){
              super(o);
              this.record=new Float32Array(o.processorOptions.capture);
              this.from=o.processorOptions.origin;
            }
            process(input,outputs,...args){
              const at=this.mix.frame;
              const live=super.process(input,outputs,...args);
              if(at!==this.mix.frame&&this.copied!==4096){
                if(this.copied===undefined){
                  this.copied=0;
                  this.first=Math.max(this.start,currentFrame);
                }
                for(let i=0;i<128&&this.copied<4096;i++){
                  if(currentFrame+i<this.first)continue;
                  this.record[this.copied]=outputs[0][0][i];
                  this.record[4096+this.copied++]=outputs[0][1][i];
                }
                if(this.copied===4096)this.port.postMessage({type:'captured',first:this.first});
              }
              return live;
            }
          });
        `],{type:'text/javascript'}));
        await add.call(this,hook);
        URL.revokeObjectURL(hook);
        return add.call(this,url,...args);
      };
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(c,id,opts){
          const o=opts.processorOptions;
          o.capture=new SharedArrayBuffer(8192*4);
          super(c,id,opts);
          this.port.addEventListener('message',({data})=>{
            if(data.type==='started')this.start=performance.now();
            if(data.type==='captured')captures.push({origin:o.origin,first:data.first,ms:this.start-window.jump,bytes:o.capture});
            if(data.type==='error'||data.fault)window.fault=data.message||data.fault;
          });
        }
      };
    });
    page.setDefaultTimeout(15000);
    await page.goto(process.argv[2]||'http://127.0.0.1:8776/');
    await page.waitForSelector('html[data-audio-ready]');
    const studio=await page.locator('#toggle').isVisible();
    const play=studio?'#toggle':'#listen';
    assert(!requests.some(s=>s.includes('/rt-seek/')),'Eager seek download');
    await page.click(play);
    async function check(frame){
      await page.waitForFunction(at=>window.fault||captures.at(-1)?.origin===at,frame);
      const {samples,ms,error}=await page.evaluate(()=>({
        error:window.fault,ms:captures.at(-1)?.ms,
        samples:Array.from(new Float32Array(captures.at(-1)?.bytes))
      }));
      assert(!error,error);
      for(let ch=0;ch<2;ch++)for(let i=0;i<4096;i++){
        assert.equal(samples[ch*4096+i],master[ch*master.length/2+frame+i],'Unexpected sample at '+(frame+i));
      }
      console.log('Exact browser start',frame,...(frame&&ms?[Math.round(ms)+' ms']:[]));
    }
    await check(0);
    await page.waitForTimeout(5200);
    for(const time of [66,91.37,14.42,109.73,3.03,54.99,91.37,0]){
      await page.evaluate(t=>{
        const range=document.getElementById('scrub');
        window.jump=performance.now();
        for(const value of [3,82,50,t]){
          range.value=value;
          range.dispatchEvent(new Event('input'));
        }
      },time);
      await check(Math.round(time*48000));
      await page.waitForTimeout(250);
    }
    await page.click(play);
    await page.evaluate(()=>{
      const range=document.getElementById('scrub');
      window.jump=performance.now();
      range.value=33.33;
      range.dispatchEvent(new Event('input'));
    });
    await page.click(play);
    await check(1599840);
    if(!studio)await page.click('.primary');
    await page.click('#loop');
    await page.evaluate(()=>{
      const range=document.getElementById('scrub');
      window.jump=performance.now();
      range.value=117.23;
      range.dispatchEvent(new Event('input'));
    });
    await check(5627040);
    await check(0);
    const wrapped=await page.evaluate(()=>captures.at(-1).first-captures.at(-2).first);
    assert.equal(wrapped,master.length/2-5627040,'Loop left a gap or repeated samples');
    assert(!requests.includes('/worker.mjs'),'Offline worker used for playback');
    assert.deepEqual(errors,[]);
    console.log('Playing, paused, rapid seeking and loop playback passed.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
