package housing

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSnapshot(t *testing.T) {
	dir := filepath.Join("..", "..", "data")
	if _, err := os.Stat(dir + "/raw"); os.IsNotExist(err) {
		t.Skip("no offline cache")
	}
	a, err := loadAtlas(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := ranks(dir, a); err != nil {
		t.Fatal(err)
	}
	codes := map[string]int{}
	for _, f := range a.Province.Features {
		codes[normalized(f.P.Name)] = f.P.Adcode
	}
	markets, rows, _, err := markets(dir, codes, nil)
	if err != nil {
		t.Fatal(err)
	}
	var listings, projects, commerces int
	for name, m := range markets {
		listings += len(rows[name])
		projects += len(m.Projects)
		commerces += len(m.Commerces)
	}
	var published struct{ Cities map[string][]listing }
	if err := read(dir+"/listings.json", &published); err != nil {
		t.Fatal(err)
	}
	for city, group := range rows {
		if len(group) == 0 || len(group) != len(published.Cities[city]) {
			t.Errorf("%s: raw and published listings differ", city)
		}
	}
	if len(rows) != 21 || listings < 4000 || projects != 17035 || commerces != 873 {
		t.Errorf("got listings=%d projects=%d commerces=%d", listings, projects, commerces)
	}
}
