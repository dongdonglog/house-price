const { chromium } = require('playwright-core');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8791';

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[console.error] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const errors = [];
  const expect = (cond, msg) => { if (!cond) errors.push('FAIL: ' + msg); else console.log('PASS ' + msg); };

  async function mapPos(lng, lat) {
    return page.evaluate(([lng, lat]) => {
      const m = window.__gdMap;
      const px = m.chart.convertToPixel({ geoIndex: 0 }, [lng, lat]);
      const r = document.getElementById('map').getBoundingClientRect();
      return { x: r.x + px[0], y: r.y + px[1] };
    }, [lng, lat]);
  }
  async function clickGeo(lng, lat) {
    const pos = await mapPos(lng, lat);
    await page.mouse.click(pos.x, pos.y);
    await page.waitForTimeout(900);
  }
  async function hoverGeo(lng, lat) {
    const pos = await mapPos(lng, lat);
    await page.mouse.move(pos.x, pos.y);
    await page.waitForTimeout(450);
  }
  async function state() {
    return page.evaluate(() => {
      const s = window.__gdMap.state;
      return {
        level: s.level, city: s.city,
        district: s.district && s.district.name,
        commerce: s.selectedCommerce && s.selectedCommerce.name,
        community: s.selectedCommunity && s.selectedCommunity.name,
        street: s.selectedStreet && s.selectedStreet.properties.name,
        subCommunity: s.selectedSubCommunity && s.selectedSubCommunity.properties.name,
        town: s.selectedTown && s.selectedTown.name,
        tab: s.activeTab,
        geoMode: s.view && s.view.geoMode,
        summary: document.getElementById('summaryCard').innerText.replace(/\n+/g, ' | '),
        tabs: Array.from(document.querySelectorAll('.list-tab')).map((b) => b.innerText),
        crumbs: document.getElementById('breadcrumb').innerText.replace(/\n+/g, ' | '),
      };
    });
  }
  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle', timeout: 90000 });
  await page.waitForTimeout(1800);
  expect((await page.title()).includes('广东房价地图'), 'title loaded');
  expect((await page.evaluate(() => document.querySelectorAll('.list-row').length)) === 21, '21 cities listed');
  expect(await page.evaluate(() => {
    const extra = Object.values(window.GD_LOCAL_STREETS || {}).flat().length;
    return parseInt(document.getElementById('statStreets').textContent,10) === 853 + extra;
  }), '853 OSM street/town boundaries plus local supplements loaded');
  expect((await page.evaluate(() => document.getElementById('statTowns').textContent)).includes('873'), '873 commerce/street areas loaded');
  expect((await page.evaluate(() => document.getElementById('statCommunities').textContent)).includes('17035'), '17,035 Fang community/楼盘 points loaded');
  expect(await page.evaluate(() => {
    const count = window.__gdMap.cityList.flatMap(c=>c.commerces).filter(x=>x.rent?.samples>=2 || x.rentTrend).length;
    return count>0 && parseInt(document.getElementById('statPoints').textContent,10)===count;
  }), 'commerce rent count matches dataset');
  await page.screenshot({ path: 'assets/screenshot-province.png', fullPage: true });

  // hover Guangzhou on the province map
  await hoverGeo(113.2644, 23.1291);
  let tip = await page.evaluate(() => document.getElementById('mapTooltip').innerText.replace(/\n+/g, ' | '));
  expect(tip.includes('广州') && tip.includes('租金'), 'province hover shows Guangzhou price + rent: ' + tip.slice(0, 110));

  // click anywhere on Guangzhou -> city
  await clickGeo(113.2644, 23.1291);
  let s = await state();
  expect(s.level === 'city' && s.city === '广州', 'click anywhere -> city Guangzhou');
  expect(s.tabs.some((x) => x.startsWith('区县')), 'city view has district tab');
  expect(s.summary.includes('参考租金'), 'city summary shows rent block');
  await page.screenshot({ path: 'assets/screenshot-city.png', fullPage: true });

  // hover + click Tianhe -> district; default is the real street/town boundary tab
  await hoverGeo(113.335, 23.136);
  tip = await page.evaluate(() => document.getElementById('mapTooltip').innerText.replace(/\n+/g, ' | '));
  expect(tip.includes('天河区') && tip.includes('租金'), 'district hover shows Tianhe price + rent: ' + tip.slice(0, 110));
  await clickGeo(113.335, 23.136);
  s = await state();
  expect(s.level === 'district' && s.district === '天河区', 'click anywhere -> district Tianhe');
  expect(s.tab === 'streets' && s.geoMode === 'street', `district defaults to real OSM street/town boundary layer (tab=${s.tab}, geo=${s.geoMode}, street=${s.street})`);
  expect(s.tabs.some((x) => x.startsWith('街道/镇21')), 'Tianhe has 21 OSM street/town boundaries');
  expect(s.tabs.some((x) => x.startsWith('商圈/街区35')), 'Tianhe also has 35 commerce/street areas');
  expect(s.summary.includes('参考租金'), 'district summary shows rent block');
  expect(s.summary.includes('街道/镇边界'), 'district summary explains the street boundary layer');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'assets/screenshot-district.png', fullPage: true });

  // click map inside a street polygon -> selects a street and shows aggregate price + rent
  await clickGeo(113.335, 23.136);
  s = await state();
  expect(!!s.street && s.tab === 'streets', 'clicking a street polygon selects an OSM street: ' + s.street);
  expect(s.summary.includes('当前街道') && s.summary.includes('参考租金'), 'street summary shows aggregate price + rent');
  expect(s.summary.includes('街道内小区/楼盘') && s.summary.includes('街道内租赁挂牌'), 'street summary drills into communities + listings beneath the street');
  expect(s.crumbs.includes(s.street || '@@'), 'breadcrumb includes selected street');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'assets/screenshot-run-street.png', fullPage: true });

  // hover same position -> tooltip for the street (with rent)
  await hoverGeo(113.335, 23.136);
  tip = await page.evaluate(() => document.getElementById('mapTooltip').innerText.replace(/\n+/g, ' | '));
  expect(tip.includes(s.street || '@@') && tip.includes('租金'), 'street tooltip shows street name + rent: ' + tip.slice(0, 110));

  // street scope: community/listing tabs stay filtered to the selected street
  const scopedCommunityTab = page.locator('.list-tab', { hasText: '小区/楼盘' });
  expect(await scopedCommunityTab.count() > 0, 'street scope can open the community tab');
  await scopedCommunityTab.click();
  await page.waitForTimeout(1200);
  s = await state();
  const scopedInfo = await page.evaluate(() => ({
    rows: document.querySelectorAll('.list-row').length,
    markers: window.__gdMap.state.visibleMarkers.length,
    street: window.__gdMap.state.selectedStreet && window.__gdMap.state.selectedStreet.properties.name,
    scopeChip: (document.querySelector('[data-scope-clear]') || {}).innerText || '',
    markerKinds: Array.from(new Set(window.__gdMap.state.visibleMarkers.map((m) => m.kind))),
  }));
  expect(s.street === '林和街道' && s.tab === 'fangCommunities' && s.summary.includes('当前街道'), 'street selection is kept as a scope on the community tab');
  expect(scopedInfo.rows === 78 && scopedInfo.markers === 78, `street-scoped community list shows only 林和街道 communities (rows=${scopedInfo.rows}, markers=${scopedInfo.markers})`);
  expect(scopedInfo.scopeChip.includes('林和街道'), 'street scope chip shows the selected street');

  // clear the street scope, keep the community tab
  await page.locator('[data-scope-clear]').click();
  await page.waitForTimeout(900);
  s = await state();
  expect(!s.street && s.tab === 'fangCommunities' && (await page.locator('.list-row').count()) === 854, 'clearing street scope returns to all district communities');
  // select the street again (via street tab + same central click) before continuing the old flow
  await page.locator('.list-tab', { hasText: '街道/镇' }).click();
  await page.waitForTimeout(700);
  await clickGeo(113.335, 23.136);
  s = await state();
  expect(s.street === '林和街道' && s.tab === 'streets', 're-selecting street works after clearing scope');

  // clear street selection
  if (await page.locator('.summary-clear[data-action="clear-street"]').count()) {
    await page.locator('.summary-clear[data-action="clear-street"]').click();
    await page.waitForTimeout(500);
    s = await state();
    expect(!s.street && !!s.district, 'clear-street returns to district summary');
  } else errors.push('FAIL: no clear-street button');

  // switch to commerce tab -> old commerce marker layer + list work
  const commerceTab = page.locator('.list-tab', { hasText: '商圈/街区' });
  expect(await commerceTab.count() > 0, 'commerce tab exists');
  await commerceTab.click();
  await page.waitForTimeout(900);
  s = await state();
  expect(s.tab === 'commerces' && s.geoMode === 'district', 'commerce tab switches map back to district + commerce markers');
  expect(await page.evaluate(() => window.__gdMap.state.visibleMarkers.length) === 35, 'Tianhe commerce markers visible on commerce tab');
  await page.locator('.list-row').first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(!!s.commerce && s.level === 'district', 'commerce row selects a commerce/street area: ' + s.commerce);
  expect(s.summary.includes('参考租金'), 'commerce summary shows rent');
  await page.screenshot({ path: 'assets/screenshot-commerce.png', fullPage: true });

  // hover the selected commerce marker on the map
  const marker = await page.evaluate(() => {
    const m = window.__gdMap; const x = m.state.selectedCommerce; if (!x) return null;
    const px = m.chart.convertToPixel({ geoIndex: 0 }, [x.lng, x.lat]);
    const r = document.getElementById('map').getBoundingClientRect();
    return { x: r.x + px[0], y: r.y + px[1], name: x.name };
  });
  if (marker) {
    await page.mouse.move(marker.x, marker.y);
    await page.waitForTimeout(500);
    tip = await page.evaluate(() => document.getElementById('mapTooltip').innerText.replace(/\n+/g, ' | '));
    expect(tip.includes(marker.name) && tip.includes('租金'), 'commerce marker tooltip shows rent: ' + tip.slice(0, 100));
    await page.screenshot({ path: 'assets/screenshot-commerce-tooltip.png', fullPage: false });
  } else errors.push('FAIL: no selected commerce marker to hover');

  // community/楼盘 layer inside Tianhe (finest map granularity)
  const communityTab = page.locator('.list-tab', { hasText: '小区/楼盘' });
  expect(await communityTab.count() > 0, 'community/楼盘 tab exists');
  await communityTab.click();
  await page.waitForTimeout(1400);
  s = await state();
  expect(s.tab === 'fangCommunities' && s.geoMode === 'district', 'community tab shows district map with community markers');
  expect(await page.evaluate(() => window.__gdMap.state.visibleMarkers.length) === 854, 'Tianhe has 854 community/楼盘 markers');
  expect(await page.locator('.list-row').count() === 854, 'Tianhe community/楼盘 list has 854 rows');
  await page.screenshot({ path: 'assets/screenshot-communities.png', fullPage: true });
  await page.locator('.list-row').first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(!!s.community && s.level === 'district' && s.tab === 'fangCommunities', 'community/楼盘 row selects a community: ' + s.community);
  expect(s.summary.includes('小区/楼盘') && s.summary.includes('参考租金'), 'community summary shows price + rent');
  expect(s.summary.includes('小区内整租挂牌样板'), 'community summary shows sample listings');
  expect(s.crumbs.includes(s.community || '@@'), 'breadcrumb includes selected community');
  await page.screenshot({ path: 'assets/screenshot-community.png', fullPage: true });

  // single-listing tab in the district
  const listingsTab = page.locator('.list-tab', { hasText: '租赁挂牌' });
  expect(await listingsTab.count() > 0, 'listing tab exists');
  await listingsTab.click();
  await page.waitForTimeout(1000);
  s = await state();
  expect(s.tab === 'listings', 'listing tab activates');
  expect(await page.evaluate(() => window.__gdMap.state.visibleMarkers.length) === 0, 'listing tab hides map markers');
  const listingRows = await page.locator('.list-row.listing-row').count();
  expect(listingRows > 50, `Tianhe listing tab has individual listings (${listingRows})`);
  await page.screenshot({ path: 'assets/screenshot-listings.png', fullPage: true });
  const targetListing = page.locator('.list-row.listing-row', { hasText: '侨鑫汇悦台' }).first();
  if (await targetListing.count()) {
    await targetListing.click();
    await page.waitForTimeout(1000);
    s = await state();
    expect(s.community === '侨鑫汇悦台' && s.tab === 'fangCommunities', 'clicking a listing navigates to its community/楼盘');
  } else errors.push('FAIL: no listing row for 侨鑫汇悦台 to click');

  // hover the selected community marker
  const commMarker = await page.evaluate(() => {
    const m = window.__gdMap; const x = m.state.selectedCommunity; if (!x) return null;
    const px = m.chart.convertToPixel({ geoIndex: 0 }, [x.lng, x.lat]);
    const r = document.getElementById('map').getBoundingClientRect();
    return { x: r.x + px[0], y: r.y + px[1], name: x.name };
  });
  if (commMarker) {
    await page.mouse.move(commMarker.x, commMarker.y);
    await page.waitForTimeout(500);
    tip = await page.evaluate(() => document.getElementById('mapTooltip').innerText.replace(/\n+/g, ' | '));
    expect(tip.includes(commMarker.name) && tip.includes('租金'), 'community marker tooltip shows rent: ' + tip.slice(0, 100));
  } else errors.push('FAIL: no selected community marker to hover');

  // search a community/楼盘
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(500);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('中海花城湾');
  await page.waitForTimeout(600);
  let results = await page.evaluate(() => Array.from(document.querySelectorAll('.search-item')).map((n) => n.innerText.replace(/\n+/g, ' | ')));
  expect(results.some((r) => r.includes('中海花城湾') && r.includes('小区')), 'search finds community/楼盘 中海花城湾');
  await page.locator('.search-item', { hasText: '中海花城湾' }).first().click();
  await page.waitForTimeout(1000);
  s = await state();
  expect(s.level === 'district' && s.city === '广州' && s.district === '天河区' && s.community === '中海花城湾' && s.tab === 'fangCommunities', 'search community navigates to 广州/天河/中海花城湾');

  // search a real street/admin boundary
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(500);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('天河南街道');
  await page.waitForTimeout(600);
  results = await page.evaluate(() => Array.from(document.querySelectorAll('.search-item')).map((n) => n.innerText.replace(/\n+/g, ' | ')));
  expect(results.some((r) => r.includes('天河南街道') && r.includes('街道')), 'search finds OSM street 天河南街道');
  await page.screenshot({ path: 'assets/screenshot-search.png', fullPage: false });
  await page.locator('.search-item', { hasText: '天河南街道' }).first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(s.level === 'district' && s.city === '广州' && s.district === '天河区' && s.street === '天河南街道' && s.tab === 'streets', 'search street navigates to 广州/天河/天河南街道');

  // search commerce area
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(500);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('天河北');
  await page.waitForTimeout(600);
  results = await page.evaluate(() => Array.from(document.querySelectorAll('.search-item')).map((n) => n.innerText.replace(/\n+/g, ' | ')));
  expect(results.length > 0 && results[0].includes('天河北'), 'search finds commerce area 天河北');
  await page.locator('.search-item', { hasText: '天河北' }).first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(s.level === 'district' && s.city === '广州' && s.district === '天河区' && s.commerce === '天河北', 'search commerce navigates to 广州/天河/天河北');

  // search a creprice town sample (the same name now also exists as an OSM town boundary;
  // the search list shows the boundary first, then the creprice town sample)
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(400);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('南庄镇');
  await page.waitForTimeout(500);
  results = await page.evaluate(() => Array.from(document.querySelectorAll('.search-item')).map((n) => n.innerText.replace(/\n+/g, ' | ')));
  expect(results.some((r) => r.includes('南庄镇') && r.includes('街镇')), 'search finds creprice town sample 南庄镇');
  await page.locator('.search-item', { hasText: '南庄镇' }).filter({ hasText: '街镇' }).first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(s.city === '佛山' && s.town === '南庄镇', 'town search navigates to 佛山·南庄镇');

  // all 21 cities now have whole-rent listing stats from the Playwright crawl
  const listingCoverage = await page.evaluate(() => {
    const cs = Object.values(window.__gdMap.cityModels);
    return {
      cities: cs.filter((c) => c.rentCity).length,
      samples: cs.reduce((a, c) => a + ((c.rentCity && c.rentCity.samples) || 0), 0),
    };
  });
  expect(listingCoverage.cities === 21, `all 21 cities have Fang whole-rent listing stats (${listingCoverage.samples} samples)`);

  // creprice district rent fallback: Shenzhen Yantian has no Fang listing data
  await page.evaluate(() => {
    window.__gdMap.goProvince();
    window.__gdMap.enterCity('深圳');
    window.__gdMap.enterDistrictByName('深圳', '盐田区');
  });
  await page.waitForTimeout(900);
  s = await state();
  expect(s.city === '深圳' && s.district === '盐田区' && s.summary.includes('参考租金') && s.summary.includes('中国房价行情') && s.summary.includes('元/月/㎡'), 'Shenzhen Yantian district shows creprice per-sqm rent: ' + s.summary.slice(0, 170));

  // direct city (Dongguan): area markers + area list; 南城 area has an OSM street polygon
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(500);
  await page.locator('.list-row', { hasText: '东莞' }).first().click();
  await page.waitForTimeout(900);
  s = await state();
  expect(s.city === '东莞' && s.level === 'city', 'Dongguan city view');
  expect(s.tabs.some((x) => x.startsWith('镇街/片区')), 'Dongguan has town/area tab');
  expect(await page.evaluate(() => window.__gdMap.state.visibleMarkers.length) > 0, 'Dongguan has area markers on map');
  await page.screenshot({ path: 'assets/screenshot-dongguan.png', fullPage: true });
  await page.locator('.list-row', { hasText: '南城' }).first().click();
  await page.waitForTimeout(1100);
  s = await state();
  expect(s.level === 'district' && s.district === '南城', 'Dongguan 南城 area enters');
  expect(s.tabs.some((x) => x.startsWith('街道/镇')), 'Dongguan 南城 area has an OSM street/town tab');
  expect(s.geoMode === 'street', 'Dongguan 南城 area shows its OSM street polygon');
  expect(await page.evaluate(() => window.__gdMap.state.view.features.length) >= 1, 'Dongguan street layer has at least one feature');

  // OSM community/village boundary layer (non-official, Shenzhen Futian has good coverage)
  await page.evaluate(() => {
    window.__gdMap.goProvince();
    window.__gdMap.enterCity('深圳');
    window.__gdMap.enterDistrictByName('深圳', '福田区');
  });
  await page.waitForTimeout(1300);
  s = await state();
  expect(s.tabs.some((x) => x.startsWith('社区/村(OSM)') && x.includes('77')), 'Futian has 77 OSM community/village boundary features');
  await page.locator('.list-tab', { hasText: '社区/村(OSM)' }).click();
  await page.waitForTimeout(1600);
  s = await state();
  expect(s.city === '深圳' && s.district === '福田区' && s.tab === 'subCommunities' && s.geoMode === 'subCommunity', 'community/village boundary tab shows polygon map');
  expect((await page.locator('.list-row').count()) === 77, 'Futian community/village list has 77 rows');
  await page.screenshot({ path: 'assets/screenshot-run-subcommunities.png', fullPage: true });
  await page.locator('.list-row').first().click();
  await page.waitForTimeout(1200);
  s = await state();
  expect(!!s.subCommunity && s.tab === 'subCommunities', 'community/village row selects a boundary: ' + s.subCommunity);
  expect(s.summary.includes('社区/村(OSM)') && s.summary.includes('非官方') && s.summary.includes('参考租金'), 'community/village summary shows price + rent and is labelled non-official');
  expect(s.crumbs.includes(s.subCommunity || '@@'), 'breadcrumb includes selected community/village boundary');
  await page.screenshot({ path: 'assets/screenshot-subcommunity.png', fullPage: true });

  // search an OSM community/village boundary
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(500);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('香蜜社区');
  await page.waitForTimeout(600);
  results = await page.evaluate(() => Array.from(document.querySelectorAll('.search-item')).map((n) => n.innerText.replace(/\n+/g, ' | ')));
  expect(results.some((r) => r.includes('香蜜社区') && r.includes('社区/村(OSM)')), 'search finds OSM community/village 香蜜社区');
  await page.locator('.search-item', { hasText: '香蜜社区' }).first().click();
  await page.waitForTimeout(1200);
  s = await state();
  expect(s.city === '深圳' && s.district === '福田区' && s.subCommunity === '香蜜社区' && s.tab === 'subCommunities', 'search community/village navigates to 深圳/福田/香蜜社区');

  // street scope also filters OSM community/village boundaries
  await page.evaluate(() => window.__gdMap.goProvince());
  await page.waitForTimeout(400);
  await page.locator('#searchInput').click();
  await page.locator('#searchInput').fill('园岭街道');
  await page.waitForTimeout(500);
  await page.locator('.search-item', { hasText: '园岭街道' }).first().click();
  await page.waitForTimeout(900);
  await page.locator('.list-tab', { hasText: '社区/村(OSM)' }).click();
  await page.waitForTimeout(1100);
  s = await state();
  const scopeInfo = await page.evaluate(() => ({
    features: window.__gdMap.state.view.features.length,
    rows: document.querySelectorAll('.list-row').length,
    chip: (document.querySelector('[data-scope-clear]') || {}).innerText || '',
  }));
  expect(s.street === '园岭街道' && s.tab === 'subCommunities' && s.geoMode === 'subCommunity' && scopeInfo.features === 7 && scopeInfo.rows === 7, 'street scope filters OSM community/village layer (园岭街道 7 features)');
  expect(scopeInfo.chip.includes('园岭街道'), 'community/village tab shows the street scope chip');

  // About modal
  await page.locator('#aboutBtn').click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => !document.getElementById('aboutModal').hidden), 'about modal opens');
  const aboutText = await page.evaluate(() => document.getElementById('aboutBody').innerText.replace(/\n+/g, ' '));
  expect(aboutText.includes('OSM 社区/村边界') && aboutText.includes('非官方'), 'about modal explains OSM community boundaries are not official');
  await page.screenshot({ path: 'assets/screenshot-about.png', fullPage: false });
  await page.locator('#aboutClose').click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.getElementById('aboutModal').hidden), 'about modal closes');

  expect(logs.length === 0, 'no console errors: ' + JSON.stringify(logs));
  console.log('\nERRORS:', errors.length ? errors : 'none');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
