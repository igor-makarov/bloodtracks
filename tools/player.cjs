// Optional integration test. Run with a local HTTP server and Playwright installed.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');

async function run(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
  try {
    const page=await browser.newPage({viewport:{width:1360,height:900}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',e=>{if(e.type()==='error') errors.push(e.text())});
    page.setDefaultTimeout(Number(process.env.PLAYER_TIMEOUT||40000));
    await page.goto(process.argv[2]||'http://127.0.0.1:8776/studio/');
    const ready=()=>page.waitForSelector('#wav:enabled');
    const $=s=>page.locator(s);
    await ready();
    assert.equal(await $('#tempo-controls, #tempo, #bpm, #tempo-reset, #tempo-help, #slower, #faster').count(),0);
    assert.match(await $('#meta span').first().textContent(),/^\d+ BPM$/);
    console.log('Ready',await page.locator('#end').textContent(),Math.round(await page.evaluate(()=>performance.now()))+'ms');
    const shots=process.env.SCREENSHOTS;
    const shot=async name=>{
      if(shots) await page.screenshot({path:shots+'/'+name+'.png',fullPage:true});
    };
    await shot('desktop');
    const lanes=await $('.track').count();
    assert(lanes>1);
    assert.equal(await $('.lane').count(),lanes);
    const comparison=await page.locator('body').getAttribute('data-variant')==='comparison';
    if(comparison){
      assert.equal(await $('.take-nav [aria-current=page]').textContent(),'Blood Sound');
      assert.equal(await $('.label[title*="Blood Sound:"]').count(),7);
      assert.equal(await $('.take-nav [data-original]').getAttribute('href'),'/studio/');
    }
    await $('#toggle').click();
    await page.waitForFunction(()=>document.querySelector('#current').textContent!=='0:00');
    await $('#loop').click();
    assert.equal(await $('#loop').getAttribute('aria-pressed'),'true');
    const box=await $('#timeline').boundingBox();
    await page.mouse.click(box.x+box.width*.22,box.y+55);
    assert(Number(await $('#timeline').getAttribute('aria-valuenow'))>=21);
    await page.waitForFunction(()=>document.querySelector('#caption').textContent!=='');
    await shot('playing');
    await $('#toggle').click();
    await $('.solo').first().click();
    await ready();
    assert.equal(await $('.lane.off').count(),lanes-1);
    await $('.mute').first().click();
    await ready();
    assert.equal(await $('.lane.off').count(),lanes);
    async function download(){
      const [d]=await Promise.all([page.waitForEvent('download'),$('#wav').click()]);
      const bytes=readFileSync(await d.path());
      assert.equal(bytes.toString('ascii',0,4),'RIFF');
      return bytes;
    }
    assert((await download()).subarray(44).every(b=>!b));
    await $('#reset').click();
    await ready();
    const master=await download();
    if(process.argv[3]) assert(master.equals(readFileSync(process.argv[3])),'Browser WAV differs');
    await $('.label').first().click();
    await page.waitForSelector('#listing .selected');
    await shot('code');
    if(comparison){
      await $('#file').selectOption('profile');
      await page.waitForFunction(()=>document.querySelector('#listing').textContent.includes('brass_section'));
    }
    await $('#file').selectOption('voice');
    await page.waitForFunction(()=>document.querySelector('#listing').textContent.includes('fn sing('));
    await $('#file').selectOption('tenor');
    await page.waitForFunction(()=>document.querySelector('#listing').textContent.includes('fn tenor_note('));
    await $('#file').selectOption('formants');
    await page.waitForFunction(()=>document.querySelector('#listing').textContent.includes('fn shape_vowel('));
    await $('#arrange').click();
    await $('#start').click();
    await $('#help').click();
    await page.keyboard.press('Escape');
    assert.equal(await $('#current').textContent(),'0:00');
    await $('#sound').click();
    assert.equal(await $('#sound').getAttribute('aria-pressed'),'true');
    await $('#sound').click();
    await page.mouse.move(0,0);
    for(const width of [390,320,768,1024]){
      await page.setViewportSize({width,height:844});
      await page.waitForTimeout(140);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await shot('width-'+width);
    }
    for(const label of ['rally','chase','static','all-lines','tag']){
      const frac=await page.evaluate(tag=>{
        const section=[...document.querySelectorAll('#sections span')].find(el=>el.title.toLowerCase().replaceAll(' ','-')===tag);
        if(!section) throw Error('Missing marker '+tag);
        let fraction=0;
        for(let el=section.previousElementSibling;el;el=el.previousElementSibling) fraction+=parseFloat(el.style.width);
        location.hash=tag;
        return Math.round(fraction);
      },label);
      await page.waitForFunction(value=>Number(document.querySelector('#timeline').getAttribute('aria-valuenow'))===value,frac);
    }
    assert.deepEqual(errors,[]);
    console.log('Passed playback, loop, seek, captions, solo/mute, WAV export, source and responsive layout.');
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
