// Secondary market fallback for verified administrative names only.
// Region IDs are obtained by following visible links from the province list.
const fs=require('node:fs');
const vm=require('node:vm');
const {layerPath}=require('./paths');
const {acquire,work}=require('./cache');
const catalog=require('./catalog');
const month=process.env.MONTH||'2026-11';
const origin='https://fangjia.gotohui.com/fjdata-';
const provinces={320000:'江苏',330000:'浙江',350000:'福建',510000:'四川'};
function links(text){
  return [...text.matchAll(/class="fj-city ([^"]*)" href="https:\/\/fangjia.gotohui.com\/fjdata-(\d+)" title="([^"]+)"(?: data-province="([^"]+)")?/g)]
    .map(([,cls,id,name,province])=>({name,id,province,sub:cls.includes('is-sub')}));
}
async function main(){
  const ids=await acquire('gotohui/index',origin+'318',s=>links(s).filter(x=>x.province));
  const districts=[];
  for(const [k,province] of Object.entries(provinces)){
    const ctx={window:{}};
    for(const n of ['regions','markets'])vm.runInNewContext(fs.readFileSync(layerPath(n,k),'utf8'),ctx);
    const {GD_GEO,GD_PRICES,GD_FANG}=ctx.window;
    for(const c of catalog.filter(c=>c.region===Number(k))){
      const fang=GD_FANG.cities[c.city].districts;
      const cp=GD_PRICES.cities[c.city].districts;
      const missing=GD_GEO.cities[c.adcode].features.map(f=>f.properties.name).filter(n=>!fang.some(d=>d.geoName===n&&d.price>0)&&!cp.some(d=>d.name===n&&d.price>0&&d.source!=='gotohui'));
      if(!missing.length)continue;
      const p=ids.find(x=>x.province===province&&x.name===c.city);
      if(!p)continue;
      const children=await acquire('gotohui/children/'+p.id,origin+p.id,s=>{
        if(!s.includes('<title>'+c.city+'房价查询'))throw Error('Wrong city');
        return links(s).filter(x=>x.sub);
      },1000);
      for(const d of children.filter(x=>missing.includes(x.name)))districts.push({...d,city:c.city,adcode:c.adcode});
    }
  }
  await work(districts,async d=>{
    const rows=await acquire(['gotohui',month,d.adcode,d.name].join('/'),origin+d.id,s=>{
      if(!(s.includes('<title>'+d.name+'房价查询')||s.includes('<title>'+d.city+d.name+'房价查询'))||!s.includes('二手房均价')) throw Error('Unexpected district');
      const row=[...s.matchAll(/class="text-center year-column">(\d{4}-\d\d)<\/td>\s*<td class="text-center">([\d,]+)<\/td>/g)].find(x=>x[1]===month);
      const price=Number(row?.[2].replaceAll(',',''));
      if(!(price>0))return [];
      return [{name:d.name,price,source:'gotohui',month,sourceUrl:origin+d.id}];
    },1000);
    console.log(d.city,d.name,rows[0]?.price||'--');
  },2);
}
main().catch(e=>{console.error(e);process.exitCode=1});
