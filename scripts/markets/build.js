// Offline conversion into the four existing browser data layers. Read only the
// normalized cache, never HTML or a user's private local supplementary data.
const fs=require('node:fs');
const {layerPath,markets:output}=require('./paths');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const cities=require('./catalog');
const {read}=require('./cache');
const {quarter}=require('./history');
const {grid}=require('../regions_spatial');
const month=process.env.MONTH||'2026-11';
const regions=[...new Set(cities.map(c=>c.region))];
const round=(n,k=1)=>Number(n.toFixed(k));
const dateOf=stamp=>stamp ? new Date(Date.parse(stamp)+8*3600000).toISOString().slice(0,10) : undefined;
function normalize(name){
  return name?.trim().replace(/(畲族自治县|羌族自治县|彝族自治县|新区|区|市|县)$/,'')||'';
}
function districtFor(name,features,city){
  const exact=features.find(f=>f.properties.name===name);
  if(exact) return exact.properties.name;
  const alias={'南京/雨花':'雨花台','三明/沙县':'沙县区'}[city+'/'+name]||name;
  const match=features.filter(f=>normalize(f.properties.name)===normalize(alias));
  return match.length===1?match[0].properties.name:undefined;
}
function marker(row,fetchedAt){
  const x=row.px-.0065,y=row.py-.006;
  const p=Math.PI*3000/180;
  const z=Math.hypot(x,y)-.00002*Math.sin(y*p);
  const a=Math.atan2(y,x)-.000003*Math.cos(x*p);
  const valid=row.px>90&&row.px<125&&row.py>20&&row.py<45;
  return {name:row.name,asOf:dateOf(fetchedAt),price:row.price>0?row.price:null,lng:valid?round(z*Math.cos(a),6):null,lat:valid?round(z*Math.sin(a),6):null};
}
function median(numbers) {
  numbers.sort((a,b)=>a-b);
  const n=numbers.length;
  return (numbers[Math.floor((n-1)/2)]+numbers[Math.floor(n/2)])/2;
}
function stats(rows){
  if(!rows.length)return null;
  const source=[...new Set(rows.map(r=>r.source||'房天下'))].join('、');
  const asOf=rows.map(r=>r.asOf).sort().at(-1);
  return {samples:rows.length,total:Math.round(median(rows.map(r=>r.price))),sqm:round(median(rows.map(r=>r.price/r.area))),source,asOf};
}
function aggregate(rows,field){
  return Object.fromEntries(Object.entries(Object.groupBy(rows.filter(x=>x[field]),x=>x[field])).map(([k,l])=>[k,stats(l)]));
}
function ratio(n){return Number.isFinite(n)?(n>0?'+':'')+n+'%':null}
function rank(r,i) {
  return {name:r.haName||r.townName||r.distName,parent:r.haName||r.townName?r.distName:undefined,price:r.unitPrice,month:r.month,rank:i+1,mom:ratio(r.priceLink),yoy:ratio(r.priceLike),priceCount:r.priceCount,dateRange:r.dateRange};
}
function build(c,features){
  const {code,city,full,adcode}=c;
  const markers=read('map/'+code);
  const locate=grid(features);
  const resolveDistrict=(point,sourceName,sourceGeo)=>{
    const name=point.lng&&point.lat?locate([point.lng,point.lat])?.name:null;
    if(!name)return null;
    if(name===sourceGeo)return {districtName:sourceName,districtGeoName:name};
    // E.g. older commercial zones and former districts can straddle current
    // administrative boundaries. Preserve their names for source attribution.
    return {districtName:name,districtGeoName:name,sourceDistrictName:sourceName};
  };
  const price=(kind,level,period=month)=>read(['cre',period,code,kind,level].join('/'));
  const rolling=(kind,name)=>read(['rolling',month,city,kind,name].join('/'))?.data[0];
  const provinceFallback={阿坝:318,甘孜:319}[city];
  const other=provinceFallback&&read('west/'+month+'/'+provinceFallback);
  const citySale=price('sale','city');
  const avgPrice=citySale?.data[0]?.unitPrice||other?.data||null;
  const pc={short:city,full,adcode,directTownCity:false,avgPrice,
    avgBasis:citySale?.data.length?'city_rank':other?.data?'gotohui':null,month,
    sourceUrl:citySale?.data.length?citySale.url:other?.url,
    fetchedAt:citySale?.data.length?citySale.at:other?.at,
    districts:(price('sale','district')?.data||[]).map(rank),
    towns:(price('sale','town')?.data||[]).map(rank),
    communities:(price('sale','ha')?.data||[]).map(rank)};
  for(const {properties:{name}} of features){
    const supplement=read(['gotohui',month,adcode,name].join('/'))?.data?.[0];
    if(supplement && !pc.districts.some(r=>r.name===name))pc.districts.push(supplement);
  }
  const cp={city:price('rent','city')?.data[0]||rolling('rent',city)||null,districtsByName:Object.fromEntries((price('rent','district')?.data||[]).filter(x=>x.distName).map(x=>[x.distName,x]))};
  const all=[];
  let rentalAt='';
  for(let p=1;p<=100;p++){
    const rec=read('listings/'+code+'/'+p);
    if(!rec)break;
    all.push(...rec.data.map(l=>({...l,asOf:dateOf(rec.at)})));
    if(rec.at>rentalAt)rentalAt=rec.at;
  }
  if(!all.length && city==='阿坝'){
    const alt=read('west/aba');
    if(alt){ all.push(...alt.data.map(l=>({...l,asOf:dateOf(alt.at)}))); rentalAt=alt.at; }
  }
  const districtIndex=new Map((markers?.data||[]).map(d=>[d.key,d.name]));
  const standardize=row=>{
    const raw=districtIndex.get(row.districtCode)||row.district;
    row.district=districtFor(raw,features,city)||raw;
    row.title=[row.district,row.commerce===row.district?'':row.commerce,row.community,row.rooms,row.area+'㎡',row.price+'元'].filter(Boolean).join(' ');
    return row;
  };
  all.forEach(standardize);
  const cityRows=[...new Map(all.map(row=>[row.url,row])).values()];
  // Targeted searches for less-covered districts must not overweight those
  // districts when deriving an estimate for the city as a whole.
  for(const d of markers?.data||[]){
    const rec=read('district-pages/'+code+'/'+d.key);
    if(!rec?.data.length)continue;
    all.push(...rec.data.map(l=>standardize({...l,asOf:dateOf(rec.at)})));
    if(rec.at>rentalAt)rentalAt=rec.at;
  }
  const rows=[...new Map(all.map(row=>[row.url,row])).values()];
  const rent={city:stats(cityRows),rawListings:all.length,filteredListings:rows.length,districtByCode:aggregate(rows,'districtCode'),
    districtByName:aggregate(rows,'district'),commerceByKey:aggregate(rows,'commerceKey'),communityByKey:aggregate(rows,'communityKey'),
    commerceTrendByKey:{},mobileByDistrictName:{}};
  const fang={city,code,adcode,districts:[],commerces:[],fangCommunities:[],rent,
    listingSource:rows[0]?.source||'房天下',listingFetchedAt:rentalAt,fetchedAt:markers?.at};
  const seen=new Set();
  const zones=new Set();
  for(const d of markers?.data||[]){
    if(d.name.endsWith('周边')||['旅游地产','燕郊','其他','全宜宾'].includes(d.name))continue;
    const districtGeoName=districtFor(d.name,features,city);
    fang.districts.push({...marker(d,markers.at),code:d.key,geoName:districtGeoName});
    const zoneSet=read('map/'+code+'/'+d.key);
    for(const z of zoneSet?.data||[]){
      if(!z.key.startsWith(d.key+'-')||zones.has(z.key))continue;
      zones.add(z.key);
      const point=marker(z,zoneSet.at);
      const zoneDistrict=resolveDistrict(point,d.name,districtGeoName);
      // Missing/out-of-bounds coordinates should not create a spurious point.
      if(!zoneDistrict){point.lng=null;point.lat=null;}
      fang.commerces.push({...point,key:z.key,...(zoneDistrict||{districtName:d.name,districtGeoName})});
      const projects=read('map/'+code+'/'+d.key+'/'+z.key);
      for(const h of projects?.data||[]){
        if(!h.key || seen.has(h.key)||!h.name||!(h.price>0))continue;
        const m=marker(h,projects.at);
        const projectDistrict=resolveDistrict(m,d.name,districtGeoName);
        if(!projectDistrict)continue;
        const key=z.key+'|'+h.name.replace(/\s/g,'');
        seen.add(h.key);
        fang.fangCommunities.push({...m,id:h.key,...projectDistrict,commerceKey:z.key,
          commerceName:z.name,rent:rent.communityByKey[key]});
      }
    }
  }
  // Only fill gaps. A current district observation wins over an older rank.
  const salePrior=price('sale','district',quarter);
  const rentPrior=price('rent','district',quarter);
  if(!cp.city && (rent.city?.samples||0)<5) {
    const historic=price('rent','city',quarter)?.data[0];
    if(historic)cp.city={...historic,historical:true};
  }
  for(const {properties:{name}} of features) {
    const d=fang.districts.find(row=>row.geoName===name);
    if(!d?.price && !pc.districts.some(row=>row.name===name && row.price)) {
      const older=read(['history/gotohui',month,adcode,name].join('/'))?.data?.[0];
      const ranked=salePrior?.data.find(row=>row.distName===name);
      const end=quarter.slice(0,4)+'-'+String(Number(quarter.at(-1))*3).padStart(2,'0');
      const average=rolling('sale',name);
      if(average)pc.districts.push(average);
      else if(older && (!ranked||older.month>=end))pc.districts.push(older);
      else if(ranked)pc.districts.push({...rank(ranked,salePrior.data.indexOf(ranked)),sourceUrl:salePrior.url,historical:true});
    }
    const listings=rent.districtByCode[d?.code]||rent.districtByName[name]||rent.districtByName[d?.name];
    if(!cp.districtsByName[name] && (listings?.samples||0)<5) {
      const row=rentPrior?.data.find(x=>x.distName===name);
      const average=rolling('rent',name);
      if(average)cp.districtsByName[name]=average;
      else if(row&&!listings)cp.districtsByName[name]={...row,historical:true};
    }
  }
  addMissingRent(c,features,cp,fang,rows);
  require('./reviewed').applyReviewed(c,features,pc,cp,fang,rows,stats,month);
  return {pc,cp,fang,rows};
}
// District-only imports must not affect the citywide median.
function addMissingRent(c,features,cp,fang,rows){
  const rec=read('district-list/'+c.code);
  if(!rec)return;
  const asOf=dateOf(rec.at);
  if(asOf.slice(0,7)<month||Date.parse(rec.at)>Date.now())throw Error('Invalid rental capture date');
  const seen=new Set(rows.map(r=>r.url));
  const added=[];
  const rent=fang.rent;
  for(const r of rec.data){
    const district=districtFor(r.district,features,c.city);
    if(!district||seen.has(r.url)||cp.districtsByName[district])continue;
    const d=fang.districts.find(x=>x.geoName===district);
    if(rent.districtByName[district]||rent.districtByCode[d?.code])continue;
    seen.add(r.url);
    added.push({...r,district,asOf,districtDetail:true});
  }
  if(!added.length)return;
  rows.push(...added);
  rent.rawListings+=added.length;
  rent.filteredListings=rows.length;
  Object.assign(rent.districtByName,aggregate(added,'district'));
  Object.assign(rent.communityByKey,aggregate(added,'communityKey'));
  fang.listingFetchedAt=[fang.listingFetchedAt,rec.at].filter(Boolean).sort().at(-1);
  fang.listingSource=[...new Set(rows.map(r=>r.source||'房天下'))].join('、');
}
function regional(region){
  const context={window:{}};
  vm.runInNewContext(fs.readFileSync(layerPath('regions',region),'utf8'),context);
  const {GD_GEO}=context.window;
  const out={GD_PRICES:{cities:{},meta:{month,source:'中国房价行情、聚汇数据',unit:'元/㎡'}},GD_RENT:{cities:{},meta:{month,source:'中国房价行情',unit:'元/月/㎡'}},
    GD_FANG:{cities:{},meta:{source:'房天下',unit:'元/㎡'}},GD_LISTINGS:{cities:{},meta:{source:'房天下、安居客',unit:'元/月'}}};
  const counts={region,cities:0,prices:0,rents:0,districts:0,covered:0,projectCount:0,commercialAreas:0,listings:0};
  const dates=[];
  for(const c of cities.filter(c=>c.region===region)){
    const f=GD_GEO.cities[c.adcode].features;
    const {pc,cp,fang,rows}=build(c,f);
    assert.equal(GD_GEO.province.features.find(x=>x.properties.adcode===c.adcode)?.properties.short,c.city);
    out.GD_PRICES.cities[c.city]=pc;
    out.GD_RENT.cities[c.city]=cp;
    out.GD_FANG.cities[c.city]=fang;
    out.GD_LISTINGS.cities[c.city]=rows;
    counts.cities++;
    if(pc.avgPrice>0 || fang.districts.some(x=>x.price>0)) counts.prices++;
    if(cp.city || fang.rent.city)counts.rents++;
    counts.districts+=f.length;
    counts.covered+=f.filter(x=>fang.districts.some(d=>d.geoName===x.properties.name&&d.price>0)||pc.districts.some(d=>d.name===x.properties.name&&d.price>0)).length;
    counts.projectCount+=fang.fangCommunities.length;
    counts.commercialAreas+=fang.commerces.length;
    counts.listings+=rows.length;
    if(fang.listingFetchedAt)dates.push(fang.listingFetchedAt);
  }
  assert.equal(counts.prices,counts.cities,'Missing city sale price in '+region);
  assert.equal(counts.rents,counts.cities,'Missing city rent in '+region);
  const stamp=dates.sort().at(-1);
  out.GD_FANG.meta.fetchedAt=out.GD_LISTINGS.meta.fetchedAt=stamp;
  const script=Object.entries(out).map(([k,v])=>'window.'+k+' = '+JSON.stringify(v)+';\n').join('');
  return {script,counts:{...counts,date:dateOf(stamp)}};
}
module.exports={addMissingRent,stats};
if(require.main===module){
  const results=regions.map(regional);
  fs.mkdirSync(output,{recursive:true});
  for(const {script,counts} of results){
    const file=layerPath('markets',counts.region);
    fs.writeFileSync(file+'.tmp',script); fs.renameSync(file+'.tmp',file);
  }
  console.table(results.map(x=>x.counts));
}
