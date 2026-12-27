const path=require('node:path');
const data=path.resolve(__dirname,'../../data');
// A refresh can be inspected before it replaces the distributed snapshot.
const markets=process.env.MARKET_STAGE?path.resolve(process.env.MARKET_STAGE):path.join(data,'markets');
function layerPath(layer,region){
  return path.join(layer==='markets'?markets:path.join(data,'regions'),region+'.js');
}
module.exports={layerPath,markets};
