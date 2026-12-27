// Geofabrik snapshot shared by the place and road builders.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const sources={
  110000:['beijing','7fb359826e040490752102a6660cee3619ff4a5140b6b620154cd7c9ce57cf4b'],
  310000:['shanghai','8e9feb120df8a6b0f060cca8983a073e6af8cd3f466fa94efe61b16a9ce09e87'],
  320000:['jiangsu','02cc0d62911b564a99021ef347bc848c096fa3fe429feefaec474d3f64ac2373'],
  330000:['zhejiang','17cd671986e544e8f37a87bed05aeb4a6fa65b7cd367e997a02ca2a325ef75ce'],
  350000:['fujian','100bdee94cfbe24742d5f048207646398dafbf6ad1cd191092ed9355a2af7c0f'],
  430100:['hunan','b38174517eccc5fa0f7bb4b6c87747672875ecb7c9099fa398a21517b3c6a7c4'],
  510000:['sichuan','6f1bb116f1b72658487a927933a9f2aaedc761587c5e3904d8b1a3359429eabd']
};
function pbf(cache,[name,hash]) {
  const input=path.join(cache,name+'.osm.pbf');
  if (!fs.existsSync(input)) execFileSync('curl',['-fsSL','--retry','2','--max-time','1200','https://download.geofabrik.de/asia/china/'+name+'/'+name+'-261226.osm.pbf','-o',input]);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(input)).digest('hex'),hash,name);
  return input;
}
module.exports={sources,pbf};
