// Offline checks for the published data. Do not execute a market payload to
// test it. Each line must be one fixed assignment with a JSON value.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {layerPath}=require('./paths');
const {grid}=require('../regions_spatial');
const {batch,context,rentalRecord,saleRecord,kinmen}=require('./reviewed');
const catalog=require('./catalog');
const month=/^\d{4}-(?:0[1-9]|1[0-2]|Q[1-4])$/;
const day=/^\d{4}-\d\d-\d\d$/;
function snapshot(region,file=layerPath('markets',region)) {
  const lines=fs.readFileSync(file,'utf8').trimEnd().split('\n');
  const layers=['GD_PRICES','GD_RENT','GD_FANG','GD_LISTINGS'];
  assert.equal(lines.length,layers.length);
  return layers.map((key,i)=>{
    const prefix='window.'+key+' = ';
    assert(lines[i].startsWith(prefix)&&lines[i].endsWith(';'),file+' '+key);
    return JSON.parse(lines[i].slice(prefix.length,-1));
  });
}
function positive(x,label){
  assert(Number.isFinite(x)&&x>0,label+' is absent or nonpositive');
}
function verifyPeriod(row,target,city){
  if(row.source==='reviewed'){
    assert.equal(target,batch.target);
    const name=row.name||row.distName;
    const expected=city==='泉州'&&name==='金门县'?kinmen()[row.name?'sale':'rent']:
      saleRecord(batch.sale.find(r=>r.city===city&&r.name===name));
    assert.deepEqual(row,expected);
    return;
  }
  assert.match(row.month,month);
  if(row.historical){
    const end=row.month.replace(/Q(\d)/,(_,n)=>String(Number(n)*3).padStart(2,'0'));
    assert(end<=target);
  } else assert.equal(row.month,target);
  if(row.rolling) {
    assert.match(row.fromMonth,month);
    assert(row.fromMonth<=target && row.dateRange>=1);
  }
  if(row.sourceUrl)assert.match(row.sourceUrl,/^https:\/\/(?:www\.creprice\.cn|m\.creprice\.cn|fangjia\.gotohui\.com)\//);
}
function verifyRegion(region){
  const [prices,rent,fang,listings]=snapshot(region);
  const cities=catalog.filter(c=>c.region===region);
  const stats={region,cities:cities.length,districts:0,sale:0,rent:0,both:0,historySale:0,historyRent:0,projects:0,areas:0,listings:0};
  const target=prices.meta.month;
  assert.match(target,/^\d{4}-(0[1-9]|1[012])$/);
  assert.equal(target,rent.meta.month);
  for(const layer of [prices,rent,fang,listings]){
    assert.deepEqual(Object.keys(layer.cities).sort(),cities.map(c=>c.city).sort());
  }
  global.window={};
  require(layerPath('regions',region));
  const geo=window.GD_GEO;
  for(const {city,adcode,code} of cities){
    const pc=prices.cities[city],rc=rent.cities[city],fc=fang.cities[city],rows=listings.cities[city];
    assert.equal(pc.adcode,adcode);
    assert.equal(fc.adcode,adcode);
    assert.equal(fc.code,code);
    positive(pc.avgPrice,city+' price');
    verifyPeriod(pc,target);
    positive(rc.city?.unitPrice,city+' rent');
    verifyPeriod(rc.city,target);
    for(const row of [...pc.districts,...pc.towns,...pc.communities]){
      positive(row.price,city+' '+row.name);
      verifyPeriod(row,target,city);
    }
    for(const row of Object.values(rc.districtsByName)){
      positive(row.unitPrice,city+' '+row.distName);
      verifyPeriod(row,target,city);
    }
    const features=geo.cities[adcode].features;
    const locate=grid(features);
    const zones=new Set(fc.commerces.map(z=>z.key));
    const projects=new Set();
    assert.equal(zones.size,fc.commerces.length);
    for(const x of fc.fangCommunities){
      assert(x.id&&!projects.has(x.id),city+' duplicate project '+x.id);
      projects.add(x.id);
      assert(zones.has(x.commerceKey));
      assert(x.districtGeoName && locate([x.lng,x.lat])?.name===x.districtGeoName,city+' misplaced '+x.name);
      assert.match(x.asOf,day);
      positive(x.price,city+' '+x.name);
    }
    for(const z of fc.commerces) {
      if(z.lng==null)assert.equal(z.lat,null);
      else assert.equal(locate([z.lng,z.lat])?.name,z.districtGeoName);
      assert.match(z.asOf,day);
    }
    if(fc.references){
      assert.equal(target,batch.target);
      assert.deepEqual(fc.references,context.filter(r=>r.city===city));
    }
    const checked=batch.rent.filter(r=>r.city===city).map(rentalRecord);
    const seen=new Set();
    for(const r of rows) {
      const url=new URL(r.url);
      assert.equal(url.protocol,'https:');
      if(r.reviewed){
        assert.equal(target,batch.target);
        const expected=checked.find(x=>x.id===r.id);
        assert(expected&&features.some(f=>f.properties.name===r.district));
        assert.deepEqual(r,JSON.parse(JSON.stringify(expected)));
      }else if(r.source==='安居客'){
        assert.equal(url.host,require('./alternate').domains[city]);
        assert.match(url.pathname,/^\/g?fangyuan\/\d+$/);
      }
      else assert(url.host==='zu.fang.com' && url.pathname.startsWith('/'+code+'/chuzu/'));
      const key=r.reviewed&&r.listingPage?r.id:r.url;
      assert(!seen.has(key));
      seen.add(key);
      assert.equal(r.mode,'整租');
      assert(r.area>=10&&r.area<=600&&r.price>=(r.reviewed?400:500)&&r.price<=150000);
      assert.equal(Number((r.price/r.area).toFixed(1)),r.sqm);
      assert.match(r.asOf,day);
      assert(!/[<>]|1[3-9]\d{9}/.test(r.title),'Check rental title');
    }
    assert.equal(fc.rent.filteredListings,rows.length);
    for(const [name,summary] of Object.entries(fc.rent.districtByName)){
      const local=rows.filter(r=>r.reviewed&&r.district===name);
      if(!local.length&&!summary?.reviewed)continue;
      assert(local.length&&summary.reviewed);
      assert.equal(local.length,checked.filter(r=>r.district===name).length);
      assert.deepEqual(summary,{...require('./build').stats(local),reviewed:true});
    }
    for(const r of rows.filter(r=>r.reviewed))assert(fc.rent.districtByName[r.district]?.reviewed);
    stats.projects+=projects.size;
    stats.areas+=zones.size;
    stats.listings+=rows.length;
    for(const {properties:{name}} of features){
      const d=fc.districts.find(x=>x.geoName===name);
      const listed=fc.rent.districtByCode[d?.code]||fc.rent.districtByName[name]||fc.rent.districtByName[d?.name];
      const priceRow=pc.districts.find(x=>x.name===name);
      const rental=rc.districtsByName[name];
      const sale=d?.price>0||priceRow?.price>0;
      const hasRent=listed?.samples>0||rental?.unitPrice>0;
      stats.districts++;
      if(sale)stats.sale++;
      if(hasRent)stats.rent++;
      if(sale&&hasRent)stats.both++;
      if(priceRow?.historical)stats.historySale++;
      if(rental?.historical)stats.historyRent++;
      if(require.main===module&&process.argv.includes('--gaps')&&(!sale||!hasRent)){
        console.log(city,name,!sale?'缺房价':'',!hasRent?'缺租金':'');
      }
    }
  }
  return stats;
}
module.exports={snapshot,verifyRegion};
if(require.main===module){
  const regions=[...new Set(catalog.map(c=>c.region))];
  const results=regions.map(verifyRegion);
  const sum={region:'合计'};
  for(const key of Object.keys(results[0]).slice(1))sum[key]=results.reduce((n,x)=>n+x[key],0);
  assert.equal(sum.cities,57);
  assert.equal(sum.districts,493);
  console.table([...results,sum]);
}
