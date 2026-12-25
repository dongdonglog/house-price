package housing

import (
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"path/filepath"
	"slices"
	"strconv"
)

// One delta-coded arc per ring, preserving holes and disconnected islands.
// The existing snapshots use six decimals. Reject unexpected higher precision
// instead of silently moving boundaries during an update.
func topology(l layer) (any, error) {
	arcs := make([][][2]int, 0)
	objects := map[string]any{}
	for _, city := range slices.Sorted(maps.Keys(l)) {
		features := l[city]
		geometries := make([]any, 0, len(features))
		for _, f := range features {
			var polys [][][]int
			for _, poly := range f.G {
				var rings [][]int
				for _, r := range poly {
					if len(r) < 4 || r[0] != r[len(r)-1] {
						return nil, fmt.Errorf("invalid ring %s %v", city, f.P["name"])
					}
					arc := make([][2]int, len(r))
					var prior [2]int
					for i, p := range r {
						for axis, n := range p {
							q := int(math.Round(n * 1e6))
							if math.Abs(n*1e6-float64(q)) > 1e-6 {
								return nil, fmt.Errorf("coordinate precision %v", p)
							}
							arc[i][axis] = q - prior[axis]
							prior[axis] = q
						}
					}
					rings = append(rings, []int{len(arcs)})
					arcs = append(arcs, arc)
				}
				polys = append(polys, rings)
			}
			if len(polys) == 0 {
				return nil, fmt.Errorf("empty geometry %v", f.P["name"])
			}
			item := map[string]any{"type": "MultiPolygon", "arcs": polys, "properties": f.P}
			if len(polys) == 1 {
				item["type"], item["arcs"] = "Polygon", polys[0]
			}
			geometries = append(geometries, item)
		}
		objects[city] = map[string]any{"type": "GeometryCollection", "geometries": geometries}
	}
	return map[string]any{"type": "Topology", "objects": objects, "arcs": arcs, "transform": map[string]any{"scale": [2]float64{1e-6, 1e-6}, "translate": [2]int{0, 0}}}, nil
}

func writeMap(stage, name string, l layer, codes map[string]int) error {
	var data any = l
	if name != "local_streets" {
		data = layerData(l, codes)
	}
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	if err = publish(filepath.Join(stage, name+".json"), raw); err != nil {
		return err
	}
	t, err := topology(l)
	if err != nil {
		return err
	}
	return writeScript(stage, name, t)
}

func readMap(dir, name string) (layer, error) {
	out := layer{}
	path := filepath.Join(dir, name+".json")
	if name == "local_streets" {
		if err := read(path, &out); err != nil {
			return nil, err
		}
	} else {
		var data struct {
			Cities map[string]struct{ Features struct{ Features []boundary } }
		}
		if err := read(path, &data); err != nil {
			return nil, err
		}
		for city, c := range data.Cities {
			out[city] = c.Features.Features
		}
		if len(out) == 0 {
			return nil, fmt.Errorf("missing %s geometry, run build", name)
		}
	}
	return out, nil
}

func priceLayer(l layer, markets map[string]*market, sub bool) (map[string]any, error) {
	out := map[string]any{}
	for city, rows := range l {
		m := markets[city]
		if m == nil {
			return nil, fmt.Errorf("no market for %q", city)
		}
		for _, f := range rows {
			id := f.P["osmId"]
			if id == nil {
				id = f.P["localId"]
			}
			key := fmt.Sprint(id)
			if n, ok := id.(float64); ok {
				key = strconv.FormatFloat(n, 'f', -1, 64)
			}
			if id == nil || out[key] != nil || len(f.G) == 0 {
				return nil, fmt.Errorf("invalid or repeated boundary %s in %s", key, city)
			}
			props := map[string]any{"districtGeoName": f.P["districtGeoName"]}
			b := boundary{P: props, G: f.G}
			b.aggregate(m, sub)
			if !sub {
				b.streetPrices(m)
			}
			delete(props, "districtGeoName")
			out[key] = props
		}
	}
	return out, nil
}
