// Refresh the optional OSM joins after generating data/markets/*.js.
// Unlocated projects and higher-level fallback prices never enter these samples.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {feature}=require('../vendor/topojson-client-3.1.0.min.js');
const {grid}=require('./regions_spatial');
const root=path.resolve(__dirname,'../data');
const regions=['110000','310000','320000','330000','350000','430100','510000'];
const metrics=['sale','rentSqm','rentTotal'];
const numbers=()=>({sale:[],rentSqm:[],rentTotal:[]});
function median(a,key) {
  a.sort((x,y)=>x-y);
  const m=a.length>>1,v=a.length%2?a[m]:(a[m-1]+a[m])/2;
  const x=key==='rentSqm'?10:1;
  return Math.round(x*v)/x;
}
function aggregate(layer,models,sub) {
  const result={};
  for(const [city,collection] of Object.entries(layer.objects)) {
    const model=models[city],rows=feature(layer,collection).features;
    assert(model,city+' missing from market data');
    const lookup=grid(rows);
    const all=new Map(rows.map(f=>[f.properties.osmId,{
      project:numbers(), commerce:numbers(), projects:0, commerces:0, seen:new Set()
    }]));
    for (const source of sub?['project']:['project','commerce']) {
      const project=source==='project';
      for(const p of (project?model.fangCommunities:model.commerces)||[]) {
        if(!p.lng||!p.lat)continue;
        const district=p.districtGeoName||p.districtName;
        const hit=lookup([p.lng,p.lat],s=>s.districtGeoName===district);
        if(!hit)continue;
        const entry=all.get(hit.osmId),samples=entry[source];
        const key=source+'|'+(project?(p.id||p.name+'|'+p.commerceKey):p.key);
        if(entry.seen.has(key))continue;
        entry.seen.add(key);
        entry[project?'projects':'commerces']++;
        if(p.price>0)samples.sale.push(p.price);
        const rent=project?p.rent:model.rent?.commerceByKey?.[p.key];
        const trend=!project&&model.rent?.commerceTrendByKey?.[p.key];
        if(trend?.recentRent>0&&!(rent?.samples>=2)){
          samples.rentTotal.push(trend.recentRent);
          continue;
        }
        if(rent?.sqm>0)samples.rentSqm.push(rent.sqm);
        if(rent?.total>0)samples.rentTotal.push(rent.total);
      }
    }
    for(const [id,m] of all) {
      const stats=sub?{communityCount:m.projects,districtConflicts:0}:{commerceCount:m.commerces};
      for(const key of metrics) {
        const source=m.project[key].length>=5||sub?'project':'commerce';
        const samples=m[source][key];
        const valid=samples.length>=(source==='project'?5:1);
        stats[key]=valid?median(samples,key):null;
        stats[key+'Count']=samples.length;
        if(valid&&!sub)stats[key+'Source']=source;
      }
      assert(!result[id]);
      result[id]=stats;
    }
  }
  return result;
}
function refresh(code) {
  assert(regions.includes(code));
  const file=path.join(root,'regions',code+'_streets.js');
  global.window={};
  require(file);
  require(path.join(root,'markets',code+'.js'));
  const {GD_STREETS,GD_SUBCOMMUNITIES,GD_FANG}=window;
  const prices=aggregate(GD_STREETS,GD_FANG.cities,false);
  const communities=aggregate(GD_SUBCOMMUNITIES,GD_FANG.cities,true);
  const text=fs.readFileSync(file,'utf8');
  const start=text.indexOf('window.GD_STREETS_PRICES = ');
  assert(start>0);
  const output=text.slice(0,start)+'window.GD_STREETS_PRICES = '+JSON.stringify(prices)+';\nwindow.GD_SUBCOMMUNITIES_PRICES = '+JSON.stringify(communities)+';\n';
  if(text!==output){
    fs.writeFileSync(file+'.tmp',output);
    fs.renameSync(file+'.tmp',file);
  }
  const rows=Object.values(prices);
  console.log(code,rows.length,'streets,',rows.filter(x=>x.sale>0).length,'sale,',rows.filter(x=>x.rentSqm>0||x.rentTotal>0).length,'rent');
}
for(const code of process.argv.length>2?process.argv.slice(2):regions)refresh(code);
