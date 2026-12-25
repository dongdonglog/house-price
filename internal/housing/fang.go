package housing

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"path"
	"strings"
)

func (d *downloader) markers(ctx context.Context, code, district, commerce string) ([]rawMarker, error) {
	params := url.Values{"district": {district}, "commerce": {commerce}, "newcode": {""}, "v": {"20150116"}}
	b, err := d.request(ctx, "https://fangjia.fang.com/fangjia/map/getmapdata/"+code+"?"+params.Encode(), "")
	if err != nil {
		return nil, err
	}
	var result struct {
		Project []struct {
			Name, URL     string
			Price, PX, PY any
		}
	}
	if err := json.Unmarshal(b, &result); err != nil {
		return nil, err
	}
	if result.Project == nil {
		return nil, fmt.Errorf("missing project data for %s/%s", district, commerce)
	}
	rows := make([]rawMarker, 0, len(result.Project))
	for _, p := range result.Project {
		if p.Name == "" {
			continue
		}
		key := path.Base(strings.Split(p.URL, "?")[0])
		m := rawMarker{Name: p.Name, URL: p.URL, Price: number(fmt.Sprint(p.Price)), PX: number(fmt.Sprint(p.PX)), PY: number(fmt.Sprint(p.PY))}
		switch {
		case district == "":
			m.Code = key
		case commerce == "":
			m.Key = key
		default:
			m.ID = strings.TrimSuffix(key, ".htm")
		}
		rows = append(rows, m)
	}
	return rows, nil
}

func (d *downloader) series(ctx context.Context, code, city, commerce string) (series, error) {
	params := url.Values{"city": {city}, "commerce": {commerce}, "newcode": {""}, "num": {"12"}}
	b, err := d.request(ctx, "https://fangjia.fang.com/fangjia/common/ajaxrentdata/"+code+"?"+params.Encode(), "")
	if err != nil {
		return series{}, err
	}
	parts := strings.Split(string(b), "&")
	if len(parts) < 4 {
		return series{}, fmt.Errorf("invalid series response")
	}
	s := series{DateRange: parts[3]}
	for i, rows := range []*[][2]float64{&s.City, &s.Commerce} {
		if parts[i] != "" {
			if err := json.Unmarshal([]byte(parts[i]), rows); err != nil {
				return series{}, err
			}
		}
	}
	return s, nil
}

func (d *downloader) fang(ctx context.Context, dir, code string, opt FetchOptions) error {
	data := map[string]any{"city": opt.City, "code": code, "fangCode": code, "fetchedAt": stamp()}
	raw := dir + "/raw/"
	file := raw + "fang/" + code + "__map.json"
	switch opt.Source {
	case "mobile":
		b, err := d.request(ctx, "https://m.fang.com/zf/"+code+"/", "")
		if err != nil {
			return err
		}
		rows := parseMobile(string(b))
		if len(rows) == 0 {
			return fmt.Errorf("no mobile listings for %s", opt.City)
		}
		data["listings"] = rows
		return store(raw+"fang_rent_mobile/"+opt.City+".json", data)
	case "map":
		rows, err := d.markers(ctx, code, "", "")
		if err != nil {
			return err
		}
		if len(rows) == 0 {
			return fmt.Errorf("no districts for %s", opt.City)
		}
		for i, m := range rows {
			if strings.HasSuffix(m.Name, "周边") {
				continue
			}
			rows[i].Commerces, err = d.markers(ctx, code, m.Name, "")
			if err != nil {
				return err
			}
		}
		data["districts"] = rows
		return store(file, data)
	}
	var zones struct{ Districts []rawMarker }
	if err := read(file, &zones); err != nil && opt.Source == "projects" {
		return err
	}
	target := raw + "fang_communities/" + code + "__communities.json"
	if opt.Source == "trends" {
		s, err := d.series(ctx, code, opt.City, "")
		if err != nil {
			return err
		}
		data["citySeries"] = s
		target = raw + "fang_rent_trend/" + opt.City + ".json"
	}
	items := map[string]any{}
	for _, district := range zones.Districts {
		for _, zone := range district.Commerces {
			if opt.Source == "projects" {
				rows, err := d.markers(ctx, code, district.Name, zone.Name)
				if err != nil {
					return err
				}
				items[zone.Key] = map[string]any{"name": zone.Name, "district": district.Name, "communities": rows}
			} else {
				s, err := d.series(ctx, code, opt.City, zone.Name)
				if err != nil {
					return err
				}
				items[zone.Key] = s
			}
		}
	}
	data["commerces"] = items
	return store(target, data)
}
