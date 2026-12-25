const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
  try {
  const assert = require("node:assert/strict");
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto((process.env.BASE_URL || 'http://127.0.0.1:8791') + '/index.html', { waitUntil: 'networkidle', timeout: 90000 });
  await page.waitForTimeout(1400);
  const info = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    bodyW: document.body.scrollWidth,
    mapH: Math.round(document.querySelector('.map-card').getBoundingClientRect().height),
    rows: document.querySelectorAll('.list-row').length,
    stats: Array.from(document.querySelectorAll('.stat')).map((n) => n.innerText.replace(/\n+/g, ' ')),
  }));
  console.log(JSON.stringify(info));
  await page.screenshot({ path: 'assets/screenshot-mobile.png', fullPage: true });
  // drill to Guangzhou by side list
  await page.locator('.list-row', { hasText: '广州' }).first().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'assets/screenshot-mobile-city.png', fullPage: true });
  // drill to Tianhe -> OSM street/town boundary layer on mobile
  await page.locator('.list-row', { hasText: '天河区' }).first().click();
  await page.waitForTimeout(1400);
  const district = await page.evaluate(() => ({
    level: window.__gdMap.state.level,
    district: window.__gdMap.state.district && window.__gdMap.state.district.name,
    geoMode: window.__gdMap.state.view && window.__gdMap.state.view.geoMode,
    tab: window.__gdMap.state.activeTab,
    tabs: Array.from(document.querySelectorAll('.list-tab')).map((b) => b.innerText),
    rows: document.querySelectorAll('.list-row').length,
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    tabsDisplay: getComputedStyle(document.getElementById('listTabs')).display,
  }));
  console.log(JSON.stringify(district));
  await page.screenshot({ path: 'assets/screenshot-mobile-district.png', fullPage: true });
  // select the first street row
  await page.locator('.list-row').first().click();
  await page.waitForTimeout(900);
  const street = await page.evaluate(() => ({
    street: window.__gdMap.state.selectedStreet && window.__gdMap.state.selectedStreet.properties.name,
    tab: window.__gdMap.state.activeTab,
    summary: document.getElementById('summaryCard').innerText.replace(/\n+/g, ' | ').slice(0, 220),
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  console.log(JSON.stringify(street));
  await page.screenshot({ path: 'assets/screenshot-mobile-street.png', fullPage: true });
  // community/楼盘 layer on mobile
  await page.evaluate(() => window.__gdMap.goDistrict());
  await page.waitForTimeout(900);
  const commTab = page.locator('.list-tab', { hasText: '小区/楼盘' });
  assert.equal(await commTab.count(),1);
  {
    await commTab.click();
    await page.waitForTimeout(1400);
    const comm = await page.evaluate(() => ({
      tab: window.__gdMap.state.activeTab,
      markers: window.__gdMap.state.visibleMarkers.length,
      rows: document.querySelectorAll('.list-row').length,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    console.log(JSON.stringify(comm));
    assert.equal(comm.rows,854);
    assert.equal(comm.markers,comm.rows);
    assert.equal(comm.scrollW,390);
    await page.screenshot({ path: 'assets/screenshot-mobile-communities.png', fullPage: true });
  }
  console.log('errors', errs);
  assert.equal(info.rows,21);
  assert.equal(district.rows,21);
  assert.ok(street.street);
  for (const view of [info,district,street]) assert.equal(view.scrollW,view.innerW);
  assert.deepEqual(errs,[]);
  } finally { await browser.close(); }
})();
