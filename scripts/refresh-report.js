// Read the public layers as JSON, without evaluating a collected payload.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {snapshot}=require('./markets/verify');

function previousMonth(date=new Date()){
  const now=new Date(date.getTime()+8*3600000);
  return new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1)).toISOString().slice(0,7);
}
function layer(data,key,file=key.toLowerCase()){
  const prefix='window.'+key+' = ';
  const text=fs.readFileSync(path.join(data,file+'.js'),'utf8').trim();
  assert(text.startsWith(prefix)&&text.endsWith(';'),file);
  return JSON.parse(text.slice(prefix.length,-1));
}
function summarize(data){
  const catalog=layer(data,'HOUSE_CATALOG','catalog');
  const cities={};
  for(const [region,places] of Object.entries(catalog)){
    const gd=region==='440000';
    const [sale,rent,fang,listings]=gd?
      ['prices','rent','fang','listings'].map(k=>layer(data,'GD_'+k.toUpperCase(),k)):
      snapshot(region,path.join(data,'markets',region+'.js'));
    for(const group of [sale,rent,fang,listings])assert.deepEqual(Object.keys(group.cities).sort(),Object.keys(places).sort());
    for(const [city,areas] of Object.entries(places)){
      const pc=sale.cities[city],rc=rent.cities[city],fc=fang.cities[city];
      const key=region+'/'+city;
      assert(pc.month===sale.meta.month&&pc.avgPrice>0&&rc.city?.unitPrice>0,key+' 缺市级数据');
      const gaps=[];
      // Guangdong has a separate district/market-zone model including direct-admin towns.
      if(!gd)for(const [name] of areas){
        const d=fc.districts.find(x=>x.geoName===name);
        const local=pc.districts.find(x=>x.name===name);
        const samples=fc.rent.districtByCode[d?.code]||fc.rent.districtByName[name]||fc.rent.districtByName[d?.name];
        if(!d?.price&&!local?.price)gaps.push(name+'/售价');
        if(!rc.districtsByName[name]?.unitPrice&&!samples?.samples)gaps.push(name+'/租金');
      }
      cities[key]={sale:pc.avgPrice,rent:rc.city.unitPrice,saleMonth:pc.month,rentMonth:rc.city.month,
        projects:fc.fangCommunities.length,listings:listings.cities[city].length,gaps};
    }
  }
  assert.equal(Object.keys(cities).length,78);
  return cities;
}
function compare(before,after,target,includeGuangdong=true){
  const problems=[],filled=[];
  for(const [city,old] of Object.entries(before)){
    const next=after[city];
    if(!next){problems.push(city+' 缺失');continue}
    const expected=!includeGuangdong&&city.startsWith('440000/')?old.saleMonth:target;
    for(const field of ['saleMonth','rentMonth']){
      if(next[field]!==expected||next[field]<old[field])problems.push(city+' '+field+' '+next[field]);
    }
    for(const field of ['projects','listings']){
      if(next[field]<old[field]*0.8)problems.push(city+' '+field+' 样本减少超过 20%');
    }
    for(const key of next.gaps)if(!old.gaps.includes(key))problems.push(city+'/'+key+' 缺失');
    for(const key of old.gaps)if(!next.gaps.includes(key))filled.push(city+'/'+key);
  }
  return {problems,filled};
}
module.exports={previousMonth,summarize,compare};
