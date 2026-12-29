(function () {
  'use strict';

  const DR = window.GD_PRICES;
  const DF = window.GD_FANG || { cities: {} };
  const DS = window.GD_STREETS || { cities: {} };
  const localStreets = window.GD_LOCAL_STREETS || {};
  const localCount = Object.values(localStreets).reduce((n, rows) => n + rows.length, 0);
  if (localCount) document.getElementById('localSource').textContent =
    ' · ' + localCount + ' 个街镇按历史村界合并（非官方，仅供本地研究）';
  const DSUB = window.GD_SUBCOMMUNITIES || { cities: {} };
  const CR = window.GD_RENT || { cities: {} };
  const DL = window.GD_LISTINGS || { cities: {} };
  const GEO = window.GD_GEO;
  if (!DR || !GEO || typeof echarts === 'undefined') {
    document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif">数据或图表库加载失败，请确认 data/geo.js、data/prices.js、data/fang.js、vendor/echarts.min.js 存在。</div>';
    return;
  }

  const atlas = window.atlas;
  const icons = window.icons;
  const corrections = (window.GD_OVERRIDES || []).filter(r=>r.region===atlas.code);
  function adjustment(city='',district='') {
    const month = DR.cities[city]?.month || DR.meta?.month;
    return corrections.find(r=>r.city===city && r.district===district && r.month===month);
  }
  function editedRent(row) {
    return {sqm:row.rent, kind:'review',note:'审核修正 · '+row.source+' · '+row.month};
  }
  function credit(row) {
    if (!row) return '';
    const text = '审核修正 · '+[row.sale && '房价',row.rent && '租金'].filter(Boolean).join('、')+' · '+row.source+' · '+row.month;
    return '<p class="review-source">'+(/^https:\/\//.test(row.url) ? '<a target="_blank" rel="noopener noreferrer" href="'+esc(row.url)+'">'+esc(text)+' ↗</a>' : esc(text))+'</p>';
  }
  const NO_DATA = '#e1e7e9';
  let metric = atlas.query.get('metric')==='rent' ? 'rent' : 'sale';
  let ascending = false;
  let buckets = [];
  function chooseScale() {
    const metro = ['110000','310000'].includes(atlas.code) || ['杭州','深圳','广州','南京','厦门'].includes(state.city);
    const steps = metric==='rent'
      ? (metro ? [25,40,55,75,100,130] : [12,16,20,25,35,55])
      : (metro ? [10000,18000,25000,35000,50000,75000] : [4500,6000,7500,10000,15000,25000]);
    const colors = ['#d0f0e5','#9fe3d4','#65d1bf','#31b6ab','#0c928e','#096c73','#0a4657'];
    buckets=colors.map((color,i)=>({color,max:steps[i] || Infinity}));
  }
  const nf = new Intl.NumberFormat('zh-CN');

  const $ = (id) => document.getElementById(id);
  const mapCard = document.querySelector('.map-card');
  const mapEl = $('map');
  const mapTooltip = $('mapTooltip');
  const mapHint = $('mapHint');
  const breadcrumbEl = $('breadcrumb');
  const summaryCard = $('summaryCard');
  const listTabs = $('listTabs');
  const listBody = $('listBody');
  const searchInput = $('searchInput');
  const searchDropdown = $('searchDropdown');
  const searchClear = $('searchClear');
  const searchBox = $('searchBox');
  const aboutModal = $('aboutModal');
  const aboutBody = $('aboutBody');

  /* ---------------- basic helpers ---------------- */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtPrice(n) {
    return n == null ? '—' : nf.format(Math.round(n));
  }
  function fmtSqm(n) {
    return n == null ? '—' : Number(n).toFixed(1);
  }
  function trendClass(v) {
    if (v == null) return 'flat';
    const s = String(v).trim();
    if (s.startsWith('+')) return 'up';
    if (s.startsWith('-')) return 'down';
    return 'flat';
  }
  function trendChip(label, value) {
    if (value == null || value === '') return '';
    return `<span class="mini-chip ${trendClass(value)}">${esc(label)} ${esc(value)}</span>`;
  }
  function trendInline(value, label) {
    if (value == null || value === '') return '';
    return `<span class="${trendClass(value)}">${esc(label)} ${esc(value)}</span>`;
  }
  function colorFor(price) {
    if (price == null) return NO_DATA;
    for (const b of buckets) if (price < b.max) return b.color;
    return buckets.at(-1).color;
  }
  function looseName(s) {
    let x = (s || '').trim().replace(/^(广东省|市辖区)/, '');
    for (let i = 0; i < 3; i++) {
      const before = x;
      x = x.replace(/(街道办事处|街道|民族乡|镇|乡|新区|区|市|县)$/, '');
      if (x === before) break;
    }
    return x;
  }
  function commNorm(s) {
    return (s || '').trim().replace(/\s+/g, '');
  }
  function namesEqual(a, b) {
    return a === b || looseName(a) === looseName(b);
  }
  function sameTown(a, b) {
    return !!(a && b && a.name === b.name && (a.parent || '') === (b.parent || ''));
  }
  function sameDistrictName(a, b) {
    return !!a && !!b && namesEqual(a, b);
  }
  function sameMergedDistrict(a, b) {
    return !!(a && b && (a === b || namesEqual(a.name, b.name)));
  }
  function pointInRing(lng, lat, ring) {
    let inside = false;
    const n = ring.length;
    if (n < 3) return false;
    let j = n - 1;
    for (let i = 0; i < n; i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi)) {
        inside = !inside;
      }
      j = i;
    }
    return inside;
  }
  function pointInGeometry(lng, lat, geom) {
    if (!geom) return false;
    if (geom.type === 'Polygon') {
      const c = geom.coordinates || [];
      if (!c.length || !pointInRing(lng, lat, c[0])) return false;
      for (let i = 1; i < c.length; i++) if (pointInRing(lng, lat, c[i])) return false;
      return true;
    }
    if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates || []) {
        if (!poly.length) continue;
        if (pointInRing(lng, lat, poly[0])) {
          let hole = false;
          for (let i = 1; i < poly.length; i++) {
            if (pointInRing(lng, lat, poly[i])) { hole = true; break; }
          }
          if (!hole) return true;
        }
      }
    }
    return false;
  }
  function findRegionFeature(coord) {
    if (!coord) return null;
    const [lng, lat] = coord;
    for (const f of state.currentFeatures) {
      if (pointInGeometry(lng, lat, f.geometry)) return f;
    }
    return null;
  }

  /* ---------------- merge data sources ---------------- */
  const priceCities = Object.values(DR.cities);
  const fangCities = DF.cities || {};
  const cityList = [];
  const cityModels = {};
  const cityByShort = {};
  const cityByAdcode = {};
  const cityByFullName = {};

  for (const pc of priceCities) {
    const short = pc.short;
    const fad = fangCities[short] || {};
    const adcode = pc.adcode;
    const direct = !!pc.directTownCity || adcode === 441900 || adcode === 442000;
    const fgeo = GEO.cities[String(adcode)] || { features: [] };
    const rent = fad.rent || {};
    const rentByNameLoose = {};
    Object.entries(rent.districtByName || {}).forEach(([k, v]) => {
      rentByNameLoose[looseName(k)] = v;
    });
    const rentMobileByName = {};
    Object.entries(rent.mobileByDistrictName || {}).forEach(([k, v]) => {
      rentMobileByName[looseName(k)] = v;
    });
    const crCity = (CR.cities || {})[short] || {};
    const cpRentCity = crCity.city || null;
    const cpRentByName = {};
    Object.entries(crCity.districtsByName || {}).forEach(([k, v]) => {
      cpRentByName[looseName(k)] = v;
    });

    const byKey = new Map();
    const entries = [];

    function addEntry(name, geoName, center) {
      const nm = name;
      const gn = geoName || null;
      const key = looseName(nm);
      let e = byKey.get(key);
      if (e) return e;
      e = {
        key, name: nm, geoName: gn, center: center || null, isFeature: !!gn,
        code: null, lng: null, lat: null, price: null, priceSource: null,
        mom: null, yoy: null, fang: null, fangName: null, creprice: null,
        fangPrice: null, crepricePrice: null, rent: null, commerceCount: 0,
      };
      byKey.set(key, e);
      entries.push(e);
      if (gn) {
        const gk = looseName(gn);
        if (!byKey.has(gk)) byKey.set(gk, e);
      }
      return e;
    }

    // 1) DataV district polygons as base district list (normal cities only)
    if (!direct) {
      for (const f of fgeo.features) {
        const nm = f.properties.name;
        addEntry(nm, nm, f.properties.center || null);
      }
    }

    // 2) Fang district reference prices (and direct-city sub-areas)
    for (const fd of fad.districts || []) {
      const key = looseName(fd.geoName || fd.name);
      let e = byKey.get(key);
      if (!e) {
        e = addEntry(fd.geoName || fd.name, fd.geoName || null, null);
        const k2 = looseName(fd.name);
        if (!byKey.has(k2)) byKey.set(k2, e);
      }
      e.fang = fd;
      e.fangName = fd.name;
      e.code = fd.code || e.code;
      if (fd.lng != null) e.lng = fd.lng;
      if (fd.lat != null) e.lat = fd.lat;
      if (fd.price > 0) {
        e.fangPrice = fd.price;
        e.price = fd.price;
        e.priceSource = 'fang';
      }
    }

    // 3) creprice district samples for trends / fallback prices
    for (const cd of pc.districts || []) {
      const key = looseName(cd.name);
      let e = byKey.get(key);
      if (!e) {
        const f = !direct ? fgeo.features.find((x) => looseName(x.properties.name) === key) : null;
        e = addEntry(f ? f.properties.name : cd.name, f ? f.properties.name : null, f ? f.properties.center || null : null);
      }
      e.creprice = cd;
      e.crepricePrice = cd.price>0 ? cd.price : null;
      e.mom = cd.mom;
      e.yoy = cd.yoy;
      if (e.price == null && cd.price > 0) {
        e.price = cd.price;
        e.priceSource = cd.source || 'creprice';
      }
      if (!e.geoName && !direct) {
        const f = fgeo.features.find((x) => looseName(x.properties.name) === looseName(e.name));
        if (f) {
          e.geoName = f.properties.name;
          e.center = e.center || f.properties.center || null;
          e.isFeature = true;
        }
      }
    }

    // normalize keys & aliases
    for (const e of entries) {
      e.key = looseName(e.name);
      const aliases = [e.name, e.geoName, e.fangName, e.creprice && e.creprice.name].filter(Boolean);
      for (const a of aliases) {
        const k = looseName(a);
        if (k && !byKey.has(k)) byKey.set(k, e);
      }
    }

    // attach rent stats
    for (const e of entries) {
      let r = null;
      if (e.code && rent.districtByCode && rent.districtByCode[e.code]) {
        r = rent.districtByCode[e.code];
      }
      if (!r) {
        const names = [e.name, e.geoName, e.fangName, e.fang && e.fang.name].filter(Boolean);
        for (const nm of names) {
          const hit = rentByNameLoose[looseName(nm)];
          if (hit) { r = hit; break; }
        }
      }
      e.rent = r || null;
      let mr = null;
      const names2 = [e.name, e.geoName, e.fangName, e.fang && e.fang.name].filter(Boolean);
      for (const nm of names2) {
        const hit = rentMobileByName[looseName(nm)];
        if (hit) { mr = hit; break; }
      }
      e.mobileRent = (mr && mr.samples >= 2) ? mr : null;
      let cp = null;
      for (const nm of names2) {
        const hit = cpRentByName[looseName(nm)];
        if (hit) { cp = hit; break; }
      }
      e.cpRent = cp;
      e.extra = fad.references?.find(row=>row.name===e.geoName);
    }

    // 4) Fang commerce markers with rent references
    const commerces = (fad.commerces || []).map((x) => ({
      ...x,
      districtKey: looseName(x.districtGeoName || x.districtName),
      rent: (rent.commerceByKey || {})[x.key] || null,
      rentTrend: (rent.commerceTrendByKey || {})[x.key] || null,
    }));
    for (const x of commerces) {
      const d = byKey.get(x.districtKey);
      if (d) d.commerceCount++;
    }

    // 4a) Fang community/楼盘 points (with rent aggregated from whole-rent listings)
    const fangCommunities = (fad.fangCommunities || []).map((x) => ({
      ...x,
      key: x.id ? ('id:' + x.id) : ((x.commerceKey || '') + '|' + commNorm(x.name)),
      districtKey: looseName(x.districtGeoName || x.districtName),
    }));

    // 4b) OSM subdistrict/town boundaries (admin_level=8) grouped by district
    const scity = (DS.cities || {})[short] || {};
    const streetFeatures = (scity.features?.features || []).concat(localStreets[short] || []);
    const streetsByDistrict = new Map();
    for (const sf of streetFeatures) {
      const p = sf.properties || {};
      if (!p.districtGeoName) continue;
      const k = looseName(p.districtGeoName);
      if (!streetsByDistrict.has(k)) streetsByDistrict.set(k, []);
      streetsByDistrict.get(k).push(sf);
    }

    // 4c) OSM community/village boundaries (admin_level=10, non-official)
    const subCity = (DSUB.cities || {})[short] || {};
    const subCommunities = ((subCity.features || {}).features) || [];

    for (const e of entries) {
      e.correction=adjustment(short,e.geoName||e.name);
      if(e.correction?.sale>0) {
        e.price=e.correction.sale;
        e.priceSource='review';
        e.mom=e.yoy=null;
      }
    }
    const correction=adjustment(short);
    const priced = entries.filter((e) => e.price > 0);
    const aggregate = priced.length
      ? Math.round(priced.reduce((s, e) => s + e.price, 0) / priced.length)
      : (pc.avgPrice != null ? pc.avgPrice : null);
    const ranked = ['city_rank','gotohui'].includes(pc.avgBasis) && pc.avgPrice>0;
    const saleAvg = correction?.sale || (ranked ? pc.avgPrice : aggregate);
    const saleBasis = correction?.sale ? 'review' : ranked ? pc.avgBasis : priced.length ? 'district_ref' : pc.avgBasis;

    const model = {
      short, full: pc.full, adcode, directTownCity: direct,
      code: fad.code || pc.code || null,
      priceData: pc,
      fangCode: fad.code || fgeo.code || null,
      districts: entries, districtByKey: byKey,
      commerces,
      fangCommunities,
      listings: (DL.cities || {})[short] || [],
      towns: pc.towns || [],
      communities: pc.communities || [],
      saleAvg, saleBasis, correction,
      rentCity: rent.city || null,
      rentCityTrend: rent.cityTrend || null,
      rentMobileCity: rent.mobileCity || null,
      rentMobileByName,
      rentStats: rent,
      cpRentCity,
      cpRentByName,
      streetFeatures,
      streetsByDistrict,
      subCommunities,
      crepriceAvg: pc.avgPrice != null ? pc.avgPrice : null,
      hasFangDistricts: (fad.districts || []).length > 0,
    };
    cityModels[short] = model;
    cityList.push(model);
    cityByShort[short] = model;
    cityByAdcode[String(adcode)] = model;
    cityByFullName[pc.full] = model;
  }

  function findMergedDistrict(city, name) {
    if (!city || !name) return null;
    const k = looseName(name);
    return city.districtByKey.get(k) || null;
  }

  function commercesInDistrict(city, d) {
    if (!city || !d) return [];
    const key = d.key || looseName(d.name);
    return city.commerces.filter((x) =>
      atlas.code!=='440000' && x.districtGeoName ? x.districtGeoName===(d.geoName || d.name) :
      x.districtKey === key ||
      namesEqual(x.districtGeoName || x.districtName, d.name) ||
      namesEqual(x.districtName, d.name) ||
      (d.fangName && namesEqual(x.districtName, d.fangName)) ||
      (d.geoName && namesEqual(x.districtGeoName || x.districtName, d.geoName))
    );
  }

  function streetsInDistrict(city, d) {
    if (!city || !d || !city.streetsByDistrict) return [];
    return city.streetsByDistrict.get(d.key)
      || city.streetsByDistrict.get(looseName(d.name))
      || (d.geoName && city.streetsByDistrict.get(looseName(d.geoName)))
      || (d.fangName && city.streetsByDistrict.get(looseName(d.fangName)))
      || [];
  }

  function subCommunitiesInDistrict(city, d) {
    if (!city || !d || !city.subCommunities) return [];
    return city.subCommunities.filter((f) => {
      const p = f.properties || {};
      const nm = p.districtGeoName;
      if (!nm) return false;
      return namesEqual(nm, d.name) || (d.geoName && namesEqual(nm, d.geoName)) || (d.fangName && namesEqual(nm, d.fangName)) || looseName(nm) === looseName(d.name);
    });
  }

  function visibleSubCommunities(city, d) {
    let arr = subCommunitiesInDistrict(city, d);
    if (state.selectedStreet) {
      const sid = streetId(state.selectedStreet);
      arr = arr.filter((f) => String((f.properties || {}).streetOsmId || '') === sid);
    }
    return arr;
  }

  function sameSubCommunity(a, b) {
    if (!a || !b || !a.properties || !b.properties) return false;
    const ap = a.properties, bp = b.properties;
    if (ap.osmId != null && bp.osmId != null) return String(ap.osmId) === String(bp.osmId);
    return ap.name === bp.name && ap.city === bp.city;
  }

  const localCache = new WeakMap();
  function localSamples(city, d, feature) {
    if (localCache.has(feature)) return localCache.get(feature);
    const children = streetChildren(city, d, feature);
    const result = { ...children, sale: feature.properties.sale, count: feature.properties.saleCount };
    localCache.set(feature, result);
    return result;
  }

  function subCommunityRent(city, d, feature) {
    const p = feature.properties;
    if (p.rentSqm == null) return null;
    return { sqm: p.rentSqm, samples: p.rentSqmCount,
      samplesLabel: '个小区', note: '各小区整租挂牌单价中位数的中位数，按小区点位近似归属' };
  }

  function streetId(f) {
    return String(f?.properties?.localId || f?.properties?.osmId || '');
  }

  function sameStreet(a, b) {
    if (!a || !b || !a.properties || !b.properties) return false;
    if (streetId(a) || streetId(b)) return streetId(a) === streetId(b);
    return a.properties.name === b.properties.name;
  }

  function fangCommunitiesInDistrict(city, d) {
    if (!city || !d || !city.fangCommunities) return [];
    const keys = new Set([
      d.key, looseName(d.name),
      d.geoName && looseName(d.geoName),
      d.fangName && looseName(d.fangName),
    ].filter(Boolean));
    return city.fangCommunities.filter((x) =>
      atlas.code!=='440000' && x.districtGeoName ? x.districtGeoName===(d.geoName || d.name) :
      keys.has(x.districtKey) ||
      namesEqual(x.districtGeoName || x.districtName, d.name) ||
      (d.geoName && namesEqual(x.districtGeoName, d.geoName)) ||
      (d.fangName && namesEqual(x.districtName, d.fangName))
    );
  }

  function sameFangCommunity(a, b) {
    return !!(a && b && a.key && b.key && a.key === b.key);
  }

  function communityMatchKey(x) {
    return (x && x.commerceKey ? x.commerceKey : '') + '|' + commNorm((x && x.name) || '');
  }

  function listingsInDistrict(city, d) {
    if (!city || !d) return [];
    const keys = new Set([
      d.key, looseName(d.name),
      d.geoName && looseName(d.geoName),
      d.fangName && looseName(d.fangName),
    ].filter(Boolean));
    return (city.listings || []).filter((x) =>
      keys.has(looseName(x.district)) ||
      namesEqual(x.district, d.name) ||
      (d.geoName && namesEqual(x.district, d.geoName)) ||
      (d.fangName && namesEqual(x.district, d.fangName))
    );
  }

  function listingsForCommunity(city, x) {
    if (!city || !x) return [];
    const key = communityMatchKey(x);
    return (city.listings || []).filter((l) => l.communityKey && l.communityKey === key);
  }

  function findCommunityForListing(city, listing) {
    if (!city || !listing) return null;
    return (city.fangCommunities || []).find((x) => communityMatchKey(x) === listing.communityKey) || null;
  }

  function selectListing(city, listing) {
    if (!city || !listing) return;
    if (listing.placeHint) {
      const result = searchIndex.find(x=>x.rentals?.[0]===listing);
      if (result) return selectSearchItem(result);
    }
    const comm = findCommunityForListing(city, listing);
    if (comm) { enterFangCommunity(city.short, comm); return; }
    const commerce = (city.commerces || []).find((c) => c.key === listing.commerceKey);
    if (commerce) { enterCommerce(city.short, commerce); return; }
    if (listing.url) window.open(listing.url, '_blank', 'noopener,noreferrer');
  }

  function pointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi)) inside = !inside;
    }
    return inside;
  }

  function pointInGeom(lng, lat, geom) {
    if (!geom) return false;
    const polys = geom.type === 'Polygon' ? [geom.coordinates]
      : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
    for (const poly of polys) {
      if (!poly || !poly.length) continue;
      if (pointInRing(lng, lat, poly[0]) && !poly.slice(1).some((h) => pointInRing(lng, lat, h))) return true;
    }
    return false;
  }

  function streetChildren(city, district, feature) {
    const geom = feature && feature.geometry;
    const empty = { communities: [], commerces: [], listings: [] };
    if (!city || !district || !geom) return empty;
    const communities = fangCommunitiesInDistrict(city, district)
      .filter((x) => x.lng != null && x.lat != null && pointInGeom(x.lng, x.lat, geom))
      .sort((a, b) => (b.price || 0) - (a.price || 0));
    const commerces = commercesInDistrict(city, district)
      .filter((x) => x.lng != null && x.lat != null && pointInGeom(x.lng, x.lat, geom));
    const commKeys = new Set(communities.map(communityMatchKey));

    const seen = new Set();
    const listings = (city.listings || []).filter((l) => {
      const hit = (l.communityKey && commKeys.has(l.communityKey));
      if (!hit) return false;
      if (seen.has(l.id)) return false;
      seen.add(l.id);
      return true;
    }).sort((a, b) => (b.sqm || 0) - (a.sqm || 0));
    return { communities, commerces, listings };
  }

  function getStreetChildrenCached(city, district, feature) {
    const key = [city && city.short, district && district.key, feature && feature.properties && (streetId(feature) || feature.properties.name)].join('|');
    if (state.streetChildrenKey === key && state.streetChildrenCache) return state.streetChildrenCache;
    const sc = streetChildren(city, district, feature);
    state.streetChildrenKey = key;
    state.streetChildrenCache = sc;
    return sc;
  }

  function rentForFangCommunity(city, x) {
    if (!city || !x) return null;
    if (x.rent && x.rent.samples >= 1) {
      return listingRent(x.rent, '小区整租挂牌中位数');
    }
    const commerce = (city.commerces || []).find((c) => c.key === x.commerceKey);
    if (commerce) {
      const cr = rentForCommerce(city, commerce);
      if (cr) return cr.fallback ? cr : { ...cr, fallback: true, note: '商圈参考 · ' + cr.note };
    }
    const d = findMergedDistrict(city, x.districtGeoName || x.districtName);
    const dr = d ? rentForDistrict(city, d) : null;
    if (dr) return dr.fallback ? dr : { ...dr, fallback: true, note: '区县参考 · ' + dr.note };
    return null;
  }

  /* ---------------- rent helpers ---------------- */
  function listingRent(stats, note, fallback) {
    if (!stats || stats.sqm == null) return null;
    return {
      sqm: stats.sqm, total: stats.total, samples: stats.samples, asOf:stats.asOf, source:stats.source,
      kind: 'listing', note: stats.samples === 1 ? note.replace('中位数','单条挂牌').replace('挂牌单条挂牌','单条挂牌') : note || '', fallback: !!fallback,
    };
  }
  function trendRent(trend, note, fallback) {
    if (!trend || trend.monthlyRent == null) return null;
    return {
      monthlyRent: trend.recentRent != null ? trend.recentRent : trend.monthlyRent,
      monthlyRentMedian: trend.monthlyRent,
      points: trend.points || 0, latestMonth: trend.latestMonth || '',
      kind: 'trend', note: note || '', fallback: !!fallback,
    };
  }
  function sampleRent(stats, note, fallback) {
    if (!stats || stats.monthlyRent == null) return null;
    return {
      monthlyRent: stats.monthlyRent, samples: stats.samples,
      kind: 'sample', note: note || '', fallback: !!fallback,
    };
  }
  function crepriceRent(row, note, fallback) {
    if (!row || row.unitPrice == null) return null;
    return {
      sqm: Number(row.unitPrice), total: null, historical:row.historical, fromMonth:row.fromMonth,
      samples: row.priceCount != null ? row.priceCount : null,
      samplesLabel: '条样本', kind: 'creprice', month: row.month || '',
      reference: row.source==='reviewed'?row:null,
      note: row.sourceLabel || note || '中国房价行情租金（元/月/㎡）', fallback: !!fallback,
    };
  }
  function rentForCity(city) {
    if (!city) return null;
    if (city.correction?.rent) return editedRent(city.correction);
    if (atlas.code!=='440000' && city.cpRentCity?.unitPrice>0) return crepriceRent(city.cpRentCity,'中国房价行情全市租金（元/月/㎡）');
    if (city.rentCity) return listingRent(city.rentCity, '全市整租挂牌中位数');
    if (city.cpRentCity) return crepriceRent(city.cpRentCity, '中国房价行情全市租金（元/月/㎡）');
    if (city.rentCityTrend) return trendRent(city.rentCityTrend, '房天下租金走势（全市）');
    if (city.rentMobileCity) return sampleRent(city.rentMobileCity, '全市整租挂牌中位月租');
    return null;
  }
  function rentForDistrict(city, d) {
    if (!city || !d) return null;
    if (d.correction?.rent) return editedRent(d.correction);
    if (atlas.code!=='440000' && d.cpRent?.unitPrice>0) return crepriceRent(d.cpRent,'中国房价行情区县租金（元/月/㎡）');
    if (d.rent) return listingRent(d.rent, '区县整租挂牌中位数');
    if (d.cpRent) return crepriceRent(d.cpRent, '中国房价行情区县租金（元/月/㎡）');
    if (d.mobileRent) return sampleRent(d.mobileRent, '区县整租挂牌中位月租');
    const cr = rentForCity(city);
    if (cr) return { ...cr, note: '全市参考 · ' + cr.note, fallback: true };
    return null;
  }
  function rentForCommerce(city, x) {
    if (!city || !x) return null;
    if (x.rent && x.rent.samples >= 2) return listingRent(x.rent, '街区整租挂牌中位数');
    if (x.rentTrend) return trendRent(x.rentTrend, '房天下租金走势（街区）');
    if (x.rent) return listingRent(x.rent, '街区整租挂牌（样本较少）');
    const d = findMergedDistrict(city, x.districtGeoName || x.districtName);
    const dr = d ? rentForDistrict(city, d) : null;
    if (dr) return dr.fallback ? dr : { ...dr, note: '区县参考 · ' + dr.note, fallback: true };
    const cr = rentForCity(city);
    if (cr) return { ...cr, note: '全市参考 · ' + cr.note, fallback: true };
    return null;
  }
  function shortRent(rent) {
    if (!rent) return '';
    const prefix = rent.fallback ? '租(参考) ' : '租 ';
    if (rent.sqm != null) return `${prefix}${Number(rent.sqm).toFixed(1)} 元/月/㎡`;
    if (rent.monthlyRent != null) return `${prefix}${fmtPrice(rent.monthlyRent)} 元/月`;
    return '';
  }

  function streetSaleBasis(p) {
    return p.saleCount + (p.saleSource === 'project' ? ' 个小区' : ' 个商圈');
  }

  function streetRent(city, district, feature) {
    const p = (feature && feature.properties) || {};
    if (p.rentSqm != null) {
      return {
        sqm: p.rentSqm, total: p.rentTotal, samples: p.rentSqmCount || 0,
        totalBasis: p.rentTotalCount + (p.rentTotalSource === 'project' ? ' 个小区' : ' 个商圈'),
        samplesLabel: p.rentSqmSource === 'project' ? '个小区' : '个商圈样本', kind: 'listing',
        note: p.rentSqmSource === 'project' ? '街道内各小区整租挂牌单价和月租分别取中位数' : '街道内商圈参考，按商圈中心点归属',
      };
    }
    if (p.rentTotal != null) {
      return {
        monthlyRent: p.rentTotal, samples: p.rentTotalCount || 0,
        samplesLabel: '个商圈样本', kind: 'sample',
        note: `街道/镇内 ${p.rentTotalCount || 0} 个商圈参考月租中位`,
      };
    }
    const dr = rentForDistrict(city, district);
    if (dr) return dr.fallback ? dr : { ...dr, fallback: true, note: '区县参考 · ' + dr.note };
    return null;
  }

  /* ---------------- province stats ---------------- */
  const allDistrictPrices = [];
  let commerceCount = 0;
  let rentCoveredCommerces = 0;
  let streetCount = 0;
  let fangCommunityCount = 0;
  let cpRentCities = 0;
  let cpRentDistricts = 0;
  for (const c of cityList) {
    for (const d of c.districts) {
      if (d.price > 0) allDistrictPrices.push(d.price);
      if (d.cpRent) cpRentDistricts++;
    }
    if (c.cpRentCity) cpRentCities++;
    commerceCount += c.commerces.length;
    fangCommunityCount += (c.fangCommunities || []).length;
    streetCount += (c.streetFeatures || []).length;
    for (const x of c.commerces) {
      if ((x.rent && x.rent.samples >= 2) || x.rentTrend) rentCoveredCommerces++;
    }
  }
  const provinceAvg = adjustment()?.sale || (allDistrictPrices.length
    ? Math.round(allDistrictPrices.reduce((a, b) => a + b, 0) / allDistrictPrices.length)
    : null);
  const provinceStats = {
    cities: cityList.length,
    districts: allDistrictPrices.length,
    commerces: commerceCount,
    rentCommerces: rentCoveredCommerces,
    streets: streetCount,
    fangCommunities: fangCommunityCount,
    cpRentCities,
    cpRentDistricts,
  };

  function basisLabel(b) {
    return {
      district_ref: '区县参考均价（简单平均）',
      city_rank: '城市挂牌均价样本',
      gotohui: '聚汇数据二手房均价',
      review: '审核修正',
      district_mean: '区县样本简单平均',
      town_mean: '镇街样本简单平均',
      community_mean: '小区样本简单平均',
    }[b] || '参考均价（简单平均）';
  }

  function lastCapture() {
    const time = DF.meta?.fetchedAt;
    return time ? new Date(Date.parse(time)+8*3600000).toISOString().slice(0,10) : '—';
  }
  function priceMonths() {
    const months=[...new Set(Object.values(DR.cities).map(c=>c.month).filter(Boolean))].sort();
    return months.length>1 ? months[0]+' 至 '+months.at(-1) : months[0] || '—';
  }
  function fillStats() {
    $('statCities').textContent = provinceStats.cities + ' 市';
    $('statDistricts').textContent = provinceStats.districts + ' 个';
    $('statTowns').textContent = provinceStats.commerces + ' 个';
    if ($('statCommunities')) $('statCommunities').textContent = provinceStats.fangCommunities + ' 个';
    if ($('statStreets')) $('statStreets').textContent = provinceStats.streets + ' 个';
    $('statPoints').textContent = provinceStats.rentCommerces + ' 个';
    const capture = lastCapture().slice(0,7);
    $('monthPill').textContent = `榜单 ${priceMonths()} · 挂牌最近抓取 ${capture}`;
  }

  /* ---------------- chart ---------------- */
  echarts.registerMap('gd-province', GEO.province);
  Object.keys(GEO.cities).forEach((adcode) => echarts.registerMap('gd-' + adcode, GEO.cities[adcode]));
  const chart = echarts.init(mapEl, null, { renderer: 'canvas' });
  const registeredStreetMaps = new Set();
  function registerStreetMap(name, features) {
    if (registeredStreetMaps.has(name)) return;
    echarts.registerMap(name, { type: 'FeatureCollection', features });
    registeredStreetMaps.add(name);
  }

  const state = {
    level: 'province',
    city: null, cityData: null,
    district: null,
    selectedCommerce: null,
    selectedCommunity: null,
    selectedStreet: null,
    selectedSubCommunity: null,
    selectedTown: null,
    activeTab: null,
    view: null,
    currentFeatures: [],
    visibleMarkers: [],
    streetChildrenKey: null,
    streetChildrenCache: null,
  };

  // The parent sets the viewport even when only a single child has geometry.
  // Keep it out of the child hit-test list and never mutate the source GeoJSON.
  const parentName = '__district_outline__';
  const uncovered = '#dbe7f6';
  const overlays = new Map();
  function overlayView(mapName, parent, children, geoMode) {
    if (overlays.has(mapName)) return overlays.get(mapName);
    const features = [];
    for (const f of children) {
      if (!parent || (geoMode === 'street' && f.properties.localId)) { features.push(f); continue; }
      try {
        const coordinates = polygonClipping.intersection(parent.geometry.coordinates, f.geometry.coordinates);
        if (coordinates.length) features.push({...f, geometry:{type:'MultiPolygon', coordinates}});
      } catch (error) {
        console.warn('无法裁剪边界', f.properties.name, error.message);
      }
    }
    const base = parent && {...parent, properties:{name:parentName}};
    registerStreetMap(mapName, base ? [base, ...features] : features);
    const view = {mapName, features, parent, geoMode, center:null, zoom:0.88, layoutSize:'100%'};
    overlays.set(mapName, view);
    return view;
  }

  function getView() {
    if (state.level === 'province') {
      return {
        mapName: 'gd-province', features: GEO.province.features, geoMode: 'province',
        zoom: 0.98, center: null, layoutSize: '96%',
      };
    }
    const c = state.cityData;
    const adcode = String(c.adcode);
    const cg = GEO.cities[adcode] || { features: [] };
    if (state.level === 'city') {
      if (c.directTownCity && c.streetFeatures.length) {
        return overlayView('gd-direct-' + adcode, cg.features[0], c.streetFeatures, 'directCity');
      }
      return {
        mapName: 'gd-' + adcode, features: cg.features,
        geoMode: c.directTownCity ? 'directCity' : 'city',
        zoom: 0.97, center: null, layoutSize: '95%',
      };
    }
    const d = state.district;
    let df = null;
    if (d) {
      const names = [d.geoName, d.name, d.fangName].filter(Boolean);
      for (const nm of names) {
        df = cg.features.find((f) => f.properties.name === nm)
          || cg.features.find((f) => namesEqual(f.properties.name, nm));
        if (df) break;
      }
    }
    if (c.directTownCity && d) {
      const town = streetsInDistrict(c,d)[0];
      if (town) df = town;
    }
    const center = df && df.properties.center ? df.properties.center
      : ((d && d.lng != null && d.lat != null) ? [d.lng, d.lat] : null);
    const zoom = center ? 2.1 : 1.15;
    const layoutSize = (df || center) ? '100%' : '94%';
    let streetScope = state.selectedStreet;
    if (streetScope && d) {
      const layer = overlayView('gd-streets-' + adcode + '-' + encodeURIComponent(d.key), df, streetsInDistrict(c,d), 'street');
      streetScope = layer.features.find(f => sameStreet(f,state.selectedStreet)) || df;
    }
    if (state.activeTab === 'streets' && d) {
      const streets = streetsInDistrict(c, d);
      if (streets.length) {
        const mapName = 'gd-streets-' + adcode + '-' + encodeURIComponent(d.key);
        return overlayView(mapName, df, streets, 'street');
      }
    }
    if (state.activeTab === 'subCommunities' && d) {
      const subs = visibleSubCommunities(c, d);
      if (subs.length) {
        const scope = state.selectedStreet ? streetId(state.selectedStreet) : 'all';
        const mapName = 'gd-subc-' + adcode + '-' + encodeURIComponent(d.key) + '-' + encodeURIComponent(scope);
        return overlayView(mapName, streetScope || df, subs, 'subCommunity');
      }
    }
    if (streetScope && [...pointTabs,'commerces','listings'].includes(state.activeTab)) {
      const f = streetScope;
      const mapName = 'gd-scope-' + streetId(f);
      registerStreetMap(mapName, [f]);
      return { mapName, features:[f], geoMode:'streetDetail', zoom:0.91, center:null, layoutSize };
    }
    if (df) {
      const mapName = 'gd-district-' + adcode + '-' + encodeURIComponent(d.key);
      registerStreetMap(mapName, [df]);
      return { mapName, features:[df], geoMode:'district', zoom:0.88, center:null, layoutSize };
    }
    return {
      mapName: 'gd-' + adcode, features: cg.features,
      geoMode: 'districtNoGeo',
      zoom, center, layoutSize,
    };
  }

  function makeLabelFormatter(view) {
    if (view.geoMode === 'province') {
      return (p) => {
        const nm = typeof p === 'string' ? p : (p && p.name) || '';
        const c = cityByFullName[nm] || cityByAdcode[GEO.province.features.find(f=>f.properties.name===nm)?.properties.adcode];
        return c ? c.short : nm.replace(/市$/, '');
      };
    }
    if (view.geoMode === 'streetDetail' || (view.geoMode==='district' && state.activeTab==='streets')) return () => '';
    if (view.parent) return p => {
      const name = typeof p === 'string' ? p : p.name;
      return name === parentName || view.geoMode === 'directCity' ? '' : name;
    };
    if (state.cityData && state.cityData.directTownCity && view.geoMode !== 'street') {
      return () => state.cityData.short;
    }
    return (p) => String(typeof p === 'string' ? p : (p && p.name) || '');
  }

  function areaLabel(color) {
    const dark=buckets.findIndex(b=>b.color===color)>=4;
    return {color:dark?'#ffffff':'#123e42',textBorderColor:dark?'#08566140':'#ffffff77'};
  }
  function buildRegions(view) {
    const regions = [];
    if (view.parent) regions.push({
      name:parentName, label:{show:false}, emphasis:{disabled:true},
      itemStyle:{areaColor:uncovered,borderColor:'#607e98',borderWidth:1.5}
    });
    for (const f of view.features) {
      const nm = f.properties.name;
      let price = null;
      let selected = false;
      let d = null;
      if (view.geoMode==='district' && state.activeTab==='streets') {
        regions.push({name:nm,itemStyle:{areaColor:uncovered,borderColor:'#607e98'}});
        continue;
      }
      if (view.geoMode==='district' && ['villages','lanes','fangCommunities','commerces'].includes(state.activeTab)) {
        regions.push({name:nm,label:{show:false},itemStyle:{areaColor:'#e3f4ef',borderColor:'#4e938a'}});
        continue;
      }
      if (view.geoMode === 'streetDetail') { regions.push({name:nm,itemStyle:{areaColor:'#d6eee7',borderColor:'#087869'}}); continue; }
      if (view.geoMode === 'street') {
        price = metric==='rent' ? f.properties.rentSqm : f.properties.sale;
        selected = !!(state.selectedStreet && sameStreet(state.selectedStreet, f));
        if (price == null) {
          if (selected) regions.push({ name: nm, itemStyle: { borderColor: '#0f766e', borderWidth: 2.2 } });
          continue;
        }
        const style = { areaColor: colorFor(price) };
        if (selected) {
          style.borderColor = '#0f766e';
          style.borderWidth = 2.2;
        }
        regions.push({ name:nm, itemStyle:style, label:areaLabel(style.areaColor) });
        continue;
      }
      if (view.geoMode === 'subCommunity') {
        price = metric==='rent' ? f.properties.rentSqm : f.properties.sale;
        selected = !!(state.selectedSubCommunity && sameSubCommunity(state.selectedSubCommunity, f));
        if (price == null) {
          if (selected) regions.push({ name: nm, itemStyle: { borderColor: '#7c3aed', borderWidth: 2.2 } });
          continue;
        }
        const style = { areaColor: colorFor(price) };
        if (selected) {
          style.borderColor = '#7c3aed';
          style.borderWidth = 2.2;
        }
        regions.push({ name:nm, itemStyle:style, label:areaLabel(style.areaColor) });
        continue;
      }
      if (view.geoMode === 'province') {
        const c = cityByAdcode[String(f.properties.adcode)];
        price = metric==='rent' ? rentForCity(c)?.sqm : c?.saleAvg;
      } else if (view.geoMode === 'directCity') {
        price = metric==='rent' ? (view.parent ? f.properties.rentSqm : rentForCity(state.cityData)?.sqm) : view.parent ? f.properties.sale : state.cityData.saleAvg;
      } else if (view.geoMode === 'districtNoGeo' && state.cityData.directTownCity) {
        price = metric==='rent' ? rentForCity(state.cityData)?.sqm : state.cityData.saleAvg;
      } else {
        d = findMergedDistrict(state.cityData, nm);
        const rent=metric==='rent' && rentForDistrict(state.cityData,d);
        price = metric==='rent' ? (rent?.fallback ? null : rent?.sqm) : d?.price;
        selected = view.geoMode === 'district' && state.district && d && sameMergedDistrict(d, state.district);
      }
      if (price == null) {
        if (selected) regions.push({ name: nm, itemStyle: { borderColor: '#0f766e', borderWidth: 2.2 } });
        continue;
      }
      const style = { areaColor: colorFor(price) };
      if (view.geoMode === 'district' && !selected) style.opacity = 0.36;
      if (selected) {
        style.borderColor = '#0f766e';
        style.borderWidth = 2.2;
      }
      regions.push({ name:nm, itemStyle:style, label:areaLabel(style.areaColor) });
    }
    return regions;
  }

  function getVisibleMarkers(view) {
    const c = state.cityData;
    if (state.level === 'province' || !c) return [];
    if (state.activeTab==='streets' && state.district) {
      return missingTowns(c,state.district).filter(t=>t.point).map(t=>({
        kind:'directory',obj:t.point,lng:t.point.xy[0],lat:t.point.xy[1],entry:t,
      }));
    }
    if (view.geoMode === 'subCommunity') return [];
    if (!state.selectedStreet && ['villages','lanes'].includes(state.activeTab))
      return districtPoints().filter(m=>m.group===state.activeTab);
    if (state.activeTab === 'listings') return [];
    if (state.level === 'city') {
      if (c.directTownCity) {
        return c.districts
          .filter((d) => d.lng != null && d.lat != null)
          .map((d) => ({ kind: 'fangDistrict', obj: d, lng: d.lng, lat: d.lat }));
      }
      return [];
    }
    const scoped = (state.selectedStreet && state.activeTab !== 'streets')
      ? getStreetChildrenCached(c, state.district, state.selectedStreet) : null;
    if (scoped && ['streetAll','villages','lanes'].includes(state.activeTab)) {
      const points = streetPoints();
      if (state.activeTab !== 'streetAll') return points.filter(m=>m.group===state.activeTab);
      return scoped.communities.map((obj,i)=>({kind:'fangCommunity',obj,lng:obj.lng,lat:obj.lat,
        showLabel:i<25 || sameFangCommunity(state.selectedCommunity,obj)})).concat(points);
    }
    if (state.activeTab === 'fangCommunities') {
      const fs = (scoped ? scoped.communities : fangCommunitiesInDistrict(c, state.district))
        .filter((x) => x.lng != null && x.lat != null);
      if (fs.length) {
        const sorted = fs.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
        const labelKeys = new Set(sorted.slice(0, 25).map((x) => x.key));
        if (state.selectedCommunity) labelKeys.add(state.selectedCommunity.key);
        return fs.map((x) => ({
          kind: 'fangCommunity', obj: x, lng: x.lng, lat: x.lat,
          showLabel: labelKeys.has(x.key),
        }));
      }
    }
    if (scoped && state.activeTab === 'fangCommunities') return [];
    const cs = (scoped ? scoped.commerces : commercesInDistrict(c, state.district))
      .filter((x) => x.lng != null && x.lat != null);
    if (cs.length) {
      return cs.map((x) => ({ kind: 'fangCommerce', obj: x, lng: x.lng, lat: x.lat }));
    }
    if (scoped) return [];
    return c.towns
      .filter((t) => t.lng != null && t.lat != null && sameDistrictName(t.parent, state.district.name))
      .map((t) => ({ kind: 'crepriceTown', obj: t, lng: t.lng, lat: t.lat }));
  }

  function markerPointData(marker) {
    let selected = false;
    if (marker.kind === 'fangCommerce') {
      selected = !!(state.selectedCommerce && state.selectedCommerce.key === marker.obj.key);
    } else if (marker.kind === 'fangCommunity') {
      selected = sameFangCommunity(state.selectedCommunity, marker.obj);
    } else if (marker.kind === 'crepriceTown') {
      selected = sameTown(marker.obj, state.selectedTown);
    }
    const baseColor = marker.kind === 'directory' ? '#b65a23' : marker.kind === 'place' ? pointColors[marker.group] : marker.kind === 'crepriceTown' ? '#7c3aed'
      : (marker.kind === 'fangCommunity' ? '#2563eb' : '#0f766e');
    const size = marker.kind === 'fangDistrict' ? 9 : (marker.kind === 'fangCommunity' ? 8 : 10);
    return {
      name: marker.obj.name,
      value: [marker.lng, marker.lat],
      symbolSize: selected ? 15 : size,
      itemStyle: {
        color: selected ? '#f59e0b' : baseColor,
        borderColor: '#ffffff',
        borderWidth: selected ? 2 : 1.5,
        shadowBlur: selected ? 10 : 4,
        shadowColor: selected ? 'rgba(245,158,11,.55)' : 'rgba(15,23,42,.28)',
      },
      label: selected ? {
        show: true,
        formatter: marker.obj.name,
        position: 'right',
        color: '#1f2937',
        fontSize: 11.5,
        fontWeight: 600,
        backgroundColor: 'rgba(255,255,255,.94)',
        borderColor: 'rgba(15,118,110,.2)',
        borderWidth: 1,
        padding: [3, 6],
        borderRadius: 6,
      } : {
        show: marker.kind === 'fangCommunity' ? !!marker.showLabel : true,
        formatter: marker.obj.name,
        position: 'top',
        color: marker.kind === 'fangCommunity' ? '#1e3a8a' : '#1e3a34',
        fontSize: marker.kind === 'fangCommunity' ? 9 : 9.5,
        fontWeight: 600,
        textBorderColor: 'rgba(255,255,255,.94)',
        textBorderWidth: 2.2,
      },
    };
  }

  const citySwitch = $('citySwitch');
  if (atlas.single) { citySwitch.options[0].remove(); citySwitch.disabled=true; citySwitch.parentElement.classList.add('fixed'); }
  for (const c of cityList) citySwitch.add(new Option(c.full, c.short));
  citySwitch.onchange = () => {
    searchInput.value = '';
    searchClear.hidden = true;
    if (citySwitch.value) enterCity(citySwitch.value);
    else goProvince();
    mapEl.scrollIntoView({block:'nearest'});
  };

  /* ---------------- render ---------------- */
  function render() {
    state.location = null;
    if (mapEl.classList.contains('place-active')) {
      mapEl.classList.remove('place-active');
      chart.resize();
    }
    state.locationProjects=[];
    citySwitch.value = state.city || '';
    $('cityName').textContent=state.city || '全省';
    breadcrumbEl.hidden=state.level==='province' || (atlas.single && state.level==='city' && !state.selectedTown);
    for (const b of document.querySelectorAll('[data-metric]')) b.setAttribute('aria-pressed',b.dataset.metric===metric);
    for (const link of $('regionNav').children) {
      const url=new URL(link.href);
      if (metric==='rent') url.searchParams.set('metric','rent');
      else url.searchParams.delete('metric');
      link.href=url.href;
    }
    chooseScale();
    hideTooltip();
    ensureActiveTab(getTabs());
    const view = getView();
    state.view = view;
    renderLegend();
    state.currentFeatures = view.features;
    const markers = getVisibleMarkers(view);
    state.visibleMarkers = markers;

    const option = {
      animationDuration: 450,
      animationDurationUpdate: 400,
      geo: {
        zlevel:0, map: view.mapName,
        aspectScale: Math.cos((GEO.province.features[0].properties.center?.[1] || 25) * Math.PI / 180),
        roam: true,
        zoom: view.zoom,
        center: view.center || undefined,
        scaleLimit: { min: 0.6, max: 26 },
        layoutCenter: ['50%', '50%'],
        layoutSize: view.layoutSize,
        label: {
          show: true,
          color: '#12231f',
          fontSize: view.geoMode==='province' ? (chart.getWidth()>650?14:10) : chart.getWidth()>650 ? 12 : 10,
          fontWeight: 600,
          fontFamily: '"PingFang SC","Microsoft YaHei",sans-serif',
          textBorderColor: 'rgba(255,255,255,.94)',
          textBorderWidth: 1.5,
          formatter: makeLabelFormatter(view),
        },
        itemStyle: { areaColor: NO_DATA, borderColor: '#ffffff', borderWidth: 1.4 },
        emphasis: {
          label: { color: '#081b17', fontWeight: 700 },
          itemStyle: { areaColor: '#fde68a', borderColor: '#f59e0b', borderWidth: 1.4 },
        },
        select: { disabled: true },
        regions: buildRegions(view),
        silent: false,
      },
      series: markers.length ? [{
        type: 'scatter',
        coordinateSystem: 'geo',
        z: 12,
        symbol: 'circle',
        cursor: 'pointer',
        data: markers.map((m) => markerPointData(m)),
        labelLayout: { hideOverlap: true },
        emphasis: { scale: 1.5 },
        tooltip: { show: false },
      }] : [],
    };
    // ECharts can suppress overlapping scatter labels and restore them when zooming.
    // Keep their anchors on the original polygons so name and polygon clicks agree.
    if (['city','street','subCommunity'].includes(view.geoMode)) {
      const byName=new Map(option.geo.regions.map(r=>[r.name,r]));
      const label=option.geo.label;
      const data=echarts.parseGeoJSON({type:'FeatureCollection',features:view.features}).map(region=>({
        name:region.name,value:region.getCenter().slice(0,2),label:byName.get(region.name)?.label,
      }));
      option.geo.label={show:false};
      option.geo.emphasis.label.show=false;
      option.series.unshift({
        type:'scatter',coordinateSystem:'geo',progressive:0,z:5,silent:true,animation:false,symbolSize:0.01,
        label:{...label,position:'inside',formatter:'{b}'},labelLayout:{hideOverlap:true},data,
      });
    }
    const laneLines = markers.filter(m=>m.obj.line);
    if (laneLines.length) option.series.push({
      type:'lines',coordinateSystem:'geo',polyline:true,silent:true,z:8,
      lineStyle:{color:pointColors.lanes,width:3,opacity:0.9},
      data:laneLines.map(m=>({coords:m.obj.line}))
    });
    chart.setOption(option, { notMerge: true });
    renderPanel();
    renderBreadcrumb();
    renderHint();
    if (state.selectedCommunity || state.selectedCommerce || state.selectedTown || state.selectedSubCommunity ||
        (state.selectedStreet && state.activeTab === 'streets')) revealPrice();
  }

  function renderHint() {
    let text = '点地图任意位置，查看所在区域房价与租金';
    if (state.selectedStreet && state.activeTab === 'streets') {
      const next = streetTarget();
      text = next ? '再点一次' + state.selectedStreet.properties.name + ' · ' + next.label : '该街道暂无下一级数据';
    }
    else if (state.level === 'province') text = '点地图任意位置，进入所在城市';
    else if (state.level === 'district') {
      if (state.view && state.view.geoMode === 'street') text = '点街道/镇查看聚合售价与租金；切换“商圈/街区”或“小区/楼盘”查看点位';
      else if (state.view && state.view.geoMode === 'subCommunity') text = '点社区/村边界查看聚合售价与租金（OSM 边界，非官方）；点空白处取消';
      else if (pointTabs.includes(state.activeTab) && streetPoints().length) text = '点标记看详情 · 点图例筛选';
      else if (state.activeTab === 'fangCommunities') text = '点小区/楼盘看参考售价与租金；点空白处取消';
      else if (state.activeTab === 'listings') text = '本区整租挂牌列表；点击房源可定位到对应小区';
      else text = '点商圈/街区点位看售价与租金，点空白处取消';
    } else if (state.cityData && state.cityData.directTownCity) text = '点片区点位进入片区，查看商圈与租金';
    else text = '点任意位置进入区县，查看区内街道/商圈/小区与租金';
    if (state.view.parent && !state.selectedStreet) text = '浅蓝区域缺少下级边界';
    if (state.level === 'district' && !state.cityData.directTownCity && !streetsInDistrict(state.cityData,state.district).length && !state.view.parent)
      text = '本区暂无街镇边界，显示区县范围';
    mapHint.textContent = text;
    fitMapHint();
  }

  /* ---------------- navigation ---------------- */
  function enterCity(short) {
    const c = cityModels[short];
    if (!c) return;
    state.level = 'city';
    state.city = short;
    state.cityData = c;
    state.district = null;
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = null;
    hideDropdown();
    render();
  }

  function enterDistrictByName(short, name) {
    const c = cityModels[short];
    if (!c || !name) return;
    state.city = short;
    state.cityData = c;
    let d = findMergedDistrict(c, name);
    if (!d) {
      d = {
        key: looseName(name), name, geoName: null, center: null,
        isFeature: false, code: null, lng: null, lat: null, price: null,
        priceSource: null, mom: null, yoy: null, fang: null, fangName: null,
        creprice: null, fangPrice: null, crepricePrice: null, rent: null, commerceCount: 0,
      };
    }
    state.level = 'district';
    state.district = d;
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = null;
    hideDropdown();
    render();
    mapEl.scrollIntoView({block:"nearest"});
  }

  function streetForPoint(city, group, point) {
    if (!state.selectedStreet || city !== state.cityData || !state.district) return null;
    const children = getStreetChildrenCached(city, state.district, state.selectedStreet);
    return children[group].some(x => x === point || (point.key && x.key === point.key))
      ? state.selectedStreet : null;
  }

  function enterCommerce(short, commerce) {
    const c = cityModels[short];
    if (!c || !commerce) return;
    const street = streetForPoint(c, 'commerces', commerce);
    state.city = short;
    state.cityData = c;
    let d = findMergedDistrict(c, commerce.districtGeoName || commerce.districtName);
    if (!d) {
      d = findMergedDistrict(c, commerce.districtName);
    }
    if (!d) {
      d = {
        key: looseName(commerce.districtGeoName || commerce.districtName),
        name: commerce.districtGeoName || commerce.districtName,
        geoName: commerce.districtGeoName || null, center: null,
        isFeature: false, code: null, lng: null, lat: null, price: null,
        priceSource: null, mom: null, yoy: null, fang: null, fangName: null,
        creprice: null, fangPrice: null, crepricePrice: null, rent: null, commerceCount: 0,
      };
    }
    state.level = 'district';
    state.district = street ? state.district : d;
    state.selectedCommerce = commerce;
    state.selectedCommunity = null;
    state.selectedStreet = street;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = 'commerces';
    hideDropdown();
    render();
    summaryCard.scrollTop = 0;
  }

  function enterFangCommunity(short, community) {
    const c = cityModels[short];
    if (!c || !community) return;
    const street = streetForPoint(c, 'communities', community);
    let d = findMergedDistrict(c, community.districtGeoName || community.districtName)
      || findMergedDistrict(c, community.districtName);
    if (!d) {
      d = {
        key: looseName(community.districtGeoName || community.districtName),
        name: community.districtGeoName || community.districtName,
        geoName: community.districtGeoName || null, center: null,
        isFeature: false, code: null, lng: null, lat: null, price: null,
        priceSource: null, mom: null, yoy: null, fang: null, fangName: null,
        creprice: null, fangPrice: null, crepricePrice: null, rent: null, commerceCount: 0,
      };
    }
    state.city = short;
    state.cityData = c;
    state.level = 'district';
    state.district = street ? state.district : d;
    state.selectedCommerce = null;
    state.selectedCommunity = community;
    state.selectedStreet = street;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = street && state.activeTab === 'streetAll' ? 'streetAll' : 'fangCommunities';
    hideDropdown();
    render();
    summaryCard.scrollTop = 0;
  }

  const pointTabs = ['streetAll','fangCommunities','villages','lanes'];
  const pointColors = {fangCommunities:'#2563eb',villages:'#087869',lanes:'#d35417'};
  const streetPointCache = new WeakMap();
  const districtCache=new WeakMap();
  function districtPoints() {
    const d=state.district;
    if (!d) return [];
    if (!districtCache.has(d)) {
      const rows=(placesByCity.get(state.city)||[]).filter(x=>sameDistrictName(x.district,d.geoName || d.name))
        .map(x=>({kind:'place',obj:x,lng:x.xy[0],lat:x.xy[1],group:x.line?'lanes':'villages'}));
      districtCache.set(d,rows);
    }
    return districtCache.get(d);
  }
  function streetPoints() {
    const f = state.selectedStreet;
    if (!f) return [];
    const key = f.properties;
    if (!streetPointCache.has(key)) {
      const rows = [];
      const seen = new Set();
      for (const x of placesByCity.get(state.city) || []) {
        const id = (x.line ? 'way:' : 'node:') + x.osm;
        if (seen.has(id) || !pointInGeometry(...x.xy,f.geometry)) continue;
        seen.add(id);
        rows.push({kind:'place',obj:x,lng:x.xy[0],lat:x.xy[1],group:x.line?'lanes':'villages'});
      }
      streetPointCache.set(key,rows);
    }
    return streetPointCache.get(key);
  }
  function pointGroups() {
    const rows = streetPoints();
    if (!rows.length) return [];
    const projects = getStreetChildrenCached(state.cityData,state.district,state.selectedStreet).communities;
    const villages = rows.filter(m=>!m.obj.line).length;
    return [
      {key:'streetAll',label:'全部',count:projects.length+rows.length},
      {key:'fangCommunities',label:'小区/楼盘',count:projects.length},
      {key:'villages',label:'村落',count:villages},
      {key:'lanes',label:'巷道',count:rows.length-villages}
    ].filter(t=>t.count);
  }
  function streetTarget() {
    if (!state.selectedStreet || !state.district) return null;
    const groups = pointGroups();
    if (groups.length) return {tab:'streetAll',label:'查看 ' + groups.slice(1).map(t=>t.count + (t.key==='lanes'?' 条':' 个')+t.label).join(' · ')};
    const subs = visibleSubCommunities(state.cityData, state.district);
    if (subs.length) return { tab:'subCommunities', label:'查看 ' + subs.length + ' 个社区/村' };
    const data = getStreetChildrenCached(state.cityData, state.district, state.selectedStreet);
    if (data.communities.length) return { tab:'fangCommunities', label:'查看 ' + data.communities.length + ' 个小区/楼盘' };
    if (data.commerces.length) return { tab:'commerces', label:'查看 ' + data.commerces.length + ' 个商圈' };
    return null;
  }

  function drillStreet() {
    const target = streetTarget();
    if (!target) return;
    state.selectedCommunity = state.selectedCommerce = state.selectedSubCommunity = null;
    state.activeTab = target.tab;
    render();
    summaryCard.scrollTop = listBody.scrollTop = 0;
    mapEl.scrollIntoView({block:"nearest"});
  }

  function enterStreet(short, feature) {
    const c = cityModels[short];
    if (!c || !feature) return;
    const p = feature.properties || {};
    const d = findMergedDistrict(c, p.districtGeoName) || null;
    state.city = short;
    state.cityData = c;
    state.district = d;
    state.level = d ? 'district' : 'city';
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = feature;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = d ? 'streets' : null;
    hideDropdown();
    render();
  }

  function enterSubCommunity(short, feature) {
    const c = cityModels[short];
    if (!c || !feature) return;
    const p = feature.properties || {};
    const d = findMergedDistrict(c, p.districtGeoName) || null;
    const keepStreet = state.selectedStreet
      && streetId(state.selectedStreet) === String(p.streetOsmId || '');
    state.city = short;
    state.cityData = c;
    state.district = d;
    state.level = d ? 'district' : 'city';
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    if (!keepStreet) state.selectedStreet = null;
    state.selectedSubCommunity = feature;
    state.selectedTown = null;
    state.activeTab = d ? 'subCommunities' : null;
    hideDropdown();
    render();
  }

  function enterTown(short, town) {
    const c = cityModels[short];
    if (!c || !town) return;
    state.city = short;
    state.cityData = c;
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = town;
    state.activeTab = 'towns';
    hideDropdown();
    if (c.directTownCity) {
      state.level = 'city';
      state.district = null;
    } else {
      const d = findMergedDistrict(c, town.parent);
      if (d) {
        state.level = 'district';
        state.district = d;
      } else {
        state.level = 'city';
        state.district = null;
      }
    }
    render();
  }

  function goProvince() {
    if (atlas.single) return enterCity(cityList[0].short);
    state.level = 'province';
    state.city = null;
    state.cityData = null;
    state.district = null;
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = null;
    hideDropdown();
    render();
  }
  function goCity() {
    if (!state.cityData) return goProvince();
    state.level = 'city';
    state.district = null;
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = null;
    hideDropdown();
    render();
  }
  function goDistrict() {
    if (!state.district) return goCity();
    state.level = 'district';
    state.selectedCommerce = null;
    state.selectedCommunity = null;
    state.selectedStreet = null;
    state.selectedSubCommunity = null;
    state.selectedTown = null;
    state.activeTab = null;
    hideDropdown();
    render();
  }

  /* ---------------- map pointer helpers ---------------- */
  function nearestMarkerByPixel(x, y, threshold) {
    let best = null;
    // Rendered text may sit directly above a different marker.
    const label = chart.getZr().storage.getDisplayList().slice().reverse().find(el =>
      el.type === 'tspan' && !el.invisible && el.contain(x,y) &&
      state.visibleMarkers.some(m => m.obj.name === el.style.text));
    let bestD = label ? Infinity : threshold * threshold;
    for (const m of state.visibleMarkers) {
      const px = chart.convertToPixel({ geoIndex: 0 }, [m.lng, m.lat]);
      if (!px) continue;
      const dx = px[0] - x, dy = px[1] - y;
      const d = dx * dx + dy * dy;
      if (label && m.obj.name !== label.style.text && d > 9) continue;
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }
  function regionAtClick(coord, x, y) {
    const label = chart.getZr().storage.getDisplayList().find(el =>
      el.type === 'tspan' && !el.invisible && el.contain(x,y) &&
      state.currentFeatures.some(f => f.properties.name === el.style.text));
    return label ? state.currentFeatures.find(f => f.properties.name === label.style.text) : findRegionFeature(coord);
  }

  chart.getZr().on('click', (ev) => {
    const x = ev.offsetX, y = ev.offsetY;
    hideTooltip();
    const coord = chart.convertFromPixel({ geoIndex: 0 }, [x, y]);

    if (state.location) {
      for(const p of state.locationProjects || []) {
        const [px,py]=chart.convertToPixel({geoIndex:0},[p.lng,p.lat]);
        if(Math.hypot(px-x,py-y)<10) return enterFangCommunity(state.city,p);
      }
      if (state.selectedStreet || state.district) return render();
      const district = findRegionFeature(coord);
      if (district && !state.cityData.directTownCity) enterDistrictByName(state.city, district.properties.name);
      else goCity();
      return;
    }
    if (state.level === 'province') {
      // Labels can extend beyond narrow coastal polygons.
      const label = chart.getZr().storage.getDisplayList().find(el =>
        el.type === 'tspan' && cityByShort[el.style.text] && el.contain(x, y));
      if (label) { enterCity(label.style.text); return; }
      const f = findRegionFeature(coord);
      if (!f) return;
      const c = cityByAdcode[String(f.properties.adcode)];
      if (c) enterCity(c.short);
      return;
    }

    if (state.level === 'city') {
      const c = state.cityData;
      if (c.directTownCity) {
        const near = nearestMarkerByPixel(x,y,10);
        const f = findRegionFeature(coord);
        const name = near?.obj.name || f?.properties.districtGeoName;
        if (name) enterDistrictByName(c.short, name);
        else mapHint.textContent = '该位置缺少镇街边界，请从列表选择片区';
        return;
      }
      const near = nearestMarkerByPixel(x, y, 14);
      if (near) {
        if (near.kind === 'fangCommerce') { enterCommerce(c.short, near.obj); return; }
        if (near.kind === 'crepriceTown') { enterTown(c.short, near.obj); return; }
      }
      const f = regionAtClick(coord,x,y);
      if (!f) return;
      enterDistrictByName(c.short, f.properties.name);
      return;
    }

    if (state.level === 'district') {
      const c = state.cityData;
      if (state.activeTab==='streets') {
        const near=nearestMarkerByPixel(x,y,12);
        if (near?.kind==='directory') return showDirectory(near.entry);
      }
      if (state.view.parent && !regionAtClick(coord,x,y) && coord &&
          pointInGeometry(coord[0],coord[1],state.view.parent.geometry)) {
        if (state.view.geoMode === 'street') state.selectedStreet = null;
        state.selectedSubCommunity = null;
        render();
        showTooltip({name:state.view.parent.properties.name,missingBoundary:true,
          note:'此处未收录下级边界，保留上级范围。'},x,y);
        return;
      }
      if (state.view && state.view.geoMode === 'street') {
        const sf = regionAtClick(coord,x,y);
        if (sf) {
          if (sameStreet(sf, state.selectedStreet)) return drillStreet();
          state.selectedStreet = sf;
          state.selectedCommerce = null;
          state.selectedTown = null;
          state.activeTab = 'streets';
          render();
        } else if (state.selectedStreet) {
          state.selectedStreet = null;
          state.selectedSubCommunity = null;
          render();
        }
        return;
      }
      if (state.view && state.view.geoMode === 'subCommunity') {
        const sf = regionAtClick(coord,x,y);
        if (sf) {
          state.selectedSubCommunity = sf;
          state.selectedCommerce = null;
          state.selectedCommunity = null;
          state.selectedTown = null;
          state.activeTab = 'subCommunities';
          render();
        } else if (state.selectedSubCommunity) {
          state.selectedSubCommunity = null;
          render();
        }
        return;
      }
      const near = nearestMarkerByPixel(x, y, 26);
      if (near?.kind === 'place') return window.locatePlace(near.obj,true);
      if (near) {
        if (near.kind === 'fangCommerce') { enterCommerce(c.short, near.obj); return; }
        if (near.kind === 'fangCommunity') { enterFangCommunity(c.short, near.obj); return; }
        if (near.kind === 'crepriceTown') { enterTown(c.short, near.obj); return; }
      }
      const f = findRegionFeature(coord);
      if (f && !c.directTownCity) {
        const d = findMergedDistrict(c, f.properties.name);
        if (d && state.district && !sameMergedDistrict(d, state.district)) {
          enterDistrictByName(c.short, d.name);
          return;
        }
      }
      if (state.selectedCommerce || state.selectedCommunity || state.selectedTown) {
        state.selectedCommerce = null;
        state.selectedCommunity = null;
        state.selectedSubCommunity = null;
        state.selectedTown = null;
        render();
      }
    }
  });

  /* ---------------- tooltip ---------------- */
  function rentInline(rent) {
    if (!rent) return '';
    if (rent.sqm != null) {
      const fb = rent.fallback ? '<span class="tt-rent-note">（参考）</span>' : '';
      const bits = [`租金 <strong>${fmtSqm(rent.sqm)}</strong> 元/月/㎡`];
      if (rent.historical) bits.push('历史 '+esc(rent.month));
      if (rent.total != null) bits.push(`${rent.samples===1 ? "挂牌" : "中位"} <strong>${fmtPrice(rent.total)}</strong> 元/月${rent.totalBasis ? "（"+rent.totalBasis+"）" : ""}`);
      if (rent.samples != null) bits.push(`n=${rent.samples}`);
      return `<div class="tt-rent">${bits.join(' · ')}${fb}</div>`;
    }
    if (rent.monthlyRent != null) {
      const fb = rent.fallback ? '<span class="tt-rent-note">（参考）</span>' : '';
      const extra = rent.kind === 'sample' ? ` · n=${rent.samples}` : (rent.points ? ` · ${rent.points} 个月走势` : '');
      return `<div class="tt-rent">租金约 <strong>${fmtPrice(rent.monthlyRent)}</strong> 元/月${extra}${fb}</div>`;
    }
    return '';
  }

  function describeTown(t) {
    return {
      kind: 'town', name: t.name,
      sub: state.cityData.short + (t.parent && t.parent !== '全市' ? ' · ' + t.parent : ''),
      price: t.price, mom: t.mom, yoy: t.yoy, note: '中国房价行情街镇挂牌均价样本',
    };
  }

  function districtTime(d) {
    if (d.priceSource==='review' || !d.price) return '';
    if (d.priceSource==='fang') return d.fang?.asOf ? ' · 采集于 '+d.fang.asOf : '';
    const row=d.creprice;
    if(row?.samples&&row.method!=='resale'&&d.priceSource==='reviewed'){
      return ' · '+(row.historical?'历史 ':'')+(['new','street'].includes(row.method)?'':'索引约 ')+row.month;
    }
    return row?.month ? ' · '+(row.historical?'历史 ':'')+(row.fromMonth?row.fromMonth+' 至 ':'')+row.month : '';
  }
  function describeDistrictMerged(c, d, fallbackName) {
    if (!d) {
      return {
        kind: 'district', name: fallbackName || '—', sub: c ? c.short : '',
        price: null, mom: null, yoy: null, rent: c ? rentForCity(c) : null,
        note: '暂无公开均价样本',
      };
    }
    const description = d.priceSource==='reviewed' ? d.creprice.sourceLabel : d.priceSource==='review' ? '审核修正' : d.priceSource==='gotohui' ? '聚汇数据二手房均价' : d.fangPrice != null ? '房天下区县参考均价'
      : (d.crepricePrice != null ? '中国房价行情区县样本' : '暂无公开均价样本');
    return {
      kind: 'district', name: d.name, sub: c.short + (d.geoName ? '' : ' · 片区'),
      price: d.price, mom: d.mom, yoy: d.yoy,
      rent: rentForDistrict(c, d), note: description + districtTime(d),
    };
  }

  function describeFeature(f) {
    if (!f) return null;
    const view = state.view;
    const c = state.cityData;
    const nm = f.properties.name;
    if (view.geoMode === 'subCommunity') {
      const p = f.properties || {};
      const d = state.district;
      const { sale, count } = localSamples(c, d, f);
      return {
        kind: 'subCommunity', name: p.name,
        sub: [c.short, d && d.name, p.streetName].filter(Boolean).join(' · '),
        price: sale, mom: null, yoy: null, rent: subCommunityRent(c, d, f),
        note: `OSM 非官方边界 · ${count} 个小区参考价` + (sale == null ? '，不足 5 个不汇总' : '的中位数'),
      };
    }
    if (view.geoMode === 'street') {
      const p = f.properties || {};
      const d = state.district;
      const sale = p.sale != null ? p.sale : (d && d.price != null ? d.price : null);
      const fallback = p.sale == null && sale != null;
      return {
        kind: 'street', name: p.name,
        sub: `${c.short}${d ? ' · ' + d.name : ''}${p.localId ? ' · 历史村界合并' : ''}${fallback ? ' · 区县参考' : ''}`,
        price: sale, mom: null, yoy: null,
        rent: streetRent(c, d, f),
        note: p.sale != null
          ? `街道/镇内 ${streetSaleBasis(p)}参考价中位数`
          : (fallback ? '街道内价格样本不足，显示区县参考价' : '街道内暂无公开价格样本'),
      };
    }
    if (view.geoMode === 'province') {
      const model = cityByAdcode[String(f.properties.adcode)];
      if (!model) return null;
      return {
        kind: 'city', name: model.short, sub: atlas.title + ' · ' + basisLabel(model.saleBasis),
        price: model.saleAvg, mom: null, yoy: null,
        rent: rentForCity(model), note: basisLabel(model.saleBasis),
      };
    }
    if (view.geoMode === 'directCity' && view.parent) {
      const d = findMergedDistrict(c, f.properties.districtGeoName);
      return describeDistrictMerged(c,d,nm);
    }
    if (view.geoMode === 'directCity' || (view.geoMode === 'districtNoGeo' && c.directTownCity)) {
      return {
        kind: 'city', name: c.short, sub: atlas.title + ' · ' + basisLabel(c.saleBasis),
        price: c.saleAvg, mom: null, yoy: null,
        rent: rentForCity(c), note: '片区均价为已收录片区参考均价简单平均',
      };
    }
    const d = findMergedDistrict(c, nm);
    return describeDistrictMerged(c, d, nm);
  }

  function describeMarker(m) {
    const c = state.cityData;
    if (m.kind==='directory') return {name:m.obj.name,sub:'街镇定位点',missingBoundary:true,note:'未收录边界，点击查看附近小区'};
    if (m.kind === 'place') return {name:m.obj.name,sub:m.obj.line?'巷道路段':'村落地名点',
      missingBoundary:true,note:'点击定位，查看附近小区参考价'};
    if (m.kind === 'fangDistrict') {
      return describeDistrictMerged(c, m.obj, m.obj.name);
    }
    if (m.kind === 'crepriceTown') return describeTown(m.obj);
    if (m.kind === 'fangCommerce') {
      const x = m.obj;
      const d = findMergedDistrict(c, x.districtGeoName || x.districtName);
      return {
        kind: 'commerce', name: x.name,
        sub: c.short + (d ? ' · ' + d.name : (x.districtName ? ' · ' + x.districtName : '')),
        price: x.price, mom: null, yoy: null,
        rent: rentForCommerce(c, x), note: '房天下商圈参考均价',
      };
    }
    if (m.kind === 'fangCommunity') {
      const x = m.obj;
      const d = findMergedDistrict(c, x.districtGeoName || x.districtName);
      const commerce = (c.commerces || []).find((y) => y.key === x.commerceKey);
      return {
        kind: 'fangCommunity', name: x.name,
        sub: c.short + (d ? ' · ' + d.name : '') + (commerce ? ' · ' + commerce.name : ''),
        price: x.price, mom: null, yoy: null,
        rent: rentForFangCommunity(c, x),
        note: '房天下小区参考均价' + (x.rent ? (x.rent.samples===1 ? "；单条整租挂牌" : "；租金为小区整租挂牌中位数") : ''),
      };
    }
    return null;
  }

  function findHoverTarget(x, y) {
    if (state.level !== 'province' && state.visibleMarkers.length) {
      const near = nearestMarkerByPixel(x, y, 11);
      if (near) return describeMarker(near);
    }
    const coord = chart.convertFromPixel({ geoIndex: 0 }, [x, y]);
    if (!coord) return null;
    const f = regionAtClick(coord,x,y);
    if (f) return describeFeature(f);
    const parent = state.view.parent;
    if (parent && pointInGeometry(coord[0],coord[1],parent.geometry)) {
      return {name:parent.properties.name, missingBoundary:true, note:'此处缺少下级边界，无法定位到更小区域。'};
    }
    return null;
  }

  function tooltipHtml(info) {
    if (!info) return '';
    const sub = info.sub ? `<span class="tt-sub">${esc(info.sub)}</span>` : '';
    let body;
    if (info.missingBoundary) body = '';
    else if (info.price == null) {
      body = '<div class="tt-nodata">暂无公开均价样本</div>';
    } else {
      body = `<div class="tt-price">${fmtPrice(info.price)}<small>元/㎡</small></div>`;
    }
    const metaParts = [];
    if (info.mom != null && info.mom !== '') metaParts.push(trendInline(info.mom, '环比'));
    if (info.yoy != null && info.yoy !== '') metaParts.push(trendInline(info.yoy, '同比'));
    const meta = metaParts.length ? `<div class="tt-meta">${metaParts.join('')}</div>` : '';
    const rent = rentInline(info.rent);
    return `<div class="tt-head"><span class="tt-title">${esc(info.name)}</span>${sub}</div>${body}${meta}${rent}<div class="tt-note">${esc(info.note || '')}</div>`;
  }

  function showTooltip(info, x, y) {
    if (!info) return hideTooltip();
    mapTooltip.innerHTML = tooltipHtml(info);
    mapTooltip.hidden = false;
    const cardRect = mapCard.getBoundingClientRect();
    const tw = mapTooltip.offsetWidth, th = mapTooltip.offsetHeight;
    x += mapEl.offsetLeft; y += mapEl.offsetTop;
    let left = x + 16, top = y + 16;
    if (left + tw > cardRect.width - 10) left = x - tw - 16;
    if (top + th > cardRect.height - 10) top = y - th - 16;
    left = Math.max(8, left);
    top = Math.max(8, top);
    mapTooltip.style.left = left + 'px';
    mapTooltip.style.top = top + 'px';
  }
  function hideTooltip() { mapTooltip.hidden = true; }

  chart.getZr().on('mousemove', (ev) => {
    if (state.location) return;
    const info = findHoverTarget(ev.offsetX, ev.offsetY);
    if (info) showTooltip(info, ev.offsetX, ev.offsetY);
    else hideTooltip();
  });
  chart.getZr().on('globalout', hideTooltip);
  mapCard.addEventListener('mouseleave', hideTooltip);
  document.querySelector('.map-toolbar').addEventListener('mouseenter', hideTooltip);

  /* ---------------- breadcrumb ---------------- */
  function renderBreadcrumb() {
    const parts = [];
    if (state.level === 'province') {
      parts.push('<span class="crumb is-current">'+atlas.title+'</span>');
    } else {
      if (!atlas.single) parts.push('<button type="button" class="crumb" data-nav="province">'+atlas.title+'</button>');
      if (state.cityData) {
        const cityCurrent = state.level === 'city' && !state.selectedTown && !state.selectedStreet && !state.selectedCommunity && !state.selectedSubCommunity;
        if (!atlas.single) parts.push('<span class="crumb-sep">/</span>');
        if (cityCurrent) parts.push(`<span class="crumb is-current">${esc(state.cityData.short)}</span>`);
        else parts.push(`<button type="button" class="crumb" data-nav="city">${esc(state.cityData.short)}</button>`);
      }
      if (state.district) {
        const districtCurrent = !state.location && state.level === 'district' && !state.selectedCommerce && !state.selectedCommunity && !state.selectedTown && !state.selectedStreet && !state.selectedSubCommunity;
        parts.push('<span class="crumb-sep">/</span>');
        if (districtCurrent) parts.push(`<span class="crumb is-current">${esc(state.district.name)}</span>`);
        else parts.push(`<button type="button" class="crumb" data-nav="district">${esc(state.district.name)}</button>`);
      }
      if (state.selectedStreet && (state.selectedCommerce || state.selectedCommunity || state.selectedSubCommunity)) {
        parts.push('<span class="crumb-sep">/</span><button class="crumb" data-nav="street">' +
          esc(state.selectedStreet.properties.name) + '</button>');
      }
      if (state.selectedCommerce) {
        parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">' + esc(state.selectedCommerce.name) + '</span>');
      } else if (state.selectedCommunity) {
        parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">' + esc(state.selectedCommunity.name) + '</span>');
      } else if (state.selectedSubCommunity) {
        parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">' + esc((state.selectedSubCommunity.properties || {}).name || '') + '</span>');
      } else if (state.selectedStreet) {
        const name = esc(state.selectedStreet.properties.name);
        const target = streetTarget();
        parts.push('<span class="crumb-sep">/</span>');
        if (state.activeTab !== 'streets') {
          parts.push('<button class="crumb" data-nav="street">' + name + '</button>');
          parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">' +
            esc(state.location?.name || (state.activeTab === 'streetAll' ? '小区与村巷' : getTabs().find(t => t.key === state.activeTab)?.label || '')) + '</span>');
        } else if (target) {
          parts.push('<button class="crumb is-current" data-nav="drill" title="' + target.label + '">' + name + ' ›</button>');
        } else parts.push('<span class="crumb is-current">' + name + '</span>');
      } else if (state.location) {
        parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">'+esc(state.location.name)+'</span>');
      } else if (state.selectedTown) {
        parts.push('<span class="crumb-sep">/</span><span class="crumb is-current">' + esc(state.selectedTown.name) + '</span>');
      }
    }
    breadcrumbEl.innerHTML = parts.join('');
  }
  breadcrumbEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-nav]');
    if (!btn) return;
    const nav = btn.getAttribute('data-nav');
    if (nav === 'drill') drillStreet();
    else if (nav === 'street') enterStreet(state.city, state.selectedStreet);
    else if (nav === 'province') goProvince();
    else if (nav === 'city') goCity();
    else if (nav === 'district') goDistrict();
  });

  /* ---------------- side panel ---------------- */
  function getTabs() {
    if (state.level === 'province') return [];
    const c = state.cityData;
    const tabs = [];
    if (state.level === 'city') {
      if (c.districts.length) {
        const zones=atlas.code==='440000'?0:c.districts.filter(d=>!d.isFeature).length;
        tabs.push({ key:'districts',label:c.directTownCity?'镇街/片区':'区县',count:c.districts.length-zones });
        if (zones) tabs.push({key:'zones',label:'市场片区',count:zones});
      }
      if (c.towns.length) tabs.push({ key: 'towns', label: '街镇样本', count: c.towns.length });
      if (c.communities.length) tabs.push({ key: 'communities', label: '小区榜单', count: c.communities.length });
      return tabs;
    }
    const groups = pointGroups();
    if (groups.length && state.activeTab !== 'streets') tabs.push(...groups);
    const sts = streetsInDistrict(c, state.district);
    const missing = missingTowns(c,state.district);
    if (sts.length || missing.length) tabs.push({ key: 'streets', label: '街道/镇', count: sts.length + missing.length });
    if (!state.selectedStreet) {
      const points = districtPoints();
      const lanes = points.filter(m=>m.obj.line).length;
      if (points.length>lanes) tabs.push({key:'villages',label:'村落',count:points.length-lanes});
      if (lanes) tabs.push({key:'lanes',label:'巷道',count:lanes});
    }
    const subs = visibleSubCommunities(c, state.district);
    if (subs.length) tabs.push({ key: 'subCommunities', label: '社区/村(OSM)', count: subs.length });
    const scoped = state.selectedStreet
      ? getStreetChildrenCached(c, state.district, state.selectedStreet) : null;
    const cs = scoped ? scoped.commerces : commercesInDistrict(c, state.district);
    if (cs.length) tabs.push({ key: 'commerces', label: '商圈/街区', count: cs.length });
    const fcs = scoped ? scoped.communities : fangCommunitiesInDistrict(c, state.district);
    if (groups.length && state.activeTab === 'streets') tabs.push(...groups);
    if (!groups.length && fcs.length) tabs.push({ key: 'fangCommunities', label: '小区/楼盘', count: fcs.length });
    const lcs = scoped ? scoped.listings : listingsInDistrict(c, state.district);
    if (lcs.length) tabs.push({ key: 'listings', label: '租赁挂牌', count: lcs.length });
    const townCount = c.towns.filter((t) => sameDistrictName(t.parent, state.district.name)).length;
    if (townCount) tabs.push({ key: 'towns', label: '街镇样本', count: townCount });
    const commCount = c.communities.filter((x) => sameDistrictName(x.parent, state.district.name)).length;
    if (commCount) tabs.push({ key: 'communities', label: '小区榜单', count: commCount });
    return tabs;
  }

  function ensureActiveTab(tabs) {
    if (!tabs.length) { state.activeTab = null; return; }
    if (tabs.some((t) => t.key === state.activeTab)) return;
    const preference = state.level === 'city'
      ? ['districts', 'towns', 'communities', 'streets', 'commerces', 'fangCommunities']
      : ['streets', 'subCommunities', 'commerces', 'fangCommunities', 'listings', 'towns', 'communities'];
    for (const k of preference) {
      if (tabs.some((t) => t.key === k)) { state.activeTab = k; return; }
    }
    state.activeTab = tabs[0].key;
  }

  function rentBlockHtml(rent) {
    if (!rent && state.selectedSubCommunity) return '<div class="summary-rent">参考租金 · 样本不足</div>';
    if (!rent) {
      return '<div class="summary-rent is-empty"><div class="summary-rent-head"><span>参考租金</span></div><div class="summary-rent-empty-text">暂无公开租金样本</div></div>';
    }
    const fb = rent.fallback ? '<span class="rent-fallback">' + esc(rent.note.split(' · ')[0]) + '</span>' : '';
    const label = rent.samplesLabel || '条整租样本';
    let value, sub;
    if (rent.sqm != null) {
      value = `${fmtSqm(rent.sqm)}<small>元/月/㎡</small>`;
      const bits = [];
      if (rent.kind === 'creprice') bits.push(rent.reference?'实价登记':'中国房价行情');
      if (rent.month) bits.push((rent.historical?'历史 · ':'')+esc(rent.fromMonth?rent.fromMonth+' 至 '+rent.month:rent.month));
      if (rent.asOf) bits.push(esc((rent.source||'')+' 采集于 '+rent.asOf));
      if (rent.total != null) bits.push(`${rent.samples === 1 && !rent.totalBasis ? "挂牌月租" : "中位月租"} <strong>${fmtPrice(rent.total)}</strong> 元/月${rent.totalBasis ? "（"+rent.totalBasis+"）" : ""}`);
      if (rent.samples != null) bits.push(`${rent.totalBasis ? '单价来自 ' : ''}${rent.samples} ${esc(label)}`);
      sub = bits.join(' · ');
    } else if (rent.kind === 'sample') {
      value = `${fmtPrice(rent.monthlyRent)}<small>元/月</small>`;
      sub = `${rent.samples != null ? rent.samples + ' ' : ''}${esc(label)}中位月租`;
    } else {
      value = `${fmtPrice(rent.monthlyRent)}<small>元/月</small>`;
      sub = `房天下租金走势 · ${rent.points} 个月 · 最新 ${esc(rent.latestMonth || '—')}`;
    }
    return `<div class="summary-rent">
      <div class="summary-rent-head"><span>参考租金</span>${fb}</div>
      <div class="summary-rent-value">${value}</div>
      <div class="summary-rent-sub">${sub}</div>
      <div class="summary-rent-note">${esc(rent.note || '')}</div>
    </div>`;
  }

  function summaryModel() {
    const c = state.cityData;
    if (state.selectedCommerce) {
      const x = state.selectedCommerce;
      const d = findMergedDistrict(c, x.districtGeoName || x.districtName);
      return {
        eyebrow: '商圈/街区', title: x.name,
        sub: c.short + (d ? ' · ' + d.name : (x.districtName ? ' · ' + x.districtName : '')),
        price: x.price, mom: null, yoy: null, clear: true, clearAction: 'clear-commerce',
        rent: rentForCommerce(c, x),
        note: '房天下商圈参考均价'+(x.asOf?' · 采集于 '+x.asOf:'')+'。可从商圈列表切换，或点地图空白处清除选择。',
      };
    }
    if (state.selectedCommunity) {
      const x = state.selectedCommunity;
      const commerce = (c.commerces || []).find((y) => y.key === x.commerceKey);
      const d = findMergedDistrict(c, x.districtGeoName || x.districtName) || state.district;
      let price = x.price;
      let fallbackSrc = '';
      if (price == null && commerce && commerce.price != null) { price = commerce.price; fallbackSrc = '商圈参考'; }
      if (price == null && d && d.price != null) { price = d.price; fallbackSrc = '区县参考'; }
      const rent = rentForFangCommunity(c, x);
      const allSamples = listingsForCommunity(c, x).slice().sort((a, b) => (b.sqm || 0) - (a.sqm || 0));
      let note = '房天下小区/楼盘参考均价'+(x.asOf?' · 采集于 '+x.asOf:'')+'。';
      if (x.rent?.samples === 1) note += " 仅有一条整租挂牌，按原面积展示，不推算其他面积月租。";
      else if (x.rent && x.rent.samples) note += ` 租金为小区内 ${x.rent.samples} 条整租挂牌样本的中位数。`;
      else note += ' 小区暂无专属整租样本，租金回退到商圈/区县参考并标注“参考”。';
      note += ' 可点击“小区/楼盘”列表切换，或点地图空白处/“清除小区”返回。';
      return {
        eyebrow: '小区/楼盘', title: x.name,
        sub: c.short + (d ? ' · ' + d.name : '') + (commerce ? ' · ' + commerce.name : '') + (fallbackSrc ? ' · ' + fallbackSrc : ''),
        price, saleBasis: fallbackSrc, mom: null, yoy: null, clear: true, clearAction: 'clear-community',
        rent, note,
        samples: allSamples.slice(0, 4), sampleTotal: allSamples.length,
      };
    }
    if (state.selectedSubCommunity) {
      const f = state.selectedSubCommunity;
      const p = f.properties || {};
      const d = state.district;
      const children = localSamples(c, d, f);
      const sale = children.sale;
      const rent = subCommunityRent(c, d, f);
      let note = 'OSM 非官方边界 · 仅按同区小区点位近似归属。';
      note += sale == null ? '小区售价样本不足 5 个，不汇总。' : `售价取 ${children.count} 个小区参考价的中位数。`;
      if (!rent) note += '有整租样本的小区不足 5 个，不汇总租金。';
      if (p.districtConflicts || children.communities.length !== p.communityCount) note += '部分点位区镇归属不一致，已排除。';
      return {
        eyebrow: '社区/村(OSM)', title: p.name,
        sub: c.short + (d ? ' · ' + d.name : '') + (p.streetName ? ' · ' + p.streetName : '') ,
        price: sale, mom: null, yoy: null, clear: true, clearAction: 'clear-subcommunity',
        rent, note,
        childrenLabel: '社区/村内',
        streetChildren: {
          communities: children.communities.slice(0, 4), communityTotal: children.communities.length,
          listings: children.listings.slice(0, 3), listingTotal: children.listings.length,
        },
      };
    }
    if (state.selectedStreet) {
      const f = state.selectedStreet;
      const p = f.properties || {};
      const d = state.district;
      const sale = p.sale != null ? p.sale : (d && d.price != null ? d.price : null);
      const fallback = p.sale == null && sale != null;
      const rent = streetRent(c, d, f);
      const kindLabel = p.kind === 'street' ? '当前街道' : (p.kind === 'town' ? '当前镇' : '当前街道/镇');
      const children = streetChildren(c, d, f);
      let note = p.sale != null
        ? `价格取街道/镇内 ${streetSaleBasis(p)}参考价中位数。`
        : (fallback ? '街道/镇内价格样本不足，暂显示所属区县参考均价。' : '街道/镇内暂无公开价格样本。');
      if (rent?.fallback) note += ' 本街道租金样本不足，显示上级区域参考。';
      if (children.communities.length || children.listings.length) {
        note += ` 街道内下钻：${children.communities.length} 个小区/楼盘、${children.listings.length} 条整租挂牌样本。`;
      }
      return {
        eyebrow: kindLabel, title: p.name, streetInfo: p,
        sub: c.short + (d ? ' · ' + d.name : '') + (p.localId ? ' · 历史村界合并' : '') + (fallback ? ' · 区县参考'+districtTime(d) : p.sale != null ? ' · ' + streetSaleBasis(p) + '中位数' : ''),
        price: sale, saleBasis: fallback ? '区县参考' : '', mom: null, yoy: null, clear: true, clearAction: 'clear-street',
        rent, note,
        streetChildren: {
          communities: children.communities.slice(0, 4), communityTotal: children.communities.length,
          listings: children.listings.slice(0, 3), listingTotal: children.listings.length,
        },
      };
    }
    if (state.selectedTown) {
      const t = state.selectedTown;
      const parent = t.parent && t.parent !== '全市' ? ' · ' + t.parent : '';
      const rent = rentForCity(c);
      return {
        eyebrow: '街镇样本', title: t.name, sub: c.short + parent,
        price: t.price, mom: t.mom, yoy: t.yoy, clear: true, clearAction: 'clear-town',
        rent: rent ? { ...rent, fallback: true, note: '全市参考 · ' + rent.note } : null,
        note: '中国房价行情街镇挂牌均价样本。可点击左侧列表切换，或点空白处/“清除街镇”返回。',
      };
    }
    if (state.level === 'province') {
      return {
        eyebrow: atlas.title+' · 概览', title: atlas.title, sub: '区县/片区参考均价（非官方口径）',
        price: provinceAvg, mom: null, yoy: null, clear: false,
        rent: null, showRent: false,
        note: `按已收录的 ${provinceStats.districts} 个区县/片区参考均价简单平均；覆盖 ${provinceStats.streets} 个街道/镇边界、${provinceStats.commerces} 个商圈/街区、${provinceStats.fangCommunities} 个小区/楼盘点位。`,
      };
    }
    if (state.level === 'city') {
      const parts = [`已收录 ${c.districts.length} 个区县/片区`, `${c.commerces.length} 个商圈/街区`];
      if ((c.fangCommunities || []).length) parts.push(`${c.fangCommunities.length} 个小区/楼盘点位`);
      if (c.streetFeatures.length) parts.push(`${c.streetFeatures.length} 个街道/镇边界`);
      if (c.towns.length) parts.push(`${c.towns.length} 个街镇样本`);
      if (c.communities.length) parts.push(`${c.communities.length} 个小区样本`);
      return {
        eyebrow: '当前城市', title: c.full, sub: basisLabel(c.saleBasis),
        price: c.saleAvg, mom: null, yoy: null, clear: false,
        rent: rentForCity(c),
        note: parts.join('、') + '。城市价格采用' + basisLabel(c.saleBasis) + '，非官方口径。进入区县可看街道/镇边界、商圈与小区/楼盘。',
      };
    }
    // district level
    const d = state.district;
    const rent = rentForDistrict(c, d);
    const cs = commercesInDistrict(c, d);
    const fs = fangCommunitiesInDistrict(c, d);
    const sts = streetsInDistrict(c, d);
    const priceSrc = d.priceSource==='reviewed' ? d.creprice.sourceLabel : d.priceSource==='gotohui' ? '聚汇数据二手房均价' : d.correction?.sale ? '审核修正' : d.fangPrice != null ? '房天下参考均价'
      : (d.crepricePrice != null ? '中国房价行情区县样本' : (d.price != null ? '参考均价' : '暂无公开均价'));
    const more = [];
    if (!d.isFeature && !c.directTownCity) more.push('此片区缺少独立行政边界，地图显示所在城市供对照');
    else if (!sts.length && !c.directTownCity) more.push('暂无街镇边界，保留区县轮廓');
    if (sts.length) more.push(`区内有 ${sts.length} 个街道/镇边界，点击可看街镇聚合售价与租金`);
    if (cs.length) more.push(`另有 ${cs.length} 个商圈/街区点位（切到“商圈/街区”查看）`);
    if (fs.length) more.push(`以及 ${fs.length} 个小区/楼盘点位（切到“小区/楼盘”查看参考售价与租金）`);
    return {
      eyebrow: d.geoName ? '当前区县' : '当前片区', title: d.name,
      sub: c.short + (d.geoName ? '' : ' · 片区') + ' · ' + priceSrc + districtTime(d),
      quote:d.priceSource==='reviewed'?d.creprice:null,
      observations:d.rent?.reviewed&&!d.correction?.rent?listingsInDistrict(c,d).filter(r=>r.reviewed):[],
      extra:d.extra,
      price: d.price, mom: d.mom, yoy: d.yoy, clear: false,
      rent,
      note: `${more.length ? more.join('；') + '。' : '该区暂无商圈/街区样本。'}`,
    };
  }

  function streetChildrenHtml(sc, c, labelPrefix = '街道内') {
    if (!sc) return '';
    let html = '';
    if (sc.communities && sc.communities.length) {
      html += `<div class="summary-samples">
        <div class="summary-samples-title"><span>${esc(labelPrefix)}小区/楼盘</span><small>共 ${sc.communityTotal} 个 · 展示前 ${sc.communities.length} 个</small></div>
        ${sc.communities.map((x) => {
          const rr = rentForFangCommunity(c, x);
          const bits = [x.name, x.commerceName, rr && !rr.fallback ? shortRent(rr) : ''].filter(Boolean).join(' · ');
          return `<button type="button" class="sample-row sample-button" data-action="street-community" data-key="${esc(x.key)}">
            <span class="sample-main"><strong>${fmtPrice(x.price)}<small>元/㎡</small></strong><span>${esc(bits)}</span></span>
            <span class="sample-link">查看</span>
          </button>`;
        }).join('')}
      </div>`;
    }
    if (sc.listings && sc.listings.length) {
      html += `<div class="summary-samples">
        <div class="summary-samples-title"><span>${esc(labelPrefix)}租赁挂牌</span><small>共 ${sc.listingTotal} 条 · 展示前 ${sc.listings.length} 条</small></div>
        ${sc.listings.map((x) => {
          const bits = [x.rooms || '整租', x.area != null ? Number(x.area).toFixed(1) + '㎡' : '', x.sqm != null ? Number(x.sqm).toFixed(1) + ' 元/月/㎡' : '', x.commerce].filter(Boolean).join(' · ');
          return `<button type="button" class="sample-row sample-button" data-action="street-listing" data-listing-id="${esc(x.id)}">
            <span class="sample-main"><strong>${fmtPrice(x.price)}<small>元/月</small></strong><span>${esc([x.community || x.placeHint || x.title || '挂牌房源', bits].filter(Boolean).join(' · '))}</span></span>
            <span class="sample-link">查看</span>
          </button>`;
        }).join('')}
      </div>`;
    }
    return html;
  }

  function reviewedSources(s) {
    const quote=s.quote, rents=s.observations||[];
    const external=(href,label)=>'<a class="sample-link" href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>';
    const lines=[];
    if(quote){
      lines.push(external(quote.sourceUrl,quote.sourceLabel));
      for(const [label,price] of quote.samples||[]) lines.push(esc(label)+' · '+fmtPrice(price)+' 元/㎡');
      if(quote.conversion) {
        lines.push(esc(quote.original)+' · '+(s.rent?.reference?external(s.rent.reference.sourceUrl,s.rent.reference.original):''));
        lines.push(esc(quote.conversion)+' · '+external(quote.fxUrl,'汇率'));
      }
    }
    for(const r of rents){
      const when=r.updated?'房源更新 '+r.updated:'索引收录约 '+r.observed;
      lines.push(external(r.url,r.source+(r.listingPage?'列表':'房源'))+' · '+esc(when)+'<br>'+esc(r.title));
    }
    const extra=s.extra;
    const extraLine=extra?'<p class="summary-note">'+external(extra.url,extra.label)+' · '+esc(extra.month)+'<br>'+
      fmtPrice(extra.amount)+' 元'+(extra.kind==='rent'?' / 年，折合约 '+fmtPrice(extra.amount/12)+' 元/月，未披露面积。':
        ' / '+extra.area+' ㎡，折合约 '+fmtPrice(extra.amount/extra.area)+' 元/㎡，仅供个案参考。')+'</p>':'';
    if(!lines.length)return extraLine;
    return extraLine+'<details class="area-estimate"><summary>查看来源和样本</summary>'+
      lines.map(x=>'<p class="summary-note">'+x+'</p>').join('')+'</details>';
  }

  function estimateHtml(s) {
    if(s.quote?.samples?.length===1&&!['street','new'].includes(s.quote.method))s={...s,price:null};
    const sqm = s.rent?.samples === 1 ? null : s.rent?.sqm;
    if (s.showRent === false || !(s.price > 0 || sqm > 0)) return '';
    const buy = area => s.price > 0 ? Number((s.price * area / 10000).toFixed(1)) + ' 万' : '—';
    const rent = area => sqm > 0 ? fmtPrice(Math.round(sqm * area / 10) * 10) + ' 元' : '—';
    const basis = s.rent?.fallback ? s.rent.note.split(' · ')[0] : '';
    const preview = [s.price > 0 && (s.saleBasis || '') + '购房 ' + buy(30), sqm > 0 && (basis || '') + '月租 ' + rent(30)].filter(Boolean);
    return `<details class="area-estimate">
      <summary>30㎡ 估算 · ${preview.join(' · ')}</summary>
      <table><thead><tr><th>面积</th><th>购房总价</th><th>每月租金</th></tr></thead>
      <tbody>${[20,30,50,70,90].map(a => `<tr><td>${a}㎡</td><td>${buy(a)}</td><td>${rent(a)}</td></tr>`).join('')}</tbody></table>
      <small>按上方单价粗估，不含税费。${sqm > 0 && basis ? '租金采用' + esc(basis) + '。' : ''}缺少单价时不估算。</small>
    </details>`;
  }

  function revealPrice() {
    summaryCard.scrollTop = 0;
    if (!matchMedia('(max-width: 980px)').matches) return;
    const top = summaryCard.getBoundingClientRect().top;
    const target = Math.max(8, innerHeight - 360);
    if (top < 0 || top > target) window.scrollBy(0, top - target);
  }

  function overview(s) {
    const city=state.cityData;
    const row=city?city.correction:adjustment();
    const rents=cityList.map(c=>rentForCity(c)?.sqm).filter(x=>x>0).sort((a,b)=>a-b);
    const mid=Math.floor(rents.length/2);
    const value=rents.length?(rents[mid]+rents[Math.floor((rents.length-1)/2)])/2:null;
    const rent=city?s.rent?.sqm:row?.rent || value;
    const count=city?city.districts.length:cityList.length;
    const projects=city?city.fangCommunities.length:provinceStats.fangCommunities;
    const listings=city?city.listings.length:cityList.reduce((n,c)=>n+c.listings.length,0);
    const basis=city?basisLabel(city.saleBasis):row?.sale?'审核修正':'区县/片区简单平均';
    const rentBasis=city?(s.rent?.kind==='creprice'?(s.rent.fromMonth?s.rent.fromMonth+' 至 '+s.rent.month:'中国房价行情'):city.correction?.rent?'审核修正':s.rent?.samples===1?'单条挂牌':'整租挂牌中位数'):row?.rent?'审核修正':'城市单价中位数';
    const caption=city&&city.full.length>7 ? city.short : s.title;
    summaryCard.innerHTML=`
      <div class="overview" data-focus="${metric}">
        <div class="sky" aria-hidden="true"></div>
        <div class="overview-title">
          <h2 class="summary-title">${esc(caption)}</h2>
          <span>${city?'城市':'全省'}概览</span>
        </div>
        <div class="totals">
          <div><span>参考房价</span><p><b class="summary-price">${fmtPrice(s.price)}</b> 元/㎡</p><small>${esc(basis)}</small></div>
          <div><span>参考租金</span><p><b>${fmtSqm(rent)}</b> 元/月/㎡</p><small>${rent?rentBasis:'暂无租金单价'}</small></div>
        </div>
        ${credit(row)}
        <div class="coverage">
          <span><b>${count}</b>${city?'区县/片区':'城市'}</span>
          <span><b>${fmtPrice(projects)}</b>小区</span>
          <span><b>${fmtPrice(listings)}</b>整租挂牌</span>
        </div>
      </div>`;
  }

  function renderSummary() {
    const s = summaryModel();
    summaryCard.scrollTop=0;
    if (state.level==='province' || (state.level==='city' && !state.selectedTown && !state.selectedCommunity && !state.selectedCommerce && !state.selectedStreet && !state.selectedSubCommunity)) return overview(s);
    const next = state.activeTab === 'streets' && state.selectedStreet ? streetTarget() : null;
    const chips = [];
    if (s.mom != null && s.mom !== '') chips.push(`<span class="chip ${trendClass(s.mom)}">环比 ${esc(s.mom)}</span>`);
    if (s.yoy != null && s.yoy !== '') chips.push(`<span class="chip ${trendClass(s.yoy)}">同比 ${esc(s.yoy)}</span>`);
    const clearLabel = s.clearAction === 'clear-commerce' ? '清除商圈'
      : (s.clearAction === 'clear-community' ? '清除小区'
        : (s.clearAction === 'clear-subcommunity' ? '清除社区/村'
          : (s.clearAction === 'clear-street' ? '清除街道' : '清除街镇')));
    const clearBtn = s.clear ? `<button type="button" class="summary-clear" data-action="${esc(s.clearAction)}">${clearLabel}</button>` : '';
    const samplesHtml = s.samples && s.samples.length ? `
      <div class="summary-samples">
        <div class="summary-samples-title"><span>小区内整租挂牌样板</span><small>共 ${s.sampleTotal || s.samples.length} 条 · 展示前 ${s.samples.length} 条，完整列表见“租赁挂牌”</small></div>
        ${s.samples.map((x) => `<div class="sample-row">
          <div class="sample-main">
            <strong>${fmtPrice(x.price)}<small>元/月</small></strong>
            <span>${esc([x.rooms || '整租', x.area != null ? Number(x.area).toFixed(1) + '㎡' : '', x.sqm != null ? Number(x.sqm).toFixed(1) + ' 元/月/㎡' : '', x.floor || '', x.orient || ''].filter(Boolean).join(' · '))}</span>
          </div>
          ${x.url ? `<a class="sample-link" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">原页 ↗</a>` : ''}
        </div>`).join('')}
      </div>` : '';
    summaryCard.innerHTML = `
      <div class="summary-eyebrow"><span>${esc(s.eyebrow)}</span>${clearBtn}</div>
      <div class="summary-title-row"><h2 class="summary-title">${esc(s.title)}</h2></div>
      <div class="summary-sub">${esc(s.sub)}</div>
      <div class="summary-price-row">
        <span class="summary-price${s.price == null ? ' is-empty' : ''}">${fmtPrice(s.price)}</span>
        <span class="summary-unit">元/㎡</span>
      </div>
      ${!s.price && !s.clear && state.district && state.cityData.saleAvg>0 ?
        '<p class="fallback-price">本地样本不足 · '+esc(state.city)+'全市参考 '+fmtPrice(state.cityData.saleAvg)+' 元/㎡</p>' : ''}
      ${chips.length ? `<div class="summary-chips">${chips.join('')}</div>` : ''}
      ${s.showRent === false ? '' : rentBlockHtml(s.rent)}
      ${next ? '<button class="street-drill" data-action="drill">' + next.label + ' →</button>' : state.selectedStreet && state.activeTab === "streets" ? "<p>该街道暂无下一级数据</p>" : ""}
      ${reviewedSources(s)}
      ${estimateHtml(s)}
      ${!s.clear && state.district ? credit(state.district.correction) : ""}
      <p class="summary-note">${esc(s.note)}</p>
      ${s.streetInfo?.localId ? '<p class="summary-note">历史村界合并 · ' + esc(s.streetInfo.villageParts) + ' 个村级图形 · 非现行官方界线 · <a class="sample-link" href="https://github.com/thedavidweng/china-village-boundaries/releases/tag/v2026.06" target="_blank" rel="noopener noreferrer">数据来源 ↗</a></p>' : s.streetInfo ? '<p class="summary-note">' + (s.streetInfo.directoryCode ? 'AreaCity 区划名录匹配 · ' + esc(s.streetInfo.directoryCode) : '区划名录待核对') + ' · <a class="sample-link" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/relation/' + Number(s.streetInfo.osmId) + '">查看原始边界 ↗</a></p>' : ''}
      ${samplesHtml}
      ${streetChildrenHtml(s.streetChildren, state.cityData, s.childrenLabel || '街道内')}`;
  }
  summaryCard.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    if (action === 'drill') return drillStreet();
    if (action === 'clear-town') {
      state.selectedTown = null;
      state.activeTab = null;
      render();
    } else if (action === 'clear-commerce') {
      state.selectedCommerce = null;
      state.activeTab = 'commerces';
      render();
    } else if (action === 'clear-community') {
      state.selectedCommunity = null;
      if (state.activeTab !== 'streetAll') state.activeTab = 'fangCommunities';
      render();
    } else if (action === 'clear-subcommunity') {
      state.selectedSubCommunity = null;
      state.activeTab = 'subCommunities';
      render();
    } else if (action === 'street-community') {
      const key = btn.getAttribute('data-key');
      const x = state.cityData && (state.cityData.fangCommunities || []).find((c) => c.key === key);
      if (x) enterFangCommunity(state.city, x);
    } else if (action === 'street-listing') {
      const id = btn.getAttribute('data-listing-id');
      const listing = state.cityData && (state.cityData.listings || []).find((x) => x.id === id);
      if (listing) selectListing(state.cityData, listing);
    } else if (action === 'clear-street') {
      state.selectedStreet = null;
      state.selectedSubCommunity = null;
      state.activeTab = 'streets';
      render();
    }
  });

  function rowHtml(options) {
    const max = options.maxPrice || 1;
    const width = options.price != null ? Math.max(4, Math.min(100, (options.price / max) * 100)) : 0;
    const color = options.price != null ? colorFor(options.price) : NO_DATA;
    const trends = [];
    if (options.mom != null || options.yoy != null) {
      if (options.mom != null) trends.push(trendChip('环比', options.mom));
      if (options.yoy != null) trends.push(trendChip('同比', options.yoy));
    }
    return `<button type="button" class="list-row${options.selected ? ' is-selected' : ''}" ${options.attrs || ''}>
      <span class="list-row-rank">${options.rank}</span>
      <span class="list-row-main">
        <span class="list-row-name"><span class="dot" style="background:${color}"></span>${esc(options.name)}</span>
        <span class="list-row-sub">${esc(options.sub || '')}</span>
        <span class="list-row-bar"><i style="width:${width}%;background:${color}"></i></span>
      </span>
      <span class="list-row-side">
        <span class="list-row-price">${options.rentMetric?fmtSqm(options.price):fmtPrice(options.price)}<small>${options.rentMetric?'元/月/㎡':'元/㎡'}</small></span>
        ${trends.length ? `<span class="list-row-trend">${trends.join('')}</span>` : ''}
      </span>
    </button>`;
  }

  function emptyHtml(title, text, actionHtml) {
    return `<div class="list-empty"><span class="empty-mark">◇</span><strong>${esc(title)}</strong><span>${esc(text)}</span>${actionHtml || ''}</div>`;
  }

  function renderRanking() {
    const city=state.cityData;
    const showCity=!city;
    const zones=state.activeTab==='zones';
    const entries=city ? city.districts.filter(d=>atlas.code==='440000'||d.isFeature!==zones) : cityList;
    const rows=entries.map(item=>{
      const rent=city?rentForDistrict(city,item):rentForCity(item);
      const quote=city&&item.priceSource==='reviewed'?item.creprice:null;
      const sampleType=quote&&({
        community:quote.samples?.length+'个小区',asking:quote.samples?.length+'套挂牌',
        new:'新房',street:'商圈',registered:'成交中位数'
      })[quote.method];
      return {
        name:city?item.name:item.short,
        sale:city?item.price:item.saleAvg,
        sampleType,
        singleRent:city&&!rent?.fallback&&rent?.samples===1&&rent.kind==='listing',
        historicalSale:city && !item.correction?.sale && item.priceSource!=='fang' && item.creprice?.historical ? item.creprice.month : '',
        historicalRent:!rent?.fallback && rent?.historical ? rent.month : '',
        rent:rent?.fallback?null:rent?.sqm,
      };
    });
    rows.sort((a,b)=>a[metric]==null?Number(b[metric]!=null):b[metric]==null?-1:(a[metric]-b[metric])*(ascending?1:-1));
    const header=$('rankHeader');
    header.hidden=false;
    const column=(key,label,unit)=>`<button data-sort="${key}" aria-pressed="${metric===key}">${label} (${unit}) ${metric===key?(ascending?'↑':'↓'):''}</button>`;
    header.innerHTML=`
      <div class="rank-heading">${icons['chart-no-axes-column']}<h2>${showCity?'城市':city.directTownCity||zones?'片区':'区县'}排行</h2>
      <button id="rankOrder">${icons[ascending?'arrow-up-narrow-wide':'arrow-down-wide-narrow']}${metric==='sale'?'房价':'租金'}${ascending?'从低到高':'从高到低'}</button></div>
      <div class="rank-columns"><span>${showCity?'城市':'区县 / 片区'}</span>${column('sale','房价','元/㎡')}${column('rent','租金','元/月/㎡')}</div>`;
    const max=Math.max(1,...rows.map(x=>x[metric]||0));
    const note=(month,basis)=>[basis,month&&'历史 '+month].filter(Boolean)
      .map(text=>'<small class="history">'+esc(text)+'</small>').join('');
    listBody.innerHTML=rows.map(({name,sale,rent,historicalSale,historicalRent,sampleType,singleRent},i)=>{
      const value=metric==='sale'?sale:rent;
      const rank=value==null?'–':String(i+1).padStart(2,'0');
      return `<button class="list-row ranked" data-action="${city?'district':'city'}" data-${city?'name':'city'}="${esc(name)}">
        <span class="list-row-rank">${rank}</span>
        <span class="list-row-name">${esc(name)}</span>
        <span class="list-row-price">${fmtPrice(sale)}${note(historicalSale,sampleType)}</span>
        <span class="rank-rent">${fmtSqm(rent)}${note(historicalRent,singleRent&&'1套挂牌')}</span>
        <span class="rank-meter"><i style="width:${100*(value||0)/max}%"></i></span>
      </button>`;
    }).join('');
    listBody.dataset.sort=metric;
  }

  $('rankHeader').onclick=e=>{
    const button=e.target.closest('button');
    if(!button) return;
    if(button.dataset.sort && button.dataset.sort!==metric) return changeMetric(button.dataset.sort);
    ascending=!ascending;
    listBody.scrollTop=0;
    renderRanking();
  };

  function renderList() {
    $('rankHeader').hidden=true;
    listBody.scrollTop=0;
    const tabs = getTabs();
    ensureActiveTab(tabs);
    if (tabs.length) {
      const scopeHtml = (state.selectedStreet && state.activeTab !== 'streets')
        ? `<button type="button" class="list-tab scope-tab" data-scope-clear="1">仅看 ${esc(state.selectedStreet.properties.name)} ×</button>` : '';
      listTabs.innerHTML = scopeHtml + tabs.map((t) =>
        `<button type="button" class="list-tab${t.key === state.activeTab ? ' is-active' : ''}" data-tab="${t.key}">${esc(t.label)}<span class="tab-count">${t.count}</span></button>`
      ).join('');
      listTabs.style.display = '';
    } else {
      listTabs.innerHTML = '';
      listTabs.style.display = 'none';
    }

    if (state.level==='province' || (state.level==='city' && ['districts','zones'].includes(state.activeTab))) return renderRanking();

    const c = state.cityData;
    if (!tabs.length) {
      listBody.innerHTML = emptyHtml('暂无公开样本', '该区域暂未收录商圈、街镇或小区样本。');
      return;
    }

    if (state.activeTab === 'streets') {
      const fs = streetsInDistrict(c, state.district).slice();
      const d = state.district;
      const value=f=>metric==='rent'?f.properties.rentSqm:f.properties.sale;
      fs.sort((a,b)=>(value(b)||0)-(value(a)||0));
      const maxPrice=Math.max(...fs.map(f=>value(f)||0),1);
      listBody.innerHTML = fs.map((f, i) => {
        const p = f.properties || {};
        const fallback = p.sale == null && d.price != null;
        const price = value(f);
        const bits = [p.kind === 'town' ? '镇' : (p.kind === 'street' ? '街道' : (p.kind === 'township' ? '乡' : '街道/镇'))];
        if (p.localId) bits.push('村界合并');
        if (p.sale != null) bits.push(`${streetSaleBasis(p)}参考`);
        else if (fallback) bits.push('可看区县参考');
        else bits.push('暂无样本');
        const rr = streetRent(c, d, f);
        if (metric==='rent' && p.sale) bits.push('售价 '+fmtPrice(p.sale)+' 元/㎡');
        else if (rr && metric==='sale') bits.push(shortRent(rr));
        return rowHtml({
          rentMetric:metric==='rent',rank: String(i + 1).padStart(2, '0'), name: p.name, sub: bits.join(' · '),
          price, maxPrice, selected: sameStreet(state.selectedStreet, f),
          attrs: `data-action="street" data-osm-id="${esc(streetId(f))}"`,
        });
      }).join('');
      const missing = missingTowns(c,d);
      if (missing.length) {
        listBody.insertAdjacentHTML('afterbegin','<p class="summary-note">已收录 '+fs.length+' 个边界，另有 '+missing.length+' 个街镇缺少边界，其中 '+missing.filter(t=>t.point).length+' 个可点击橙色定位点。</p>');
        listBody.insertAdjacentHTML('beforeend',missing.map(t=>rowHtml({
          rank:'—',name:t.title,sub:t.point?'街镇定位点 · 附近小区参考':'暂无边界 · 查看区县参考',price:null,maxPrice,
          attrs:'data-action="directory" data-code="'+t.code+'"'
        })).join(''));
      }
      return;
    }

    if (state.activeTab === 'subCommunities') {
      const fs = visibleSubCommunities(c, state.district).slice();
      if (!fs.length) {
        listBody.innerHTML = emptyHtml('该区暂无社区/村边界', 'OpenStreetMap 在该区县没有 admin_level=10 的社区/村边界数据；这是非官方、覆盖不均的数据层。');
        return;
      }
      const d = state.district;
      const local = f => metric==='rent' ? {sale:f.properties.rentSqm,count:f.properties.rentSqmCount} : {sale:f.properties.sale,count:f.properties.saleCount};
      fs.sort((a,b) => (local(b).sale || 0) - (local(a).sale || 0) || local(b).count - local(a).count);
      const maxPrice = Math.max(...fs.map(f => local(f).sale || 0), 1);
      listBody.innerHTML = fs.map((f, i) => {
        const p = f.properties || {};
        const {sale: price, count} = local(f);
        const bits = [p.kind === 'village' ? '村（OSM）' : (p.kind === 'community' ? '社区（OSM）' : '边界（OSM）')];
        if (p.streetName) bits.push(p.streetName);
        if (count) bits.push(`${count} 个小区${price == null ? ' · 样本不足' : '参考'}`);
        else bits.push('暂无样本');
        const rr = subCommunityRent(c, d, f);
        if (metric==='sale' && rr) bits.push(shortRent(rr));
        return rowHtml({
          rentMetric:metric==='rent',rank: String(i + 1).padStart(2, '0'),
          name: p.name, sub: bits.join(' · '), price, maxPrice,
          selected: sameSubCommunity(state.selectedSubCommunity, f),
          attrs: `data-action="subCommunity" data-osm-id="${esc(p.osmId)}"`,
        });
      }).join('');
      return;
    }

    // District and city fallbacks only appear in details, never in local rankings.
    const marketValue=x=>metric==='rent' ? x.rent?.sqm : x.price;
    const byValue=(a,b)=>(marketValue(b)||0)-(marketValue(a)||0);
    const saleHint=x=>x.price ? '售价 '+fmtPrice(x.price)+' 元/㎡' : '暂无售价';
    if (state.activeTab === 'commerces') {
      const scoped = state.selectedStreet ? getStreetChildrenCached(c, state.district, state.selectedStreet) : null;
      const cs = (scoped ? scoped.commerces : commercesInDistrict(c, state.district)).slice().sort(byValue);
      if (!cs.length) {
        listBody.innerHTML = emptyHtml('该区暂无商圈样本', '房天下尚未收录该区县的商圈参考均价。');
        return;
      }
      const maxPrice = Math.max(...cs.map(x=>marketValue(x)||0),1);
      listBody.innerHTML = cs.map((x,i) => {
        const rr = rentForCommerce(c, x);
        const sub = `${x.districtName || (state.district && state.district.name) || ''}${rr ? ' · ' + shortRent(rr) : ' · 暂无租金样本'}`;
        return rowHtml({
          rank: String(i + 1).padStart(2, '0'), name:x.name,sub:metric==='rent'?saleHint(x):sub,
          price:marketValue(x),rentMetric:metric==='rent',maxPrice,selected:!!(state.selectedCommerce && state.selectedCommerce.key === x.key),
          attrs: `data-action="commerce" data-commerce-key="${esc(x.key)}"`,
        });
      }).join('');
      return;
    }

    if (['streetAll','villages','lanes'].includes(state.activeTab)) {
      const maxPrice = state.visibleMarkers.reduce((max,m)=>Math.max(max,marketValue(m.obj)||0),1);
      listBody.innerHTML = state.visibleMarkers.map((m,i)=>{
        const x = m.obj;
        const rank = String(i+1).padStart(2,'0');
        if (m.kind === 'fangCommunity') return rowHtml({
          rank,name:x.name,sub:'小区/楼盘 · ' + (metric==='rent'?saleHint(x):shortRent(rentForFangCommunity(c,x)) || '暂无租金'),
          price:marketValue(x),rentMetric:metric==='rent',maxPrice,selected:sameFangCommunity(state.selectedCommunity,x),
          attrs:`data-action="fangCommunity" data-key="${esc(x.key)}"`
        });
        return `<button class="list-row${state.location===x?' is-selected':''}" data-action="street-place" data-index="${i}">
          <span class="list-row-rank">${rank}</span><span class="list-row-main">
          <span class="list-row-name"><span class="dot" style="background:${pointColors[m.group]}"></span>${esc(x.name)}</span>
          <span class="list-row-sub">${x.line?'巷道路段':'村落地名点'} · 附近小区参考</span></span>
          <span class="sample-link">定位 ›</span></button>`;
      }).join('');
      return;
    }

    if (state.activeTab === 'fangCommunities') {
      const scoped = state.selectedStreet ? getStreetChildrenCached(c, state.district, state.selectedStreet) : null;
      const fs = (scoped ? scoped.communities : fangCommunitiesInDistrict(c, state.district)).slice().sort(byValue);
      if (!fs.length) {
        listBody.innerHTML = emptyHtml('该区暂无小区/楼盘样本', '房天下地图接口尚未返回该区县的小区点位。');
        return;
      }
      const maxPrice = Math.max(...fs.map(x=>marketValue(x)||0),1);
      listBody.innerHTML = fs.map((x, i) => {
        const commerce = (c.commerces || []).find((y) => y.key === x.commerceKey);
        let price = x.price;
        if (price == null && commerce && commerce.price != null) price = commerce.price;
        const rr = rentForFangCommunity(c, x);
        const bits = [x.commerceName || (commerce && commerce.name) || x.districtName || ''];
        if (metric==='rent') bits.push(saleHint(x));
        else if (x.price == null && price != null) bits.push('商圈参考');
        else if (rr) bits.push(shortRent(rr));
        else bits.push('暂无租金样本');
        return rowHtml({
          rank: String(i + 1).padStart(2, '0'), name: x.name,
          sub: bits.filter(Boolean).join(' · '),
          price:metric==='rent'?marketValue(x):price,rentMetric:metric==='rent',maxPrice,selected:sameFangCommunity(state.selectedCommunity,x),
          attrs: `data-action="fangCommunity" data-key="${esc(x.key)}"`,
        });
      }).join('');
      return;
    }

    if (state.activeTab === 'listings') {
      const scoped = state.selectedStreet ? getStreetChildrenCached(c, state.district, state.selectedStreet) : null;
      const ls = (scoped ? scoped.listings : listingsInDistrict(c, state.district)).slice()
        .sort((a, b) => (b.sqm || 0) - (a.sqm || 0));
      if (!ls.length) {
        listBody.innerHTML = emptyHtml('该区暂无整租挂牌样本', '房天下租赁页面尚未抓到该区县的整租挂牌记录。');
        return;
      }
      const maxSqm = Math.max(...ls.map((x) => x.sqm || 0), 1);
      listBody.innerHTML = ls.map((x, i) => {
        const bits = ['整租', x.reviewed?(x.updated?'更新 '+x.updated:'索引约 '+x.observed):'', x.rooms, x.area != null ? Number(x.area).toFixed(1) + '㎡' : '', x.commerce, x.listingPage?'来源列表 ↗':''].filter(Boolean).join(' · ');
        const width = Math.max(4, Math.min(100, ((x.sqm || 0) / maxSqm) * 100));
        return `<button type="button" class="list-row listing-row" data-action="listing" data-listing-id="${esc(x.id)}">
          <span class="list-row-rank">${String(i + 1).padStart(2, '0')}</span>
          <span class="list-row-main">
            <span class="list-row-name"><span class="dot" style="background:#2563eb"></span>${esc(x.community || x.placeHint || x.title || '未命名房源')}</span>
            <span class="list-row-sub">${esc(bits)}</span>
            <span class="list-row-bar"><i style="width:${width.toFixed(1)}%;background:#2563eb"></i></span>
          </span>
          <span class="list-row-side">
            <span class="list-row-price">${fmtPrice(x.price)}<small>元/月</small></span>
            <span class="listing-sqm">${x.sqm != null ? Number(x.sqm).toFixed(1) + ' 元/月/㎡' : ''}</span>
          </span>
        </button>`;
      }).join('');
      return;
    }

    if (state.activeTab === 'towns') {
      let towns = c.towns.map((t, i) => ({ t, i }));
      towns.sort((a, b) => (b.t.price || 0) - (a.t.price || 0));
      if (state.level === 'district') {
        towns = towns.filter(({ t }) => sameDistrictName(t.parent, state.district.name));
      }
      if (!towns.length) {
        if (state.level === 'district') {
          listBody.innerHTML = emptyHtml(
            '该区暂无公开街镇样本',
            '中国房价行情公开榜单仅展示前 10 条记录，因此并非每个区县都有街镇样本。',
            '<button type="button" data-action="city-towns">查看全市街镇样本</button>'
          );
        } else {
          listBody.innerHTML = emptyHtml('暂无街镇样本', '该市暂未收录公开的街镇均价样本。');
        }
        return;
      }
      const maxPrice = Math.max(...towns.map(({ t }) => t.price || 0), 1);
      listBody.innerHTML = towns.map(({ t, i }, idx) => rowHtml({
        rank: String(idx + 1).padStart(2, '0'), name: t.name,
        sub: (t.parent && t.parent !== '全市' ? t.parent + ' · ' : '') + '中国房价行情街镇样本',
        price: t.price, mom: t.mom, yoy: t.yoy, maxPrice,
        selected: sameTown(t, state.selectedTown),
        attrs: `data-action="town" data-town-index="${i}"`,
      })).join('');
      return;
    }

    if (state.activeTab === 'communities') {
      let cs = c.communities.slice();
      if (state.level === 'district') cs = cs.filter((x) => sameDistrictName(x.parent, state.district.name));
      cs.sort((a, b) => (b.price || 0) - (a.price || 0));
      if (!cs.length) {
        if (state.level === 'district') {
          listBody.innerHTML = emptyHtml(
            '该区暂无公开小区样本',
            '中国房价行情公开榜单每市仅展示前 10 个小区样本，因此并非每个区县都有小区样本。',
            '<button type="button" data-action="city-communities">查看全市小区样本</button>'
          );
        } else {
          listBody.innerHTML = emptyHtml('暂无小区样本', '该市暂未收录公开的小区均价样本。');
        }
        return;
      }
      const maxPrice = Math.max(...cs.map((x) => x.price || 0), 1);
      listBody.innerHTML = cs.map((x, i) => rowHtml({
        rank: String(i + 1).padStart(2, '0'), name: x.name,
        sub: (x.parent ? x.parent + ' · ' : '') + '中国房价行情小区样本',
        price: x.price, mom: x.mom, yoy: x.yoy, maxPrice,
        attrs: 'data-action="noop"',
      })).join('');
    }
  }

  function renderPanel() {
    renderSummary();
    renderList();
  }

  listTabs.addEventListener('click', (e) => {
    if (e.target.closest('[data-scope-clear]')) {
      state.selectedStreet = null;
      state.selectedSubCommunity = null;
      render();
      return;
    }
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    const nextTab = btn.getAttribute('data-tab');
    if (pointTabs.includes(nextTab) && state.selectedStreet && streetPoints().length) return filterPoints(nextTab);
    const scopeTabs = ['streets', 'subCommunities', 'commerces', ...pointTabs, 'listings'];
    if (!(state.selectedStreet && scopeTabs.includes(nextTab))) state.selectedStreet = null;
    state.activeTab = nextTab;
    if (state.activeTab !== 'commerces') state.selectedCommerce = null;
    if (state.activeTab !== 'fangCommunities') state.selectedCommunity = null;
    if (state.activeTab !== 'subCommunities') state.selectedSubCommunity = null;
    if (state.activeTab !== 'towns') state.selectedTown = null;
    render();
  });

  listBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    if (action === 'directory') return showDirectory(directory.find(t=>t.code===btn.dataset.code));
    if (action === 'street-place') {
      const m = state.visibleMarkers[Number(btn.dataset.index)];
      if (m?.kind === 'place') window.locatePlace(m.obj,true);
      return;
    }
    if (action === 'city') {
      enterCity(btn.getAttribute('data-city'));
    } else if (action === 'district') {
      enterDistrictByName(state.city, btn.getAttribute('data-name'));
    } else if (action === 'commerce') {
      const key = btn.getAttribute('data-commerce-key');
      const x = state.cityData && state.cityData.commerces.find((c) => c.key === key);
      if (x) enterCommerce(state.city, x);
    } else if (action === 'fangCommunity') {
      const key = btn.getAttribute('data-key');
      const x = state.cityData && (state.cityData.fangCommunities || []).find((c) => c.key === key);
      if (x) enterFangCommunity(state.city, x);
    } else if (action === 'subCommunity') {
      const id = btn.getAttribute('data-osm-id');
      const x = state.cityData && (state.cityData.subCommunities || []).find((f) => String((f.properties || {}).osmId) === String(id));
      if (x) enterSubCommunity(state.city, x);
    } else if (action === 'listing') {
      const id = btn.getAttribute('data-listing-id');
      const listing = state.cityData && (state.cityData.listings || []).find((x) => x.id === id);
      if (listing) selectListing(state.cityData, listing);
    } else if (action === 'street') {
      const id = btn.getAttribute('data-osm-id');
      const f = streetsInDistrict(state.cityData, state.district)
        .find((x) => streetId(x) === String(id));
      if (f) {
        if (sameStreet(f, state.selectedStreet)) return drillStreet();
        state.selectedStreet = f;
        state.selectedCommerce = null;
        state.selectedTown = null;
        state.activeTab = 'streets';
        render();
      }
    } else if (action === 'town') {
      const idx = Number(btn.getAttribute('data-town-index'));
      const town = state.cityData && state.cityData.towns[idx];
      if (town) enterTown(state.city, town);
    } else if (action === 'city-towns' || action === 'city-communities') {
      state.level = 'city';
      state.district = null;
      state.selectedCommerce = null;
      state.selectedTown = null;
      state.activeTab = action === 'city-towns' ? 'towns' : 'communities';
      render();
    }
  });

  /* ---------------- legend ---------------- */
  function filterPoints(tab) {
    if (!pointGroups().some(g=>g.key===tab)) return;
    state.selectedCommunity = state.selectedCommerce = state.selectedSubCommunity = null;
    state.activeTab = tab;
    render();
    listBody.scrollTop = listTabs.scrollLeft = summaryCard.scrollTop = 0;
    mapEl.scrollIntoView({block:'nearest'});
  }
  $('mapLegend').addEventListener('click',e=>{
    const btn=e.target.closest('[data-filter]');
    if (btn) filterPoints(btn.dataset.filter);
  });
  function renderLegend() {
    if (pointTabs.includes(state.activeTab) && streetPoints().length) {
      $('mapLegend').innerHTML = pointGroups().map(t=>
        `<button type="button" class="point-filter" data-filter="${t.key}" aria-pressed="${t.key===state.activeTab}">
          ${pointColors[t.key] ? '<i class="legend-chip" style="background:'+pointColors[t.key]+'"></i>' : ''}${t.label} ${t.count}</button>`).join('');
      return;
    }
    if (state.view?.geoMode==='district' && state.activeTab==='streets') {
      $('mapLegend').textContent=state.visibleMarkers.length?'橙色 · 街镇定位点　浅蓝 · 缺少街镇边界':'浅蓝 · 缺少街镇边界';
      return;
    }
    if (!state.selectedStreet && ['villages','lanes'].includes(state.activeTab)) {
      $('mapLegend').textContent=(state.activeTab==='lanes'?'巷道路段':'村落地名点')+' · 点击查看附近小区';
      return;
    }
    if (state.activeTab==='fangCommunities' || state.activeTab==='commerces') {
      $('mapLegend').textContent=state.activeTab==='fangCommunities'?'蓝色 · 小区/楼盘　橙色 · 当前选择':'青色 · 商圈/街区　橙色 · 当前选择';
      return;
    }
    const ticks = buckets.slice(0,-1).map(b=>b.max >=10000 ? b.max/10000+'万' : b.max);
    $('mapLegend').innerHTML = `<div class="scale">
      <strong>${metric==='rent'?'参考租金 · 元/月/㎡':'参考房价 · 元/㎡'}</strong>
      <span class="legend-item is-nodata"><i class="legend-chip"></i>暂无数据</span>
      ${state.view?.parent?'<span class="legend-item"><i class="legend-chip" style="background:'+uncovered+'"></i>缺下级边界</span>':''}
      <div class="bands">${buckets.map(b=>'<i style="background:'+b.color+'"></i>').join('')}</div>
      <div class="ticks">${ticks.map(t=>'<span>'+t+'</span>').join('')}</div></div>`;
  }

  /* ---------------- search ---------------- */
  const mappedCodes = new Set(cityList.flatMap(c=>c.streetFeatures.map(f=>String(f.properties.directoryCode))));
  const directory = (window.GD_DIRECTORY || []).filter(r=>!mappedCodes.has(r[3])).map(([city,district,title,code])=>({
    city,district,title,code,point:window.GD_TOWN_POINTS?.[code],tag:window.GD_TOWN_POINTS?.[code]?'街镇定位':'街镇名录',type:'directory',sub:city+' · '+district+' · 暂无边界'
  }));
  function missingTowns(c,d) {
    return directory.filter(t=>t.city===c.short && sameDistrictName(t.district,d.geoName || d.name));
  }
  function showDirectory(t) {
    if (!t) return;
    const c = cityModels[t.city];
    const d = c.districts.find(d=>sameDistrictName(t.district,d.geoName || d.name));
    if (d) enterDistrictByName(t.city,d.name);
    else enterCity(t.city);
    if (d && t.point) {
      if (window.locatePlace) return window.locatePlace(t.point,true);
      state.initialPoint=t.point;
      return;
    }
    summaryCard.insertAdjacentHTML('afterbegin','<h2>'+esc(t.title)+'</h2><p>暂无街镇边界和独立报价，以下为'+esc(d ? d.name : t.city)+'参考。</p>');
    revealPrice();
  }
  const searchIndex = directory.slice();
  for (const area of atlas.regions) {
    if(area.code===atlas.code) continue;
    for (const city of area.cities) {
      for (const [title,code] of window.HOUSE_CATALOG[area.code][city]) {
        searchIndex.push({title,city,tag:'区县',type:'region',sub:area.single ? area.title : area.title+' · '+city,
          destination:'?region='+area.code+'&district='+code});
      }
    }
    for(const title of new Set([area.short,...area.cities])) {
      const city=area.cities.includes(title)?title:'';
      searchIndex.push({title,city,tag:city?'城市':'省份',type:'region',sub:area.title,
        destination:'?region='+area.code+(city?'&city='+encodeURIComponent(city):'')});
    }
  }
  for (const c of cityList) {
    const known = new Set(c.fangCommunities.map(communityMatchKey));
    const byKey = new Map();
    for (const l of c.listings || []) {
      if (l.placeHint && !l.community) {
        searchIndex.push({type:'rental',city:c.short,title:l.placeHint,tag:'挂牌地点',rentals:[l],
          sub:[c.short,l.district,l.commerce,l.area+'㎡',l.price+'元/月','暂无坐标'].filter(Boolean).join(' · ')});
        continue;
      }
      if (!l.community || !l.communityKey || known.has(l.communityKey) || !(l.price>0)) continue;
      if (!byKey.has(l.communityKey)) byKey.set(l.communityKey,[]);
      byKey.get(l.communityKey).push(l);
    }
    for (const rentals of byKey.values()) {
      const l = rentals[0];
      searchIndex.push({type:'rental',city:c.short,title:l.community,tag:'整租挂牌',rentals,
        sub:[c.short,l.district,l.commerce,'暂无坐标'].filter(Boolean).join(' · ')});
    }
  }
  cityList.forEach((c) => {
    searchIndex.push({
      type: 'city', tag: '城市', title: c.short,
      sub: `${c.full} · ${basisLabel(c.saleBasis)}`, price: c.saleAvg, city: c.short,
    });
    c.districts.forEach((d) => {
      searchIndex.push({
        type: 'district', tag: c.directTownCity ? '片区' : (d.geoName ? '区县' : '片区'),
        title: d.name, sub: `${c.short} · ${c.directTownCity ? '片区' : (d.geoName ? '区县' : '片区')}`,
        price: d.price, city: c.short, name: d.name, period:d.priceSource!=='review' && d.creprice?.historical ? d.creprice.month : '',
      });
    });
    if (c.streetsByDistrict) {
      for (const feats of c.streetsByDistrict.values()) {
        for (const f of feats) {
          const p = f.properties || {};
          if (!p.name) continue;
          const tag = p.kind === 'town' ? '镇' : (p.kind === 'street' ? '街道' : (p.kind === 'township' ? '乡' : '街道/镇'));
          searchIndex.push({
            type: 'street', tag, title: p.name, alias:p.directoryName,
            sub: [c.short,p.districtGeoName,p.directoryName && '名录 '+p.directoryName].filter(Boolean).join(' · '),
            price: p.sale, city: c.short, street: f,
          });
        }
      }
    }
    (c.subCommunities || []).forEach((f) => {
      const p = f.properties || {};
      if (!p.name) return;
      searchIndex.push({
        type: 'subCommunity', tag: p.kind === 'village' ? '村(OSM)' : '社区/村(OSM)', title: p.name,
        sub: `${c.short}${p.districtGeoName ? ' · ' + p.districtGeoName : ''}${p.streetName ? ' · ' + p.streetName : ''}`,
        price: p.sale, city: c.short, subCommunity: f,
      });
    });
    c.commerces.forEach((x) => {
      searchIndex.push({
        type: 'commerce', tag: '商圈', title: x.name,
        sub: `${c.short}${x.districtName ? ' · ' + x.districtName : ''}`,
        price: x.price, city: c.short, commerce: x,
      });
    });
    (c.fangCommunities || []).forEach((x) => {
      if (!x.name) return;
      searchIndex.push({
        type: 'fangCommunity', tag: '小区', title: x.name,
        sub: `${c.short}${x.districtName ? ' · ' + x.districtName : ''}${x.commerceName ? ' · ' + x.commerceName : ''}`,
        price: x.price, city: c.short, community: x,
      });
    });
    c.towns.forEach((t) => {
      if (t.price == null) return;
      searchIndex.push({
        type: 'town', tag: '街镇', title: t.name,
        sub: `${c.short}${t.parent && t.parent !== '全市' ? ' · ' + t.parent : ''}`,
        price: t.price, city: c.short, town: t,
      });
    });
    c.communities.forEach((x) => {
      if (x.price == null) return;
      searchIndex.push({
        type: 'community', tag: '小区', title: x.name,
        sub: `${c.short}${x.parent ? ' · ' + x.parent : ''}`, price: x.price, city: c.short,
      });
    });
  });

  const places = window.GD_PLACES || {points:[], offers:[], verified:[]};
  const pointKey = p => [p.city,p.name,...p.xy].join('|');
  const locations = places.locations || [];
  const nodeKeys = new Set(locations.filter(p => !p.line).map(pointKey));
  const extraPoints = places.points.filter(p => !nodeKeys.has(pointKey(p)));
  const placesByCity = new Map();
  for (const x of [...locations,...extraPoints]) {
    if (!placesByCity.has(x.city)) placesByCity.set(x.city,[]);
    placesByCity.get(x.city).push(x);
  }
  for (const place of [...extraPoints, ...places.offers, ...places.verified, ...locations]) {
    searchIndex.push({ type: 'place', tag: place.line ? '巷道' : place.xy ? '地名点' : place.records ? '核验样本' : '挂牌线索',
      title: place.name, sub: [place.city, place.district, place.town, place.mode].filter(Boolean).join(' · '),
      place, price: null });
  }

  let searchResults = [];
  let searchActive = -1;

  function searchScore(item, q, terms) {
    const title = item.title.toLowerCase();
    if (item.alias && (item.alias===q || item.city+item.alias===q || item.city+'市'+item.alias===q)) return 0;
    if (title === q || ((item.destination||item.type==='city') && title===q.replace(/[省市]$/,''))) return 0;
    if (title.startsWith(q)) return 1;
    if (title.includes(q)) return 2;
    const sub = (item.sub || '').toLowerCase();
    if (sub.includes(q)) return 3;
    if (terms.length > 1 && terms.every(t => title.includes(t) || sub.includes(t))) return terms.includes(title) ? 0 : 2;
    const city = item.city || item.place?.city;
    if (city && q.startsWith(city)) {
      const rest = q.slice(city.length).replace(/^市/, '').trim();
      if (rest && title.includes(rest)) return title === rest ? 0 : 2;
    }
    return 99;
  }
  function runSearch(q) {
    const raw = q.trim().toLowerCase();
    if (!raw) { searchResults = []; return; }
    const order = { region:1, directory:3, rental:6, city: 0, district: 1, commerce: 2, street: 3, subCommunity: 4, place: 5, fangCommunity: 5, town: 6, community: 7 };
    const matches = [];
    const terms = raw.split(/\s+/);
    const scoped = new Set(streetPoints().map(m=>m.obj));
    const street = state.selectedStreet?.properties.name;
    for (const entry of searchIndex) {
      const local = scoped.has(entry.place);
      const item = local ? {...entry, sub:[state.city,state.district?.name,street].filter(Boolean).join(' · ')} : entry;
      const score = local && raw === street + item.title ? 0 : searchScore(item, raw, terms);
      const priority = local ? 0 : item.place?.city === state.city ? 1 : 2;
      if (score < 99) matches.push({ item, score: score * 3 + priority });
    }
    searchResults = matches.sort((a, b) => a.score - b.score || Number(!!b.item.place?.line) - Number(!!a.item.place?.line) || order[a.item.type] - order[b.item.type] || (b.item.price || 0) - (a.item.price || 0))
      .slice(0, 15)
      .map((x) => x.item);
    searchActive = searchResults.length ? 0 : -1;
  }
  function typeClass(t) {
    if (t === 'community' || t === 'fangCommunity') return 'type-town';
    if (t === 'street' || t === 'subCommunity') return 'type-street';
    return 'type-' + t;
  }
  function resultPrice(item) {
    if (item.destination) return '切换地区 ↗';
    if (item.rentals) return item.rentals.length+' 条挂牌';
    if (item.place?.xy || item.point) return '地图定位';
    if (item.place) return item.place.price ? fmtPrice(item.place.price) + ' 元/月' : '查看';
    if (item.price == null) return '暂无单价';
    return fmtPrice(item.price) + ' 元/㎡' + (item.period ? '<small class="history">历史 '+esc(item.period)+'</small>' : '');
  }
  function renderDropdown() {
    if (!searchResults.length) {
      searchDropdown.innerHTML = '<div class="search-empty">没有找到匹配的城市、区县、商圈、街道、社区/村或小区</div>';
      searchDropdown.hidden = false;
      return;
    }
    searchDropdown.innerHTML = searchResults.map((item, i) => `
      <button type="button" class="search-item${i === searchActive ? ' is-active' : ''}" data-search-index="${i}" role="option">
        <span class="search-item-main">
          <span class="search-item-title"><span class="type-tag ${typeClass(item.type)}">${esc(item.tag)}</span>${esc(item.title)}</span>
          <span class="search-item-sub">${esc(item.sub)}</span>
        </span>
        <span class="search-item-price">${resultPrice(item)}</span>
      </button>`).join('');
    searchDropdown.hidden = false;
  }
  function hideDropdown() {
    searchDropdown.hidden = true;
    searchActive = -1;
  }
  function selectSearchItem(item) {
    if (!item) return;
    searchInput.blur();
    searchInput.value = '';
    searchClear.hidden = true;
    hideDropdown();
    if (item.destination) return location.assign(item.destination+(metric==='rent'?'&metric=rent':''));
    if (item.type === 'directory') return showDirectory(item);
    if (item.rentals) {
      const district = cityModels[item.city].districts.find(d=>sameDistrictName(d.name,item.rentals[0].district));
      if (district) enterDistrictByName(item.city,district.name);
      else enterCity(item.city);
      summaryCard.innerHTML = '<h2>'+esc(item.title)+'</h2><p>'+esc(item.sub)+'</p><p>整租挂牌 · 仅展示原房源</p>'+
        (item.rentals[0].placeHint ? '<p>挂牌地点取自同一房源的手机版标题，可能是附近地标。仅供查找，不计入小区均价。</p>' : '')+
        item.rentals.map(l=>'<p>'+esc(l.rooms || '')+' '+(l.area>0 ? Number(l.area)+'㎡' : '')+' <strong>'+fmtPrice(l.price)+' 元/月</strong></p>').join('');
      revealPrice();
      return;
    }
    if (item.place?.xy) window.locatePlace(item.place, streetPoints().some(m=>m.obj===item.place));
    else if (item.type === 'place') window.openPlaces(item.place.name, "", item.place);
    else if (item.type === 'city') enterCity(item.city);
    else if (item.type === 'district') enterDistrictByName(item.city, item.name);
    else if (item.type === 'commerce') enterCommerce(item.city, item.commerce);
    else if (item.type === 'street') enterStreet(item.city, item.street);
    else if (item.type === 'subCommunity') enterSubCommunity(item.city, item.subCommunity);
    else if (item.type === 'fangCommunity') enterFangCommunity(item.city, item.community);
    else if (item.type === 'town') enterTown(item.city, item.town);
    else if (item.type === 'community') {
      enterCity(item.city);
      state.activeTab = 'communities';
      renderList();
    }
  }
  searchInput.addEventListener('input', () => {
    const q = searchInput.value;
    searchClear.hidden = !q;
    runSearch(q);
    renderDropdown();
  });
  searchInput.addEventListener('focus', () => {
    if (searchInput.value.trim()) { runSearch(searchInput.value); renderDropdown(); }
  });
  searchInput.addEventListener('keydown', (e) => {
    if(e.isComposing) return;
    if (e.key === 'Escape') { hideDropdown(); searchInput.blur(); return; }
    if (!searchResults.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      searchActive = (searchActive + 1) % searchResults.length;
      renderDropdown();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      searchActive = (searchActive - 1 + searchResults.length) % searchResults.length;
      renderDropdown();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectSearchItem(searchResults[searchActive]);
    }
  });
  searchDropdown.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-search-index]');
    if (!btn) return;
    selectSearchItem(searchResults[Number(btn.getAttribute('data-search-index'))]);
  });
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    searchClear.hidden = true;
    searchResults = [];
    hideDropdown();
    searchInput.focus();
  });
  document.addEventListener('click', (e) => {
    if (!searchBox.contains(e.target)) hideDropdown();
  });

  /* ---------------- about modal ---------------- */
  function fillAbout() {
    const month = priceMonths();
    const capture = lastCapture();
    const subCounts = Object.entries(DSUB.cities || {}).map(([k, v]) => [k, (((v.features || {}).features) || []).length]).filter((x) => x[1] > 0);
    const subTotal = subCounts.reduce((a, x) => a + x[1], 0);
    const listings=cityList.reduce((n,c)=>n+c.listings.length,0);
    const points=window.GD_GAZETTEER || {};
    const laneCount=points.locations.filter(x=>x.line).length;
    aboutBody.innerHTML = `
      <div class="hint-box"><b>${atlas.title} · ${esc(month)} 价格榜单</b><br>
        ${provinceStats.cities} 个城市或自治州 · ${provinceStats.districts} 个区县或片区有参考价 · ${provinceStats.streets} 个街镇边界<br>
        ${provinceStats.commerces} 个商圈 · ${fmtPrice(provinceStats.fangCommunities)} 个小区点位 · ${fmtPrice(listings)} 条整租挂牌<br>
        ${subTotal} 个 OSM 社区/村边界 · ${fmtPrice(laneCount)} 条巷道路段。最近抓取挂牌 ${esc(capture)}。</div>
      <h3>怎么看价格</h3>
      <p>省级房价按有报价的区县和片区简单平均，租金取城市单价中位数。城市卡片注明具体统计依据。区县售价先查房天下、中国房价行情和聚汇数据。缺价时补充鸥维、安居客、58 爱房等本地参考，具体类型和数量见区县详情。租金以元/月/㎡为单位。挂牌可能重复、已过期或样本不足，不等于实际成交价。</p>
      <p>标有“历史”的区县采用所示月份或季度的旧样本。地图和排行只比较当前层级的单价。灰色表示缺少样本，浅蓝色表示缺少下一级边界。详情卡的上级参考会单独标注。单条整租不换算其他面积。房价地图供学习和研究使用。</p>
      <p>村巷的附近小区参考取同市 2 公里以内，距离按地名点或路段代表点估算。街镇、社区按样本点近似归属，附近楼盘价格不能代表村内自建房。地图为非官方边界，有简化、偏移或缺失。${localCount?'本机含 '+localCount+' 个历史村界合并的补充街镇。':''}</p>
      <h3>数据来源</h3>
      <p><a href="https://fangjia.fang.com/">房天下查房价</a> · <a href="https://zu.fang.com/">房天下租房</a> · <a href="https://www.creprice.cn/">中国房价行情</a> · <a href="https://www.gotohui.com/">聚汇数据</a>${atlas.code==='510000'?' · 阿坝整租样本来自安居客':''}</p>
      <p><a href="https://datav.aliyun.com/portal/school/atlas/area_selector">DataV.GeoAtlas</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap 贡献者 (ODbL)</a> · <a href="https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov">AreaCity 名录</a></p>
      <p><a href="https://github.com/dongdonglog/house-price/issues/new/choose">反馈地点或价格问题 ↗</a></p>`;
    if (!document.documentElement.hasAttribute('data-public') && ['localhost','127.0.0.1'].includes(location.hostname)) {
      aboutBody.insertAdjacentHTML('beforeend','<h3>本机管理</h3><p><a href="http://127.0.0.1:18793/_/">打开价格管理后台 ↗</a> · 需先在本机启动 PocketBase。</p>');
    }
    aboutBody.querySelectorAll('a').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer'});
  }
  function openAbout() {
    aboutModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeAbout() {
    aboutModal.hidden = true;
    document.body.style.overflow = '';
  }
  $('aboutBtn').addEventListener('click', openAbout);
  $('aboutClose').addEventListener('click', closeAbout);
  aboutModal.addEventListener('click', (e) => {
    if (e.target === aboutModal) closeAbout();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !aboutModal.hidden) closeAbout();
  });

  /* ---------------- misc ---------------- */
  $('resetViewBtn').addEventListener('click', () => {
    hideTooltip();
    render();
  });
  const expandBtn=$('expandMap');
  function expandMap() {
    const expanded=mapCard.classList.toggle('expanded');
    document.body.classList.toggle('fullmap',expanded);
    expandBtn.innerHTML=icons[expanded?'shrink':'expand'];
    expandBtn.title=expanded?'收起地图':'展开地图';
    expandBtn.setAttribute('aria-label',expandBtn.title);
    chart.resize();
  }
  expandBtn.onclick=expandMap;
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && mapCard.classList.contains('expanded') && !document.querySelector('dialog[open]')) expandMap();
  });
  function changeMetric(key) {
    if (key===metric) return;
    const location=state.location;
    metric=key;
    ascending=false;
    render();
    if(location) window.locatePlace(location,!!state.district);
  }
  document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>changeMetric(b.dataset.metric));
  function zoomBy(factor) {
    chart.dispatchAction({type:'geoRoam',componentType:'geo',geoIndex:0,zoom:factor,originX:chart.getWidth()/2,originY:chart.getHeight()/2});
  }
  $('zoomIn').onclick=()=>zoomBy(1.35);
  $('zoomOut').onclick=()=>zoomBy(1/1.35);
  function fitMapHint() {
    const legend = $('mapLegend');
    const stacked = legend.offsetWidth + mapHint.offsetWidth + 40 > mapCard.clientWidth;
    mapHint.style.bottom = stacked ? (legend.offsetHeight + 22) + 'px' : '';
  }
  window.addEventListener('resize', () => {
    chart.resize();
    fitMapHint();
  });

  /* ---------------- boot ---------------- */
  fillStats();
  chooseScale();
  fillAbout();
  const districtCode = new URLSearchParams(window.location.search).get('district');
  const initialCity = districtCode && (atlas.single ? cityList[0] : cityByAdcode[districtCode.slice(0,4) + '00']);
  const initialDistrict = initialCity && !initialCity.directTownCity &&
    GEO.cities[initialCity.adcode]?.features.find(f => String(f.properties.adcode) === districtCode);
  const streetCode = new URLSearchParams(window.location.search).get('street');
  const streetCity = streetCode && (atlas.single ? cityList[0] : cityByAdcode[streetCode.slice(0,4)+'00']);
  const initialStreet = streetCity && streetCity.streetFeatures.find(f=>f.properties.directoryCode===streetCode);
  if (initialStreet && findMergedDistrict(streetCity,initialStreet.properties.districtGeoName)) {
    enterStreet(streetCity.short,initialStreet);
    drillStreet();
  }
  else if (initialDistrict) enterDistrictByName(initialCity.short, initialDistrict.properties.name);
  else if (streetCode && directory.some(t=>t.code===streetCode)) showDirectory(directory.find(t=>t.code===streetCode));
  else if (atlas.single) enterCity(cityList[0].short);
  else if (cityList.some(c=>c.short===atlas.query.get('city'))) enterCity(atlas.query.get('city'));
  else render();

  window.__gdMap = {
    chart, state, cityList, cityModels, enterCity, enterDistrictByName,
    enterCommerce, enterStreet, enterTown, goProvince, goCity, goDistrict, render,
    rentForCity, rentForDistrict, rentForCommerce, rentForFangCommunity, findMergedDistrict,
    renderBreadcrumb, renderList, revealPrice, extraPoints, enterSubCommunity, localSamples, streetsInDistrict, streetRent, enterFangCommunity, fangCommunitiesInDistrict,
    streetChildren, listingsInDistrict, listingsForCommunity,
  };
})();
