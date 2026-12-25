package housing

import (
	"fmt"
	"math"
	"strings"
)

type rank struct {
	Name   string   `json:"name"`
	Parent string   `json:"parent,omitempty"`
	Price  float64  `json:"price"`
	Rank   int      `json:"rank"`
	MoM    string   `json:"mom"`
	YoY    string   `json:"yoy"`
	Lng    *float64 `json:"lng,omitempty"`
	Lat    *float64 `json:"lat,omitempty"`
}

type ranking struct {
	Rows    []rank
	Month   string
	Fetched string `json:"fetched_at"`
}

type rentRank struct {
	CityName   string  `json:"cityName"`
	CityCode   string  `json:"cityCode"`
	DistName   string  `json:"distName,omitempty"`
	DistCode   string  `json:"distCode,omitempty"`
	TownName   string  `json:"townName,omitempty"`
	TownCode   string  `json:"townCode,omitempty"`
	UnitPrice  float64 `json:"unitPrice"`
	PriceLink  float64 `json:"priceLink"`
	PriceCount int     `json:"priceCount"`
	Lat        float64 `json:"lat"`
	Lon        float64 `json:"lon"`
	Month      string  `json:"month"`
}

func rankedRent(dir, name string) (map[string]any, error) {
	districts := map[string]rentRank{}
	result := map[string]any{"districtsByName": districts}
	for _, unit := range []string{"district", "city"} {
		var raw struct {
			Month    string
			Response struct {
				Month string
				Rows  []rentRank
			}
		}
		if err := read(dir+"/raw/creprice_rent/"+name+"__"+unit+".json", &raw); err != nil {
			return nil, err
		}
		for _, row := range raw.Response.Rows {
			row.Month = raw.Response.Month
			if row.Month == "" {
				row.Month = raw.Month
			}
			if unit == "city" {
				result["city"] = row
				break
			}
			k := row.DistName
			if k == "" {
				k = row.TownName
			}
			if k == "" {
				k = row.CityName
			}
			if row.UnitPrice > 0 {
				districts[k] = row
			}
		}
	}
	return result, nil
}

func ranks(dir string, a atlas) (map[string]any, map[string]any, string, error) {
	var towns struct {
		Elements []struct {
			Lon, Lat float64
			Tags     map[string]string
		}
	}
	if err := read(dir+"/raw/geo/osm_towns.json", &towns); err != nil {
		return nil, nil, "", err
	}
	candidates := map[string][]coord{}
	for _, p := range towns.Elements {
		name := p.Tags["name"]
		if name == "" {
			name = p.Tags["name:zh"]
		}
		key := normalized(name)
		candidates[key] = append(candidates[key], gcj(p.Lon, p.Lat))
	}
	prices, rents := map[string]any{}, map[string]any{}
	month := ""
	for _, city := range a.Province.Features {
		name := strings.TrimSuffix(city.P.Name, "市")
		code := city.P.Adcode
		rent, err := rankedRent(dir, name)
		if err != nil {
			return nil, nil, "", err
		}
		rents[name] = rent
		var district, town, ha ranking
		for unit, r := range map[string]*ranking{"district": &district, "town": &town, "ha": &ha} {
			if err := read(dir+"/raw/creprice/"+name+"__"+unit+".json", r); err != nil {
				return nil, nil, "", err
			}
			if r.Rows == nil {
				r.Rows = []rank{}
			}
		}
		if direct(code) {
			town.Rows = district.Rows
			district.Rows = []rank{}
			for i := range town.Rows {
				town.Rows[i].Parent = "全市"
			}
		}
		month = max(month, district.Month)
		for i := range town.Rows {
			r := &town.Rows[i]
			scope := city.G
			for _, d := range a.Cities[code].Features {
				if normalized(d.P.Name) == normalized(r.Parent) {
					scope = d.G
					break
				}
			}
			// Leave ambiguous names unlocated rather than matching across districts.
			var matches []coord
			for _, xy := range candidates[normalized(r.Name)] {
				if scope.contains(xy) {
					matches = append(matches, xy)
				}
			}
			if len(matches) == 1 {
				r.Lng = &matches[0][0]
				r.Lat = &matches[0][1]
			}
		}
		var avg *float64
		basis := ""
		for i, rows := range [][]rank{district.Rows, town.Rows, ha.Rows} {
			sum, n := 0.0, 0
			for _, r := range rows {
				if r.Price > 0 {
					sum += r.Price
					n++
				}
			}
			if n > 0 {
				value := math.RoundToEven(sum / float64(n))
				avg = &value
				basis = []string{"district_mean", "town_mean", "community_mean"}[i]
				break
			}
		}
		prices[name] = map[string]any{"short": name, "full": city.P.Name, "adcode": code, "avgPrice": avg, "avgBasis": basis, "directTownCity": direct(code), "districts": district.Rows, "towns": town.Rows, "communities": ha.Rows, "fetchedAt": district.Fetched, "month": district.Month}
	}
	if month == "" {
		return nil, nil, "", fmt.Errorf("missing rank month")
	}
	return prices, rents, month, nil
}
