// Keep search metadata available on startup. Decode each polygon only when
// a map or point-in-polygon lookup needs it.
(() => {
  'use strict';
  function join(topology, prices, local = false) {
    const cities = {};
    for (const [city, collection] of Object.entries(topology?.objects || {})) {
      const features = collection.geometries.map(item => {
        const p = item.properties;
        const id = p.localId || p.osmId;
        const properties = { ...p, ...prices?.[id] };
        let decoded;
        return {
          type: 'Feature', properties,
          get geometry() {
            return decoded ??= topojson.feature(topology, item).geometry;
          }
        };
      });
      cities[city] = local ? features : {city,features:{type:'FeatureCollection',features}};
    }
    return local ? cities : {cities};
  }
  window.GD_STREETS = join(window.GD_STREETS, window.GD_STREETS_PRICES);
  window.GD_SUBCOMMUNITIES = join(window.GD_SUBCOMMUNITIES, window.GD_SUBCOMMUNITIES_PRICES);
  window.GD_LOCAL_STREETS = join(window.GD_LOCAL_STREETS || {}, window.GD_LOCAL_STREETS_PRICES || {}, true);
  window.GD_PLACES = Object.assign({offers:[],verified:[],points:[],locations:[]}, window.GD_PLACES, window.GD_GAZETTEER);
})();
