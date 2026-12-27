// Check district pages independently of the city-wide result set. A page
// often recommends units from adjacent districts, so reject mismatched IDs.
const {parse}=require('./rentals');
const cities=require('./catalog');
const {acquire,work,read}=require('./cache');
const jobs=[];
for(const c of cities) {
  const index=read('map/'+c.code)?.data || [];
  const counts=Object.create(null);
  for(let p=1;p<=100;p++){
    const rec=read('listings/'+c.code+'/'+p);
    if(!rec)break;
    for(const l of rec.data)counts[l.districtCode]=(counts[l.districtCode]||0)+1;
  }
  const cp=read(['cre',process.env.MONTH||'2026-11',c.code,'rent/district'].join('/'))?.data||[];
  const norm=s=>s?.replace(/(新区|市|区|县)$/,'');
  for(const d of index){
    if(d.name.endsWith('周边')||['其他','燕郊','旅游地产'].includes(d.name))continue;
    const count=counts[d.key]||0;
    if(count>=5)continue;
    const known=cp.some(x=>norm(x.distName)===norm(d.name));
    jobs.push({c,d,count,known});
  }
}
jobs.sort((a,b)=>Number(a.known)-Number(b.known)||a.count-b.count);
work(jobs,async ({c,d})=>{
  const url='https://zu.fang.com/'+c.code+'/house-'+d.key+'/';
  const rows=await acquire('district-pages/'+c.code+'/'+d.key,url,s=>parse(s,c).filter(l=>l.commerceKey ? l.commerceKey.startsWith(d.key+'-') : l.districtCode===d.key)
    .map(l=>({...l,district:d.name,districtCode:d.key,districtDetail:true})),1300);
  console.log(c.city,d.name,rows.length);
},1).catch(e=>{console.error(e);process.exitCode=1});
