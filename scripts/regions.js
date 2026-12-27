// Generate browser assets for the seven additional regions. Keep raw inputs outside the repository.
'use strict';
const fs = require('node:fs');
const clipping = require('../vendor/polygon-clipping-0.15.7.min.js');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const cache = path.resolve(process.argv[2] || '/tmp/gd-region-assets');
const destination = path.resolve(__dirname, '../data/regions');
const archive = 'https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov/releases/download/2025.251231.260403/ok_data_level3-4.csv.7z';
const csv = path.join(cache,'ok_data_level4.csv');
const specs = {110000:1,310000:1,320000:13,330000:11,350000:9,430100:1,510000:21};
const aliases = {513200:'阿坝',513300:'甘孜',513400:'凉山'};
const sha256 = data => createHash('sha256').update(data).digest('hex');
fs.mkdirSync(cache,{recursive:true});
fs.mkdirSync(destination,{recursive:true});
function download(url, target) {
  if (fs.existsSync(target)) return;
  execFileSync('curl',['--fail','--silent','--show-error','--location','--retry','2','--max-time','60',url,'-o',target+'.part']);
  fs.renameSync(target+'.part',target);
}
if (!fs.existsSync(csv)) {
  const file = path.join(cache,'area.7z');
  download(archive,file);
  assert.equal(sha256(fs.readFileSync(file)),'0b181b4105c32b2631b1c8c8654859f10684c3748b188ebe08f342291dec1169');
  execFileSync('7z',['x','-y','-o'+cache,file,'ok_data_level4.csv']);
}
const directory = fs.readFileSync(csv);
assert.equal(sha256(directory),'2bdaeef67fd6e4ade5aa8fba6b5fd2e72f140bb5691da7c42b67d32fe35e1001');
const rows = directory.toString().trim().split(/\r?\n/).slice(1).map(line=>line.replaceAll('"','').split(','));
const byID = new Map(rows.map(r=>[r[0],r]));
function collection(code, level, full=true) {
  const name=code+(full?'_full':'')+'.json',file=path.join(cache,name);
  download('https://geo.datav.aliyun.com/areas_v3/bound/'+name,file);
  const source=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(source.type,'FeatureCollection');
  assert(source.features.length>0);
  return {type:source.type,features:source.features.map(feature=>{
    const {name,adcode,center,centroid}=feature.properties;
    const properties={name,adcode,center,centroid,level};
    assert(Number.isInteger(adcode) && name && center.length===2 && center.every(Number.isFinite));
    if (level==='city') properties.short=aliases[adcode]||name.replace(/市$/,'');
    const shape=feature.geometry;
    assert(['Polygon','MultiPolygon'].includes(shape.type));
    for (const poly of shape.type==='MultiPolygon'?shape.coordinates:[shape.coordinates]) {
      for (const ring of poly) {
        assert(ring.length>=4);
        assert.deepEqual(ring[0],ring.at(-1));
        assert(ring.every(([x,y])=>x>90&&x<130&&y>19&&y<45));
      }
    }
    // GeoAtlas sometimes returns a coastline that touches or crosses itself.
    // Resolve the crossings once, before district clipping and point-in-polygon joins.
    const normalized=clipping.union(shape.coordinates);
    assert(normalized.length>0,name);
    return {type:'Feature',properties,geometry:normalized.length===1?
      {type:'Polygon',coordinates:normalized[0]}:{type:'MultiPolygon',coordinates:normalized}};
  })};
}
const districtIDs=new Set();
for (const [region,count] of Object.entries(specs)) {
  const province = collection(region,'city',count>1);
  assert.equal(province.features.length,count);
  const cities={},directory=[];
  for(const {properties:{adcode,short}} of province.features) {
    const city = cities[adcode]=collection(adcode,'district');
    const parents=rows.filter(r=>r[2]==='2' && r[1]===({110000:'1101',310000:'3101'}[adcode]||String(adcode).slice(0,4)));
    assert.equal(parents.length,city.features.length,short);
    const districtNames = new Map();
    for (const {properties:p} of city.features) {
      // A few DataV features still use the pre-merger code. Require same city AND full name.
      const matches=parents.filter(r=>r[7]===p.name);
      assert.equal(matches.length,1,short+' '+p.name);
      const id=matches[0][0];
      if(+id!==p.adcode) { p.sourceAdcode=p.adcode; p.adcode=+id; }
      assert(!districtIDs.has(id));
      districtIDs.add(id);
      districtNames.set(id,p.name);
    }
    for(const r of rows) {
      if(r[2]!=='3'||!districtNames.has(r[1]))continue;
      assert(byID.has(r[1]) && /^\d{9}$/.test(r[0]));
      directory.push([short,districtNames.get(r[1]),r[7],r[0]]);
    }
  }
  const output='window.GD_GEO = '+JSON.stringify({province,cities})+';\nwindow.GD_DIRECTORY = '+JSON.stringify(directory)+';\n';
  assert.equal(new Set(directory.map(x=>x[3])).size,directory.length);
  fs.writeFileSync(path.join(destination,region+'.js'),output);
  console.log(region,count,'cities,',Object.values(cities).reduce((a,v)=>a+v.features.length,0),'districts,',directory.length,'towns');
}
assert.equal(districtIDs.size,493);
