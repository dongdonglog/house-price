// The sandbox deliberately contains no raw files, private polygons or existing database.
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {chromium} = require('playwright-core')

module.exports = async function checkSite(base, sample) {
  const root=path.join(base,'sandbox')
  const repo=path.resolve(__dirname,'..')
  const original=fs.readFileSync(path.join(repo,'data/overrides.js'))
  fs.mkdirSync(root)
  for (const file of ['index.html','LICENSE','vendor','licenses','assets','package.json',
    'admin/io.cjs','admin/snapshot.cjs','scripts/site.js','data']) {
    fs.cpSync(path.join(repo,file),path.join(root,file),{
      recursive:true,
      filter:f=>!f.startsWith(path.join(repo,'data')+path.sep) ||
        (fs.statSync(f).isDirectory() ? ['regions','markets'].includes(path.basename(f)) :
          f.endsWith('.js')&&!path.basename(f).startsWith('local_'))
    })
  }
  const site=path.join(root,'dist')
  const pricesPath=path.join(site,'data/overrides.js')
  const build=()=>{
    execFileSync(process.execPath,['admin/io.cjs','export',base],{cwd:root})
    execFileSync(process.execPath,['scripts/site.js'],{cwd:root})
    assert(!fs.existsSync(path.join(site,'admin')))
    assert(!fs.existsSync(path.join(site,'data/local_streets.js')))
    assert(!fs.readFileSync(pricesPath,'utf8').includes('PRIVATE'))
    assert.deepEqual(fs.readFileSync(path.join(repo,'data/overrides.js')),original)
  }
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args:['--no-sandbox','--disable-dev-shm-usage']
  })
  const address=pathToFileURL(path.join(site,'index.html')).href
  async function load(query) {
    const p=await browser.newPage({viewport:{width:1440,height:1000}})
    await p.goto(address+'?'+query)
    await p.waitForFunction(()=>window.__gdMap?.cityList?.length>0,undefined,{timeout:15000})
    return p
  }
  async function districtPage() {
    const p=await load('district=440106')
    const data=await p.evaluate(()=>({
      sale:window.__gdMap.state.district.price,
      rent:window.__gdMap.rentForDistrict(window.__gdMap.state.cityData,window.__gdMap.state.district)?.sqm,
      name:window.__gdMap.state.district.name,
      text:document.getElementById('summaryCard').innerText,
      rows:window.GD_OVERRIDES.length
    }))
    await p.close()
    return data
  }
  async function check(region) {
    const p=await load('region='+region)
    const rows=await p.evaluate(()=>{
      const map=window.__gdMap
      return map.cityList.flatMap(c=>[
        [c.short,'',c.saleAvg,map.rentForCity(c)?.sqm],
        ...c.districts.map(d=>{
          const r=map.rentForDistrict(c,d)
          return [c.short,d.geoName||d.name,d.price,r?.fallback?0:r?.sqm]
        })
      ])
    })
    await p.close()
    return rows
  }
  return {
    async stage(name) {
      build()
      const output=await districtPage()
      assert.equal(output.name,sample.district)
      const approved=['approved','rent-only'].includes(name)
      assert.equal(output.rows,approved?1:0)
      assert.equal(output.rent,name==='rent-only'?35:sample.rent_ref)
      assert.equal(output.sale,name==='approved'?42999:sample.sale_ref)
      if(approved) {
        assert.match(output.text,/测试样本/)
      } else {
        assert.doesNotMatch(output.text,/测试样本/)
      }
      if(name==='baseline') {
        const baseline=require(path.join(root,'admin/snapshot.cjs')).snapshot()
        for (const code of new Set(baseline.map(r=>r.region_code))) {
          const backend=baseline.filter(r=>r.region_code===code && r.city)
          const actual=await check(code)
          assert.equal(actual.length,backend.length,code+' record count')
          for (const [city,district,value,rent] of actual) {
            const row=backend.find(r=>r.city===city && r.district===district)
            assert.equal(row?.sale_ref,value||0,code+' '+city+' '+district+' sale')
            assert.equal(row?.rent_ref,rent||0,code+' '+city+' '+district+' rent')
          }
        }
      }
      console.log('PASS static deployment '+name)
    },
    close:()=>browser.close()
  }
}
