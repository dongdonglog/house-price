// Runs on an isolated database. Never reads the operator's login or changes the project snapshot.
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const net=require('node:net')
const {setTimeout:delay}=require('node:timers/promises')
const {areaRows}=require('./snapshot.cjs')
const base=fs.mkdtempSync(path.join(os.tmpdir(),'house-price-admin-test-'))
const pb=process.argv[2]
const args=['--dir',path.join(base,'db'),'--migrationsDir',path.join(__dirname,'pb_migrations'),
  '--hooksDir',path.join(__dirname,'pb_hooks'),'--dev=false','--automigrate=false','--hooksWatch=false']
const run=(...cmd)=>execFileSync(pb,[...args,...cmd],{stdio:'pipe'})
const read=f=>JSON.parse(fs.readFileSync(path.join(base,f),'utf8'))
const publish=()=>{run('export-markets');return read('publication.json')}
function sync(rows) {
  fs.writeFileSync(path.join(base,'snapshot.json'),JSON.stringify(rows))
  run('sync-markets')
}

async function main(){
  const gd=areaRows('440000')
  assert.equal(gd.filter(v=>v.city&&!v.district).length,21)
  const sample=gd.find(x=>x.city==='广州' && x.district==='天河区')
  assert.ok(sample.sale_ref>0 && sample.rent_ref>0)
  execFileSync(process.execPath,[path.join(__dirname,'io.cjs'),'setup',base])
  run('migrate','up')
  run('init-admin')
  sync([sample])
  const listener=net.createServer()
  listener.listen(0,'127.0.0.1')
  await once(listener,'listening')
  const host='127.0.0.1:'+listener.address().port
  listener.close()
  const root='http://'+host
  const proc=spawn(pb,[...args,'serve','--origins='+root,'--http='+host],{stdio:'ignore'})
  let site
  let token=''
  async function call(method,url,data,expected=200){
    const r=await fetch(root+'/api/collections/'+url,{method,headers:{authorization:token,'content-type':'application/json'},body:JSON.stringify(data)})
    assert.equal(r.status,expected,method+' '+url+' expected '+expected+' got '+r.status)
    return r.json()
  }
  try{
    for(let i=0;i<60;i++) {
      try{if((await fetch(root+'/api/health')).ok)break}catch{}
      await delay(80)
    }
    assert.equal((await fetch(root+'/_/')).status,200)
    await call('GET','area_prices/records',undefined,403)
    await call('GET','audit_log/records',undefined,403)
    await call('POST','users/records',{},403)
    const {email,password}=read('first-login.txt')
    token=(await call('POST','_superusers/auth-with-password',{identity:email,password})).token
    const row=(await call('GET','area_prices/records?filter='+encodeURIComponent('district="天河区"'))).items[0]
    const url='area_prices/records/'+row.id
    const edit=(patch,status)=>call('PATCH',url,patch,status)
    const proposal={sale:42999,status:'待审核',source:'测试样本',url:'https://example.org/'}
    await edit({...proposal,status:'已通过'},400)
    await edit({...proposal,city:'深圳'},400)
    await edit({...proposal,url:'https://example.org/?token=demo'},400)
    await edit({...proposal,sale:-1},400)
    await edit({...proposal,sale:0},400)
    await edit({...proposal,rent:1.234},400)
    await edit({...proposal,status:'草稿',note:'PRIVATE'})
    await edit(proposal)
    assert.deepEqual(publish(),[])
    if(process.argv[3]==='site') {
      site=await require('./test-site.cjs')(base,sample)
      await site.stage('baseline')
    }
    await edit({status:'已通过',sale:46000},400)
    await edit({status:'已通过'})
    const expected=[{city:'广州',district:'天河区',region:'440000',sale:42999,rent:null,month:sample.month,source:proposal.source,url:proposal.url}]
    assert.deepEqual(publish(),expected)
    await site?.stage('approved')
    sync([sample])
    assert.deepEqual(publish(),expected)
    await edit({status:'待审核',rent:35,sale:0})
    await edit({status:'已退回',note:'不通过'})
    assert.deepEqual(publish(),expected)
    await edit({status:'待审核'})
    await edit({status:'已通过'})
    assert.deepEqual(publish(),[{...expected[0],sale:null,rent:35}])
    await site?.stage('rent-only')
    await edit({status:'已撤回',note:'依据过期'})
    assert.deepEqual(publish(),[])
    await site?.stage('withdrawn')
    await call('DELETE',url,undefined,403)
    const audit=await call('GET','audit_log/records?sort=created')
    assert.equal(audit.totalItems,8)
    assert.ok(audit.items.every(x=>x.actor))
    await call('DELETE','audit_log/records/'+audit.items[0].id,undefined,403)
    await call('PATCH','audit_log/records/'+audit.items[0].id,{action:'修改'},403)
    sync([{...sample,month:'2031-11',snapshot_id:'other_month'}])
    await edit(proposal,400)
    console.log('PASS PocketBase login, search, validation, approval, audit, re-sync, export and withdrawal')
  } finally {
    await site?.close()
    if (proc.exitCode===null && proc.kill()) await once(proc,'exit')
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(base,{recursive:true,force:true}))
