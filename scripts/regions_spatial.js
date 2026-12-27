'use strict';
// All spatial joins use GCJ-02. Geofabrik points start in WGS84.
function gcj([lng,lat]) {
  const x=lng-105,y=lat-35,pi=Math.PI,rad=pi/180;
  const wave=(a,b,t)=>(a*Math.sin(t*pi)+b*Math.sin(t*pi/3))*2/3;
  const common=wave(20,20,6*x),z=Math.sqrt(Math.abs(x)),e=0.006693421622965943;
  const dy=-100+2*x+3*y+.2*y*y+.1*x*y+.2*z+common+wave(20,40,y)+(160*Math.sin(y*pi/12)+320*Math.sin(y*pi/30))*2/3;
  const dx=300+x+2*y+.1*x*x+.1*x*y+.1*z+common+wave(20,40,x)+(150*Math.sin(x*pi/12)+300*Math.sin(x*pi/30))*2/3;
  const m=1-e*Math.sin(lat*rad)**2;
  return [lng+dx*Math.sqrt(m)/(6378245*Math.cos(lat*rad)*rad),lat+dy*m**1.5/(6378245*(1-e)*rad)].map(n=>Math.round(n*1e6)/1e6);
}
function inRing([x,y],ring) {
  let hit=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
    const [a,b]=ring[i],[c,d]=ring[j];
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;
  }
  return hit;
}
const polys = g=>g.type==='Polygon'?[g.coordinates]:g.coordinates;
function grid(features) {
  const cells=new Map(),key=(a,b)=>a*10000+b;
  for(const {properties,geometry} of features) {
    for(const poly of polys(geometry)) {
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(const [x,y] of poly[0]) {
        minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
      }
      const entry={properties,poly,minX,minY,maxX,maxY};
      for(let a=Math.floor(minX*20);a<=Math.floor(maxX*20);a++)for(let b=Math.floor(minY*20);b<=Math.floor(maxY*20);b++) {
        const k=key(a,b);
        if(!cells.has(k))cells.set(k,[]);
        cells.get(k).push(entry);
      }
    }
  }
  return (p,filter=()=>true)=>{
    const [x,y]=p;
    for(const {properties,poly,minX,minY,maxX,maxY} of cells.get(key(Math.floor(x*20),Math.floor(y*20)))||[]) {
      if(x<minX||y<minY||x>maxX||y>maxY||!filter(properties)) continue;
      if(inRing(p,poly[0])&&!poly.slice(1).some(h=>inRing(p,h)))return properties;
    }
  };
}
module.exports={gcj,grid,polys,inRing};
