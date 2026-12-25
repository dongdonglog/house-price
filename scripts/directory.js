// AreaCity Guangdong level 4. Keep names independent of optional geometry.
const fs = require('node:fs');
const rows = fs.readFileSync('data/raw/areacity/guangdong.csv','utf8').trim().split(/\r?\n/).map(l=>l.replaceAll('"','').split(','));
const refs = new Map(rows.map(r=>[r[0],r]));
const towns = rows.filter(r=>r[2]==='3').map(r=>{
  const district=refs.get(r[1]);
  return [refs.get(district[1])[3],district[7],r[7],r[0]];
});
fs.writeFileSync('data/directory.js','window.GD_DIRECTORY='+JSON.stringify(towns)+';\n');
