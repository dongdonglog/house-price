// Public state-level series for regions absent from China Housing Prices.
// Read the completed month row, never the forward-looking headline.
const {acquire}=require('./cache');
const month=process.env.MONTH||'2026-11';
function sale(s,city){
  if(!s.includes('<title>'+city+'房价查询')) throw Error('Wrong prefecture');
  const item=[...s.matchAll(/class="text-center year-column">(\d{4}-\d\d)<\/td>\s*<td class="text-center">([\d,]+)<\/td>/g)].find(a=>a[1]===month);
  if(!item)throw Error('No completed month');
  return Number(item[2].replaceAll(',',''));
}
function abaRent(page) {
  const products = [...page.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/gs)]
    .map(x=>JSON.parse(x[1])).find(x=>x.name?.startsWith('阿坝租房'))?.itemListElement;
  if(!products)throw Error('Missing structured rental data');
  const rows=[];
  for(const p of products){
    const values=Object.fromEntries(p.additionalProperty.map(x=>[x.name,x.value]));
    if(!values.房屋亮点?.includes('整租')||!/^https:\/\/ab\.zu\.anjuke\.com\/g?fangyuan\/\d+$/.test(p.url))continue;
    if(p.offers?.priceCurrency!=='CNY'||!p.offers?.description?.endsWith('元/月'))continue;
    const price=Number(p.offers.price);
    const area=Number(values.面积?.match(/^([.\d]+)平米$/)?.[1]);
    if(!(area>=10 && area<=600 && price>=500 && price<=150000 && price/area>=4 && price/area<=600))continue;
    const district=values.所属区域?.split(' ')[0];
    if(!district||district==='阿坝周边') continue;
    const raw=values.小区||'';
    const community=raw===district||/\d+号|\d{7}|[<>]/.test(raw)?'':raw;
    const rooms=values.户型||'';
    rows.push({source:'安居客',id:p.url,url:p.url,area,price,sqm:Number((price/area).toFixed(1)),mode:'整租',rooms,district,community,communityKey:community?'ajk-'+district+'|'+community:'',title:[district,community,rooms,area+'㎡',price+'元'].filter(Boolean).join(' ')});
  }
  return rows;
}
(async()=>{
  for(const [city,id] of [['阿坝',318],['甘孜',319]]) {
    await acquire('west/'+month+'/'+id,'https://fangjia.gotohui.com/fjdata-'+id,s=>sale(s,city));
  }
  const url='https://ab.zu.anjuke.com/';
  if(process.env.ABA_HTML){
    const fs=require('node:fs');
    require('./cache').save('west/aba',{url,at:fs.statSync(process.env.ABA_HTML).mtime.toISOString(),data:abaRent(fs.readFileSync(process.env.ABA_HTML,'utf8'))});
  }
})().catch(e=>{console.error(e); process.exitCode=1});
