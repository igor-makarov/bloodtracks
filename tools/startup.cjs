// Run against the packaged viewer with tools/serve-realtime.py on port 8776.
// Keep the old module graph and the first manifest off the critical path.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {tracks}=JSON.parse(readFileSync('dist/rt-score.json'));
const url=process.argv[2]||'http://127.0.0.1:8776/studio/';

(async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROMIUM_PATH||process.env.CHROMIUM,
    proxy:process.env.TEST_PROXY?{server:process.env.TEST_PROXY}:undefined
  });
  try{
    const page=await browser.newPage({viewport:{width:402,height:812},hasTouch:true,isMobile:true,
      ignoreHTTPSErrors:!!process.env.TEST_PROXY});
    const errors=[],modules=[];
    page.on('pageerror',e=>errors.push(e.message));
    const $=s=>page.locator(s);
    let release;
    const gate=new Promise(resolve=>release=resolve);
    await page.route('**/release.json',route=>route.abort());
    await page.route('**/player.mjs*',route=>{modules.push(route.request().url());return route.abort()});
    await page.route('**/rt-peaks.bin*',async route=>{await gate;return route.continue()});
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await $('#startup a').waitFor();
    assert.deepEqual(await $('#channels [data-preview]').allTextContents(),tracks);
    assert.equal(await $('#timeline [data-preview] path[d]:not([d=""])').count(),tracks.length);
    assert.equal(await $('#title').textContent(),'Brackaday!');
    assert.equal(await $('#end').textContent(),'2:00');
    assert.equal(await $('#wav').isDisabled(),true);
    await $('#sound').tap();
    assert.equal(await $('#volume').inputValue(),'0');
    for(const width of [320,402,1024,402]){
      await page.setViewportSize({width,height:812});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/preview-'+width+'.png'});
    }
    await $('#toggle').tap();
    assert.equal(await $('#toggle').getAttribute('aria-label'),'Cancel playback');
    release();
    await page.waitForFunction(()=>document.querySelector('#current').textContent!=='0:00');
    assert.equal(await $('#state').textContent(),'Output muted');
    assert.equal(await $('[data-preview],#startup').count(),0);
    assert.deepEqual(await $('.track .label span').allTextContents(),tracks);
    assert.equal(await $('.lane').count(),tracks.length);
    assert.equal(await $('#wav').isEnabled(),true);
    assert.deepEqual(modules,[]);
    await page.unroute('**/release.json');
    if(await $('.take-description button').count()){
      await $('.take-description button').tap();
      await page.waitForSelector('.model');
      assert.equal(await $('.model').count(),7);
      await $('[data-comparison]').tap();
      assert.equal(await $('.model[aria-pressed=true]').count(),7);
      assert.equal(await $('#state').textContent(),'Output muted');
    }
    await $('#toggle').tap();
    console.log('First paint, muted playback, stalled waveform file, unavailable release.json and isolated player passed.');

    // Keep an instrument file unavailable until the first failure is visible.
    let offline=true;
    await page.route('**/a2.btv*',route=>offline?route.abort():route.continue());
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.getElementById('state').textContent.includes('retrying'));
    assert.equal(await $('#channels [data-preview]').count(),tracks.length);
    offline=false;
    await page.waitForSelector('html[data-audio-ready]');
    assert.equal(await $('#startup').count(),0);
    assert.equal(await $('.track').count(),tracks.length);
    assert.deepEqual(errors,[]);
    console.log('Automatic retry after failed instrument download passed.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
