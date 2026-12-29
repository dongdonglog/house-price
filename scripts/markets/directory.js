// A city ranking can omit a county even when its own price series exists.
// Use the secondary directory only to find candidates, never as a price feed.
const {acquire}=require('./cache');
const aliases={'景宁畲族自治县':'景宁县','峨边彝族自治县':'峨边县','木里藏族自治县':'木里县'};

function directory(html,city) {
  if(!html.includes('<title>'+city+'房价数据_鸥维数据</title>'))throw Error('Wrong directory city');
  return [...html.matchAll(/<td class="nm"><a href="\/house\/(\d+)">([^<]+)<\/a><\/td>/g)]
    .map(([,id,name])=>({id,name}));
}
async function additional(city,id,names) {
  if(!names.length)return [];
  const places=await acquire('directory/'+id,'https://www.oweidata.com/house/'+id,
    html=>directory(html,city),1200);
  return names.flatMap(name=>{
    const matches=places.filter(x=>x.name===name||x.name===aliases[name]);
    if(matches.length!==1)return [];
    return [{id:matches[0].id,name}];
  });
}
function monthlyQuotes(html,{city,name,parent},month,url) {
  const titles=[name,aliases[name]].filter(Boolean).flatMap(n=>[n,city+n]);
  if(!titles.some(n=>html.includes('<title>'+n+'房价查询_'))||
      !html.includes('href="https://fangjia.gotohui.com/fjdata-'+parent+'">'+city+'房价</a>'))
    throw Error('Wrong district or parent');
  const series=JSON.parse(html.match(/var chartDatasets = (\[.*?\]);/)?.[1]||'[]');
  const sale=series.find(x=>x.name==='二手房均价'&&x.unit==='元/㎡');
  if(!sale||sale.labels.length!==sale.data.length)return [];
  const period=[month].flat().find(m=>sale.labels.includes(m)&&Number(sale.data[sale.labels.indexOf(m)])>0);
  if(!period)return [];
  const index=sale.labels.indexOf(period);
  const price=Number(sale.data[index]);
  if(!(price>0&&Number.isFinite(price)))return [];
  return [{name,price,source:'gotohui',month:period,...(Array.isArray(month)?{historical:true}:{}),sourceUrl:url}];
}
module.exports={directory,additional,monthlyQuotes};
