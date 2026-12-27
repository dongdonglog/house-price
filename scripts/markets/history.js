// A maximum six-month observation window including the target month.
// Unpriced districts keep the original reference month if a prior observation
// is available. Never apply averages from another district or a forecast.
const fs=require('node:fs');
const {layerPath}=require('./paths');
const vm=require('node:vm');
const catalog=require('./catalog');
const {acquire,work,read}=require('./cache');
const {fetchPrices}=require('./creprice');
const month=process.env.MONTH||'2026-11';
const prior=Array.from({length:5},(_,i)=>{
  const [year,m]=month.split('-').map(Number);
  return new Date(Date.UTC(year,m-2-i)).toISOString().slice(0,7);
});
const anchor=new Date(month+'-01T00:00:00Z');
const q=new Date(Date.UTC(anchor.getUTCFullYear(),anchor.getUTCMonth()-2));
const quarter=q.getUTCFullYear()+'-Q'+(Math.floor(q.getUTCMonth()/3)+1);
function getGaps(minListings=1){
  const jobs=[];
  for(const region of new Set(catalog.map(c=>c.region))){
    const ctx={window:{}};
    for(const layer of ['regions','markets'])vm.runInNewContext(fs.readFileSync(layerPath(layer,region),'utf8'),ctx);
    const {GD_GEO,GD_PRICES,GD_FANG,GD_RENT}=ctx.window;
    if(GD_PRICES.meta.month!==month)throw Error('Rebuild the target month first');
    for(const c of catalog.filter(c=>c.region===region)){
      const pc=GD_PRICES.cities[c.city], fc=GD_FANG.cities[c.city], rc=GD_RENT.cities[c.city];
      const sale=new Set(),rent=new Set();
      for(const f of GD_GEO.cities[c.adcode].features){
        const n=f.properties.name;
        const d=fc.districts.find(row=>row.geoName===n);
        if(!d?.price && !pc.districts.some(x=>x.name===n && x.price && !x.historical)) sale.add(n);
        const current=rc.districtsByName[n];
        const sample=fc.rent.districtByCode[d?.code]||fc.rent.districtByName[n];
        if((!current || current.historical || current.rolling) && (sample?.samples||0)<minListings)rent.add(n);
      }
      if(sale.size)jobs.push({c,type:'sale',names:sale});
      if(rent.size)jobs.push({c,type:'rent',names:rent});
      if((!rc.city||rc.city.historical) && (fc.rent.city?.samples||0)<5)jobs.push({c,type:'rent',city:true,names:new Set([c.city])});
    }
  }
  return jobs;
}
async function previousQuotes(jobs){
  await work(jobs, j=>fetchPrices(j.c,j.type,j.city?'city':'district',quarter),2);
}
async function previousLocal(jobs){
  const queue=[];
  for(const j of jobs.filter(row=>row.type==='sale'))for(const name of j.names){
    const key=['gotohui',month,j.c.adcode,name].join('/');
    const item=read(key);
    if(item&&!item.data.length)queue.push({key,url:item.url,name,city:j.c.city});
  }
  await work(queue,async ({key,url,name,city})=>{
    await acquire('history/'+key,url,s=>{
      if(!(s.includes('<title>'+name+'房价查询')||s.includes('<title>'+city+name+'房价查询'))||!s.includes('二手房均价'))throw Error('Unexpected district');
      const match=[...s.matchAll(/class="text-center year-column">(\d{4}-\d\d)<\/td>\s*<td class="text-center">([\d,]+)<\/td>/g)].find(row=>prior.includes(row[1]));
      if(!match)return [];
      const price=Number(match[2].replaceAll(',',''));
      return price>0?[{name,price,source:'gotohui',month:match[1],historical:true,sourceUrl:url}]:[];
    },1500);
  },1);
}
if(require.main===module){
  const jobs=getGaps();
  Promise.all([previousQuotes(jobs),previousLocal(jobs)]).catch(e=>{console.error(e);process.exitCode=1});
}
module.exports={prior,quarter,getGaps};
