// Selected road context near places and lanes, separate from the initial map payload.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {gcj}=require('./regions_spatial');
const {sources,pbf}=require('./regions_sources');
const root=path.resolve(__dirname,'../data/regions');
const cache=path.resolve(process.argv[2]||'/tmp/gd-region-assets');
const classes={
  primary:0,secondary:0,tertiary:0,unclassified:0,residential:0,living_street:0,
  pedestrian:0,service:2,footway:3,trunk:1,cycleway:3,path:3
};
function extract(source) {
  const input=pbf(cache,source),stem=path.join(cache,source[0]+'-roads');
  const small=stem+'.osm.pbf',seq=stem+'.seq';
  if(!fs.existsSync(seq)) {
    execFileSync('osmium',['tags-filter','-t',input,'w/highway='+Object.keys(classes).join(','),'-o',small,'-O']);
    execFileSync('osmium',['export',small,'-f','geojsonseq','-o',seq,'-O']);
  }
  return seq;
}
// Measure distance in 0.005-degree cells. Two rings of local roads around lanes
// take priority over outer references and low priority paths near villages.
const key=(a,b)=>a*10000+b;
function index(points) {
  const tiles=new Map();
  for(const p of points) {
    const [x,y]=p.xy.map(n=>Math.floor(n*200));
    for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++) {
      const tile=key(i+x,j+y);
      const priority=(p.line?0:p.kind==='town'||p.kind==='townhall'?1:2)+Math.max(Math.abs(i),Math.abs(j))*2;
      if((tiles.get(tile)??Infinity)>priority)tiles.set(tile,priority);
    }
  }
  return tiles;
}
// Douglas-Peucker in local degree units. Keep the endpoints of every way.
function simplify(line,tolerance) {
  if(line.length<3)return line;
  const keep=new Uint8Array(line.length),stack=[0,line.length-1];
  keep[0]=keep[line.length-1]=1;
  while(stack.length){
    const last=stack.pop(),first=stack.pop();
    const [x,y]=line[first],dx=line[last][0]-x,dy=line[last][1]-y;
    const len=dx*dx+dy*dy;
    let index=0,limit=tolerance*tolerance;
    for(let i=first+1;i<last;i++){
      const a=line[i][0]-x,b=line[i][1]-y;
      const t=len?Math.max(0,Math.min(1,(a*dx+b*dy)/len)):0;
      const distance=(a-dx*t)**2+(b-dy*t)**2;
      if(distance>limit){limit=distance;index=i;}
    }
    if(index){keep[index]=1;stack.push(first,index,index,last);}
  }
  return line.filter((_,i)=>keep[i]);
}
// Polyline-style signed deltas. Replace the backslash with > for JS literals.
function scalar(value) {
  let n=value<0?-2*value-1:2*value,text='';
  while(n>=32){text+=String.fromCharCode((n&31)+95);n>>>=5;}
  return text+(n===29?'>':String.fromCharCode(n+63));
}
function install(blocks) {
  function unpack(text) {
    const lines=[];
    let i=0,x=0,y=0;
    function read(){
      let n=0,shift=0,b;
      do {
        b=text.charCodeAt(i++)-63;
        if(b===-1)b=29;
        n|=(b&31)<<shift;
        shift+=5;
      } while(b>=32);
      return (n>>>1)^-(n&1);
    }
    while(i<text.length){
      let length=read();
      const line=[];
      while(length-->0)line.push([(x+=read())/1e5,(y+=read())/1e5]);
      lines.push(line);
    }
    return lines;
  }
  function nearby([x,y]){
    const result=[];
    for(const [west,south,east,north,data] of blocks){
      if(west>(x+.024)*1e5||east<(x-.024)*1e5||south>(y+.024)*1e5||north<(y-.024)*1e5)continue;
      for(const line of unpack(data))if(line.some(([a,b])=>Math.abs(x-a)<.024&&Math.abs(y-b)<.024))result.push(line);
    }
    return result;
  }
  window.GD_ROADS_NEAR=nearby;
  let all;
  Object.defineProperty(window,'GD_ROADS',{configurable:true,enumerable:true,
    get(){return all??=blocks.flatMap(b=>unpack(b[4]));}});
}
// Group close roads before packing. The map only needs chunks intersecting
// the current viewport and can leave the rest of the strip encoded.
function pack(sorted,count){
  const blocks=[],list=sorted.slice(0,count).sort((a,b)=>a.tile-b.tile||a.cell-b.cell);
  for(let i=0;i<count;i+=96){
    let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
    let x=0,y=0,text='';
    for(const row of list.slice(i,i+96)){
      west=Math.min(west,row.west);south=Math.min(south,row.south);
      east=Math.max(east,row.east);north=Math.max(north,row.north);
      text+=scalar(row.n)+scalar(row.x0-x)+scalar(row.y0-y)+row.body;
      x=row.x;y=row.y;
    }
    blocks.push([west,south,east,north,text]);
  }
  return JSON.stringify(blocks);
}
function build(code){
  global.window={};
  require(path.join(root,code+'_streets.js'));
  const points=window.GD_GAZETTEER.locations.concat(Object.values(window.GD_TOWN_POINTS));
  const tiles=index(points);
  const lines=[];
  const text=fs.readFileSync(extract(sources[code]),'utf8');
  for(let start=0,end;(end=text.indexOf('\n',start))!==-1;start=end+1) {
    const {geometry:g,properties:t}=JSON.parse(text.slice(start+1,end));
    if(g.type!=='LineString'||t.area==='yes'||!(t.highway in classes))continue;
    const road=g.coordinates.map(gcj);
    let rank=Infinity,cell;
    for(const [x,y] of road) {
      const k=key(Math.floor(x*200),Math.floor(y*200));
      const value=tiles.get(k);
      if(value<rank){rank=value;cell=k;}
    }
    if(!cell)continue;
    const simple=simplify(road,rank<3?0.000018:0.000052);
    let x,y,body='',n=0;
    let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
    for(const [lon,lat] of simple) {
      const a=Math.round(lon*1e5),b=Math.round(lat*1e5);
      if(x===a&&y===b)continue;
      west=Math.min(west,a);south=Math.min(south,b);
      east=Math.max(east,a);north=Math.max(north,b);
      if(n)body+=scalar(a-x)+scalar(b-y);
      x=a;y=b;n++;
    }
    if(n<2)continue;
    const tile=key(Math.floor(x/5000),Math.floor(y/5000));
    lines.push({cell,tile,west,south,east,north,priority:rank+classes[t.highway],x,y,
      x0:Math.round(simple[0][0]*1e5),y0:Math.round(simple[0][1]*1e5),body,n});
  }
  lines.sort((a,b)=>a.priority-b.priority||a.cell-b.cell);
  let count=lines.length,estimate=0;
  for(let i=0;i<lines.length;i++){
    estimate+=lines[i].body.length+6;
    if(estimate>5960000){count=i;break;}
  }
  let data=pack(lines,count);
  while(data.length>5960000){
    count=Math.floor(count*5930000/data.length);
    data=pack(lines,count);
  }
  const out=path.join(root,code+'_roads.js');
  const source='// © OpenStreetMap contributors (ODbL 1.0) · docs/regions.md\n('+install.toString()+')('+data+');\n';
  fs.writeFileSync(out+'.tmp',source);
  fs.renameSync(out+'.tmp',out);
  console.log(code,count,'of',lines.length,'roads',data.length,'bytes');
}
const target=process.argv.slice(3);
for(const code of target.length?target:Object.keys(sources))build(code);
