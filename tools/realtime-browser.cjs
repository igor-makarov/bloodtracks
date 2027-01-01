// Actual browser AudioWorklet smoke and sample equivalence test.
// Usage: CHROMIUM_PATH=/path/to/chromium node tools/realtime-browser.cjs http://127.0.0.1:8000
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto((process.argv[2]||'http://127.0.0.1:8000')+'/realtime/');
    await page.getByText('Ready. No tracks have been rendered.').waitFor({timeout:30000});
    assert.equal(await page.locator('#rt-tracks input:enabled').count(),13);
    await page.locator('#rt-play').click();
    await page.getByText('Playing directly',{exact:true}).waitFor({timeout:70000});
    await page.waitForFunction(()=>document.getElementById('rt-clock').textContent!=='0:00',{timeout:15000});
    assert.equal(await page.locator('#rt-allocs').textContent(),'0');
    await page.locator('#rt-play').click();
    await page.getByText('Paused',{exact:true}).waitFor();
    await page.waitForTimeout(300);
    const t=await page.locator('#rt-clock').textContent();
    await page.waitForTimeout(1200);
    assert.equal(await page.locator('#rt-clock').textContent(),t);
    await page.locator('#rt-play').click();
    await page.getByText('Playing directly',{exact:true}).waitFor();
    await page.locator('#rt-stop').click();
    await page.getByText('Stopped.',{exact:true}).waitFor();
    const result=await page.evaluate(async()=>{
      // Let the browser (not a mocked JS loop) pull a real AudioWorklet
      // through OfflineAudioContext. Compare every output sample to the
      // identical WASM ABI without the browser adapter.
      const bytes=await (await fetch('/engine.wasm')).arrayBuffer();
      const module=await WebAssembly.compile(bytes);
      const x=new WebAssembly.Instance(module).exports;x.__wasm_call_ctors();
      const mask=x.bt_rt_mask(),length=48000;
      const layers=await Promise.all(['a2','e3','a3'].map(n=>fetch('/'+n+'.btv').then(r=>r.arrayBuffer())));
      const bank=await new Blob(layers).arrayBuffer();
      const ptr=x.blood_alloc(bank.byteLength,16);
      new Uint8Array(x.memory.buffer,ptr,bank.byteLength).set(new Uint8Array(bank));
      const h=x.bt_rt_open_bank(mask,ptr,bank.byteLength),l=x.blood_alloc(length*4,16),r=x.blood_alloc(length*4,16);
      if(!h)throw Error('Full-score state initialization failed');
      if(!x.bt_rt_process(h,mask,l,length,r,length))throw Error('Reference process failed');
      const left=new Float32Array(x.memory.buffer,l,length),right=new Float32Array(x.memory.buffer,r,length);
      const c=new OfflineAudioContext(2,length,48000);
      await c.audioWorklet.addModule('/rt-worklet.mjs');
      const node=new AudioWorkletNode(c,'blood-realtime',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{module,mask,length,bank}});
      await new Promise((resolve,reject)=>{node.port.onmessage=({data})=>data.type==='ready'?resolve():data.type==='error'?reject(Error(data.message)):null;});
      node.connect(c.destination);node.port.postMessage({type:'play'});
      const out=await c.startRendering(),ol=out.getChannelData(0),or=out.getChannelData(1);
      let max=0,peak=0;
      for(let i=0;i<length;i++){max=Math.max(max,Math.abs(ol[i]-left[i]),Math.abs(or[i]-right[i]));peak=Math.max(peak,Math.abs(ol[i]));}
      return {max,peak,samples:length*2};
    });
    assert.deepEqual(errors,[]);
    assert.equal(result.max,0);
    assert(result.peak>0.01);
    console.log('Real browser playback, pause, resume, stop, 0 Blood allocations:',result);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
