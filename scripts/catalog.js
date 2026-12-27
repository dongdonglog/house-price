// Search all cities and districts without downloading other regions' polygons or listings.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const codes = ['440000','110000','310000','330000','350000','430100','320000','510000'];
const catalog = {};
global.window = {};
for (const code of codes) {
  require('../data/'+(code==='440000'?'geo':'regions/'+code)+'.js');
  const {province,cities} = window.GD_GEO;
  const rows = catalog[code] = {};
  for (const f of province.features) {
    const {name,short,adcode} = f.properties;
    const city = short || name.replace(/市$/,'');
    const direct = ['东莞','中山'].includes(city);
    rows[city]=direct ? [] : cities[adcode].features.map(({properties:p})=>[p.name,String(p.adcode)]);
  }
}
assert.equal(Object.values(catalog).reduce((n,a)=>n+Object.keys(a).length,0),78);
const file=__dirname+'/../data/catalog.js';
const body='window.HOUSE_CATALOG = '+JSON.stringify(catalog)+';\n';
if (process.argv.includes('--check')) assert(fs.readFileSync(file,'utf8')===body,'Run node scripts/catalog.js');
else fs.writeFileSync(file,body);
