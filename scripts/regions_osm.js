// Optional offline builder. See docs/regions.md for pinned extraction tools and attribution.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {topology}=require('topojson-server');
const {presimplify,simplify}=require('topojson-simplify');
const {quantize,feature}=require('../vendor/topojson-client-3.1.0.min.js');
const {gcj,grid,polys,inRing}=require('./regions_spatial');
const dir=path.resolve(__dirname,'../data/regions');
const cache=path.resolve(process.argv[2]||'/tmp/gd-region-assets');
const {sources,pbf}=require('./regions_sources');
function extract([name,hash]) {
  const input=pbf(cache,[name,hash]), mini=path.join(cache,name+'-mini.osm.pbf'),geo=path.join(cache,name+'-geo.json');
  if(!fs.existsSync(geo)) {
    execFileSync('osmium',['tags-filter','-t',input,'n/place=village,hamlet,neighbourhood','r/admin_level=8,10','w/name=*巷*','w/name=*胡同*','w/name=*弄*','-o',mini,'-O']);
    execFileSync('osmium',['export',mini,'-o',geo,'-f','geojson','-a','id,type','-O']);
  }
  return JSON.parse(fs.readFileSync(geo)).features;
}
// A single same-district OSM place is a location, never a polygon or a town estimate.
function locateUnmapped(name,directory,mapped,locate) {
  const src=path.join(cache,name+'.osm.pbf'),raw=path.join(cache,name+'-towns.osm.pbf');
  const geo=path.join(cache,name+'-towns.json');
  if(!fs.existsSync(geo)) {
    execFileSync('osmium',['tags-filter','-R',src,'n/place=town,suburb,township,quarter','n/amenity=townhall','-o',raw,'-O']);
    execFileSync('osmium',['export',raw,'-o',geo,'-f','geojson','-a','id,type','-O']);
  }
  const candidates=new Map();
  for(const {properties:t,geometry:g} of JSON.parse(fs.readFileSync(geo)).features) {
    if(g.type!=='Point'||t.historic==='yes'||t.abandoned==='yes')continue;
    const xy=gcj(g.coordinates),d=locate(xy);
    if(!d)continue;
    const name=(t['name:zh']||t.name||'').replace(/(人民政府|办事处)$/,'');
    const key=[d.city,d.name,name].join('|');
    if(!candidates.has(key)) candidates.set(key,[]);
    candidates.get(key).push({city:d.city,district:d.name,name,osm:t['@id'],xy,kind:t.amenity==='townhall'?'townhall':'town'});
  }
  const points={};
  for(const [city,district,title,code] of directory) {
    if(mapped.has(code))continue;
    const rows=candidates.get([city,district,title].join('|'))||[];
    const primary=rows.filter(r=>r.kind==='town');
    if(primary.length===1)points[code]=primary[0];
    else if(rows.length===1)points[code]=rows[0];
  }
  return points;
}
// Preserve shared arcs. Protect tiny closed rings from collapsing when simplifying.
function compress(rows,minArea) {
  const objects={};
  for(const f of rows) (objects[f.properties.city]??={type:'FeatureCollection',features:[]}).features.push(f);
  if(!rows.length)return {type:'Topology',objects:{},arcs:[]};
  const model=presimplify(topology(objects));
  for(const line of model.arcs) if(line.length>3&&line[0][0]===line.at(-1)[0]&&line[0][1]===line.at(-1)[1]) {
    for(const p of line.slice(1,-1).sort((a,b)=>b[2]-a[2]).slice(0,2)) p[2]=Infinity;
  }
  // Preserve narrow shared edges which otherwise produce three crossing rings in this snapshot.
  for(const o of Object.values(model.objects)) for (const f of o.geometries) {
    if([12041978,20107106,13507281].includes(f.properties.osmId)) {
      for(const id of f.arcs.flat(3))for(const p of model.arcs[id<0?~id:id]) p[2]=Infinity;
    }
  }
  return quantize(simplify(model,minArea),{scale:[1e-6,1e-6],translate:[0,0]});
}
function decode(layer) {
  return Object.values(layer.objects).flatMap(o=>feature(layer,o).features);
}
function vote(candidates,query,key) {
  const hits=new Map();
  for(const p of candidates) {
    const obj=query(p);
    if(obj) {
      const k=obj[key];
      hits.set(k,{n:(hits.get(k)?.n||0)+1,obj});
    }
  }
  const [a,b]=[...hits.values()].sort((x,y)=>y.n-x.n);
  return a && a.n>=candidates.length*.4 && a.n>(b?.n||0)?a.obj:null;
}
const kind=(name,sub)=>sub?(name.includes('社区')?'community':name.includes('村')?'village':'other'):
  (name.endsWith('街道')?'street':name.endsWith('镇')?'town':name.endsWith('乡')?'township':'other');
// Sample the polygon interior. Boundary vertices are often on the other side
// of a shared edge because the district outlines have lower resolution.
function samples(poly) {
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const [x,y] of poly[0]) {
    x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  const out=[];
  for(let i=0;i<17;i++) for(let j=0;j<17;j++) {
    const p=[x0+(x1-x0)*(i+0.5)/17,y0+(y1-y0)*(j+0.5)/17];
    if(inRing(p,poly[0])&&!poly.slice(1).some(h=>inRing(p,h)))out.push(p);
  }
  return out;
}
function ringSize(r) {
  return Math.abs(r.reduce((s,p,i)=>i?s+(p[0]-r[i-1][0])*(p[1]+r[i-1][1]):0,0));
}
function processRegion(code) {
  global.window={};
  require(path.join(dir,code+'.js'));
  const {GD_GEO:area,GD_DIRECTORY:towns}=window;
  const districts=[];
  for(const {properties:{adcode,short}} of area.province.features) {
    for(const f of area.cities[adcode].features) {
      Object.assign(f.properties,{city:short,cityID:adcode});
      districts.push(f);
    }
  }
  const locate=grid(districts), index=new Map(),ids=new Set();
  for(const row of towns) {
    const key=row[0]+'|'+row[1];
    if(!index.has(key))index.set(key,[]);
    index.get(key).push(row);
  }
  const raw=extract(sources[code]),admin=[],villages=[],points=[];
  for(const {properties:t,geometry:g} of raw) {
    const name=t['name:zh']||t.name,id=t['@id'];
    if(!name||t.historic==='yes'||t.abandoned==='yes')continue;
    if(g.type==='Point'||g.type==='LineString') {
      if(g.type==='LineString'&&(!t.highway||!/(巷|胡同|弄)/.test(name)))continue;
      const line=g.type==='LineString'?g.coordinates.map(gcj):null;
      const xy=line?line[Math.floor(line.length/2)]:gcj(g.coordinates);
      const d=locate(xy);
      if(d)points.push({name,osm:id,xy,kind:line?'lane':t.place,line,city:d.city,district:d.name});
      continue;
    }
    if(t['@type']!=='relation'||t.boundary!=='administrative'||!['8','10'].includes(t.admin_level))continue;
    const coords=polys(g).map(poly=>poly.map(ring=>ring.map(gcj)));
    const main=coords.reduce((a,b)=>ringSize(a[0])>ringSize(b[0])?a:b);
    const sample=samples(main);
    const sub=t.admin_level==='10';
    let d=vote(sample,locate,'adcode');
    if(!d && !sub) {
      // Island townships may extend far into the sea. Keep only verified
      // names/codes when a populated island provides enough land matches.
      const shore=sample.map(p=>locate(p)).filter(Boolean);
      const votes=vote(shore,x=>x,'adcode');
      if(votes&&shore.length>=2) {
        const known=index.get(votes.city+'|'+votes.name)||[];
        if(known.some(r=>r[2]===name||r[3]===t['ref:admin:CN:mca']))d=votes;
      }
    }
    if(!d)continue;
    const properties={adcode:d.cityID,adminLevel:t.admin_level,city:d.city,districtGeoName:d.name,kind:kind(name,sub),name,osmId:id};
    const f={type:'Feature',properties,geometry:{type:'MultiPolygon',coordinates:coords}};
    if(sub){ villages.push({f,sample}); continue; }
    const variants=new Set([name,t.official_name,t.alt_name,t['alt_name:zh']].filter(Boolean).flatMap(x=>x.split(';')));
    if(id===14187991 && name==='古美街道')variants.add('古美路街道');
    if(id===16798505 && name==='㮾梨街道')variants.add('榔梨街道');
    const choices=index.get(d.city+'|'+d.name)||[];
    const match=choices.find(x=>variants.has(x[2]))||choices.find(x=>x[3]===t['ref:admin:CN:mca']);
    // Do not import neighboring counties just because an outer edge overlaps a DataV border.
    if(!match&&t['ref:admin:CN:mca']&&!t['ref:admin:CN:mca'].startsWith(d.adcode)) continue;
    if(match&&!ids.has(match[3])) {
      ids.add(match[3]);
      properties.directoryCode=match[3];
      if(match[2]!==name)properties.directoryName=match[2];
    }
    admin.push(f);
  }
  const layer=compress(admin,8e-8),lookup=grid(decode(layer));
  for(const {f,sample} of villages) {
    const p=f.properties,st=vote(sample,xy=>lookup(xy,s=>s.city===p.city&&s.districtGeoName===p.districtGeoName),'osmId');
    if(st) Object.assign(p,{streetOsmId:st.osmId,streetName:st.name});
  }
  const subLayer=compress(villages.map(v=>v.f),2e-8);
  const keys=[],refs=new Map();
  const packed=points.map(p=>{
    const town=lookup(p.xy,t=>t.city===p.city&&t.districtGeoName===p.district)?.name;
    const key=[p.city,p.district,town||''].join('|');
    if(!refs.has(key)){refs.set(key,keys.length);keys.push(key.split('|'));}
    const xy=p.xy.map(v=>Math.round(v*1e6));
    const row=[refs.get(key),p.osm,p.name,p.kind,...xy];
    if(p.line)row.push(p.line.flatMap(([x,y])=>[Math.round(x*1e6)-xy[0],Math.round(y*1e6)-xy[1]]));
    return row;
  });
  let source='window.GD_STREETS = '+JSON.stringify(layer)+';\nwindow.GD_SUBCOMMUNITIES = '+JSON.stringify(subLayer)+';\n';
  source+='window.GD_GAZETTEER = ((keys,rows)=>({points:[],locations:rows.map(([k,osm,name,kind,x,y,d])=>{const [city,district,town]=keys[k];const p={city,district,town,osm,name,kind,xy:[x/1e6,y/1e6]};if(d){p.line=[];for(let i=0;i<d.length;i+=2)p.line.push([(x+d[i])/1e6,(y+d[i+1])/1e6]);}return p;})}))('+JSON.stringify(keys)+','+JSON.stringify(packed)+');\n';
  const townPoints=locateUnmapped(sources[code][0],towns,ids,locate);
  source+='window.GD_TOWN_POINTS = '+JSON.stringify(townPoints)+';\n';
  source+='window.GD_STREETS_PRICES = {};\nwindow.GD_SUBCOMMUNITIES_PRICES = {};\n';
  const out=path.join(dir,code+'_streets.js');
  fs.writeFileSync(out+'.tmp',source);
  fs.renameSync(out+'.tmp',out);
  console.log(code,admin.length,'boundaries,',ids.size,'matched,',Object.keys(townPoints).length,'town points,',villages.length,'community boundaries,',points.filter(x=>!x.line).length,'places,',points.filter(x=>x.line).length,'lanes,',Math.round(Buffer.byteLength(source)/1024),'KiB');
}
const target=process.argv.slice(3);
for(const code of target.length?target:Object.keys(sources))processRegion(code);
