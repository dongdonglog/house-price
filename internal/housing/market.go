package housing

import (
	"math"
	"slices"
	"strings"
	"time"
)

type listing struct {
	ID           string  `json:"id"`
	URL          string  `json:"url"`
	Price        float64 `json:"price"`
	Area         float64 `json:"area"`
	SQM          float64 `json:"sqm"`
	Mode         string  `json:"mode"`
	Rooms        string  `json:"rooms"`
	Orient       string  `json:"orient"`
	Floor        string  `json:"floor"`
	District     string  `json:"district"`
	DistrictCode string  `json:"districtCode"`
	Commerce     string  `json:"commerce"`
	CommerceKey  string  `json:"commerceKey"`
	Community    string  `json:"community"`
	PlaceHint    string  `json:"placeHint,omitempty"`
	CommunityKey string  `json:"communityKey"`
	Title        string  `json:"title"`
}

type stats struct {
	SQM     float64 `json:"sqm"`
	Total   float64 `json:"total"`
	Samples int     `json:"samples"`
}

type series struct {
	City, Commerce [][2]float64
	DateRange      string
}
type trend struct {
	Monthly float64 `json:"monthlyRent"`
	Recent  float64 `json:"recentRent,omitempty"`
	Points  int     `json:"points,omitempty"`
	Latest  string  `json:"latestMonth,omitempty"`
	Range   string  `json:"dateRange,omitempty"`
	Samples int     `json:"samples,omitempty"`
}

type rents struct {
	City            *stats            `json:"city"`
	DistrictCodes   map[string]*stats `json:"districtByCode"`
	Districts       map[string]*stats `json:"districtByName"`
	Commerces       map[string]*stats `json:"commerceByKey"`
	Projects        map[string]*stats `json:"communityByKey"`
	Count           int               `json:"filteredListings"`
	Raw             int               `json:"rawListings"`
	Trend           *trend            `json:"cityTrend,omitempty"`
	Trends          map[string]*trend `json:"commerceTrendByKey"`
	Mobile          *trend            `json:"mobileCity,omitempty"`
	MobileDistricts map[string]*trend `json:"mobileByDistrictName"`
}

func median(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	slices.Sort(values)
	i := len(values) / 2
	return (values[i] + values[len(values)-1-i]) / 2
}

func projectKey(commerce, name string) string {
	if commerce == "" || name == "" {
		return ""
	}
	return commerce + "|" + strings.Join(strings.Fields(name), "")
}

func cleanListings(rows []listing) []listing {
	seen := map[string]bool{}
	out := []listing{}
	for _, r := range rows {
		if r.Mode != "整租" || r.Price < 500 || r.Price > 150000 || r.Area < 10 || r.Area > 600 {
			continue
		}
		rate := r.Price / r.Area
		if rate < 4 || rate > 600 {
			continue
		}
		r.URL = listingURL(r.URL)
		if r.URL == "" || seen[r.URL] {
			continue
		}
		seen[r.URL] = true
		r.ID = r.URL
		r.CommunityKey = projectKey(r.CommerceKey, r.Community)
		r.SQM = math.RoundToEven(rate*10) / 10
		out = append(out, r)
	}
	return out
}

func summarize(rows []listing) *stats {
	if len(rows) == 0 {
		return nil
	}
	totals, rates := make([]float64, len(rows)), make([]float64, len(rows))
	for i, r := range rows {
		totals[i] = r.Price
		rates[i] = r.Price / r.Area
	}
	return &stats{math.RoundToEven(median(rates)*10) / 10, math.RoundToEven(median(totals)), len(rows)}
}

func byKey(rows []listing, key func(listing) string) map[string]*stats {
	groups := make(map[string][]listing)
	for _, r := range rows {
		if k := key(r); k != "" {
			groups[k] = append(groups[k], r)
		}
	}
	out := make(map[string]*stats, len(groups))
	for k, g := range groups {
		out[k] = summarize(g)
	}
	return out
}

func interpret(points [][2]float64, period string) *trend {
	var values []float64
	var latest int64
	for _, p := range points {
		if p[1] >= 300 && p[1] <= 100000 {
			values = append(values, p[1])
			latest = int64(p[0])
		}
	}
	if len(values) == 0 {
		return nil
	}
	recent := median(values[max(0, len(values)-3):])
	return &trend{Monthly: math.RoundToEven(median(values)), Recent: math.RoundToEven(recent), Points: len(values), Latest: time.UnixMilli(latest).UTC().Format("2006-01"), Range: period}
}

func calculateRents(rows []listing, raw int, mobile []listing, city series, commerces map[string]series) rents {
	out := rents{City: summarize(rows), Raw: raw, Count: len(rows),
		DistrictCodes: byKey(rows, func(r listing) string { return r.DistrictCode }),
		Districts:     byKey(rows, func(r listing) string { return r.District }),
		Commerces:     byKey(rows, func(r listing) string { return r.CommerceKey }),
		Projects:      byKey(rows, func(r listing) string { return r.CommunityKey }),
		Trend:         interpret(city.City, city.DateRange), Trends: map[string]*trend{}, MobileDistricts: map[string]*trend{}}
	for k, v := range commerces {
		if t := interpret(v.Commerce, v.DateRange); t != nil {
			out.Trends[k] = t
		}
	}
	groups := map[string][]float64{}
	for _, r := range mobile {
		if r.Mode == "整租" && r.Price >= 300 && r.Price <= 150000 {
			groups[""] = append(groups[""], r.Price)
			if r.District != "" {
				groups[r.District] = append(groups[r.District], r.Price)
			}
		}
	}
	for k, g := range groups {
		t := &trend{Monthly: math.RoundToEven(median(g)), Samples: len(g)}
		if k == "" {
			out.Mobile = t
		} else {
			out.MobileDistricts[k] = t
		}
	}
	return out
}

// A mobile listing label may describe a landmark. Never join prices or
// infer coordinates from it. Require the same city, listing, rent and area.
func addPlaceHints(rows, mobile []listing, code string) {
	labels := map[string]listing{}
	for _, m := range mobile {
		url := strings.TrimPrefix(m.URL, "https:")
		prefix := "//m.fang.com/zf/" + code + "/"
		if !strings.HasPrefix(url, prefix) || !strings.HasSuffix(url, ".html") {
			continue
		}
		key := strings.TrimSuffix(strings.TrimPrefix(url, prefix), ".html")
		if key == "" || strings.Contains(key, "/") {
			continue
		}
		labels["https://zu.fang.com/"+code+"/chuzu/"+key+"_1.htm"] = m
	}
	for i, r := range rows {
		m, ok := labels[r.URL]
		if !ok || r.Community != "" || m.Price != r.Price || m.Mode != r.Mode || normalized(m.District) != normalized(r.District) || m.District == "" {
			continue
		}
		label := strings.TrimSpace(m.Community)
		if len([]rune(label)) < 2 || len([]rune(label)) > 18 || strings.ContainsAny(label, "*㎡") || !strings.Contains(m.Title, label) {
			continue
		}
		area := number(match(areas, strings.ReplaceAll(m.Title, "平方米", "㎡")))
		if area == r.Area {
			rows[i].PlaceHint = label
		}
	}
}
