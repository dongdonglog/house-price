const assert = require('node:assert/strict');
global.window = {};
global.topojson = require('../vendor/topojson-client-3.1.0.min.js');
const layers = ['streets','subcommunities'];
if (require('node:fs').existsSync(__dirname+'/../data/local_streets.js')) layers.push('local_streets');
for (const name of [...layers,...layers.map(layer=>layer+'_prices'),'places','gazetteer']) {
  require('../data/'+name+'.js');
}
require('../assets/map-layers.js');

let regions = 0, points = 0;
for (const name of layers) {
  const local = name === 'local_streets';
  const raw = require('../data/'+name+'.json');
  const values = require('../data/'+name+'_prices.json');
  const layer = window['GD_'+name.toUpperCase()];
  const ids = new Set();
  for (const [city, c] of Object.entries(local ? raw : raw.cities)) {
    const original = local ? c : c.features.features;
    const decoded = local ? layer[city] : layer.cities[city].features.features;
    assert.equal(original.length, decoded.length);
    for (const [i, f] of original.entries()) {
      const actual = decoded[i];
      const id = String(f.properties.localId || f.properties.osmId);
      assert(!ids.has(id) && Object.hasOwn(values,id),city+' '+id);
      ids.add(id);
      assert(!Object.hasOwn(f.properties,'sale') && !Object.hasOwn(f.properties,'rentSqm'));
      assert.deepEqual(actual.properties,{...f.properties,...values[id]});
      assert.equal(actual.geometry.type,f.geometry.type);
      function compare(a,b) {
        assert.equal(a.length,b.length);
        if (typeof a[0] === 'number') {
          assert(Math.abs(a[0]-b[0])<1e-12 && Math.abs(a[1]-b[1])<1e-12,city+' '+id);
          points++;
        } else {
          a.forEach((v,j)=>compare(v,b[j]));
        }
      }
      compare(f.geometry.coordinates, actual.geometry.coordinates);
      regions++;
    }
  }
  assert.equal(ids.size,Object.keys(values).length);
}
console.log('PASS map geometry and price joins',regions,'regions',points,'coordinates');
