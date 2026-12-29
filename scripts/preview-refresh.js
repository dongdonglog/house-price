// All writes (including the original Guangdong refresh's "publish" step) stay
// inside a new private directory. No scheduler, admin DB or Git credentials.
'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {previousMonth,summarize,compare}=require('./refresh-report');
const root=path.resolve(__dirname,'..');

function prepare(work,collect){
  function copy(file,filter){
    fs.cpSync(path.join(root,file),path.join(work,file),{recursive:true,filter:src=>{
      if(fs.lstatSync(src).isSymbolicLink())throw Error('不复制符号链接 '+src);
      return !filter||filter(src);
    }});
  }
  for(const file of ['index.html','LICENSE','licenses','vendor','assets','scripts'])copy(file);
  for(const file of fs.readdirSync(path.join(root,'data'))){
    if((file.endsWith('.js')&&!file.startsWith('local_'))||['regions','markets'].includes(file))copy('data/'+file);
  }
  if(collect){
    for(const file of ['gdhouse','data/listings.json','data/geo.json','data/streets.json',
      'data/subcommunities.json','data/local_streets.json'])copy(file);
    copy('data/raw',src=>fs.statSync(src).isDirectory()||/\.(json|html)$/.test(src));
  }
}
function main(args){
  const [mode='--check',input]=args;
  if(!['--check','--fill','--markets','--collect','--replay'].includes(mode)||args.length>2||
     (mode==='--replay')!==Boolean(input))throw Error('支持 --check、--fill、--markets、--collect 或 --replay 缓存目录');
  if(input&&!fs.statSync(input).isDirectory())throw Error('找不到缓存目录');
  const work=fs.mkdtempSync(path.join(process.env.PREVIEW_ROOT||os.tmpdir(),'house-preview-'));
  const data=path.join(work,'data');
  const before=summarize(path.join(root,'data'));
  const monthly=mode==='--collect'||mode==='--markets';
  const target=monthly?previousMonth():Object.entries(before).find(([key])=>!key.startsWith('440000/'))[1].saleMonth;
  const report={mode,target,createdAt:new Date(),ok:false,before};
  const issues=path.join(work,'skipped.jsonl');
  const env={...process.env,TZ:'Asia/Shanghai',MONTH:target,
    MARKET_CACHE:input?path.resolve(input):path.join(work,'cache'),MARKET_ISSUES:issues};
  delete env.MARKET_STAGE;
  for(const name of ['LISHUI_HTML','ABA_HTML']){
    if(input)delete env[name];
    else if(env[name])env[name]=path.resolve(env[name]);
  }
  const run=(script,...params)=>{
    report.step=script;
    execFileSync(process.execPath,['scripts/'+script+'.js',...params],{cwd:work,env,stdio:'inherit'});
  };
  console.log('本地预览目录',work);
  try{
    prepare(work,mode==='--collect');
    if(monthly){
      if(mode==='--collect')run('refresh');
      for(const task of ['creprice','rentals','fang','districts','west'])run('markets/'+task);
      run('markets/rolling','--cities-only');
      for(const task of ['build','supplement','build','history','rolling','build'])run('markets/'+task);
    }else if(mode==='--fill'||mode==='--replay'){
      if(mode==='--fill'){
        run('markets/supplement');
        run('markets/history','--local-only');
      }
      const filled=path.join(work,'filled');
      run('markets/fill',filled);
      fs.cpSync(filled,path.join(data,'markets'),{recursive:true});
    }
    run('markets/verify');
    report.after=summarize(data);
    Object.assign(report,compare(before,report.after,target,mode==='--collect'));
    run('catalog','--check');
    run('regions_prices');
    run('regions_test');
    if(fs.existsSync(issues))report.problems.push('有请求失败，详见 skipped.jsonl');
    if(report.problems.length)throw Error(report.problems.slice(0,5).join('、'));
    run('site');
    report.ok=true;
    console.log('通过检查，78 个市州。补齐',report.filled.length,'项。仅预览，未发布。');
  }catch(error){
    report.error=error.message;
    throw error;
  }finally{
    if(fs.existsSync(issues))report.skipped=fs.readFileSync(issues,'utf8').trim().split('\n').length;
    fs.writeFileSync(path.join(work,'report.json'),JSON.stringify(report,null,2)+'\n');
  }
}
module.exports={prepare};
if(require.main===module){
  try{main(process.argv.slice(2))}catch(error){console.error(error.message);process.exitCode=1}
}
