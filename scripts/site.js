// Build the public site from a fixed list. Never copy data/ wholesale.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
process.chdir(path.resolve(__dirname,'..'));
const html = fs.readFileSync('index.html','utf8').replace(/^.*src="data\/local_streets.*\n/gm,'');
global.window = {};
require('../data/places.js');
assert.equal(window.GD_PLACES.verified.length,0,'Private verified records must be removed before publication');
const files = [
  'LICENSE','licenses/AreaCity.LICENSE','assets/styles.css','assets/app.js','assets/places.js','assets/map-layers.js',
  ...['directory','geo','prices','fang','rent','listings','streets','subcommunities','gazetteer','streets_prices','subcommunities_prices','places','roads'].map(n=>'data/'+n+'.js'),
  ...['echarts.min.js','echarts.LICENSE','echarts.NOTICE','polygon-clipping-0.15.7.min.js','polygon-clipping.LICENSE.md','topojson-client-3.1.0.min.js','topojson-client.LICENSE'].map(n=>'vendor/'+n)
];
for(const [,ref] of html.matchAll(/(?:src|href)="((?:assets|data|vendor)\/[^"?]+)/g)) assert(files.includes(ref),ref);
const dir = fs.mkdtempSync('.site-');
for(const file of files){
  fs.mkdirSync(path.join(dir,path.dirname(file)),{recursive:true});
  fs.copyFileSync(file,path.join(dir,file));
}
fs.writeFileSync(dir+'/index.html',html);
fs.writeFileSync(dir+'/.nojekyll','');
if(fs.existsSync('dist')){
  assert(fs.existsSync('dist/.nojekyll'),'Unrecognized dist folder');
  fs.rmSync('dist',{recursive:true});
}
fs.renameSync(dir,'dist');
