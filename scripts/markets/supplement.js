// Secondary market fallback for verified administrative names only.
const {additional,monthlyQuotes}=require('./directory');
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
      const extra=await additional(c.city,p.id,missing.filter(name=>!children.some(d=>d.name===name)));
      for(const d of [...children,...extra].filter(x=>missing.includes(x.name)))
        districts.push({...d,city:c.city,parent:p.id,adcode:c.adcode});
    }
  }
  await work(districts,async d=>{
    const rows=await acquire(['gotohui',month,d.adcode,d.name].join('/'),origin+d.id,
      s=>monthlyQuotes(s,d,month,origin+d.id),1000);
    console.log(d.city,d.name,rows[0]?.price||'--');
  },2);
}
main().catch(e=>{console.error(e);process.exitCode=1});
