// Manually checked observations belong to a single snapshot. A later refresh
// must recheck the underlying pages before it can use any of these samples.
'use strict';
const assert=require('node:assert/strict');
const batch=require('./reviewed.json');
const hosts={
  淮安:'ha',温州:'wz',金华:'jh',台州:'yuhuan',丽水:'li',福州:'fz',三明:'sm',漳州:'zhang',南平:'np',龙岩:'long',宁德:'nd',
  成都:'cd',攀枝花:'pzh',泸州:'lu',德阳:'de',绵阳:'my',乐山:'le',眉山:'ms',宜宾:'yb',达州:'dzh',雅安:'ya',甘孜:'gaz',凉山:'liang',广元:'guangyuan',阿坝:'ab'
};
const saleType={community:'小区报价',street:'商圈挂牌均价',asking:'二手房挂牌',project:'新盘报价',new:'新房均价',resale:'二手房均价'};
function validateUrl(url){
  const u=new URL(url);
  assert(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(!u.search||u.hostname==='sm.zu.anjuke.com'&&[...u.searchParams.keys()].join(',')==='kw'));
  return u.hostname;
}
function isCurrent(r){
  assert.match(r.month,/^\d{4}-(0[1-9]|1[0-2])$/);
  const m=new Date(batch.target+'-01T00:00Z');
  m.setUTCMonth(m.getUTCMonth()-5);
  return r.month>=m.toISOString().slice(0,7)&&r.month<=batch.checked.slice(0,7);
}
function saleRecord(r){
  const host=validateUrl(r.url);
  const sourceName=host==='www.oweidata.com'?'鸥维数据':host==='m.fang.com'?'房天下':host==='mfang.58.com'?'58爱房':
    host.endsWith('.anjuke.com')?'安居客':null;
  assert(sourceName&&Object.hasOwn(saleType,r.mode)&&isCurrent(r));
  const samples=r.samples||[];
  const prices=samples.map(([label,price])=>{
    assert(label&&!/[<>]|\d{7,}/.test(label)&&Number.isFinite(price)&&price>0);
    return price;
  }).sort((a,b)=>a-b);
  assert.equal(new Set(samples.map(([n])=>n)).size,samples.length);
  const mid=Math.floor(prices.length/2);
  const price=r.mode==='resale'?r.price:Math.round((prices[mid]+prices[Math.ceil(prices.length/2)-1])/2);
  assert(Number.isFinite(price)&&price>0);
  const method=saleType[r.mode]+(prices.length>1?'中位数':'');
  const count=prices.length&&!['new','street'].includes(r.mode)?prices.length+(r.mode==='asking'?'套':'个'):'';
  return {name:r.name,price,month:r.month,source:'reviewed',sourceUrl:r.url,checked:batch.checked,
    sourceLabel:sourceName+' · '+count+method,method:r.mode,samples,historical:r.month<batch.target};
}
function rentalRecord(r){
  const host=validateUrl(r.url);
  const ajk=host===hosts[r.city]+'.zu.anjuke.com';
  const local58={凉山:'liangshan',泸州:'luzhou',宜宾:'yb',雅安:'ya'}[r.city];
  assert(ajk||local58&&host===local58+'.58.com',r.url);
  const lowRent=r.city==='雅安'&&r.name==='宝兴县'&&[45,80].includes(r.area)
    &&r.url==='https://ya.58.com/zfjh/zufang-375-baoxingxian/'&&r.price===400;
  assert(Number.isFinite(r.area)&&Number.isFinite(r.price));
  assert(isCurrent(r)&&r.area>=10&&r.area<=600&&(lowRent||r.price>=500)&&r.price<=150000);
  assert(r.price/r.area>=4&&r.price/r.area<=600);
  assert(r.label&&!/[<>]|\d{7,}/.test(r.label));
  if(r.updated)assert(r.updated.slice(0,7)===r.month&&r.updated<=batch.checked&&
    new Date(r.updated).toISOString().slice(0,10)===r.updated);
  const source=ajk?'安居客':'58同城';
  const direct=/\/g?fangyuan\/\d+$|\/zufang\/\d+x\.shtml$/.test(r.url);
  return {id:direct?r.url:[r.url,r.name,r.area,r.price].join('|'),url:r.url,source,
    mode:'整租',district:r.name,districtDetail:true,price:r.price,area:r.area,sqm:+(r.price/r.area).toFixed(1),
    title:[r.name,r.label,r.area+'㎡',r.price+'元/月'].join(' '),asOf:batch.checked,
    reviewed:true,updated:r.updated,observed:r.month,listingPage:!direct};
}
// Source unit is NTD per ping. Midpoint of Bank of Taiwan's 2026-11-30
// posted CNY spot rates, applied consistently to both historical series.
function kinmen(){
  const rate=(4.927+4.977)/2;
  const convert=value=>value*0.3025/rate;
  const common={source:'reviewed',checked:batch.checked,historical:true,rolling:true,
    conversion:'1 ㎡ = 0.3025 坪，1 元人民币 ≈ '+rate+' 新台币（2026-11-30 即期买卖中间值）',
    fxUrl:'https://rate.bot.com.tw/xrt/quote/2026-11/CNY?Lang=zh-TW'};
  return {
    sale:{...common,name:'金门县',price:Math.round(convert(224000)),method:'registered',priceCount:84,
      fromMonth:'2025-07',month:'2026-09',dateRange:15,sourceLabel:'住宅成交单价中位数 · 84 笔 · 人民币折算',
      original:'22.4 万新台币/坪',sourceUrl:'https://newarale.tw/kinmen/'},
    rent:{...common,cityName:'泉州',distName:'金门县',unitPrice:+convert(385).toFixed(1),
      fromMonth:'2024-11',month:'2026-10',dateRange:24,sourceLabel:'整层住宅租金中位数 · 人民币折算',
      original:'385 新台币/月/坪',sourceUrl:'https://shijiacha.com/rent/'}
  };
}
// Appraisals, negotiated court values and listings with unknown area are not
// comparable with market unit prices. Keep them out of rankings and estimates.
const context=[
  {city:'甘孜',name:'新龙县',kind:'sale',month:'2026-09',label:'如龙镇一套住宅的法拍评估价',amount:361375.38,area:93.09,
    url:'https://m.fang.com/fapai/ganzi/out_12669146.html'},
  {city:'甘孜',name:'得荣县',kind:'sale',month:'2026-12',label:'河东上街一栋自建住宅的法拍议价',amount:4997200,area:1189.8,
    url:'https://m.fang.com/fapai/ganzi/out_13092636.html'},
  {city:'凉山',name:'雷波县',kind:'rent',month:'2026-10',label:'西操场两室一厅年租挂牌',amount:8000,
    url:'https://xcx.guitucy.com/plugin.php?id=tom_tcpc&site=1&mod=info&xxid=97738'}
];
function applyReviewed(c,features,pc,cp,fang,rows,stats,month){
  if(batch.target!==month)return;
  const rent=fang.rent;
  const extras=context.filter(r=>r.city===c.city&&features.some(f=>f.properties.name===r.name));
  if(extras.length)fang.references=extras;
  for(const {properties:{name}} of features){
    const d=fang.districts.find(d=>d.geoName===name);
    const local=r=>r.city===c.city&&r.name===name;
    const island=c.city==='泉州'&&name==='金门县';
    if(!d?.price&&!pc.districts.some(x=>x.name===name&&x.price)){
      const quote=batch.sale.find(local);
      if(island)pc.districts.push(kinmen().sale);
      else if(quote)pc.districts.push(saleRecord(quote));
    }
    if(cp.districtsByName[name]||rent.districtByName[name]||rent.districtByCode[d?.code]||rent.districtByName[d?.name])continue;
    if(island){cp.districtsByName[name]=kinmen().rent;continue}
    const added=batch.rent.filter(local).map(rentalRecord);
    if(!added.length)continue;
    const keys=new Set(rows.map(x=>x.id));
    for(const r of added){
      assert(!keys.has(r.id),'Duplicate rental '+r.id);
      keys.add(r.id);
    }
    // Never feed a hand-selected county sample into the city median.
    rent.districtByName[name]={...stats(added),reviewed:true};
    rows.push(...added);
    rent.rawListings+=added.length;
    rent.filteredListings=rows.length;
    fang.listingSource=[...new Set(rows.map(x=>x.source||'房天下'))].join('、');
  }
}
module.exports={batch,context,applyReviewed,rentalRecord,saleRecord,kinmen};
