// Run from the project root after gdhouse build.
const fs = require('node:fs');
const data = require('../data/streets.json');
const local = process.argv.includes('--local');
const prices = require("../data/streets_prices.json");
if (local) Object.assign(prices,require("../data/local_streets_prices.json"));
if (local) {
  for (const [city,features] of Object.entries(require('../data/local_streets.json'))) {
    data.cities[city].features.features.push(...features);
  }
}
const rows = [['城市','区县或片区','街镇','名录代码','核对结果','售价参考(元/㎡)','售价依据','售价样本数','租金(元/月/㎡)','月租(元/月)','租金依据','租金单价样本数','月租样本数','边界来源']];
const matched = new Set();
const basis = source => ({project:'小区中位数',commerce:'商圈参考'})[source] || '样本不足';
for (const city of Object.values(data.cities)) {
  for (const {properties:p} of city.features.features) {
    Object.assign(p,prices[p.localId || p.osmId]);
    if (p.directoryCode) matched.add(p.directoryCode);
    const status = p.localId ? '历史村界合并' : !p.directoryCode ? '名录待核' : p.districtMatch === 'directory+geometry' ? '已修正归属' : '名录匹配';
    rows.push([p.city,p.districtGeoName,p.name,p.directoryCode,status,p.sale,basis(p.saleSource),p.saleCount,p.rentSqm,p.rentTotal,
      basis(p.rentSqmSource || p.rentTotalSource),p.rentSqmCount,p.rentTotalCount,p.localId ? 'https://github.com/thedavidweng/china-village-boundaries/releases/tag/v2026.06' : 'https://www.openstreetmap.org/relation/'+p.osmId]);
  }
}
const refs = new Map();
for (const line of fs.readFileSync('data/raw/areacity/guangdong.csv','utf8').trim().split(/\r?\n/)) {
  const fields = line.replaceAll('"','').split(',');
  if (fields.length !== 8) throw Error('Unexpected directory row: '+line);
  refs.set(fields[0],fields);
}
for (const [id,r] of refs) {
  if (r[2] !== '3' || matched.has(id)) continue;
  const district = refs.get(r[1]);
  rows.push([refs.get(district[1])[3],district[7],r[7],id,'未匹配边界']);
}
const cell = v => '"' + String(v ?? '').replaceAll('"','""') + '"';
fs.writeFileSync(local ? 'data/local-street-report.csv' : 'data/street-report.csv','\uFEFF'+rows.map(row=>Array.from({length:rows[0].length},(_,i)=>cell(row[i])).join(',')).join('\r\n')+'\r\n');
console.log(matched.size,'unique township codes;',rows.length-1,'rows');
