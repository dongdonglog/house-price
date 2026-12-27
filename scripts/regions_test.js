// Offline, public-snapshot checks. Does not require the original PBFs or a browser.
'use strict';
const assert=require('node:assert/strict');
const {feature}=require('../vendor/topojson-client-3.1.0.min.js');
const {grid,polys}=require('./regions_spatial');
// Per pinned release: cities, districts, town directory, matching polygons,
// extra town points, all street polygons, communities, place nodes, lane segments.
const expected={
  110000:[1,16,343,340,3,341,1,4835,1185],
  310000:[1,16,216,215,1,217,164,878,716],
  320000:[13,95,1237,887,302,919,2758,10244,2130],
  330000:[11,90,1366,735,597,746,173,24263,2071],
  350000:[9,84,1111,428,657,449,97,8078,502],
  430100:[1,9,170,170,0,171,7,316,135],
  510000:[21,183,3101,719,2314,792,374,17272,1267]
};
function check(g) {
  assert(['MultiPolygon','Polygon'].includes(g.type));
  for(const poly of polys(g))for(const r of poly){
    assert(r.length>=4);
    assert.deepEqual(r[0],r.at(-1));
    assert(r.every(([x,y])=>x>90&&x<130&&y>19&&y<45));
  }
}
function decode(layer) {
  return Object.values(layer.objects).flatMap(o=>feature(layer,o).features);
}
for(const [code,totals] of Object.entries(expected)) {
  global.window={};
  require('../data/regions/'+code+'.js');
  require('../data/regions/'+code+'_streets.js');
  require('../data/markets/'+code+'.js');
  const {GD_GEO:geo,GD_STREETS:s,GD_SUBCOMMUNITIES:v,GD_GAZETTEER:g,GD_DIRECTORY:ref,
    GD_STREETS_PRICES:p,GD_SUBCOMMUNITIES_PRICES:q,GD_FANG:market}=window;
  const districtNames=new Set(),districts=[];
  for(const f of geo.province.features) {
    const {short,adcode}=f.properties;
    assert.equal(+market.cities[short].adcode,adcode);
    check(f.geometry);
    for(const district of geo.cities[adcode].features){
      const dp=district.properties;
      check(district.geometry);
      assert(!districtNames.has(short+'|'+dp.name));
      districtNames.add(short+'|'+dp.name);
      districts.push({...district,properties:{...dp,city:short}});
    }
  }
  const names=new Map(ref.map(t=>[t[3],t]));
  assert.equal(names.size,ref.length);
  for(const [city,district] of ref) assert(districtNames.has(city+'|'+district));
  const streets=decode(s),subs=decode(v),seen=new Set();
  for(const [rows,prices,sub] of [[streets,p,false],[subs,q,true]]) {
    assert.equal(rows.length,Object.keys(prices).length);
    for(const f of rows){
      check(f.geometry);
      const {city,districtGeoName:d,osmId:id,directoryCode:key}=f.properties;
      assert(districtNames.has(city+'|'+d));
      if(key){
        assert(!seen.has(key)&&names.has(key));
        assert.deepEqual(names.get(key).slice(0,2),[city,d]);
        seen.add(key);
      }
      for(const k of ['sale','rentTotal','rentSqm']){
        const val=prices[id];
        assert(val);
        if(val[k]!=null){
          assert(val[k]>0);
          assert(val[k+'Count']>=(sub||val[k+'Source']==='project'?5:1));
        }
      }
    }
  }
  const streetAt=grid(streets),districtAt=grid(districts);
  for(const [id,point] of Object.entries(window.GD_TOWN_POINTS)) {
    assert(!seen.has(id));
    assert.deepEqual(names.get(id).slice(0,3),[point.city,point.district,point.name]);
    assert.equal(districtAt(point.xy,f=>f.city===point.city)?.name,point.district);
  }
  for(const pt of g.locations) {
    const match=f=>f.city===pt.city;
    assert.equal(districtAt(pt.xy,match)?.name,pt.district);
    if(pt.town)assert.equal(streetAt(pt.xy,f=>match(f)&&f.districtGeoName===pt.district)?.name,pt.town);
    if(pt.line) {
      assert(pt.line.length>1);
      assert.deepEqual(pt.xy,pt.line[Math.floor(pt.line.length/2)]);
    }
  }
  const lanes=g.locations.filter(pt=>pt.line).length;
  assert.deepEqual([geo.province.features.length,districts.length,ref.length,seen.size,
    Object.keys(window.GD_TOWN_POINTS).length,streets.length,subs.length,g.locations.length-lanes,lanes],totals);
  console.log(code,'PASS',streets.length,'streets',subs.length,'communities',g.locations.length,'place/road records');
}

// Verify the lazy nearby selector against a full scan, including the GCJ-02 coordinates.
const roadCounts={110000:227752,310000:150126,320000:395561,330000:242398,350000:173429,430100:20152,510000:97635};
function checkRoads(code,n) {
  global.window={};
  const base='../data/regions/'+code;
  delete require.cache[require.resolve(base+'_streets.js')];
  require(base+'_streets.js');
  const file=require.resolve(base+'_roads.js');
  assert(require('node:fs').statSync(file).size<6000000);
  require(file);
  const example=window.GD_GAZETTEER.locations.find(p=>p.line);
  const [x,y]=example.xy;
  const near=window.GD_ROADS_NEAR(example.xy);
  assert(near.length>0);
  const all=window.GD_ROADS;
  assert.equal(all.length,n);
  const matches=[];
  for(const road of all){
    assert(road.length>=2);
    let hit=false;
    for(const [a,b] of road) {
      assert(a>90&&a<130&&b>19&&b<45);
      if(Math.abs(x-a)<.024&&Math.abs(y-b)<.024)hit=true;
    }
    if(hit)matches.push(road);
  }
  assert.deepEqual(near,matches);
  console.log(code,'PASS',all.length,'roads,',near.length,'near',example.name);
}
for(const [code,n] of Object.entries(roadCounts))checkRoads(code,n);
