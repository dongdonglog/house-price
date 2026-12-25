(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const dialog = $('places');
  const city = $('placeCity');
  const query = $('placeQuery');
  const map = window.__gdMap;
  const { points, offers, verified, locations } = window.GD_PLACES;
  const lanes = locations.filter(x => x.line);
  const uniquePoints = map.extraPoints.concat(locations.filter(x => !x.line));
  let roadsReady;
  function loadRoads() {
    if (!roadsReady) roadsReady = new Promise(resolve => {
      const script = document.createElement('script');
      script.src = 'data/roads.js';
      script.onload = () => resolve(window.GD_ROADS);
      script.onerror = () => resolve([]);
      document.head.append(script);
    });
    return roadsReady;
  }
  const categories = [
    ['核验行情', verified, '按村巷、房屋类型与交易类型分组。每组至少 5 套才显示中位数。可用 verified.csv 导入已核验挂牌。'],
    ['巷名挂牌', offers.filter(x => x.name.includes('巷')), '地址文字来自挂牌，未核实门牌及归属。仅展示单套报价，不用于计算整巷行情。'],
    ['村名线索', offers.filter(x => !x.name.includes('巷')), '标题或地点关键词含“村”，可能包含小区名或地标。低价等未通过整租筛选的记录单独标记。'],
    ['村界', [], '按同区小区点位近似匹配，点击查看非官方边界和样本。村内楼盘价格无法代表自建房行情。'],
    ['巷名小区', [], '小区名称含“巷”。这里展示该小区的参考单价，整巷行情仍需核验。'],
    ['巷道路段', lanes, 'OpenStreetMap 真实线段。同名路段可能不相连，只有核验后的地址才参与巷内行情。'],
    ['地名点', uniquePoints, '来自 OpenStreetMap 的中心或标注点，只用于定位。缺少完整边界时不推算范围内的房价。'],
  ];
  city.add(new Option('全部城市', ''));
  for (const c of map.cityList) {
    city.add(new Option(c.short, c.short));
    for (const feature of c.subCommunities) {
      const p = feature.properties;
      if (p.kind === 'village') categories[3][1].push({city:c.short, name:p.name, district:p.districtGeoName, feature});
    }
    for (const project of c.fangCommunities) {
      if (project.name.includes('巷')) categories[4][1].push({city:c.short, name:project.name, district:project.districtName, project});
    }
  }
  const money = v => v.toLocaleString('zh-CN', {maximumFractionDigits:1});
  function element(parent, tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function verifiedDetails(parent, x) {
    const sale = x.market === '出售';
    const unit = sale ? ' 元/㎡' : ' 元/月';
    const values = x.records.map(r => sale ? r.price/r.area : r.price).sort((a,b) => a-b);
    const n = values.length;
    const mid = Math.floor(n/2);
    const median = (values[mid] + values[n-1-mid])/2;
    let summary = n < 5 ? '样本不足' : '挂牌中位数 ' + money(median) + unit;
    if (n >= 5 && n < 20) summary += ' · 样本较少';
    if (n >= 20) summary += ' · ' + money(values[0]) + '–' + money(values[n-1]) + unit;
    element(parent,'small',x.kind+' · '+x.market+' · '+summary);
    const detail = element(parent,'details','');
    element(detail,'summary',n+' 套明细');
    for (const r of x.records) element(detail,'small',r.date+' · '+r.area+'㎡ · '+money(r.price)+(sale?' 元':' 元/月'));
  }
  function show(x) {
    const row = element($('placeRows'),'div','');
    row.className = 'place-item';
    const left = element(row,'div','');
    element(left,'strong',x.name);
    element(left,'small',[x.city,x.district,x.town].filter(Boolean).join(' · '));
    if (x.records) return verifiedDetails(left,x);
    if (x.url) {
      element(left,'small',[x.mode,x.rooms,x.area+'㎡',money(x.price/x.area)+' 元/月/㎡',x.review?'待核验 · 未纳入整租统计':''].filter(Boolean).join(' · '));
      const a = element(row,'a',money(x.price)+' 元/月 ↗');
      a.href = x.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return;
    }
    if (x.xy) {
      element(left, 'small', (x.line ? 'OSM 路段 ' : 'OSM 地名点 ') + x.osm);
      if (x.line) {
        const projects = map.cityModels[x.city].fangCommunities.filter(p =>
          p.name === x.name && p.lng && p.lat && x.line.some(([lng, lat]) =>
            Math.hypot((p.lng-lng)*102000, (p.lat-lat)*111000) <= 150));
        for (const p of projects) element(left, 'small', '附近同名小区参考价 ' + money(p.price) + ' 元/㎡ · 仅供对照');
      }
    }
    if (x.project) element(left,'small',money(x.project.price)+' 元/㎡ · 小区参考价');
    const button = element(row,'button',x.xy?'地图定位':'查看地图');
    button.onclick = () => locatePlace(x);
  }
  async function locatePlace(x, scoped = false) {
      if (dialog.open) dialog.close();
      if (x.feature) map.enterSubCommunity(x.city,x.feature);
      if (x.project) map.enterFangCommunity(x.city,x.project);
      if (x.xy) {
        if (scoped) {
          map.state.selectedCommunity = null;
          map.render();
        } else {
          map.enterCity(x.city);
          map.state.visibleMarkers = [];
        }
        map.state.location = x;
        if (scoped) {
          map.renderBreadcrumb();
          map.renderList();
        }
        const roads = await loadRoads();
        if (map.state.location !== x) return;
        const background = roads.filter(line => line.some(([lon,lat]) =>
          Math.abs(lon-x.xy[0])<0.024 && Math.abs(lat-x.xy[1])<0.024));
        const series = [{
          z:8, type:'scatter', coordinateSystem:'geo', silent:true, symbolSize:x.line?7:14,
          itemStyle:{color:'#9f3918',opacity:1}, data:[{name:x.name,value:x.xy}],
          label:{show:true,position:'top',formatter:'{b}',backgroundColor:'white',padding:5}
        }];
        if (x.line) {
          const nearby = lanes.filter(r => r.city===x.city && Math.hypot(r.xy[0]-x.xy[0],r.xy[1]-x.xy[1])<0.018);
          series.unshift({type:'lines',z:4,coordinateSystem:'geo',polyline:true,silent:true,
            data:nearby.map(r=>({coords:r.line,lineStyle:r===x?{color:'#d35417',width:5}:{color:'#476865',width:1.5}})),
            lineStyle:{opacity:1}});
        }
        if (background.length) series.unshift({type:'lines', coordinateSystem:'geo', polyline:true,
          silent:true, z:1, data:background.map(coords => ({coords})), lineStyle:{color:'#fff',width:3,opacity:1}});
        let zoom = x.line ? 220 : 18;
        if (scoped) {
          const pixel = p => map.chart.convertToPixel({geoIndex:0},p);
          const span = x.line ? Math.max(0.003,...x.line.map(p=>Math.hypot(p[0]-x.xy[0],p[1]-x.xy[1])*2.6)) : 0.02;
          const size = Math.abs(pixel([x.xy[0]+span,x.xy[1]])[0]-pixel(x.xy)[0]);
          zoom = Math.min(100,Math.max(1,map.state.view.zoom*Math.min(map.chart.getWidth(),map.chart.getHeight())/size));
        }
        map.chart.setOption({animation:false,geo:{center:x.xy,zoom,scaleLimit:{min:0.6,max:480},
          label:{show:false},regions:[],itemStyle:{areaColor:'#e6f1eb'}},series},{replaceMerge:['series']});
        $('mapLegend').textContent = x.line ? '橙色 · 所选路段　青色 · 附近巷道' : '橙色 · 地名位置';
        $('mapHint').textContent = x.name+(x.line?' · OSM 巷道路段':' · OSM 地名点')+' · 复位可清除';
        const card = $('summaryCard');
        card.replaceChildren();
        element(card,'h2',x.name);
        element(card,'p',[x.city,x.district,x.line?'巷道路段':'地名点'].filter(Boolean).join(' · '));
        element(card,'p','仅用于定位，暂无与此地理要素直接关联的核验行情。');
        const nearbyProjects = map.cityModels[x.city].fangCommunities
          .filter(p=>p.lng && p.lat && p.price>0)
          .map(p=>({p,d:Math.hypot((p.lng-x.xy[0])*102000,(p.lat-x.xy[1])*111000)}))
          .filter(r=>r.d<=2000).sort((a,b)=>a.d-b.d);
        const radius = nearbyProjects[0]?.d <= 500 ? 500 : 2000;
        const related = nearbyProjects.filter(r=>r.d<=radius).slice(0,4);
        if (related.length) {
          element(card,'strong','附近小区参考价 · '+radius+' 米内');
          for (const {p,d} of related) {
            const btn = element(card,'button',p.name+' · 约 '+Math.round(d)+' 米');
            btn.className='place-near';
            element(btn,'strong',money(p.price)+' 元/㎡');
            if (p.rent?.sqm > 0) element(btn,'small','整租 ' + p.rent.sqm + ' 元/月/㎡ · ' + p.rent.samples + ' 条');
            btn.onclick=()=>map.enterFangCommunity(x.city,p);
          }
        }
        if (!related.length) element(card,'p','2 公里内暂无可用小区参考价。');
        const rentals = nearbyProjects.filter(r=>r.p.rent?.sqm > 0).slice(0,4)
          .filter(r=>!related.includes(r));
        if (rentals.length) {
          element(card,'strong','其他附近小区整租挂牌 · 2 公里内');
          for (const {p,d} of rentals) {
            const btn = element(card,'button',p.name+' · 约 '+Math.round(d)+' 米');
            btn.className='place-near';
            element(btn,'strong',p.rent.sqm+' 元/月/㎡');
            element(btn,'small',p.rent.samples+' 条挂牌');
            btn.onclick=()=>map.enterFangCommunity(x.city,p);
          }
        }
        if (scoped) {
          const up = element(card,'button','返回'+map.state.selectedStreet.properties.name+'地图');
          up.className='street-drill';
          up.dataset.returnStreet='1';
          up.onclick=()=>{ map.render(); $('map').scrollIntoView({block:'nearest'}); };
        }
        const back = element(card,'button','查看相关样本');
        back.className='ghost-btn';
        back.onclick=()=>window.openPlaces(x.name,x.city,x);
        $('map').scrollIntoView({block:'nearest'});
        map.revealPrice();
      }
  }
  window.locatePlace = locatePlace;
  let active = 1;
  function render(auto = false) {
    const term = query.value.trim();
    const terms = term.split(/\s+/);
    const matches = categories.map(([,rows]) => rows.filter(x =>
      (!city.value || city.value === x.city) &&
      (!term || terms.every(t => [x.name,x.town,x.district,x.city,x.title].some(v => v && v.includes(t))) || (x.city && term.startsWith(x.city) && x.name.includes(term.slice(x.city.length).replace(/^市/,''))))));
    if (auto && term) {
      const exact = matches.findIndex(rows => rows.some(x => x.name === term));
      active = exact >= 0 ? exact : Math.max(0,matches.findIndex(a => a.length));
    } else if (auto && !matches[active]?.length) active = Math.max(0,matches.findIndex(a => a.length));
    $('placeTypes').replaceChildren();
    categories.forEach(([label],i) => {
      const btn = element($('placeTypes'),'button',label+' '+matches[i].length);
      btn.setAttribute('aria-pressed',String(i===active));
      btn.onclick = () => { active=i; render(); $('placeTypes').children[i].focus(); };
    });
    $('placeHelp').textContent = categories[active][2];
    $('placeRows').replaceChildren();
    $('placeRows').scrollTop = 0;
    const list = matches[active];
    if (term) list.sort((a,b)=>Number(b.name===term)-Number(a.name===term));
    let offset = 0;
    function more() {
      list.slice(offset,offset+50).forEach(show);
      offset += 50;
      if (offset < list.length) {
        const button = element($('placeRows'),'button','继续加载 · 还剩 '+(list.length-offset)+' 条');
        button.className = 'ghost-btn';
        button.onclick = () => { button.remove(); more(); };
      }
    }
    more();
    if (!matches[active].length) element($('placeRows'),'p','当前范围暂无这类样本');
  }
  window.openPlaces = (name='', short='', selected=null) => {
    query.value = name;
    city.value = short;
    active = selected ? categories.findIndex(([,rows]) => rows.includes(selected) || (selected.xy && !selected.line && rows===uniquePoints)) : (verified.length ? 0 : 1);
    if (short && !name && !selected) active = categories.findIndex(([label]) => label === '巷道路段');
    render(!selected);
    dialog.showModal();
    query.focus();
  };
  $('placesBtn').onclick = () => window.openPlaces('',map.state.city || '');
  $('placeClose').onclick = () => dialog.close();
  query.oninput = () => render(true);
  city.onchange = () => {
    query.value = '';
    active = city.value ? categories.findIndex(([label]) => label === '巷道路段') : 1;
    render(true);
  };
})();
