'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const data = path.resolve(__dirname,'../data')
const regions = {
  110000:'北京', 310000:'上海', 320000:'江苏', 330000:'浙江',
  350000:'福建', 430100:'长沙', 440000:'广东', 510000:'四川'
}

// Parse JSON assignments. Never execute snapshot JavaScript in the admin process.
function read(file, ...names) {
  const input = fs.readFileSync(path.join(data,file), 'utf8')
  return names.map(name => {
    const match = input.match(new RegExp('^\\s*window\\.'+name+'\\s*=\\s*([^\\n]+?);?\\s*$','m'))
    if (!match) throw Error(file+' 没有数据 '+name)
    return JSON.parse(match[1])
  })
}

const key = name => (name || '').trim().replace(/^(广东省|市辖区)/,'')
  .replace(/(街道办事处|街道|民族乡|镇|乡|新区|区|市|县){1,3}$/,'')
function avg(values) {
  const present=values.filter(n=>n>0)
  return present.length ? Math.round(present.reduce((a,b)=>a+b,0)/present.length) : 0
}

function areaRows(code) {
  const gd = code === '440000'
  const [geo] = read(gd ? 'geo.js' : 'regions/'+code+'.js','GD_GEO')
  const [prices,fang,rent] = gd
    ? [read('prices.js','GD_PRICES')[0],read('fang.js','GD_FANG')[0],read('rent.js','GD_RENT')[0]]
    : read('markets/'+code+'.js','GD_PRICES','GD_FANG','GD_RENT')
  const rows = []
  const all = []
  const cityRents = []
  const rentValue = (listings,rank) => Number((gd ? listings||rank : rank||listings)||0)
  function add(city,district,month,sale_ref,rent_ref) {
    if(!/^\d{4}-(0[1-9]|1[012])$/.test(month)) throw Error('缺少有效月份 '+code+' '+city)
    const snapshot_id = createHash('sha256').update(JSON.stringify([code,city,district,month])).digest('hex')
    rows.push({ region:regions[code],region_code:code,city,district,month,snapshot_id,sale_ref:sale_ref||0,rent_ref:rent_ref||0 })
  }
  for (const cityFeature of geo.province.features) {
    const properties=cityFeature.properties
    const city=properties.short||properties.name.replace(/市$/,'')
    const pc=prices.cities[city]
    if (!pc) throw Error('缺少城市 '+city)
    const month=pc.month||prices.meta.month
    const fc=fang.cities[city] || {}
    const rents=fc.rent || {}
    const ranked=rent.cities[city] || {}
    const districtRents = new Map(Object.entries(rents.districtByName||{}).map(([n,value])=>[key(n),value]))
    const districtRanks = new Map(Object.entries(ranked.districtsByName||{}).map(([n,value])=>[key(n),value]))
    const districts=new Map()
    function district(name) {
      const norm=key(name)
      if(!districts.has(norm)) districts.set(norm,{name})
      return districts.get(norm)
    }
    if (!pc.directTownCity && ![441900,442000].includes(properties.adcode)) {
      for(const f of geo.cities[properties.adcode].features) district(f.properties.name)
    }
    for(const d of fc.districts||[]) {
      const row=district(d.geoName||d.name)
      if (d.price>0) row.sale=d.price
      row.code=d.code
      row.alias=d.name
    }
    for(const d of pc.districts||[]) {
      const row=district(d.name)
      if(d.price>0) row.sale ??= d.price
    }
    const sales=[...districts.values()].map(d=>d.sale)
    all.push(...sales)
    const basis=['city_rank','gotohui'].includes(pc.avgBasis) && pc.avgPrice>0
    const cityRent=rentValue(rents.city?.sqm,ranked.city?.unitPrice)
    if(cityRent>0) cityRents.push(cityRent)
    add(city,'',month,basis ? pc.avgPrice : avg(sales)||pc.avgPrice,cityRent)
    for(const d of districts.values()) {
      const byName=map=>map.get(key(d.name)) || (d.alias && map.get(key(d.alias)))
      const r = rents.districtByCode?.[d.code] || byName(districtRents)
      add(city,d.name,month,d.sale,rentValue(r?.sqm,byName(districtRanks)?.unitPrice))
    }
  }
  if(geo.province.features.length>1) {
    cityRents.sort((a,b)=>a-b)
    const n=cityRents.length
    const median=n ? (cityRents[Math.floor((n-1)/2)] + cityRents[Math.floor(n/2)]) / 2 : 0
    add('','',prices.meta.month,avg(all),Number(median.toFixed(1)))
  }
  return rows
}

function snapshot() {
  const rows=Object.keys(regions).flatMap(areaRows)
  if(new Set(rows.map(r=>r.snapshot_id)).size!==rows.length) throw Error('重复行政区，停止同步')
  return rows
}

module.exports = { areaRows, snapshot }
