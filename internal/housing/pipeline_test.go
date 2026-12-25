package housing

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

func TestPolygon(t *testing.T) {
	g := geometry{{{{0, 0}, {8, 0}, {8, 8}, {0, 8}, {0, 0}}, {{2, 2}, {4, 2}, {4, 4}, {2, 4}, {2, 2}}}}
	for p, want := range map[coord]bool{{1, 1}: true, {3, 3}: false, {9, 2}: false} {
		if g.contains(p) != want {
			t.Errorf("point %v", p)
		}
	}
	for _, shape := range []geometry{g, {g[0], g[0]}} {
		b, err := json.Marshal(shape)
		if err != nil {
			t.Fatal(err)
		}
		var back geometry
		if err := json.Unmarshal(b, &back); err != nil || back.area() != shape.area() {
			t.Fatalf("roundtrip: %v", err)
		}
	}
}

func TestMarketRules(t *testing.T) {
	rows := []listing{}
	for i, rent := range []float64{400, 1000, 1500, 2000, 100000} {
		rows = append(rows, listing{URL: fmt.Sprintf("/gz/chuzu/%d.htm", i), Area: 50, Price: rent, Mode: "整租", Community: " 大 家 ", CommerceKey: "a1"})
	}
	rows = append(rows, rows[2], listing{URL: "/a", Area: 50, Price: 1600, Mode: "合租"})
	clean := cleanListings(rows)
	if len(clean) != 3 || clean[0].CommunityKey != "a1|大家" {
		t.Fatal(clean)
	}
	s := summarize(clean)
	if s.Total != 1500 || s.SQM != 30 || s.Samples != 3 {
		t.Fatalf("%+v", s)
	}
}

func TestCachedPages(t *testing.T) {
	dir := "../../data/raw/fang_rent_pw_html"
	paths, err := filepath.Glob(dir + "/*.html")
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) == 0 {
		t.Skip("no pages")
	}
	known := map[string]listing{}
	if err := files("../../data", "raw/fang_rent/*.json", func(path string) error {
		var city struct{ Listings []listing }
		if err := read(path, &city); err != nil {
			return err
		}
		for _, r := range city.Listings {
			known[r.URL] = r
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	checked := 0
	pageNumber := func(path string) int {
		_, suffix, _ := strings.Cut(filepath.Base(path), "__")
		n, _ := strconv.Atoi(strings.TrimSuffix(suffix, ".html"))
		return n
	}
	sort.SliceStable(paths, func(i, j int) bool { return pageNumber(paths[i]) < pageNumber(paths[j]) })
	firstPrice := map[string]float64{}
	n := 0
	for _, path := range paths {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		rows := parseListings(string(b))
		if len(rows) == 0 {
			t.Errorf("no rows: %s", path)
		}
		for _, r := range rows {
			if old, ok := known[r.URL]; ok {
				// As in pages(), the first occurrence wins when a later page repeats a listing at a different price.
				if _, exists := firstPrice[r.URL]; !exists {
					firstPrice[r.URL] = r.Price
				}
				checked++
				if old.District != r.District || old.Price != firstPrice[r.URL] || old.Area != r.Area || old.Community != r.Community {
					t.Errorf("different result %v vs %v", r, old)
					break
				}
			}
			if r.Title == "" {
				t.Errorf("missing title %s", r.URL)
				break
			}
		}
		n += len(rows)
	}
	if checked < 2500 {
		t.Fatalf("only %d matched", checked)
	}
	t.Logf("parsed %d listings from %d pages", n, len(paths))
}

type transport func(*http.Request) (*http.Response, error)

func (fn transport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }
func mockResponse(status int, body string) *downloader {
	return &downloader{client: &http.Client{Transport: transport(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}}
}

func TestFetch(t *testing.T) {
	ctx := context.Background()
	for _, tt := range []struct {
		status int
		body   string
		ok     bool
	}{
		{200, `{"project":[{"name":"三巷","price":"8000","px":"113.25","py":23.5,"url":"//fangjia.fang.com/gz/process/123.htm"}]}`, true},
		{200, "<html>blocked</html>", false}, {403, "", false}, {200, "{}", false},
	} {
		rows, err := mockResponse(tt.status, tt.body).markers(ctx, "gz", "天河", "测试")
		if (err == nil) != tt.ok {
			t.Errorf("%v: %v", tt, err)
		}
		if tt.ok && (len(rows) != 1 || rows[0].ID != "123" || rows[0].Price != 8000) {
			t.Error(rows)
		}
	}
	s, err := mockResponse(200, "[[1000,2000]]&[]&[]&period").series(ctx, "gz", "广州", "")
	if err != nil || len(s.City) != 1 {
		t.Fatalf("%+v %v", s, err)
	}
}

func TestSnapshotBuild(t *testing.T) {
	raw, err := filepath.Abs("../../data/raw")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(raw); os.IsNotExist(err) {
		t.Skip("raw cache not installed")
	}
	dir := t.TempDir()
	if err := os.Symlink(raw, dir+"/raw"); err != nil {
		t.Fatal(err)
	}
	if err := Rebuild(dir); err != nil {
		t.Fatal(err)
	}
	for name, count := range map[string]int{"streets": 853, "subcommunities": 539} {
		var layer struct {
			Cities map[string]struct {
				Features struct{ Features []json.RawMessage }
			}
		}
		if err := read(dir+"/"+name+".json", &layer); err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, c := range layer.Cities {
			n += len(c.Features.Features)
		}
		if n != count {
			t.Errorf("%s: %d", name, n)
		}
	}
	before, err := os.ReadFile(dir + "/places.js")
	if err != nil {
		t.Fatal(err)
	}
	var p Places
	if err := json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimPrefix(string(before), "window.GD_PLACES = "), ";\n")), &p); err != nil {
		t.Fatal(err)
	}
	gaz, err := os.ReadFile(dir + "/gazetteer.js")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimPrefix(string(gaz), "window.GD_GAZETTEER = "), ";\n")), &p); err != nil {
		t.Fatal(err)
	}
	var names map[string]string
	if err := read(dir+"/raw/place_names.json", &names); err != nil {
		t.Fatal(err)
	}
	for _, offer := range p.Offers {
		if names[offer.URL] != offer.Name {
			t.Errorf("unmatched place %s", offer.Name)
		}
	}
	if len(p.Points) != 139 || len(p.Offers) != len(names) || len(names) == 0 {
		t.Fatalf("points %d offers %d", len(p.Points), len(p.Offers))
	}
	// A price refresh must not rewrite the map or lose joins on numeric OSM ids.
	entries, err := filepath.Glob(dir + "/*.js")
	if err != nil {
		t.Fatal(err)
	}
	hashes := map[string][32]byte{}
	for _, path := range entries {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		hashes[path] = sha256.Sum256(b)
	}
	if err := UpdatePrices(dir); err != nil {
		t.Fatal(err)
	}
	for path, hash := range hashes {
		b, err := os.ReadFile(path)
		if err != nil || sha256.Sum256(b) != hash {
			t.Errorf("refresh differs from snapshot: %s %v", path, err)
		}
	}
	if err := os.WriteFile(dir+"/verified.csv", []byte("bad"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := Build(dir); err == nil {
		t.Fatal("bad CSV accepted")
	}
	after, err := os.ReadFile(dir + "/places.js")
	if err != nil || string(before) != string(after) {
		t.Fatal("failed build changed output")
	}
}

func TestRefreshSources(t *testing.T) {
	for _, tc := range []struct{ source, body, output string }{
		{"mobile", `<li class="item"><a href="//m.fang.com/zf/gz/1.html"><h3>测试</h3>整租<div class="price"><em>1200</em>元/月</div><span class="flor"></span>天河 - 测试</a></li>`, "fang_rent_mobile/广州.json"},
		{"trends", `[[123,1200]]&[]&[]&month`, "fang_rent_trend/广州.json"},
		{"map", `{"project":[{"name":"周边","url":"/gz/a1/"}]}`, "fang/gz__map.json"},
		{"projects", `{"project":[{"name":"甲","price":8000,"url":"/gz/process/123.htm"}]}`, "fang_communities/gz__communities.json"},
		{"listings", `<dd class="info rel"><p class="title"><a href="/gz/chuzu/1.htm">住房</a></p><p class="font15">整租 50㎡</p><span class="price">1500</span></dd>`, "fang_rent/广州.json"},
		{"towns", `{"elements":[{"id":1}]}`, "geo/osm_towns.json"},
		{"geo", `{"type":"FeatureCollection","features":[{"properties":{"adcode":441900}}]}`, "geo/440000_full.json"},
	} {
		t.Run(tc.source, func(t *testing.T) {
			dir := t.TempDir()
			for _, name := range []string{"fang", "fang_rent", "fang_rent_pw_html", "geo"} {
				if err := os.MkdirAll(dir+"/raw/"+name, 0755); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(dir+"/raw/fang_rent/广州.json", []byte("{}"), 0600); err != nil {
				t.Fatal(err)
			}
			if tc.source == "projects" {
				if err := os.WriteFile(dir+"/raw/fang/gz__map.json", []byte(`{"districts":[{"name":"天河","commerces":[{"key":"a","name":"甲"}]}]}`), 0600); err != nil {
					t.Fatal(err)
				}
			}
			d := mockResponse(200, tc.body)
			opt := FetchOptions{City: "广州", Source: tc.source, Pages: 1}
			ctx := context.Background()
			var err error
			switch tc.source {
			case "geo":
				err = d.geo(ctx, dir)
			case "towns":
				err = d.osm(ctx, dir, opt.Source)
			case "listings":
				err = d.pages(ctx, dir, "gz", opt)
				if err == nil {
					opt.Source = "parse"
					err = d.pages(ctx, dir, "gz", opt)
				}
			default:
				err = d.fang(ctx, dir, "gz", opt)
			}
			if err != nil {
				t.Fatal(err)
			}
			var out map[string]any
			if err := read(dir+"/raw/"+tc.output, &out); err != nil {
				t.Fatal(err)
			}
		})
	}
}
func TestRankTable(t *testing.T) {
	rows := parseRanks("<tr><td>1</td><td>甲村</td><td>乙区</td><td>广州</td><td>16,000</td><td>+1%</td><td>-2%</td></tr>", "town")
	if len(rows) != 1 || rows[0].Price != 16000 || rows[0].Parent != "乙区" {
		t.Fatal(rows)
	}
}

func TestVillageThreshold(t *testing.T) {
	b := boundary{P: map[string]any{"districtGeoName": "越秀区"}, G: geometry{{{{0, 0}, {5, 0}, {5, 5}, {0, 5}, {0, 0}}}}}
	x := 2.
	m := market{}
	for i := 0; i < 6; i++ {
		p := marker{Name: fmt.Sprint(i), CommerceKey: "a", District: "越秀", Price: float64(i+1) * 1000, Lng: &x, Lat: &x, Rent: &stats{SQM: float64(i+1) * 10, Total: 3000, Samples: 1}}
		if i == 0 {
			p.District = "白云"
		}
		m.Projects = append(m.Projects, p)
		b.aggregate(&m, true)
		if i < 5 && (b.P["sale"] != nil || b.P["rentSqm"] != nil) {
			t.Fatal("insufficient sample published", b.P)
		}
	}
	if b.P["sale"] != 4000. || b.P["rentSqm"] != 40. || b.P["districtConflicts"] != 1 {
		t.Fatal(b.P)
	}
}

func TestRefreshBoundaries(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(dir+"/raw/geo", 0755); err != nil {
		t.Fatal(err)
	}
	province := collection{"FeatureCollection", []feature{{"Feature", properties{Name: "中山市", Adcode: 442000}, geometry{{{{110, 20}, {115, 20}, {115, 25}, {110, 25}, {110, 20}}}}}}}
	if err := store(dir+"/raw/geo/440000_full.json", province); err != nil {
		t.Fatal(err)
	}
	d := mockResponse(200, `{"elements":[{"id":123,"center":{"lon":113,"lat":22},"tags":{"name":"测试村"}}]}`)
	if err := d.osm(context.Background(), dir, "communities"); err != nil {
		t.Fatal(err)
	}
	var index struct{ Items []struct{ City, Name string } }
	if err := read(dir+"/raw/osm_communities_index.json", &index); err != nil {
		t.Fatal(err)
	}
	if len(index.Items) != 1 || index.Items[0].City != "中山" {
		t.Fatal(index)
	}
}
func TestRefreshRanks(t *testing.T) {
	dir := t.TempDir()
	if err := store(dir+"/raw/creprice/_codes.json", map[string]string{"广州": "gz"}); err != nil {
		t.Fatal(err)
	}
	d := mockResponse(200, `{"month":"2026-11","rows":[{"unitPrice":63.5}]}`)
	if err := d.ranking(context.Background(), dir, FetchOptions{Source: "rent", City: "广州", Month: "2026-11"}); err != nil {
		t.Fatal(err)
	}
	ranks, err := rankedRent(dir, "广州")
	if err != nil {
		t.Fatal(err)
	}
	if ranks["city"].(rentRank).UnitPrice != 63.5 {
		t.Fatal(ranks)
	}
}
func TestAccuracy(t *testing.T) {
	if _, err := os.Stat("../../data/raw"); os.IsNotExist(err) {
		t.Skip("no cache")
	}
	var buf strings.Builder
	if err := Accuracy(&buf, "../../data", []string{"广州"}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(buf.String(), "天河区") || strings.Contains(buf.String(), "深圳") {
		t.Fatal(buf.String())
	}
}

func TestNoPartialSaleRefresh(t *testing.T) {
	dir := t.TempDir()
	base := dir + "/raw/creprice/"
	if err := store(base+"_codes.json", map[string]string{"清远": "qy"}); err != nil {
		t.Fatal(err)
	}
	for _, unit := range []string{"district", "town", "ha"} {
		if err := store(base+"清远__"+unit+".json", map[string]any{"month": "2026-10", "rows": []rank{}}); err != nil {
			t.Fatal(err)
		}
	}
	d := mockResponse(200, "<html>empty</html>")
	if err := d.ranking(context.Background(), dir, FetchOptions{Source: "prices", City: "清远", Month: "2026-11"}); err == nil {
		t.Fatal("empty response was accepted")
	}
	for _, unit := range []string{"district", "town", "ha"} {
		var old ranking
		if err := read(base+"清远__"+unit+".json", &old); err != nil || old.Month != "2026-10" {
			t.Fatal("cache changed", unit, err)
		}
	}
}
