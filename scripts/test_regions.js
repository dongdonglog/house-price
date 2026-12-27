// Exercise the same region shards and interactions served from a GitHub project subpath.
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const base = (process.env.BASE_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '') + '/';
const regions = [
  ['440000',21], ['110000',1,16], ['310000',1,16], ['330000',11,90],
  ['350000',9,84], ['430100',1,9], ['320000',13,95], ['510000',21,183],
];
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',
    args:['--no-sandbox','--disable-dev-shm-usage']});
  try {
    const errors = [];
    const page=await browser.newPage({viewport:{width:1390,height:885},hasTouch:true});
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(90000);
    page.on('pageerror',e=>errors.push(e.stack));
    page.on('console',e=>{if (e.text().includes('无法裁剪')) errors.push(e.text())});
    page.on('response',r=>{if (r.status()>=400) errors.push([r.status(),r.url()])});
    const ready=async () => {
      await page.waitForFunction(()=>window.__gdMap && document.querySelector('#loading').hidden,undefined,{timeout:90000});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    };
    for(const [code,cityCount,districtCount] of regions) {
      await page.goto(base+'?region='+code);
      await ready();
      assert.equal(await page.locator('#regionNav a').count(),8);
      const belongs = await page.evaluate(()=>[atlas.code,__gdMap.cityList.length,document.querySelector('#regionNav a[aria-current]').textContent]);
      assert.deepEqual(belongs.slice(0,2),[code,cityCount]);
      for (const metric of ['rent','sale']) {
        await page.click('[data-metric='+metric+']');
        const rows=await page.evaluate(key=>{
          const values=[...document.querySelectorAll('.ranked')].map(row=>{
            const node=row.querySelector(key==='rent'?'.rank-rent':'.list-row-price');
            return Number(node.firstChild.textContent.replaceAll(',',''))||0;
          });
          return [values.length,values[0],values.every((v,i)=>!i||values[i-1]>=v)];
        },metric);
        assert.equal(rows[0],cityCount===1 ? districtCount : cityCount,code);
        assert.ok(rows[1]>0 && rows[2],code+' '+metric+' ranking');
      }
      await page.click('#rankOrder');
      assert.match(await page.innerText('#rankOrder'),/从低到高/);
      await page.click('#rankOrder');
      const zoom=()=>page.evaluate(()=>__gdMap.chart.getOption().geo[0].zoom);
      const scale=await zoom();
      await page.click('#zoomIn');
      assert.ok(await zoom()>scale);
      await page.click('#resetViewBtn');
      await page.click('#expandMap');
      assert.equal(await page.locator('.map-card.expanded').count(),1);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.map-card.expanded').count(),0);
      if (!districtCount) continue; // Guangdong's nonstandard districts are in test_districts.js.
      if (cityCount>1) await page.locator('.ranked').first().click();
      await page.locator('.ranked').first().click();
      await page.waitForFunction(()=>__gdMap.state.level==='district');
      const stats=await page.evaluate(()=>{
        const m=window.__gdMap;
        let total=0,sale=0,rent=0,towns=0;
        const failures=[];
        for(const city of m.cityList) {
          if(!(city.saleAvg>0 && m.rentForCity(city)?.sqm>0)) failures.push([city.short,'city metrics']);
          m.enterCity(city.short);
          for(const f of GD_GEO.cities[city.adcode].features) {
            const name=f.properties.name;
            m.enterDistrictByName(city.short,name);
            const {district,view,city:active}=m.state;
            if (city.short!==active || district.name!==name || (view.parent||view.features[0])!==f)
              failures.push([city.short,name,'wrong district']);
            for (const pt of f.geometry.coordinates.flat(f.geometry.type==='Polygon'?1:2)) {
              const [x,y]=m.chart.convertToPixel({geoIndex:0},pt);
              if (!(x>=0 && y>=0 && x<=m.chart.getWidth() && y<=m.chart.getHeight())) {
                failures.push([city.short,name,'clipped']);break;
              }
            }
            if (document.querySelector('#summaryCard').innerText.includes('undefined')) failures.push([city.short,name,'summary']);
            if (district.price>0) sale++;
            const r=m.rentForDistrict(city,district);
            if (r?.sqm>0 && !r.fallback) rent++;
            towns+=document.querySelectorAll('[data-action=street],[data-action=directory]').length;
            total++;
          }
        }
        return {total,sale,rent,towns,failures};
      });
      console.log(belongs[2],JSON.stringify(stats).slice(0,800));
      assert.equal(stats.total,districtCount);
      assert.deepEqual(stats.failures,[]);
      assert.ok(stats.towns>=districtCount);
      assert.deepEqual(errors,[]);
    }
    await page.setViewportSize({width:390,height:844});
    await page.goto(base+'?region=510000');
    await ready();
    await page.fill('#searchInput','丽水 莲都区');
    await page.locator('.search-item').first().click();
    await page.waitForURL(/district=331102/);
    await ready();
    await page.locator('[data-code="331102001"]').click();
    await page.waitForFunction(()=>document.querySelector('#summaryCard').innerText.includes('街镇定位点'));
    assert.match(await page.innerText('#summaryCard'),/紫金街道/);
    await page.click('[data-return-street]');
    await page.click('[data-tab=villages]');
    await page.locator('[data-action=street-place]').first().click();
    await page.waitForSelector('[data-return-street]');
    await page.click('[data-return-street]');
    await page.click('[data-tab=fangCommunities]');
    await page.locator('[data-action=fangCommunity]').first().click();
    assert.match(await page.innerText('#summaryCard'),/小区/);
    await page.goto(base+'?district=331125');
    await ready();
    assert.match(await page.innerText('#summaryCard'),/历史 2026-06/);
    await page.goto(base+'?region=110000');
    await ready();
    await page.click('#placesBtn');
    await page.fill('#placeQuery','兵部洼胡同');
    await page.locator('#placeTypes button',{hasText:'巷道路段'}).click();
    await page.locator('#placeRows button').first().click();
    await page.waitForFunction(()=>document.querySelector('#summaryCard').innerText.includes('巷道路段'));
    assert.deepEqual(errors,[]);
    // A large road layer used to hide the selected point behind the district.
    await page.waitForFunction(()=>{
      const {chart,state}=__gdMap;
      if (!state.location || !chart.getOption().series.some(s=>s.type==='lines' && s.data.length>3000)) return false;
      const [x,y]=chart.convertToPixel({geoIndex:0},state.location.xy).map(Math.round);
      const layers=[...document.querySelectorAll('#map canvas')].reverse();
      for (const layer of layers) {
        const [red,green,blue,alpha]=layer.getContext('2d').getImageData(x,y,1,1).data;
        if(alpha>128) return red>green && green>blue;
      }
      return false;
    },undefined,{timeout:45000});
    assert.deepEqual(errors,[]);
    console.log('PASS all region, district, ranking, mobile, lane and project checks');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
