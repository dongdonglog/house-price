const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args:['--no-sandbox','--disable-dev-shm-usage']
  });
  try {
    for (const width of [1498,390]) {
      const page = await browser.newPage({viewport:{width,height:950},hasTouch:width===390});
      const errors = [];
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(4000);
      page.setDefaultNavigationTimeout(30000);
      await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8791');
      await page.selectOption('#citySwitch','深圳');
      await page.locator('.list-row',{hasText:'宝安区'}).first().click();
      const clickStreet = async () => {
        const [x,y] = await page.evaluate(() => {
          const el = window.__gdMap.chart.getZr().storage.getDisplayList().find(e=>e.style.text==='航城街道');
          const box=el.getBoundingRect().clone();
          box.applyTransform(el.transform);
          const r=document.querySelector('#map').getBoundingClientRect();
          return [r.left+box.x+box.width/2,r.top+box.y+box.height/2];
        });
        if(width===390) await page.touchscreen.tap(x,y);
        else await page.mouse.click(x,y);
      };
      await clickStreet();
      assert.match(await page.innerText("#summaryCard"),/50,222/);
      assert.match(await page.innerText("#summaryCard"),/7 个小区中位数/);
      for (const entry of ['map','[data-nav="drill"]','.street-drill']) {
        assert.match(await page.innerText('.street-drill'),/7 个小区/);
        if(entry==='map') await clickStreet();
        else await page.click(entry);
        assert.deepEqual(await page.evaluate(()=>{
          const s=window.__gdMap.state;
          return [s.view.geoMode,s.visibleMarkers.length,document.querySelectorAll('.list-row').length];
        }),['streetDetail',18,18]);
        const row = page.locator(".list-row",{hasText:"翠湖花园"}).first();
        if (entry === "map") {
          const [x,y] = await page.evaluate(()=>{
            const {chart,state}=window.__gdMap;
            const m=state.visibleMarkers.find(m=>m.obj.name==="翠湖花园");
            const [px,py]=chart.convertToPixel({geoIndex:0},[m.lng,m.lat]);
            const r=document.querySelector("#map").getBoundingClientRect();
            return [r.left+px,r.top+py];
          });
          if(width===390) await page.touchscreen.tap(x,y);
          else await page.mouse.click(x,y);
        } else await row.click();
        assert.deepEqual(await page.evaluate(()=>{
          const s=window.__gdMap.state;
          return [s.view.geoMode,s.visibleMarkers.length,s.selectedStreet?.properties.name,s.selectedCommunity?.name];
        }),["streetDetail",18,"航城街道","翠湖花园"]);
        assert.match(await page.innerText(".breadcrumb"),/航城街道[\s\S]*翠湖花园/);
        await page.click("[data-action=clear-community]");
        assert.equal(await page.locator(".list-row").count(),18);
        await page.click('[data-nav="street"]');
      }
      await page.click('.street-drill');
      for (const [tab,count] of [['fangCommunities',7],['villages',8],['lanes',3],['streetAll',18]]) {
        await page.click('[data-filter="'+tab+'"]');
        assert.equal(await page.locator('.list-row').count(),count);
        assert.equal(await page.evaluate(()=>window.__gdMap.state.visibleMarkers.length),count);
      }
      for (const name of ['九围','鹤洲东二巷']) {
        await page.locator('.list-row',{hasText:name}).first().click();
        await page.waitForSelector('[data-return-street]');
        assert.match(await page.innerText('.breadcrumb'),new RegExp('航城街道[\\s\\S]*'+name));
        assert.match(await page.innerText('#summaryCard'),/附近小区|2 公里/);
        await page.click('[data-return-street]');
        assert.equal(await page.locator('.list-row').count(),18);
      }
      assert.deepEqual(errors,[]);
      console.log('PASS 航城街道',width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1; });
