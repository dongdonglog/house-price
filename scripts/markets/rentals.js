const {acquire,work}=require('./cache');
const cities=require('./catalog').filter(c=>process.argv.length<=2 || process.argv.slice(2).includes(c.city));
function text(s){return s.replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s+/g,' ').trim()}
function parse(page,c){
  const rows=[];
  for(const [block] of page.matchAll(/<dd[^>]*class="info rel"[^>]*>.*?<\/dd>/gs)){
    const info=text(block.match(/<p[^>]*class="font15[^"]*"[^>]*>(.*?)<\/p>/s)?.[1]||'');
    const path=block.match(/href="([^"]*chuzu\/[^"]+\.htm)"/)?.[1];
    if(!path || !info.includes('整租'))continue;
    const url=new URL(path,'https://zu.fang.com');
    if(url.host!=='zu.fang.com'||!url.pathname.startsWith('/'+c.code+'/chuzu/'))continue;
    const area=Number(info.match(/([\d.]+)\s*㎡/)?.[1]);
    const price=Number(block.match(/class="price"[^>]*>\s*([\d,]+)\s*</)?.[1]?.replaceAll(',',''));
    if(!(area>=10 && area<=600 && price>=500 && price<=150000 && price/area>=4 && price/area<=600))continue;
    const r={id:url.href,url:url.href,area,price,sqm:Number((price/area).toFixed(1)),mode:'整租',rooms:info.match(/\d+室(?:\d+厅)?/)?.[0]||'',district:'',districtCode:'',commerce:'',commerceKey:'',community:'',communityKey:''};
    for(const [,a,b,s] of block.matchAll(/href="[^"]*house-(a\d+)(?:-(b\d+))?[^"]*"[^>]*>(.*?)<\/a>/gs)){
      if(b){r.commerceKey=a+'-'+b;r.commerce=text(s)}
      else{r.districtCode=a;r.district=text(s)}
    }
    r.community=text(block.match(/house-xm\d+[^"]*"[^>]*>(.*?)<\/a>/s)?.[1]||'');
    if(r.community && r.commerceKey)r.communityKey=r.commerceKey+'|'+r.community.replace(/\s/g,'');
    r.title=[r.district,r.commerce,r.community,r.rooms,r.area+'㎡',r.price+'元'].filter(Boolean).join(' ');
    rows.push(r);
  }
  if(!rows.length && !page.includes('租房')) throw Error('Not a listing page');
  return rows;
}
async function main() {
  let active=cities;
  const pages=Number(process.env.PAGES||3);
  for(let p=1;p<=pages;p++){
    const next=[];
    await work(active,async c=>{
      const url='https://zu.fang.com/'+c.code+'/house/'+(p===1?'':'i3'+p+'/');
      const rows=await acquire('listings/'+c.code+'/'+p,url,s=>parse(s,c),1600);
      console.log(c.city,p,rows.length);
      if(rows.length>=38)next.push(c);
    },1);
    active=next;
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={parse};
