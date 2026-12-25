package housing

import (
	"fmt"
	"os"
)

// Local research data stays separate from redistributable OSM snapshots.
// Inputs are GCJ-02 polygons already clipped to their district and OSM gaps.
func supplementalStreets(dir string, base layer, markets map[string]*market) (layer, error) {
	result := layer{}
	var input []boundary
	if err := read(dir+"/private/street-gaps.json", &input); err != nil {
		if os.IsNotExist(err) {
			return result, nil
		}
		return nil, err
	}
	ref, err := loadDirectory(dir)
	if err != nil {
		return nil, err
	}
	used := map[string]bool{}
	for _, rows := range base {
		for _, b := range rows {
			if id, ok := b.P["directoryCode"].(string); ok {
				used[id] = true
			}
		}
	}
	for _, b := range input {
		code, _ := b.P["directoryCode"].(string)
		name, _ := b.P["name"].(string)
		if used[code] {
			continue
		}
		var match township
		for _, t := range ref[name] {
			if t.code == code && t.city == b.P["city"] && t.district == b.P["districtGeoName"] {
				match = t
				break
			}
		}
		m := markets[match.city]
		if m == nil || len(b.G) == 0 || b.G.area() <= 0 {
			return nil, fmt.Errorf("invalid supplementary boundary %s %s", name, code)
		}
		used[code] = true
		b.P = map[string]any{"name": name, "kind": kind(name, false), "city": match.city, "districtGeoName": match.district, "adcode": m.Adcode, "directoryCode": code, "source": "village-union", "localId": "local-" + code, "cp": b.P["cp"], "villageParts": b.P["villageParts"]}
		result[match.city] = append(result[match.city], b)
	}
	return result, nil
}
