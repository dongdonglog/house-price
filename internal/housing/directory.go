package housing

import (
	"encoding/csv"
	"os"
	"strings"
)

type township struct{ code, city, district string }
type directory map[string][]township

func loadDirectory(dir string) (directory, error) {
	f, err := os.Open(dir + "/raw/areacity/guangdong.csv")
	if err != nil {
		return nil, err
	}
	defer f.Close()
	r := csv.NewReader(f)
	r.FieldsPerRecord = 8
	rows, err := r.ReadAll()
	if err != nil {
		return nil, err
	}
	parents := map[string][]string{}
	for _, row := range rows {
		parents[row[0]] = row
	}
	out := directory{}
	for _, row := range rows {
		if row[2] != "3" {
			continue
		}
		d := parents[row[1]]
		if len(d) == 0 || parents[d[1]] == nil {
			continue
		}
		out[row[7]] = append(out[row[7]], township{row[0], strings.TrimSuffix(parents[d[1]][7], "市"), d[7]})
	}
	return out, nil
}

// Only change a conflicting parent when a unique namesake also has a
// majority of sampled outer-ring vertices in the candidate district.
func (dir directory) resolve(name, city, district string, g geometry, a atlas, markets map[string]*market) (township, bool) {
	var candidates []township
	for _, t := range dir[name] {
		if t.city == city {
			if t.district == district || direct(markets[city].Adcode) {
				return t, true
			}
			candidates = append(candidates, t)
		}
	}
	if len(candidates) == 0 && district == "" {
		candidates = dir[name]
	}
	if len(candidates) != 1 {
		return township{}, false
	}
	t := candidates[0]
	m := markets[t.city]
	if m == nil || direct(m.Adcode) {
		return township{}, false
	}
	for _, d := range a.Cities[m.Adcode].Features {
		if d.P.Name != t.district {
			continue
		}
		n, hits := 0, 0
		for _, poly := range g {
			if len(poly) == 0 {
				continue
			}
			for i := 0; i < len(poly[0]); i += max(1, len(poly[0])/100) {
				n++
				if d.G.contains(poly[0][i]) {
					hits++
				}
			}
		}
		if hits*2 > n {
			return t, true
		}
	}
	return township{}, false
}

// Match only the reviewed OSM relation in its original parent. Keep the
// original map label searchable alongside the AreaCity directory spelling.
var streetAliases = map[int64]struct{ source, target, code string }{
	8169894:  {"𬶍江街道", "鮀江街道", "440511007"},
	8169895:  {"𬶍莲街道", "鮀莲街道", "440511006"},
	12492569: {"𨻧隍镇", "留隍镇", "441423115"},
	12214953: {"肇庆高新技术产业开发区", "大旺街道", "441284004"},
	12288468: {"新圩镇", "新墟镇", "441721107"},
	12286857: {"河塱镇", "河朗镇", "441781101"},
}
