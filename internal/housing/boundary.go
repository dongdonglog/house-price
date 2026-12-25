package housing

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

type relation struct {
	ID      int64
	Bounds  struct{ Minlon, Minlat, Maxlon, Maxlat float64 }
	Tags    map[string]string
	Members []struct {
		Type, Role string
		Geometry   []struct{ Lon, Lat float64 }
	}
}
type boundary struct {
	Type string         `json:"type"`
	P    map[string]any `json:"properties"`
	G    geometry       `json:"geometry"`
}
type layer map[string][]boundary

func near(a, b coord, eps float64) bool {
	return math.Abs(a[0]-b[0]) <= eps && math.Abs(a[1]-b[1]) <= eps
}

// assemble joins ways in either direction. Open chains are dropped, except
// for the small endpoint tolerance used by the original offline dataset.
func assemble(parts []ring) []ring {
	var result []ring
	for i, r := range parts {
		if len(r) < 2 {
			continue
		}
		parts[i] = nil
		for !near(r[0], r[len(r)-1], 3e-6) {
			joined := false
			for j, s := range parts {
				if len(s) < 2 {
					continue
				}
				a, b := r[0], r[len(r)-1]
				c, d := s[0], s[len(s)-1]
				switch {
				case near(b, c, 3e-6):
					r = append(r, s[1:]...)
				case near(b, d, 3e-6):
					slices.Reverse(s)
					r = append(r, s[1:]...)
				case near(a, d, 3e-6):
					r = append(s[:len(s)-1], r...)
				case near(a, c, 3e-6):
					slices.Reverse(s)
					r = append(s[:len(s)-1], r...)
				default:
					continue
				}
				parts[j] = nil
				joined = true
				break
			}
			if !joined {
				break
			}
		}
		if !near(r[0], r[len(r)-1], .00012) {
			continue
		}
		for i, p := range r {
			r[i] = gcj(p[0], p[1])
		}
		r = slices.Compact(r)
		if r[0] != r[len(r)-1] {
			r = append(r, r[0])
		}
		if len(r) >= 4 {
			result = append(result, r)
		}
	}
	return result
}

func (rel relation) shape() geometry {
	var outer, inner []ring
	for _, m := range rel.Members {
		if m.Type != "way" {
			continue
		}
		var r ring
		for _, p := range m.Geometry {
			if p.Lon != 0 && p.Lat != 0 {
				r = append(r, coord{p.Lon, p.Lat})
			}
		}
		switch m.Role {
		case "", "outer":
			outer = append(outer, r)
		case "inner":
			inner = append(inner, r)
		}
	}
	var g geometry
	for _, r := range assemble(outer) {
		g = append(g, polygon{r})
	}
	for _, hole := range assemble(inner) {
		for i, poly := range g {
			if poly[0].contains(hole[0]) {
				g[i] = append(poly, hole)
				break
			}
		}
	}
	return g
}

func representative(rel relation, g geometry, sub bool) coord {
	b := rel.Bounds
	center := gcj((b.Minlon+b.Maxlon)/2, (b.Minlat+b.Maxlat)/2)
	if !sub || g.contains(center) {
		return center
	}
	r := g[0][0]
	var sum coord
	for _, p := range r[1:] {
		sum[0] += p[0]
		sum[1] += p[1]
	}
	n := float64(len(r) - 1)
	mean := coord{sum[0] / n, sum[1] / n}
	if g.contains(mean) {
		return mean
	}
	if g.contains(r[0]) {
		return r[0]
	}
	return center
}

func districtOf(rep coord, name string, c *market, areas collection, sub bool) (string, string) {
	minDist := .08
	if sub {
		minDist = .06
	}
	nearest := ""
	if direct(c.Adcode) {
		minDist = .12
		for _, d := range c.Districts {
			if !sub {
				if normalized(name) == normalized(d.Name) {
					return d.Name, "name"
				}
				continue
			}
			if d.Lng == nil || d.Lat == nil {
				continue
			}
			if dist := math.Hypot(rep[0]-*d.Lng, rep[1]-*d.Lat); dist < minDist {
				nearest, minDist = d.Name, dist
			}
		}
	} else {
		for _, d := range areas.Features {
			if d.G.contains(rep) {
				return d.P.Name, "inside"
			}
			if len(d.P.Center) == 2 {
				if dist := math.Hypot(rep[0]-d.P.Center[0], rep[1]-d.P.Center[1]); dist < minDist {
					nearest, minDist = d.P.Name, dist
				}
			}
		}
	}
	if nearest == "" {
		return "", ""
	}
	return nearest, "nearest"
}

func kind(name string, sub bool) string {
	if sub {
		if strings.Contains(name, "社区") {
			return "community"
		}
		if strings.Contains(name, "村") {
			return "village"
		}
	} else {
		if strings.HasSuffix(name, "街道") {
			return "street"
		}
		if strings.HasSuffix(name, "镇") {
			return "town"
		}
		if strings.HasSuffix(name, "乡") {
			return "township"
		}
	}
	return "other"
}

func (b boundary) aggregate(c *market, sub bool) {
	box := bounds(b.G)
	rows, key := c.Commerces, "commerceCount"
	if sub {
		rows, key = c.Projects, "communityCount"
	}
	var sales, totals, rates []float64
	count, conflicts := 0, 0
	seenRent := map[string]bool{}
	for _, m := range rows {
		if m.Lng == nil || m.Lat == nil {
			continue
		}
		x, y := *m.Lng, *m.Lat
		if !box.includes(coord{x, y}) || !b.G.contains(coord{x, y}) {
			continue
		}
		if sub {
			name := m.DistrictGeo
			if name == "" {
				name = m.District
			}
			if normalized(name) != normalized(fmt.Sprint(b.P["districtGeoName"])) {
				conflicts++
				continue
			}
		}
		count++
		if m.Price > 0 {
			sales = append(sales, m.Price)
		}
		rent := m.Rent
		if !sub {
			rent = c.Rent.Commerces[m.Key]
			if t := c.Rent.Trends[m.Key]; t != nil && (rent == nil || rent.Samples < 2) {
				totals = append(totals, t.Recent)
				continue
			}
		}
		if rent != nil {
			if sub {
				k := projectKey(m.CommerceKey, m.Name)
				if seenRent[k] {
					continue
				}
				seenRent[k] = true
			}
			rates = append(rates, rent.SQM)
			totals = append(totals, rent.Total)
		}
	}
	if sub {
		b.P["districtConflicts"] = conflicts
	}
	b.P[key] = count
	for name, values := range map[string][]float64{"sale": sales, "rentTotal": totals, "rentSqm": rates} {
		b.P[name+"Count"] = len(values)
		b.P[name] = nil
		if len(values) > 0 && (!sub || len(values) >= 5) {
			scale := 1.
			if name == "rentSqm" {
				scale = 10
			}
			b.P[name] = math.RoundToEven(median(values)*scale) / scale
		}
	}
}

func boundaries(dir string, a atlas, markets map[string]*market, streets layer) (layer, error) {
	sub := streets != nil
	prefix := "osm_streets"
	if sub {
		prefix = "osm_communities"
	}
	var index struct {
		Items []struct {
			ID   int64
			City string
		}
	}
	if err := read(dir+"/raw/"+prefix+"_index.json", &index); err != nil {
		return nil, err
	}
	rels := map[int64]relation{}
	err := files(dir, "raw/"+prefix+"_geom/*.json", func(path string) error {
		var chunk struct{ Elements []relation }
		if err := read(path, &chunk); err != nil {
			return err
		}
		for _, r := range chunk.Elements {
			rels[r.ID] = r
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	var ref directory
	if !sub {
		ref, err = loadDirectory(dir)
		if err != nil {
			return nil, err
		}
	}
	result := layer{}
	duplicates := map[[3]string]int{}
	for _, item := range index.Items {
		rel, ok := rels[item.ID]
		if !ok {
			return nil, fmt.Errorf("%s: missing OSM relation %d", prefix, item.ID)
		}
		c := markets[item.City]
		if c == nil {
			return nil, fmt.Errorf("%s: unknown city %q", prefix, item.City)
		}
		name := rel.Tags["name"]
		if sub {
			if zh := rel.Tags["name:zh"]; zh != "" {
				name = zh
			}
			name, _, _ = strings.Cut(name, " / ")
		}
		g := rel.shape()
		if len(g) == 0 || name == "" {
			continue
		}
		rep := representative(rel, g, sub)
		district, match := districtOf(rep, name, c, a.Cities[c.Adcode], sub)
		if sub && district == "" {
			continue
		}
		p := map[string]any{"name": name, "kind": kind(name, sub), "city": c.City, "adcode": c.Adcode, "osmId": rel.ID, "adminLevel": rel.Tags["admin_level"], "districtGeoName": district, "districtMatch": match}
		if !sub {
			if alias, exists := streetAliases[rel.ID]; exists && alias.source == name {
				for _, t := range ref[alias.target] {
					if t.city == c.City && t.district == district && t.code == alias.code {
						p["directoryName"] = alias.target
						name = alias.target
						break
					}
				}
			}
			if t, ok := ref.resolve(name, c.City, district, g, a, markets); ok {
				p["directoryCode"] = t.code
				if !direct(c.Adcode) || t.city != c.City {
					if t.city != c.City || t.district != district {
						c = markets[t.city]
						p["city"], p["adcode"], p["districtGeoName"], p["districtMatch"] = t.city, c.Adcode, t.district, "directory+geometry"
					}
				}
			}
		}
		if sub {
			for _, st := range streets[item.City] {
				if st.G.contains(rep) {
					p["streetOsmId"], p["streetName"] = st.P["osmId"], st.P["name"]
					break
				}
			}
			key := [3]string{c.City, district, name}
			if i, ok := duplicates[key]; ok {
				prior := &result[c.City][i]
				prior.G = append(prior.G, g...)
				prior.P["osmId"] = fmt.Sprintf("%v,%d", prior.P["osmId"], rel.ID)
				continue
			}
			duplicates[key] = len(result[c.City])
		}
		result[c.City] = append(result[c.City], boundary{"Feature", p, g})
	}
	return result, nil
}

// Keep sale and rent sources independent. A commerce centre is only a proxy.
func (b boundary) streetPrices(c *market) {
	local := boundary{P: map[string]any{"districtGeoName": b.P["districtGeoName"]}, G: b.G}
	local.aggregate(c, true)
	for _, metric := range []string{"sale", "rentSqm", "rentTotal"} {
		if local.P[metric] != nil {
			b.P[metric], b.P[metric+"Count"] = local.P[metric], local.P[metric+"Count"]
			b.P[metric+"Source"] = "project"
		} else if b.P[metric] != nil {
			b.P[metric+"Source"] = "commerce"
		}
	}
}
