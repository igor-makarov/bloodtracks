// Run with tools/serve-realtime.py and the original 144 BPM demo build.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,ignoreDefaultArgs:['--mute-audio']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(m.text())});
    await page.addInitScript(()=>{
      window.runs=[];
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(context,id,options){
          super(context,id,options);
          const {clock,origin,length,tempo}=options.processorOptions;
          const item={origin,clock,length,tempo,events:[]};
          this.port.addEventListener('message',({data})=>{
            if(data.type==='started')runs.push(item);
            if(data.type==='started'||data.type==='timing')item.events.push(data);
            if(data.type==='error'||data.fault)window.fault=data.message||data.fault;
          });
        }
      };
      const connect=AudioNode.prototype.connect;
      AudioNode.prototype.connect=function(n,...args){
        if(n===this.context.destination){
          window.tap=this.context.createAnalyser();
          connect.call(this,tap);
        }
        return connect.call(this,n,...args);
      };
      window.audible=()=>{
        const a=new Float32Array(tap.fftSize);
        tap.getFloatTimeDomainData(a);
        return a.some(v=>Math.abs(v)>.001);
      };
    });
    await page.goto('http://127.0.0.1:8776/studio/');
    const $=s=>page.locator(s);
    const wait=async bpm=>{
      await page.waitForFunction(b=>window.fault||runs.at(-1)?.events.at(-1).bpm===b,bpm);
      assert.equal(await page.evaluate(()=>window.fault),undefined);
      const run=await page.evaluate(()=>({length:runs.at(-1).length,tempo:runs.at(-1).tempo,at:runs.at(-1).events[0].at}));
      console.log('Playing',bpm,'BPM at',run.at/48000);
      assert.equal(run.tempo||144,bpm);
      assert.equal(run.length,Math.round(48000*60*288/bpm));
      assert.equal(await $('#tempo').inputValue(),String(bpm));
      assert.equal(await $('#meta span').first().textContent(),bpm+' BPM');
    };
    const set=async value=>{
      await $('#bpm').fill(String(value));
      await $('#bpm').press('Enter');
      await wait(value);
    };
    await page.waitForSelector('html[data-audio-ready]');
    for(const width of [320,375,740,768,1024,390]){
      await page.setViewportSize({width,height:844});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width<=740){
        for(const id of ['#tempo','#slower','#faster','#tempo-reset','#bpm']){
          const box=await $(id).boundingBox();
          assert(box.width>=44&&box.height>=44,id+' is too small');
        }
      }
      if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/bpm-'+width+'.png'});
    }
    await $('#toggle').click();
    await wait(144);
    await page.waitForFunction(()=>audible());
    const {x,y,width,height}=await $('#tempo').boundingBox();
    const cx=x+width/2,cy=y+height/2;
    const touch=await page.context().newCDPSession(page);
    const point=(type,delta)=>touch.send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x:cx,y:cy+delta}]
    });
    await point('touchStart',0);
    for(const d of [5,15,25,38])await point('touchMove',d);
    await point('touchEnd',0);
    await wait(125);
    assert.equal(await $('#end').textContent(),'2:18');
    await $('#tempo').press('ArrowUp');
    await wait(126);
    await $('#slower').tap();
    await wait(125);
    await $('#faster').tap();
    await wait(126);
    await set(72);
    assert.equal(await $('#end').textContent(),'4:00');
    await page.waitForTimeout(600);
    await set(216);
    assert.equal(await $('#end').textContent(),'1:20');
    await page.waitForTimeout(900);
    await page.waitForFunction(()=>audible());
    await $('#tempo-reset').click();
    await wait(144);
    await set(125);
    const events=await page.evaluate(()=>runs.map(r=>r.events[0]));
    for(let i=1;i<events.length;i++){
      const a=events[i-1],b=events[i];
      assert(Math.abs(b.frame-(a.frame+b.at-a.at)*a.bpm/b.bpm)<=.51,'lost the beat '+JSON.stringify([a,b]));
    }
    await $('.to-home').click();
    assert.equal(await $('#total').textContent(),'2:18');
    await $('.to-studio').click();
    await $('.solo').first().click();
    await $('#toggle').click();
    const paused=await $('#cursor').evaluate(el=>el.style.left);
    await $('#bpm').fill('120');
    assert.equal(await $('#cursor').evaluate(el=>el.style.left),paused);
    await $('#toggle').click();
    await wait(120);
    assert.equal(await $('.solo').first().getAttribute('aria-pressed'),'true');
    await $('#reset').click();
    await $('#loop').click();
    await page.evaluate(()=>{
      const scrub=document.querySelector('#scrub');
      scrub.value=117.23;
      scrub.dispatchEvent(new Event('input'));
    });
    await page.waitForFunction(()=>runs.at(-1).origin===Math.round(117.23*48000*144/120));
    await page.waitForTimeout(1100);
    await set(165);
    await page.waitForFunction(()=>runs.at(-1).origin===0);
    await wait(165);
    const [end,start]=await page.evaluate(()=>[runs.at(-2).clock[1],runs.at(-1).events[0].at]);
    assert.equal(start,end,'loop failed to follow live tempo');
    await page.waitForFunction(()=>audible());
    await $('#toggle').click();
    await $('#bpm').fill('125');
    const download=page.waitForEvent('download',{timeout:90000});
    await $('#wav').click();
    await $('#tempo-reset').click();
    const file=await download;
    assert(file.suggestedFilename().endsWith('-125bpm.wav'));
    const bytes=readFileSync(await file.path());
    assert.equal(bytes.length,44+4*Math.round(120*48000*144/125));
    assert.equal(bytes.readUInt32LE(40),bytes.length-44);
    assert(bytes.subarray(44).some(Boolean));
    if(process.argv[2])assert(bytes.equals(readFileSync(process.argv[2])),'125 BPM WAV differs from native render');
    assert.equal(await page.evaluate(()=>window.fault),undefined);
    assert.deepEqual(errors,[]);
    console.log('Passed touch, typed BPM, keyboard, reset, signal, beat continuity, navigation, pause, solo, seek, loop and WAV.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
