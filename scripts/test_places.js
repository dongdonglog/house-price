const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    for (const width of [1360,390]) {
      const page = await browser.newPage({viewport:{width,height:860}});
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.setDefaultTimeout(8000);
      await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8791');
      const search = page.locator('#searchInput');
      await search.fill('深圳市航城街道');
      await page.locator('.search-item').first().click();
      const estimate = page.locator('.area-estimate');
      assert.match(await estimate.innerText(), /月租 2,500 元/);
      await estimate.locator('summary').click();
      assert.equal(await estimate.locator('tbody tr').count(),5);
      assert.match(await estimate.innerText(), /4,170 元/);
      assert.match(await estimate.innerText(), /区县参考/);
      await search.fill('广州 九兜巷');
      await page.locator('.search-item').first().click();
      await page.waitForFunction(()=>document.querySelector('#mapHint').textContent.includes('九兜巷'));
      assert.match(await page.innerText('#summaryCard'), /附近小区参考价/);
      assert.equal(await estimate.count(),0);
      await search.fill('北街九巷');
      await page.locator('.search-item').first().click();
      const rows = page.locator('#placeRows');
      assert.match(await rows.innerText(),/1,250 元\/月/);
      assert.equal(await rows.locator('a').count(),1);
      assert.ok(await page.locator('#places').evaluate(d=>d.scrollWidth<=d.clientWidth));
      await page.locator('#placeQuery').fill('省元巷');
      assert.match(await rows.innerText(),/700 元\/月/);
      await page.locator('#placeQuery').fill('永一村');
      await rows.getByText('查看地图').first().click();
      const card = page.locator('#summaryCard');
      assert.match(await card.innerText(),/样本不足/);
      assert.doesNotMatch(await card.innerText(),/区县参考|17 条|7,664/);
      await page.locator('#placesBtn').click();
      await page.selectOption("#placeCity","");
      await page.locator('#placeQuery').fill('六桥村');
      await rows.getByText('地图定位').click();
      await page.waitForFunction(()=>document.querySelector("#mapHint").textContent.includes("六桥村"));
      assert.match(await page.locator('#mapHint').textContent(),/六桥村/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      await page.locator("#placesBtn").click();
      await page.selectOption("#placeCity","");
      await page.locator("#placeQuery").fill("九兜巷");
      await page.locator("#placeTypes button",{hasText:"巷道路段"}).click();
      assert.match(await rows.innerText(),/45,104/);
      await rows.getByText("地图定位").first().click();
      await page.waitForFunction(()=>document.querySelector("#mapHint").textContent.includes("九兜巷"));
      assert.ok(await page.evaluate(()=>window.__gdMap.chart.getOption().series.some(s=>s.type==="lines" && s.data.length)));
      if(width===1360)await page.screenshot({path:"assets/screenshot-run-lane.png"});
      await page.route('**/data/places.js*', async route => {
        const response = await route.fetch();
        const records = [1000,1100,1200,1400,2200].map(price => ({price,area:50,date:'2026-12-01'}));
        const groups = ['整租','出售'].map(market => ({market,records,city:'广州',name:'测试村一巷',kind:'公寓'}));
        await route.fulfill({ response, body:await response.text()+'\nwindow.GD_PLACES.verified='+JSON.stringify(groups)+';' });
      });
      await page.reload();
      await page.locator('#placesBtn').click();
      assert.match(await rows.innerText(),/1,200 元\/月/);
      assert.match(await rows.innerText(),/24 元\/㎡/);
      assert.deepEqual(errors,[]);
      console.log('PASS village and lane search',width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
