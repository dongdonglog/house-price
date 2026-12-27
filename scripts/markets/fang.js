const {acquire,work,read}=require('./cache');
const cities=require('./catalog').filter(c=>process.argv.length<=2 || process.argv.slice(2).includes(c.city));
function markers(c,d,z){
  const params=new URLSearchParams({commerce:z?.name||'',district:d?.name||'',newcode:'',v:'20150116'});
  const key=['map',c.code,d?.key,z?.key].filter(Boolean).join('/');
  return acquire(key,'https://fangjia.fang.com/fangjia/map/getmapdata/'+c.code+'?'+params,raw=>{
    const {project}=JSON.parse(raw);
    return project.filter(x=>x.name&&x.url).map(x=>({name:x.name.trim(),key:x.url.split('?')[0].split('/').filter(Boolean).pop().replace(/\.htm$/,''),price:Number(x.price)||null,px:+x.px,py:+x.py,url:x.url}));
  },400);
}
(async()=>{
  const districts=[],zones=[];
  await work(cities,async c=>{
    const ds=await markers(c);
    console.log('districts',c.city,ds.length);
    for(const d of ds) if(!d.name.endsWith('周边')) districts.push([c,d]);
  });
  await work(districts,async ([c,d])=>{
    const zs=await markers(c,d);
    console.log('zones',c.city,d.name,zs.length);
    for(const z of zs) zones.push([c,d,z]);
  });
  // Spread initial coverage across cities and districts. Prefer areas with
  // matching rental records, rather than downloading one whole province first.
  const hits=new Map();
  for(const c of cities) for(const l of read('listings/'+c.code+'/1')?.data||[]) {
    const id=c.code+'/'+l.commerceKey;
    hits.set(id,(hits.get(id)||0)+1);
  }
  const weight=([c,,z]) => hits.get(c.code+'/'+z.key)||0;
  zones.sort((a,b)=>weight(b)-weight(a));
  const count=new Map();
  for(const row of zones){
    const [c,d]=row;
    const key=c.code+'/'+d.key;
    row.districtIndex=count.get(key)||0;
    count.set(key,row.districtIndex+1);
  }
  zones.sort((a,b)=>a.districtIndex-b.districtIndex);
  for(const row of zones){
    const key=row[0].code;
    row.cityIndex=count.get(key)||0;
    count.set(key,row.cityIndex+1);
  }
  zones.sort((a,b)=>a.cityIndex-b.cityIndex);
  await work(zones,async ([c,d,z])=>{
    const rows=await markers(c,d,z);
    console.log('homes',c.city,d.name,z.name,rows.length);
  });
})().catch(e=>{console.error(e);process.exitCode=1});
