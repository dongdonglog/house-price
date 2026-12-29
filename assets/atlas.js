// A navigation loads one region only. URLs remain portable on file:// and Pages.
(() => {
  const regions = [
    ['440000','广东'],['110000','北京'],['310000','上海'],['330000','浙江'],
    ['350000','福建'],['430100','长沙'],['320000','江苏'],['510000','四川'],
  ].map(([code,short],index)=>{
    const cities=Object.keys(window.HOUSE_CATALOG[code]);
    const single=cities.length===1;
    return {code,short,index,cities,single,title:short+(single?'市':'省')};
  });
  const query = new URLSearchParams(location.search);
  const target = query.get('street') || query.get('district') || query.get('region') || '';
  const current = regions.find(r=>r.short===target || r.title===target || r.code===target || (target.length>=6 &&
    target.startsWith(r.code.slice(0,r.code==='430100'?4:2)))) || regions[0];
  const {code,index,short} = current;
  window.atlas = {...current,regions,query};
  const nav = document.getElementById('regionNav');
  document.title = short+'房价地图 · 房价与租金';
  for (const r of regions) {
    const a = document.createElement('a');
    a.href='?region='+r.code;
    a.textContent=r.short;
    if(r===current) a.setAttribute('aria-current','page');
    nav.append(a);
  }
  nav.querySelector('[aria-current]').scrollIntoView({inline:'center',block:'nearest'});
  for(const el of document.querySelectorAll('[data-icon]')) el.innerHTML=window.icons[el.dataset.icon];
  const style=document.documentElement.style;
  style.setProperty('--sky-x',index%2?'100%':'0%');
  style.setProperty('--sky-y',['0%','35.8%','68.7%','100%'][Math.floor(index/2)]);
  const indicator = document.getElementById('loading');
  const failed = () => {
    indicator.hidden=false;
    indicator.innerHTML='<span>地图加载失败，请检查网络。</span><button type="button">重试</button>';
    indicator.querySelector('button').onclick=()=>location.reload();
  };
  const versions=JSON.parse(document.documentElement.dataset.versions||'{}');
  const load = file=>new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src=file+'.js?v='+(versions[file]||'200');
    s.onload=resolve;
    s.onerror=reject;
    document.head.appendChild(s);
  });
  const files = code==='440000' ? ['geo','prices','fang','rent','listings','streets','subcommunities',
    'gazetteer','streets_prices','subcommunities_prices','places','directory'] :
    ['regions/'+code,'regions/'+code+'_streets','markets/'+code];
  if(code==='440000' && location.protocol!=='file:' && !document.documentElement.hasAttribute('data-public'))
    files.push('local_streets','local_streets_prices');
  Promise.all(files.map(f=>load('data/'+f))).then(async()=>{
    await load('assets/map-layers');
    await load('assets/app');
    if (!window.__gdMap) throw Error('Could not initialise map');
    await load('assets/places');
    indicator.hidden=true;
  }).catch(failed);
})();
