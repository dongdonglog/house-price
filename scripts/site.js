// Build the public site from a fixed list. Never copy data/ wholesale.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
process.chdir(path.resolve(__dirname,'..'));
const {createHash}=require('node:crypto');
global.window = {};
require('../data/places.js');
assert.equal(window.GD_PLACES.verified.length,0,'Private verified records must be removed before publication');
const files = [
  'assets/atlas.css','assets/atlas.js','assets/skylines.png','vendor/lucide.js','vendor/lucide.LICENSE',
  ...['110000','310000','320000','330000','350000','430100','510000'].flatMap(code=>[
    'data/regions/'+code+'.js','data/regions/'+code+'_streets.js','data/regions/'+code+'_roads.js','data/markets/'+code+'.js'
  ]),
  'data/catalog.js','data/overrides.js','LICENSE','licenses/AreaCity.LICENSE','assets/styles.css','assets/app.js','assets/places.js','assets/map-layers.js',
  ...['directory','geo','prices','fang','rent','listings','streets','subcommunities','gazetteer','streets_prices','subcommunities_prices','places','roads'].map(n=>'data/'+n+'.js'),
  ...['echarts.min.js','echarts.LICENSE','echarts.NOTICE','polygon-clipping-0.15.7.min.js','polygon-clipping.LICENSE.md','topojson-client-3.1.0.min.js','topojson-client.LICENSE'].map(n=>'vendor/'+n)
];
// Pin each lazy-loaded data file to its contents. A new rent snapshot
// should not invalidate the much larger, unchanged boundary layers.
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0,12);
const versions=Object.fromEntries(files.filter(f=>f.endsWith('.js')&&(f.startsWith('data/')||f.startsWith('assets/')))
  .map(f=>[f.slice(0,-3),digest(f)]));
const html=fs.readFileSync('index.html','utf8')
  .replace('<html lang="zh-CN">',`<html lang="zh-CN" data-public data-versions='${JSON.stringify(versions)}'>`)
  .replace(/src="(data\/(?:catalog|overrides)\.js|assets\/atlas\.js)(?:\?v=\d+)?"/g,(_,file)=>'src="'+file+'?v='+digest(file)+'"');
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
