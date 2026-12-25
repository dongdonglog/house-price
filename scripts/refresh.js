// Fetch into a disposable snapshot. Only validated city/source pairs reach the live data.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
process.chdir(root);
const binary = path.join(root,'gdhouse');
const read = f => JSON.parse(fs.readFileSync(f,'utf8'));
const live = read('data/listings.json').cities;
const cities = process.argv.length>2 ? [...new Set(process.argv.slice(2))] : Object.keys(live);
if (!cities.length || cities.some(c=>!Object.hasOwn(live,c))) throw Error('城市名无效');
const now = new Date();
const month = new Date(Date.UTC(now.getFullYear(),now.getMonth()-1,1)).toISOString().slice(0,7);
const tmp = fs.mkdtempSync('.refresh-');
const stage = path.resolve(tmp,'data');
const backup = path.resolve(tmp,'before');
const call = args=>execFileSync(binary,args,{cwd:tmp,timeout:240000,stdio:'inherit'});
const delay = ()=>new Promise(resolve=>setTimeout(resolve,2100));
let published=false;
const results=[];
const changed=new Set();
const copy = (from,to)=>{
  fs.mkdirSync(path.dirname(to),{recursive:true});
  fs.copyFileSync(from,to);
};
function restore(file) {
  const dst=path.join(stage,file);
  if(fs.existsSync('data/'+file)) copy('data/'+file,dst);
  else fs.rmSync(dst,{force:true});
}
async function fetchCity(city,source) {
  const old=read('data/raw/fang_rent/'+city+'.json');
  const pages=Math.max(1,...old.pagesDone);
  const listing=source==='listings';
  const units=source==='prices'?['district','town','ha']:['city','district'];
  const files=listing ? ['raw/fang_rent/'+city+'.json',...Array.from({length:pages},(_,i)=>'raw/fang_rent_pw_html/'+city+'__'+(i+1)+'.html')]
    : units.map(u=>'raw/'+(source==='prices'?'creprice':'creprice_rent')+'/'+city+'__'+u+'.json');
  try {
    call(['fetch','-source',source,'-city',city,'-month',month,'-pages',String(pages)]);
    if (listing) {
      const next=read(path.join(stage,files[0]));
      if(next.listings.length<old.listings.length*0.8 || next.pagesDone.length<old.pagesDone.length ||
        new Set(next.listings.map(x=>x.url)).size!==next.listings.length) throw Error('挂牌缺页、重复或减少超过 20%');
    } else {
      for (const file of files) {
        const next=read(path.join(stage,file));
        const prev=read('data/'+file);
        if(next.month!==month || prev.month>month || (!(next.response||next).rows?.length && (source!=='prices' || prev.rows?.length))) throw Error('缺少目标月份榜单');
      }
    }
    files.forEach(f=>changed.add(f));
    results.push({city,source,ok:true});
  } catch(e) {
    files.forEach(restore);
    results.push({city,source,ok:false,error:e.message});
    console.warn(city,source,'保留原缓存',e.message);
  }
}
function publish() {
  if(!changed.size) throw Error('本轮未获取有效数据');
  call(['update-prices']);
  const next=read(path.join(stage,'listings.json')).cities;
  for(const [city,rows] of Object.entries(live)) {
    if(!next[city] || next[city].length<rows.length*0.8) throw Error(city+' 有效整租样本骤降');
  }
  const places=fs.readFileSync(path.join(stage,'places.js'),'utf8');
  const {offers}=JSON.parse(places.slice(places.indexOf('{'),places.lastIndexOf('}')+1));
  fs.writeFileSync(path.join(stage,'raw/place_names.json'),JSON.stringify(Object.fromEntries(offers.map(o=>[o.url,o.name])),null,2)+'\n');
  changed.add('raw/place_names.json');
  for(const name of ['prices','rent','fang','listings','streets_prices','local_streets_prices','subcommunities_prices','places']){
    for(const ext of ['js','json']) if(fs.existsSync(path.join(stage,name+'.'+ext))) changed.add(name+'.'+ext);
  }
  const moved=[];
  try {
    for(const f of changed) {
      const dest='data/'+f;
      if(fs.existsSync(dest)) copy(dest,path.join(backup,f));
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.renameSync(path.join(stage,f),dest);
      moved.push(f);
    }
  } catch(e) {
    for(const f of moved.reverse()){
      const old=path.join(backup,f);
      if(fs.existsSync(old)) fs.renameSync(old,'data/'+f);
      else fs.rmSync('data/'+f);
    }
    throw e;
  }
  console.log('发布完成',results.filter(x=>x.ok).length,'组，整租',Object.values(next).flat().length);
}
(async()=>{
  try {
    fs.cpSync('data',stage,{recursive:true});
    fs.mkdirSync(path.join(stage,'raw/fang_rent_pw_html'),{recursive:true});
    for(const city of cities) for(const source of ['listings','rent','prices']) {
      if(results.length) await delay();
      await fetchCity(city,source);
    }
    publish();
    published=true;
    if(results.some(r=>!r.ok)) process.exitCode=2;
  } finally {
    fs.writeFileSync('refresh-report.json',JSON.stringify({time:new Date(),month,published,results},null,2));
    fs.rmSync(tmp,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e.message);process.exitCode=1});
