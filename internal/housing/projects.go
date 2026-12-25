package housing

import (
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

type rawMarker struct {
	Name, Code, Key, URL, ID string
	Price, PX, PY            float64
	Commerces                []rawMarker
}

type marker struct {
	Name         string   `json:"name"`
	Price        float64  `json:"price"`
	Code         string   `json:"code,omitempty"`
	GeoName      string   `json:"geoName,omitempty"`
	Key          string   `json:"key,omitempty"`
	District     string   `json:"districtName,omitempty"`
	DistrictGeo  string   `json:"districtGeoName,omitempty"`
	CommerceKey  string   `json:"commerceKey,omitempty"`
	CommerceName string   `json:"commerceName,omitempty"`
	ID           string   `json:"id,omitempty"`
	URL          string   `json:"url,omitempty"`
	Lng          *float64 `json:"lng"`
	Lat          *float64 `json:"lat"`
	Rent         *stats   `json:"rent,omitempty"`
}

type market struct {
	City      string   `json:"city"`
	Code      string   `json:"code"`
	Adcode    int      `json:"adcode"`
	Districts []marker `json:"districts"`
	Commerces []marker `json:"commerces"`
	Projects  []marker `json:"fangCommunities"`
	Rent      rents    `json:"rent"`
}

func normalized(name string) string {
	name = strings.TrimSpace(name)
	for range 3 {
		for _, suffix := range []string{"街道办事处", "街道", "民族乡", "镇", "乡", "新区", "区", "市", "县"} {
			if base, found := strings.CutSuffix(name, suffix); found && utf8.RuneCountInString(base) > 1 {
				name = base
				break
			}
		}
	}
	return name
}

func fromBD(p rawMarker) marker {
	m := marker{Name: p.Name, Price: p.Price}
	if p.PX == 0 || p.PY == 0 {
		return m
	}
	x, y := p.PX-.0065, p.PY-.006
	z := math.Hypot(x, y) - .00002*math.Sin(y*math.Pi*3000/180)
	theta := math.Atan2(y, x) - .000003*math.Cos(x*math.Pi*3000/180)
	lng, lat := math.Round(z*math.Cos(theta)*1e6)/1e6, math.Round(z*math.Sin(theta)*1e6)/1e6
	m.Lng, m.Lat = &lng, &lat
	return m
}

func markets(dir string, codes map[string]int, districts map[string]map[string]string) (map[string]*market, map[string][]listing, string, error) {
	cities := map[string]*market{}
	listings := map[string][]listing{}
	latest := ""
	err := files(dir, "raw/fang_rent/*.json", func(path string) error {
		var source struct {
			City, Code, FetchedAt string
			Listings              []listing
		}
		if err := read(path, &source); err != nil {
			return err
		}
		name := source.City
		if codes[name] == 0 {
			return fmt.Errorf("unknown city %q in %s", name, path)
		}
		var mobile struct{ Listings []listing }
		var trends struct {
			CitySeries series
			Commerces  map[string]series
		}
		if err := read(dir+"/raw/fang_rent_mobile/"+name+".json", &mobile); err != nil {
			return err
		}
		if err := read(dir+"/raw/fang_rent_trend/"+name+".json", &trends); err != nil {
			return err
		}
		listings[name] = cleanListings(source.Listings)
		addPlaceHints(listings[name], mobile.Listings, source.Code)
		cities[name] = &market{City: name, Code: source.Code, Adcode: codes[name], Districts: []marker{}, Commerces: []marker{}, Projects: []marker{},
			Rent: calculateRents(listings[name], len(source.Listings), mobile.Listings, trends.CitySeries, trends.Commerces)}
		latest = max(latest, source.FetchedAt)
		return nil
	})
	if err != nil {
		return nil, nil, "", err
	}
	if len(cities) != len(codes) {
		return nil, nil, "", fmt.Errorf("incomplete rental input: %d/%d cities", len(cities), len(codes))
	}
	err = files(dir, "raw/fang/*__map.json", func(path string) error {
		var source struct {
			City, FangCode string
			Districts      []rawMarker
		}
		if err := read(path, &source); err != nil {
			return err
		}
		c := cities[source.City]
		if c == nil {
			return fmt.Errorf("unknown city in %s", path)
		}
		c.Code = source.FangCode
		for _, d := range source.Districts {
			if d.Name == "" || strings.HasSuffix(d.Name, "周边") {
				continue
			}
			district := fromBD(d)
			district.Code = d.Code
			district.GeoName = districts[c.City][normalized(d.Name)]
			c.Districts = append(c.Districts, district)
			for _, p := range d.Commerces {
				m := fromBD(p)
				m.Key, m.District, m.DistrictGeo = p.Key, d.Name, district.GeoName
				c.Commerces = append(c.Commerces, m)
			}
		}
		return nil
	})
	if err != nil {
		return nil, nil, "", err
	}
	err = files(dir, "raw/fang_communities/*.json", func(path string) error {
		var source struct {
			City      string
			Commerces map[string]struct {
				Name, District string
				Communities    []rawMarker
			}
		}
		if err := read(path, &source); err != nil {
			return err
		}
		c := cities[source.City]
		if c == nil {
			return fmt.Errorf("unknown city in %s", path)
		}
		seen := map[string]bool{}
		for _, zone := range c.Commerces {
			if codes[zone.District] != 0 && zone.District != c.City {
				continue
			}
			for _, p := range source.Commerces[zone.Key].Communities {
				key := projectKey(zone.Key, p.Name)
				id := p.ID
				if id == "" {
					id = key
				}
				if seen[id] || p.Name == "" {
					continue
				}
				seen[id] = true
				m := fromBD(p)
				m.ID, m.URL, m.CommerceKey, m.CommerceName = p.ID, p.URL, zone.Key, zone.Name
				m.District, m.DistrictGeo, m.Rent = zone.District, zone.DistrictGeo, c.Rent.Projects[key]
				c.Projects = append(c.Projects, m)
			}
		}
		return nil
	})
	return cities, listings, latest, err
}
