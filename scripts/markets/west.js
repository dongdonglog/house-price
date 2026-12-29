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
(async()=>{
  for(const [city,id] of [['阿坝',318],['甘孜',319]]) {
    await acquire('west/'+month+'/'+id,'https://fangjia.gotohui.com/fjdata-'+id,s=>sale(s,city));
  }
  require('./alternate').importRentals();
})().catch(e=>{console.error(e); process.exitCode=1});
