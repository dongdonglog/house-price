const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 try {
   const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   page.setDefaultTimeout(8000);
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto(process.env.BASE_URL||'http://127.0.0.1:8791',{waitUntil:'networkidle',timeout:45000});
   const names=await page.evaluate(()=>window.__gdMap.cityList.flatMap(c=>c.streetFeatures.map(f=>f.properties).filter(p=>p.directoryName)));
   assert.equal(names.length,6);
   for(const p of names){
     for(const name of [p.name,p.directoryName]){
       await page.fill('#searchInput',p.city+name);
       await page.locator('.search-item').first().click();
       assert.equal(await page.evaluate(()=>window.__gdMap.state.selectedStreet?.properties.directoryCode),p.directoryCode,name);
     }
   }
   for(const city of ['云浮','揭阳','汕尾','潮州']){
     const l=await page.evaluate(c=>window.__gdMap.cityModels[c].listings.find(x=>x.placeHint),city);
     assert.ok(l,city);
     await page.fill('#searchInput',city+l.placeHint);
     await page.locator('.search-item').filter({hasText:'挂牌地点'}).first().click();
     const text=await page.innerText('#summaryCard');
     assert.ok(text.includes(l.placeHint)&&text.includes('附近地标')&&text.replaceAll(',','').includes(l.price+' 元/月'),text);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS 6 street aliases and 4 mobile listing searches');
 } finally {await browser.close();}
})();
