const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width === 390 });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8791');
      const labels = await page.evaluate(() => {
        const rect = document.querySelector('#map').getBoundingClientRect();
        return window.__gdMap.chart.getZr().storage.getDisplayList()
          .filter(el => el.type === 'tspan')
          .map(el => {
            const box = el.getBoundingRect().clone();
            box.applyTransform(el.transform);
            return [el.style.text, rect.left + box.x + box.width/2, rect.top + box.y + box.height/2];
          });
      });
      assert.equal(new Set(labels.map(row => row[0])).size, 21);
      for (const [name, x, y] of labels) {
        if (width === 390) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await page.waitForFunction(city => window.__gdMap.state.city === city, name);
        assert.equal(await page.inputValue('#citySwitch'), name);
        await page.locator('[data-nav="province"]').click();
      }
      await page.selectOption('#citySwitch', '深圳');
      await page.click('#placesBtn');
      assert.equal(await page.inputValue('#placeCity'), '深圳');
      await page.locator('#placeRows button').first().click();
      await page.waitForFunction(() => document.querySelector('#mapHint').textContent.includes('巷道路段'));
      if (width === 390) await page.locator('#map').tap();
      else await page.locator('#map').click();
      assert.equal(await page.evaluate(() => window.__gdMap.state.location), null);
      await page.selectOption('#citySwitch', '佛山');
      assert.match(await page.innerText('#summaryCard'), /佛山/);
      assert.deepEqual(errors, []);
      console.log('PASS 21 city labels and Shenzhen lane navigation', width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
