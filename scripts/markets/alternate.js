const fs=require('node:fs');
const {save}=require('./cache');
const domains={阿坝:'ab.zu.anjuke.com',丽水:'li.zu.anjuke.com'};
function parse(page,city) {
  const host=domains[city];
  if(!host)throw Error('Unknown city');
  const products = [...page.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/gs)]
    .map(x=>JSON.parse(x[1])).find(x=>x.name?.startsWith(city+'租房'))?.itemListElement;
  if(!products)throw Error('Missing structured rental data');
  const rows=[];
  for(const p of products){
    const values=Object.fromEntries(p.additionalProperty.map(x=>[x.name,x.value]));
    if(!values.房屋亮点?.includes('整租')||!p.url?.startsWith('https://'+host+'/')||!/^\/g?fangyuan\/\d+$/.test(p.url.slice(8+host.length)))continue;
    if(p.offers?.priceCurrency!=='CNY'||!p.offers?.description?.endsWith('元/月'))continue;
    const price=Number(p.offers.price);
    const area=Number(values.面积?.match(/^([.\d]+)平米$/)?.[1]);
    if(!(area>=10 && area<=600 && price>=500 && price<=150000 && price/area>=4 && price/area<=600))continue;
    const district=values.所属区域?.split(' ')[0];
    if(!district||district.endsWith('周边')) continue;
    const raw=values.小区||'';
    const community=raw===district||/\d+号|\d{7}|[<>]/.test(raw)?'':raw;
    const rooms=values.户型||'';
    rows.push({source:'安居客',id:p.url,url:p.url,area,price,sqm:Number((price/area).toFixed(1)),mode:'整租',rooms,district,community,communityKey:community?'ajk-'+district+'|'+community:'',title:[district,community,rooms,area+'㎡',price+'元'].filter(Boolean).join(' ')});
  }
  return rows;
}

function importRentals(){
  for(const [city,key,input] of [['阿坝','west/aba',process.env.ABA_HTML],['丽水','district-list/ls',process.env.LISHUI_HTML]]){
    if(!input)continue;
    const at=fs.statSync(input).mtime.toISOString();
    const data=parse(fs.readFileSync(input,'utf8'),city);
    save(key,{url:'https://'+domains[city]+'/',at,data});
  }
}
module.exports={domains,parse,importRentals};
