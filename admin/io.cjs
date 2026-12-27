'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const {snapshot}=require('./snapshot.cjs')
const [command,base]=process.argv.slice(2)
const local = f => path.join(base,f)
if (command==='setup') {
  const email='admin@house-price.local'
  const password=randomBytes(24).toString('base64url')
  if(!fs.existsSync(local('first-login.txt'))) fs.writeFileSync(local('first-login.txt'),JSON.stringify({email,password},null,2)+'\n',{flag:'wx',mode:0o600})
} else if (command==='sync') {
  fs.writeFileSync(local('snapshot.json'),JSON.stringify(snapshot()))
} else if (command==='export') {
  const rows=JSON.parse(fs.readFileSync(local('publication.json'),'utf8'))
  const file=path.join(__dirname,'../data/overrides.js')
  const out=JSON.stringify(rows,null,2).replaceAll('<','\\u003c')
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,'window.GD_OVERRIDES = '+out+';\n',{flag:'wx'})
  fs.renameSync(tmp,file)
  console.log('已导出 '+rows.length+' 项有效修正到 data/overrides.js。请检查差异后再发布。')
} else throw Error('未知操作')
