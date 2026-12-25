const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args:['--no-sandbox','--disable-dev-shm-usage']
  });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', msg=>{ if(msg.text().includes('无法裁剪')) errors.push(msg.text()); });
    await page.goto(process.env.BASE_URL || 'http://127.0.0.1:8791');
    const report = await page.evaluate(()=>{
      const m = window.__gdMap;
      const failures = [];
      let checked = 0, streets = 0;
      for (const city of m.cityList) {
        const source = window.GD_GEO.cities[city.adcode].features;
        if (city.directTownCity) {
          m.enterCity(city.short);
          streets += m.state.view.features.length;
          if (m.state.view.parent !== source[0]) failures.push(city.short);
          continue;
        }
        for (const f of source) {
          const name = f.properties.name;
          m.enterDistrictByName(city.short,name);
          const v = m.state.view;
          const base = v.parent || v.features[0];
          const registered = echarts.getMap(v.mapName).geoJSON.features;
          const invalid = base !== f || registered[0].geometry !== f.geometry ||
            m.state.district.name !== name || m.state.city !== city.short;
          if (invalid) failures.push([city.short,name,v.geoMode,base?.properties.name]);
          if (v.geoMode === 'street') streets += v.features.length;
          const w=m.chart.getWidth(),h=m.chart.getHeight();
          const coordinates = f.geometry.coordinates.flat(f.geometry.type === 'Polygon'?1:2);
          if (coordinates.some(pt=>{
            const [x,y]=m.chart.convertToPixel({geoIndex:0},pt);
            return !(x>=0 && x<=w && y>=0 && y<=h);
          })) failures.push([city.short,name,'clipped']);
          checked++;
        }
      }
      const local = Object.values(window.GD_LOCAL_STREETS || {}).flat();
      const codes = m.cityList.flatMap(c=>c.streetFeatures.map(f=>f.properties.directoryCode)).filter(Boolean);
      if (new Set(codes).size !== codes.length) failures.push('duplicate directory code');
      return {checked,streets,extra:local.length,failures};
    });
    console.log(JSON.stringify(report));
    assert.deepEqual(report.failures,[]);
    assert.equal(report.checked,122);
    assert.equal(report.streets,853 + report.extra);
    for (const width of [1280,390]) {
      await page.setViewportSize({width,height:900});
      for (const [city,district] of [['阳江','江城区'],['茂名','高州市'],['河源','东源县'],['惠州','博罗县']]) {
        await page.selectOption('#citySwitch',city);
        await page.locator('#map').scrollIntoViewIfNeeded();
        const [x,y] = await page.evaluate(name=>{
          const chart = window.__gdMap.chart;
          const label = chart.getZr().storage.getDisplayList().find(el=>el.style.text===name);
          const box = label.getBoundingRect().clone();
          box.applyTransform(label.transform);
          const r = document.querySelector('#map').getBoundingClientRect();
          return [r.left+box.x+box.width/2,r.top+box.y+box.height/2];
        },district);
        await page.mouse.click(x,y);
        const result = await page.evaluate(()=>{
          const v=window.__gdMap.state.view;
          return (v.parent || v.features[0]).properties.name;
        });
        assert.equal(result,district,city+' '+width);
        if (district === '江城区' && await page.evaluate(()=>window.GD_LOCAL_STREETS?.阳江?.some(f=>f.properties.districtGeoName==='江城区'))) {
          assert.equal(await page.locator('.list-row').count(),12);
          await page.locator('.list-row',{hasText:'双捷镇'}).click();
          assert.match(await page.innerText('#summaryCard'),/历史村界合并/);
          assert.match(await page.innerText('.breadcrumb'),/双捷镇/);
          assert.equal(await page.locator('#summaryCard a[href*="openstreetmap.org/relation"]').count(),0);
        }
      }
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
