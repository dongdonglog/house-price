package housing

import (
	"fmt"
	"math"
	"strings"
)

// A gazetteer entry is a location, never a price sample. Keep disconnected
// segments separate even when they have identical names.
type Location struct {
	City     string  `json:"city"`
	District string  `json:"district,omitempty"`
	Name     string  `json:"name"`
	Kind     string  `json:"kind"`
	OSM      int64   `json:"osm"`
	XY       coord   `json:"xy"`
	Line     []coord `json:"line,omitempty"`
}

type extent struct{ minX, minY, maxX, maxY float64 }

func bounds(g geometry) extent {
	e := extent{180, 90, -180, -90}
	for _, poly := range g {
		if len(poly) == 0 {
			continue
		}
		for _, xy := range poly[0] {
			e.minX, e.minY = min(e.minX, xy[0]), min(e.minY, xy[1])
			e.maxX, e.maxY = max(e.maxX, xy[0]), max(e.maxY, xy[1])
		}
	}
	return e
}
func (e extent) includes(p coord) bool {
	return p[0] >= e.minX && p[0] <= e.maxX && p[1] >= e.minY && p[1] <= e.maxY
}

func locations(dir string) ([]Location, error) {
	a, err := loadAtlas(dir)
	if err != nil {
		return nil, err
	}
	boxes := map[int]extent{}
	for _, city := range a.Province.Features {
		for _, district := range a.Cities[city.P.Adcode].Features {
			boxes[district.P.Adcode] = bounds(district.G)
		}
		boxes[city.P.Adcode] = bounds(city.G)
	}
	var raw struct {
		Remark   string
		Elements []struct {
			ID       int64
			Type     string
			Lat, Lon float64
			Tags     map[string]string
			Geometry []struct{ Lat, Lon float64 }
		}
	}
	if err := read(dir+"/raw/osm_places.json", &raw); err != nil {
		return nil, err
	}
	if raw.Remark != "" || len(raw.Elements) == 0 {
		return nil, fmt.Errorf("incomplete place dataset: %s", raw.Remark)
	}
	result := []Location{}
	for _, item := range raw.Elements {
		p := Location{OSM: item.ID, Name: item.Tags["name:zh-Hans"], Kind: item.Tags["place"]}
		if p.Name == "" {
			p.Name = item.Tags["name:zh"]
		}
		if p.Name == "" {
			p.Name = item.Tags["name"]
		}
		if p.Name == "" {
			continue
		}
		switch item.Type {
		case "node":
			p.XY = gcj(item.Lon, item.Lat)
		case "way":
			if len(item.Geometry) < 2 {
				continue
			}
			p.Kind = "lane"
			for _, v := range item.Geometry {
				p.Line = append(p.Line, gcj(v.Lon, v.Lat))
			}
			i := len(p.Line) / 2
			p.XY = p.Line[i]
			if len(p.Line)%2 == 0 {
				for j := range p.XY {
					p.XY[j] = math.Round((p.XY[j]+p.Line[i-1][j])*5e5) / 1e6
				}
			}
		default:
			continue
		}
		for _, city := range a.Province.Features {
			code := city.P.Adcode
			if !boxes[code].includes(p.XY) || !city.G.contains(p.XY) {
				continue
			}
			p.City = strings.TrimSuffix(city.P.Name, "市")
			if !direct(code) {
				for _, district := range a.Cities[code].Features {
					if boxes[district.P.Adcode].includes(p.XY) && district.G.contains(p.XY) {
						p.District = district.P.Name
						break
					}
				}
			}
			result = append(result, p)
			break
		}
	}
	return result, nil
}

// roads builds a separate, lazily loaded layer for the pilot areas. It is
// deliberately excluded from all price and membership calculations.
func roads(dir string) ([]ring, error) {
	var raw struct {
		Elements []struct{ Geometry []struct{ Lon, Lat float64 } }
	}
	if err := read(dir+"/raw/osm_roads.json", &raw); err != nil {
		return nil, err
	}
	result := make([]ring, 0, len(raw.Elements))
	for _, item := range raw.Elements {
		if len(item.Geometry) < 2 {
			continue
		}
		line := make(ring, len(item.Geometry))
		for i, p := range item.Geometry {
			line[i] = gcj(p.Lon, p.Lat)
		}
		result = append(result, line)
	}
	return result, nil
}
