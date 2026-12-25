package housing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// FetchOptions limits a refresh to one source and (for housing) one city.
type FetchOptions struct {
	Source, City, Month string
	Pages               int
}

type downloader struct {
	client *http.Client
	next   time.Time
}

func (d *downloader) request(ctx context.Context, target, query string) ([]byte, error) {
	if delay := time.Until(d.next); delay > 0 {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(delay):
		}
	}
	method := http.MethodGet
	var body io.Reader
	if query != "" {
		method = http.MethodPost
		body = strings.NewReader(url.Values{"data": {query}}.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "gd-house-price/0.9 (offline dataset refresh)")
	if query != "" {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	req.Header.Set("Referer", "https://"+req.URL.Host+"/")
	resp, err := d.client.Do(req)
	d.next = time.Now().Add(2 * time.Second)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: %s", target, resp.Status)
	}
	const limit = 64 << 20
	buf, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if len(buf) > limit {
		return nil, fmt.Errorf("response exceeds %d bytes", limit)
	}
	return buf, nil
}

func store(path string, data any) error {
	b, err := json.Marshal(data)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	return publish(path, b)
}

func stamp() string { return time.Now().UTC().Format(time.RFC3339) }

// Fetch only runs on explicit request. Invalid or blocked responses are never
// substituted for a valid cache.
func Fetch(ctx context.Context, dir string, opt FetchOptions) error {
	d := downloader{client: &http.Client{Timeout: 3 * time.Minute}}
	if opt.Source == "geo" {
		return d.geo(ctx, dir)
	}
	if opt.Source == "roads" || opt.Source == "streets" || opt.Source == "communities" || opt.Source == "towns" || opt.Source == "places" {
		return d.osm(ctx, dir, opt.Source)
	}
	if opt.City == "" || strings.ContainsAny(opt.City, "/\\.") {
		return errors.New("specify one city, e.g. 广州")
	}
	var input struct{ Code string }
	if err := read(dir+"/raw/fang_rent/"+opt.City+".json", &input); err != nil {
		return err
	}
	code := input.Code
	switch opt.Source {
	case "listings", "parse":
		return d.pages(ctx, dir, code, opt)
	case "map", "projects", "trends", "mobile":
		return d.fang(ctx, dir, code, opt)
	case "prices", "rent":
		return d.ranking(ctx, dir, opt)
	default:
		return fmt.Errorf("unknown source %q", opt.Source)
	}
}

func (d *downloader) geo(ctx context.Context, dir string) error {
	codes := []int{440000}
	for i := 0; i < len(codes); i++ {
		filename := fmt.Sprintf("%d_full.json", codes[i])
		b, err := d.request(ctx, "https://geo.datav.aliyun.com/areas_v3/bound/"+filename, "")
		if err != nil {
			return err
		}
		var c collection
		if err := json.Unmarshal(b, &c); err != nil {
			return err
		}
		if len(c.Features) == 0 {
			return fmt.Errorf("empty geometry %d", codes[i])
		}
		if i == 0 {
			for _, f := range c.Features {
				if !direct(f.P.Adcode) {
					codes = append(codes, f.P.Adcode)
				}
			}
		}
		if err := publish(dir+"/raw/geo/"+filename, b); err != nil {
			return err
		}
	}
	return nil
}

func (d *downloader) osm(ctx context.Context, dir, source string) error {
	const endpoint = "https://overpass.openstreetmap.fr/api/interpreter"
	const bbox = "(20.1,109.4,25.7,117.6)"
	level := "8"
	if source == "communities" {
		level = "10"
	}
	q := `[out:json][timeout:150];relation["boundary"="administrative"]["admin_level"="` + level + `"]` + bbox + ";out tags center;"
	if source == "towns" {
		q = `[out:json][timeout:150];node["place"~"^(town|suburb)$"]` + bbox + ";out body;"
	}
	if source == "roads" {
		q = `[out:json][timeout:40];(way["highway"](23.122,113.25,23.154,113.282);way["highway"](23.113,113.356,23.145,113.392);way["highway"](23.153,113.358,23.184,113.392);way["highway"](22.974,113.09,23.01,113.13););out geom;`
	}
	if source == "places" {
		q = `[out:json][timeout:90];(way["highway"]["name"~"巷"]` + bbox + `;node["place"~"^(village|hamlet)$"]["name"]` + bbox + `;);out geom;`
	}
	b, err := d.request(ctx, endpoint, q)
	if err != nil {
		return err
	}
	var response struct {
		Remark   string
		Elements []struct {
			ID     int64
			Center struct{ Lon, Lat float64 }
			Tags   map[string]string
		}
	}
	if err := json.Unmarshal(b, &response); err != nil {
		return err
	}
	if response.Remark != "" || len(response.Elements) == 0 {
		return fmt.Errorf("incomplete OSM response %q", response.Remark)
	}
	if source == "roads" {
		return publish(dir+"/raw/osm_roads.json", b)
	}
	if source == "towns" || source == "places" {
		if source == "places" {
			return publish(dir+"/raw/osm_places.json", b)
		}
		return publish(dir+"/raw/geo/osm_towns.json", b)
	}
	a, err := loadAtlas(dir)
	if err != nil {
		return err
	}
	var ids []string
	var items []map[string]any
	for _, e := range response.Elements {
		xy := gcj(e.Center.Lon, e.Center.Lat)
		name := e.Tags["name:zh"]
		if name == "" {
			name = e.Tags["name"]
		}
		if name == "" {
			continue
		}
		for _, city := range a.Province.Features {
			if !city.G.contains(xy) {
				continue
			}
			ids = append(ids, fmt.Sprint(e.ID))
			items = append(items, map[string]any{"id": e.ID, "name": name, "city": strings.TrimSuffix(city.P.Name, "市"), "adcode": city.P.Adcode, "admin_level": level})
			break
		}
	}
	if len(ids) == 0 {
		return errors.New("no OSM relations in Guangdong")
	}
	prefix := dir + "/raw/osm_" + source
	stage, err := os.MkdirTemp(dir+"/raw", ".osm-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	for i := 0; i < len(ids); i += 60 {
		batch := ids[i:min(i+60, len(ids))]
		data, err := d.request(ctx, endpoint, "[out:json][timeout:150];relation(id:"+strings.Join(batch, ",")+");out geom;")
		if err != nil {
			return err
		}
		var check struct {
			Elements []json.RawMessage
			Remark   string
		}
		if err := json.Unmarshal(data, &check); err != nil {
			return err
		}
		if check.Remark != "" || len(check.Elements) != len(batch) {
			return fmt.Errorf("incomplete geometry batch %d", i)
		}
		if err := publish(fmt.Sprintf("%s/chunk_%03d.json", stage, i/60), data); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(prefix+"_geom", 0755); err != nil {
		return err
	}
	// Keep only the current set of chunk files in the active directory.
	backup := stage + "-previous"
	if err := os.Rename(prefix+"_geom", backup); err != nil {
		return err
	}
	if err := os.Rename(stage, prefix+"_geom"); err != nil {
		return errors.Join(err, os.Rename(backup, prefix+"_geom"))
	}
	if err := store(prefix+"_index.json", map[string]any{"items": items, "count": len(items)}); err != nil {
		return err
	}
	if err := publish(dir+"/raw/osm_level"+level+"_tags.json", b); err != nil {
		return err
	}
	return os.RemoveAll(backup)
}
