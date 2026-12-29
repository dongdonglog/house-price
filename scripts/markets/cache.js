const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {setTimeout: delay} = require('node:timers/promises');
const dir = process.env.MARKET_CACHE || path.join(os.tmpdir(),'gd-markets');
function file(key) {return path.join(dir,key+'.json');}
function read(key) {
  const f=file(key);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f,'utf8')) : null;
}
function save(key,value) {
  const f=file(key); fs.mkdirSync(path.dirname(f),{recursive:true});
  fs.writeFileSync(f+'.tmp',JSON.stringify(value)); fs.renameSync(f+'.tmp',f);
}
let next=0;
let stopped=false;
async function acquire(key,url,parse,interval=500) {
  const cached=read(key);
  if(cached) return cached.data;
  if (stopped) throw Error('Stopped after access restriction');
  const when=Math.max(Date.now(),next); next=when+interval;
  await delay(when-Date.now());
  if (stopped) throw Error('Stopped after access restriction');
  try {
    const res=await fetch(url,{signal:AbortSignal.timeout(15000),headers:{'user-agent':'gd-house-price/1.0 (public market snapshot)'}});
    if([401,403,429].includes(res.status)) stopped=true;
    if (!res.ok) throw Error('HTTP '+res.status);
    const raw=await res.text();
    if (/^authcode\./.test(new URL(res.url).hostname) || /人机验证|authcodeForm|请输入验证码|访问过于频繁|验证中心|访问验证|验证码验证|fangue\/libs\/check|安全验证/.test(raw.slice(0,1000))) {
      stopped=true; throw Error('Access restriction');
    }
    const data=parse(raw);
    save(key,{url,at:new Date().toISOString(),data});
    return data;
  } catch(err) {
    if(process.env.MARKET_ISSUES){
      fs.appendFileSync(process.env.MARKET_ISSUES,JSON.stringify({key,error:err.message})+'\n');
    }
    if(stopped) throw err;
    console.warn('Skipped',key,err.message); return [];
  }
}
async function work(items,fn,limit=3) {
  let i=0;
  await Promise.all(Array.from({length:limit},async()=>{while(i<items.length) await fn(items[i++]);}));
}
module.exports={read,save,acquire,work};
