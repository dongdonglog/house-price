// Incremental backfill. Only write a separate staging directory, even when
// using an incomplete cache. Do not replay an entire monthly refresh.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {read}=require('./cache');
const catalog=require('./catalog');
const {prior}=require('./history');
const {addMissingRent,stats}=require('./build');
const {applyReviewed}=require('./reviewed');
const {snapshot}=require('./verify');
const month=process.env.MONTH;
function fillSales(c,features,pc,fang){
  for(const {properties:{name}} of features){
    if(fang.districts.some(d=>d.geoName===name&&d.price>0))continue;
    const old=pc.districts.find(d=>d.name===name);
    if(old&&!old.historical)continue;
    const key=['gotohui',month,c.adcode,name].join('/');
    const row=read(key)?.data[0]||read('history/'+key)?.data[0];
    if(!row)continue;
    assert(row.name===name&&row.source==='gotohui'&&row.price>0);
    assert.match(row.sourceUrl,/^https:\/\/fangjia\.gotohui\.com\/fjdata-\d+$/);
    assert(row.historical?prior.includes(row.month):row.month===month);
    if(old&&old.month>=row.month)continue;
    if(old)pc.districts[pc.districts.indexOf(old)]=row;
    else pc.districts.push(row);
    console.log(c.city,name,row.month,row.price);
  }
}
function main(){
  assert(!process.env.MARKET_STAGE,'Read from the current snapshot only');
  const out=process.argv[2];
  assert(out&&process.env.MARKET_CACHE&&month,'Expected MONTH, MARKET_CACHE and new output directory');
  fs.mkdirSync(out);
  require('./alternate').importRentals();
  for(const region of new Set(catalog.map(c=>c.region))){
    global.window={};
    require('../../data/regions/'+region+'.js');
    const [prices,rent,fang,listings]=snapshot(region);
    assert.equal(prices.meta.month,month);
    for(const c of catalog.filter(c=>c.region===region)){
      const {features}=window.GD_GEO.cities[c.adcode];
      const fc=fang.cities[c.city];
      fillSales(c,features,prices.cities[c.city],fc);
      addMissingRent(c,features,rent.cities[c.city],fc,listings.cities[c.city]);
      applyReviewed(c,features,prices.cities[c.city],rent.cities[c.city],fc,listings.cities[c.city],stats,month);
      if(fc.listingFetchedAt>listings.meta.fetchedAt)listings.meta.fetchedAt=fc.listingFetchedAt;
    }
    const outData={GD_PRICES:prices,GD_RENT:rent,GD_FANG:fang,GD_LISTINGS:listings};
    fs.writeFileSync(path.join(out,region+'.js'),Object.entries(outData)
      .map(([k,v])=>'window.'+k+' = '+JSON.stringify(v)+';\n').join(''),{flag:'wx'});
  }
}
if(require.main===module)main();
module.exports={fillSales};
