const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 try {
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 p.setDefaultTimeout(6000);
 p.on('pageerror',console.error);
 const open=async id=>{await p.goto((process.env.BASE_URL||'http://127.0.0.1:8791')+'/?street='+id,{waitUntil:'networkidle'})};
 const card=p.locator('#summaryCard');
 await open('440306009');
 await p.touchscreen.tap(175,211);
 await p.waitForTimeout(700);
 assert.match(await card.innerText(),/^后瑞南一巷/);
 const local=await p.evaluate(()=>!!window.GD_LOCAL_STREETS?.阳江?.length);
 if(local) await open('441702106');
 for(const q of ['中心村','双捷镇中心村','珠海 心海州','广州 九兜巷']){
 if(!local && q.includes('中心村')) continue;
 await p.fill('#searchInput',q);
 const first=p.locator('.search-item').first();
 if(q.includes('中心村')) assert.match(await first.innerText(),/双捷镇/);
 else {
 await first.click();
 await p.waitForTimeout(600);
 const text=await card.innerText();
 if(q.includes('心海州')){assert.match(text,/挂牌月租/);assert.doesNotMatch(text,/12,970/)}
 else assert.match(text,/华光街/);
 }
 }
 await p.fill('#searchInput','揭阳 新兴里');
 await p.locator('.search-item').filter({hasText:'整租挂牌'}).first().click();
 assert.match(await card.innerText(),/950 元/);
 for(const q of ['云浮 奥园城市天地','汕尾 联富小区','潮州 新居乐花园']){
   await p.fill('#searchInput',q);
   await p.locator('.search-item').filter({hasText:'整租挂牌'}).first().click();
   assert.match(await card.innerText(),/仅展示原房源/);
 }
 await p.route('**/data/local_streets*.js*',r=>r.fulfill({body:'',contentType:'text/javascript'}));
 await p.goto((process.env.BASE_URL||'http://127.0.0.1:8791')+'/?district=441702',{waitUntil:'networkidle'});
 await p.locator('[data-code="441702106"]').click();
 assert.match(await card.innerText(),/双捷镇.*暂无街镇边界/s);
 console.log('review checks passed');
 }finally{await b.close()}
})();
