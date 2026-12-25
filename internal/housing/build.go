package housing

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type Point struct {
	City string     `json:"city"`
	Name string     `json:"name"`
	OSM  int64      `json:"osm"`
	XY   [2]float64 `json:"xy"`
}

type Offer struct {
	City      string  `json:"city"`
	District  string  `json:"district"`
	Name      string  `json:"name"`
	URL       string  `json:"url"`
	Mode      string  `json:"mode"`
	Rooms     string  `json:"rooms"`
	Area      float64 `json:"area"`
	Price     float64 `json:"price"`
	Review    bool    `json:"review"`
	Title     string  `json:"title"`
	Community string  `json:"community,omitempty"`
}

type Places struct {
	Locations []Location `json:"locations"`
	Points    []Point    `json:"points"`
	Offers    []Offer    `json:"offers"`
	Verified  []Group    `json:"verified"`
}

func read(path string, dst any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(b, dst); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

func files(dir, pattern string, visit func(string) error) error {
	paths, err := filepath.Glob(filepath.Join(dir, pattern))
	if err != nil {
		return err
	}
	if len(paths) == 0 {
		return fmt.Errorf("missing input %s/%s", dir, pattern)
	}
	for _, p := range paths {
		if err := visit(p); err != nil {
			return err
		}
	}
	return nil
}

// gcj converts WGS84 points in Guangdong to the local map coordinate system.
func gcj(lon, lat float64) [2]float64 {
	x, y := lon-105, lat-35
	rad := math.Pi / 180
	wave := func(a, b, t float64) float64 { return (a*math.Sin(t*math.Pi) + b*math.Sin(t*math.Pi/3)) * 2 / 3 }
	common := wave(20, 20, 6*x)
	dy := -100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.Sqrt(math.Abs(x)) + common + wave(20, 40, y) + (160*math.Sin(y*math.Pi/12)+320*math.Sin(y*math.Pi/30))*2/3
	dx := 300 + x + 2*y + .1*x*x + .1*x*y + .1*math.Sqrt(math.Abs(x)) + common + wave(20, 40, x) + (150*math.Sin(x*math.Pi/12)+300*math.Sin(x*math.Pi/30))*2/3
	const a = 6378245
	const e = .00669342162296594323
	m := 1 - e*math.Pow(math.Sin(lat*rad), 2)
	lon += dx * math.Sqrt(m) / (a * math.Cos(lat*rad) * rad)
	lat += dy * m * math.Sqrt(m) / (a * (1 - e) * rad)
	return [2]float64{math.Round(lon*1e6) / 1e6, math.Round(lat*1e6) / 1e6}
}

func points(dir, stage string) ([]Point, error) {
	var boundaries struct {
		Cities map[string]struct {
			Features struct {
				Features []struct{ Properties struct{ OSMID any } }
			}
		}
	}
	if err := read(filepath.Join(stage, "subcommunities.json"), &boundaries); err != nil {
		return nil, err
	}
	used := map[string]bool{}
	for _, city := range boundaries.Cities {
		for _, f := range city.Features.Features {
			id := f.Properties.OSMID
			if n, ok := id.(float64); ok {
				id = int64(n)
			}
			for _, k := range strings.Split(fmt.Sprint(id), ",") {
				used[k] = true
			}
		}
	}
	var index struct {
		Items []struct {
			ID         int64
			City, Name string
		}
	}
	if err := read(filepath.Join(dir, "raw/osm_communities_index.json"), &index); err != nil {
		return nil, err
	}
	pending := map[int64]Point{}
	for _, p := range index.Items {
		if !used[fmt.Sprint(p.ID)] {
			pending[p.ID] = Point{City: p.City, Name: p.Name, OSM: p.ID}
		}
	}
	result := []Point{}
	err := files(dir, "raw/osm_communities_geom/*.json", func(path string) error {
		var chunk struct {
			Elements []struct {
				ID      int64
				Members []struct {
					Role     string
					Lon, Lat float64
				}
			}
		}
		if err := read(path, &chunk); err != nil {
			return err
		}
		for _, rel := range chunk.Elements {
			p, ok := pending[rel.ID]
			if !ok {
				continue
			}
			for _, m := range rel.Members {
				if (m.Role == "admin_centre" || m.Role == "label") && m.Lon > 0 && m.Lat > 0 {
					p.XY = gcj(m.Lon, m.Lat)
					result = append(result, p)
					delete(pending, rel.ID)
					break
				}
			}
		}
		return nil
	})
	return result, err
}

func listingURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || raw == "" {
		return ""
	}
	base := url.URL{Scheme: "https", Host: "zu.fang.com"}
	u = base.ResolveReference(u)
	if u.Scheme != "https" || u.Host != "zu.fang.com" || u.User != nil {
		return ""
	}
	return u.String()
}

func addresses(dir string) (map[string]string, error) {
	block := regexp.MustCompile(`(?s)<dd[^>]*class="info rel"[^>]*>(.*?)</dd>`)
	link := regexp.MustCompile(`href="([^"]*chuzu/[^"]+\.htm)"`)
	keyword := regexp.MustCompile(`/house/kw([^/]+)/`)
	result := map[string]string{}
	// Public builds use the extracted village and lane names without retaining original pages.
	paths, err := filepath.Glob(filepath.Join(dir, "raw/fang_rent_pw_html/*.html"))
	if err != nil {
		return nil, err
	}
	if len(paths) == 0 {
		err = read(filepath.Join(dir, "raw/place_names.json"), &result)
		if os.IsNotExist(err) {
			return result, nil
		}
		return result, err
	}
	err = files(dir, "raw/fang_rent_pw_html/*.html", func(path string) error {
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, part := range block.FindAllString(string(b), -1) {
			u, k := link.FindStringSubmatch(part), keyword.FindStringSubmatch(part)
			if len(u) > 1 && len(k) > 1 {
				if v, err := url.PathUnescape(k[1]); err == nil {
					result[listingURL(u[1])] = strings.TrimSpace(strings.ReplaceAll(v, "+", " "))
				}
			}
		}
		return nil
	})
	return result, err
}

func placeName(fields ...string) string {
	for _, suffix := range []string{"巷", "村"} {
		for _, v := range fields {
			if i := strings.LastIndex(v, suffix); i >= 0 {
				if suffix == "巷" {
					return v[:i+len(suffix)]
				}
				return v
			}
		}
	}
	return ""
}

func offers(dir, stage string) ([]Offer, error) {
	names, err := addresses(dir)
	if err != nil {
		return nil, err
	}
	var clean struct{ Cities map[string][]Offer }
	if err := read(filepath.Join(stage, "listings.json"), &clean); err != nil {
		return nil, err
	}
	valid := map[string]bool{}
	for _, rows := range clean.Cities {
		for _, r := range rows {
			valid[r.URL] = true
		}
	}
	seen := map[string]bool{}
	result := []Offer{}
	err = files(dir, "raw/fang_rent/*.json", func(path string) error {
		var source struct {
			City     string
			Listings []Offer
		}
		if err := read(path, &source); err != nil {
			return err
		}
		for _, r := range source.Listings {
			r.URL = listingURL(r.URL)
			if r.URL == "" || seen[r.URL] || r.Price <= 0 || r.Area <= 0 {
				continue
			}
			seen[r.URL] = true
			r.Name = placeName(names[r.URL], r.Community, r.Title)
			if r.Name == "" {
				continue
			}
			r.City = source.City
			r.Review = !valid[r.URL]
			result = append(result, r)
		}
		return nil
	})
	return result, err
}

func publish(path string, b []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".gd-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(b); err != nil {
		f.Close()
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Chmod(f.Name(), 0644); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

// Build refreshes the offline place index, replacing it only after validation.
func Build(dir string) error { return buildPlaces(dir, dir, true) }
func buildPlaces(dir, stage string, full bool) error {
	data := Places{Verified: []Group{}}
	f, err := os.Open(filepath.Join(dir, "verified.csv"))
	if err == nil {
		defer f.Close()
		data.Verified, err = Verified(f)
		if err != nil {
			return err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	data.Offers, err = offers(dir, stage)
	if err != nil {
		return err
	}
	if full {
		data.Points, err = points(dir, stage)
		if err != nil {
			return err
		}
		data.Locations, err = locations(dir)
		if err != nil {
			return err
		}
		if err := writeScript(stage, "gazetteer", map[string]any{"points": data.Points, "locations": data.Locations}); err != nil {
			return err
		}
	}
	return writeScript(stage, "places", map[string]any{"offers": data.Offers, "verified": data.Verified})
}
