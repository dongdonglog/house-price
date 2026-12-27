// Slugs from the China Real Estate Information's provincial directory
// https://www.creprice.cn/rank/ajaxProToCity.html.
const cities=require('./catalog');
const {acquire,work}=require('./cache');
const codes={北京:'bj',上海:'sh',长沙:'cs'};
const month=process.env.MONTH||'2026-11';
if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error('MONTH should be YYYY-MM');
for(const pair of ('常州:cz 淮安:ha 连云港:lyg 南京:nj 南通:nt 宿迁:sq 苏州:su 泰州:taizhoujs 无锡:wx 徐州:xz 盐城:yancheng 扬州:yz 镇江:zhenjiang 杭州:hz 湖州:huzhou 嘉兴:jx 金华:jh 丽水:ls 宁波:nb 衢州:quzhou 绍兴:sx 台州:tz 温州:wz 舟山:zs 福州:fz 龙岩:longyan 南平:np 宁德:nd 莆田:pt 泉州:qz 三明:sm 厦门:xm 漳州:zhangzhou 阿坝:ab 巴中:bazhong 成都:cd 达州:dazhou 德阳:deyang 甘孜:ganzi 广安:ga 广元:guangyuan 乐山:leshan 凉山:liangshan 泸州:luzhou 眉山:ms 绵阳:my 南充:nanchong 内江:neijiang 攀枝花:pzh 遂宁:sn 雅安:yaan 宜宾:yb 自贡:zg 资阳:ziyang').split(' ')) {
  const [name,key]=pair.split(':');
  codes[name]=key;
}
async function fetchPrices(c,ty,un,period=month) {
  const ci=codes[c.city];
  if(!ci)throw Error('Missing code for '+c.city);
  const quarter=period.match(/^(\d{4})-Q([1-4])$/);
  const dt=quarter?'quarter':'month';
  const mn=quarter?quarter[1]+'|'+quarter[2]:period;
  // The quarter selector sends 2026|3 and the response labels that quarter 2026-03.
  const label=quarter?quarter[1]+'-0'+quarter[2]:period;
  const params={di:'all',pi:c.pi,ci,dt,pt:11,ty,un,in:'Price',mn};
  const url='https://www.creprice.cn/rank/priceRank1.html?do=getList&parms='+encodeURIComponent(Buffer.from(JSON.stringify(params)).toString('base64'));
  const rows=await acquire(['cre',period,c.code,ty,un].join('/'),url,raw=>{
    const data=JSON.parse(raw);
    if(data.error||!Array.isArray(data.rows)||data.month!==label)throw Error(data.error?.detail||'No matching month');
    if(data.isAllow===false)return [];
    return data.rows.filter(x=>x.cityCode===ci && x.unitPrice>0)
      .map(x=>({cityCode:ci,cityName:x.cityName,month:period,distName:x.distName,distCode:x.distCode,townName:x.townName,haName:x.haName,unitPrice:x.unitPrice,priceCount:x.priceCount,priceLink:x.priceLink,priceLike:x.priceLike,dateRange:x.dateRange,lon:x.lon,lat:x.lat}));
  },650);
  console.log(period,c.city,ty,un,rows.length);
  return rows;
}
module.exports={fetchPrices,codes};
if(require.main===module)(async()=>{
  for(const [unit,types] of [['city',['sale','rent']],['district',['sale','rent']],['town',['sale']],['ha',['sale']]]) {
    await work(cities.flatMap(c=>types.map(t=>[c,t])),([c,ty])=>fetchPrices(c,ty,unit));
  }
})().catch(e=>{console.error(e); process.exitCode=1});
