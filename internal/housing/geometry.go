package housing

import (
	"encoding/json"
	"fmt"
	"math"
)

type coord = [2]float64
type ring []coord
type polygon []ring
type geometry []polygon

func (g *geometry) UnmarshalJSON(b []byte) error {
	var shape struct {
		Type        string
		Coordinates json.RawMessage
	}
	if err := json.Unmarshal(b, &shape); err != nil {
		return err
	}
	switch shape.Type {
	case "Polygon":
		var poly polygon
		if err := json.Unmarshal(shape.Coordinates, &poly); err != nil {
			return err
		}
		*g = geometry{poly}
	case "MultiPolygon":
		return json.Unmarshal(shape.Coordinates, (*[]polygon)(g))
	default:
		return fmt.Errorf("unsupported geometry %q", shape.Type)
	}
	return nil
}
func (g geometry) MarshalJSON() ([]byte, error) {
	if len(g) == 1 {
		return json.Marshal(map[string]any{"type": "Polygon", "coordinates": g[0]})
	}
	return json.Marshal(map[string]any{"type": "MultiPolygon", "coordinates": []polygon(g)})
}
func (r ring) contains(p coord) bool {
	inside := false
	j := len(r) - 1
	for i, a := range r {
		b := r[j]
		if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0] {
			inside = !inside
		}
		j = i
	}
	return inside
}
func (g geometry) contains(p coord) bool {
next:
	for _, poly := range g {
		if len(poly) == 0 || !poly[0].contains(p) {
			continue
		}
		for _, hole := range poly[1:] {
			if hole.contains(p) {
				continue next
			}
		}
		return true
	}
	return false
}
func (g geometry) area() float64 {
	var sum float64
	for _, poly := range g {
		for j, r := range poly {
			if len(r) < 3 {
				continue
			}
			var s float64
			for i, a := range r {
				b := r[(i+1)%len(r)]
				s += (a[0]-r[0][0])*(b[1]-r[0][1]) - (b[0]-r[0][0])*(a[1]-r[0][1])
			}
			area := math.Abs(s) * .5 * 111.32 * 110.574 * math.Cos(r[0][1]*math.Pi/180)
			if j == 0 {
				sum += area
			} else {
				sum -= area
			}
		}
	}
	return sum
}

type properties struct {
	Name     string    `json:"name"`
	Adcode   int       `json:"adcode"`
	Center   []float64 `json:"center,omitempty"`
	Centroid []float64 `json:"centroid,omitempty"`
	Level    string    `json:"level,omitempty"`
}
type feature struct {
	Type string     `json:"type"`
	P    properties `json:"properties"`
	G    geometry   `json:"geometry"`
}
type collection struct {
	Type     string    `json:"type"`
	Features []feature `json:"features"`
}
type atlas struct {
	Province collection         `json:"province"`
	Cities   map[int]collection `json:"cities"`
}

func direct(code int) bool { return code == 441900 || code == 442000 }

func loadAtlas(dir string) (atlas, error) {
	a := atlas{Cities: map[int]collection{}}
	if err := read(dir+"/raw/geo/440000_full.json", &a.Province); err != nil {
		return a, err
	}
	for _, f := range a.Province.Features {
		code := f.P.Adcode
		if direct(code) {
			f.P.Name = normalized(f.P.Name)
			a.Cities[code] = collection{"FeatureCollection", []feature{f}}
			continue
		}
		var c collection
		if err := read(fmt.Sprintf("%s/raw/geo/%d_full.json", dir, code), &c); err != nil {
			return a, err
		}
		for i := range c.Features {
			p := &c.Features[i].P
			if len(p.Center) == 0 {
				p.Center = p.Centroid
			}
			p.Level = "district"
		}
		a.Cities[code] = c
	}
	return a, nil
}
