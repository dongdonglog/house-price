package housing

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

var (
	tags        = regexp.MustCompile(`<[^>]+>`)
	blocks      = regexp.MustCompile(`(?s)<dd[^>]*class="info rel"[^>]*>(.*?)</dd>`)
	modes       = regexp.MustCompile(`(?s)<p[^>]*class="font15[^"]*"[^>]*>(.*?)</p>`)
	areas       = regexp.MustCompile(`([\d.]+)\s*㎡`)
	regions     = regexp.MustCompile(`(?s)href="[^"]*house-(a\d+)(?:-(b\d+))?[^"]*"[^>]*>(.*?)</a>`)
	communities = regexp.MustCompile(`(?s)house-xm\d+[^"]*"[^>]*>(.*?)</a>`)
	pricesRE    = regexp.MustCompile(`class="price"[^>]*>\s*([\d,]+)\s*<`)
	links       = regexp.MustCompile(`href="([^"]*chuzu/[^"]+\.htm)"`)
	titles      = regexp.MustCompile(`(?s)class="title"[^>]*>\s*<a[^>]*>(.*?)</a>`)
	rooms       = regexp.MustCompile(`(\d+室(?:\d+厅)?)`)
	orient      = regexp.MustCompile(`(朝东|朝南|朝西|朝北|东南|西南|东北|西北|南北)`)
	floor       = regexp.MustCompile(`(低楼层|中楼层|高楼层|地下室)`)
	pageCount   = regexp.MustCompile(`共\s*(\d+)\s*页`)
)

func text(s string) string {
	return strings.Join(strings.Fields(html.UnescapeString(tags.ReplaceAllString(s, ""))), " ")
}
func match(re *regexp.Regexp, s string) string {
	m := re.FindStringSubmatch(s)
	if len(m) < 2 {
		return ""
	}
	return text(m[1])
}
func number(s string) float64 {
	v, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", ""), 64)
	if err != nil {
		return 0
	}
	return v
}
func rentalMode(s string) string {
	for _, mode := range []string{"整租", "合租"} {
		if strings.Contains(s, mode) {
			return mode
		}
	}
	return ""
}
func parseListings(s string) []listing {
	var rows []listing
	for _, block := range blocks.FindAllString(s, -1) {
		info := match(modes, block)
		row := listing{Mode: rentalMode(info), Price: number(match(pricesRE, block)), Area: number(match(areas, info)), Rooms: match(rooms, info), Orient: match(orient, info), Floor: match(floor, info), URL: match(links, block), Community: match(communities, block), Title: match(titles, block)}
		if row.Price <= 0 || row.Area <= 0 || row.Mode == "" || listingURL(row.URL) == "" {
			continue
		}
		for _, v := range regions.FindAllStringSubmatch(block, -1) {
			if v[2] == "" {
				row.DistrictCode, row.District = v[1], text(v[3])
			} else {
				row.CommerceKey, row.Commerce = v[1]+"-"+v[2], text(v[3])
			}
		}
		rows = append(rows, row)
	}
	return rows
}

func (d *downloader) pages(ctx context.Context, dir, code string, opt FetchOptions) error {
	if opt.Pages < 1 || opt.Pages > 100 {
		return fmt.Errorf("pages must be 1..100")
	}
	var rows []listing
	var done []int
	seen := map[string]bool{}
	total := 0
	for page := 1; page <= opt.Pages; page++ {
		path := fmt.Sprintf("%s/raw/fang_rent_pw_html/%s__%d.html", dir, opt.City, page)
		var b []byte
		var err error
		if opt.Source == "parse" {
			b, err = os.ReadFile(path)
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
		} else {
			target := "https://zu.fang.com/" + code + "/house/"
			if page > 1 {
				target += fmt.Sprintf("i3%d/", page)
			}
			b, err = d.request(ctx, target, "")
		}
		if err != nil {
			return err
		}
		parsed := parseListings(string(b))
		if len(parsed) == 0 {
			return fmt.Errorf("no listings on page %d, stopped", page)
		}
		if opt.Source != "parse" {
			if err := publish(path, b); err != nil {
				return err
			}
		}
		done = append(done, page)
		for _, row := range parsed {
			if !seen[row.URL] {
				rows = append(rows, row)
				seen[row.URL] = true
			}
		}
		if count := int(number(match(pageCount, string(b)))); count > 0 {
			total = count
		}
		if total != 0 && page >= total {
			break
		}
	}
	path := dir + "/raw/fang_rent/" + opt.City + ".json"
	var old struct {
		FetchedAt  string
		PagesDone  []int
		Listings   []listing
		TotalPages int
	}
	if err := read(path, &old); err != nil {
		return err
	}
	if len(done) == 0 {
		return fmt.Errorf("no listing pages parsed")
	}
	if opt.Source == "parse" {
		for _, r := range old.Listings {
			if !seen[r.URL] {
				rows = append(rows, r)
			}
		}
		done = append(done, old.PagesDone...)
		slices.Sort(done)
		done = slices.Compact(done)
		if total == 0 {
			total = old.TotalPages
		}
	} else if len(done) < len(old.PagesDone) {
		return fmt.Errorf("refusing to replace %d cached pages with %d", len(old.PagesDone), len(done))
	}
	at := stamp()
	if opt.Source == "parse" {
		at = old.FetchedAt
	}
	return store(path, map[string]any{"city": opt.City, "code": code, "fetchedAt": at, "pagesDone": done, "totalPages": total, "listings": rows})
}

func parseMobile(s string) []listing {
	title := regexp.MustCompile(`(?s)<h3>(.*?)</h3>`)
	price := regexp.MustCompile(`class="price"><em>(\d+)</em>元/月`)
	label := regexp.MustCompile(`class="flor">[^<]*</span>\s*([^<]+)`)
	link := regexp.MustCompile(`href="([^"]*m\.fang\.com/zf/[^"]+\.html)"`)
	var result []listing
	for _, chunk := range strings.Split(s, "<li ") {
		r := listing{Title: match(title, chunk), Price: number(match(price, chunk)), Mode: rentalMode(chunk), URL: match(link, chunk), Rooms: match(rooms, chunk)}
		if r.Title == "" || r.Price == 0 || r.URL == "" {
			continue
		}
		r.District, r.Community, _ = strings.Cut(match(label, chunk), " - ")
		result = append(result, r)
	}
	return result
}

func parseRanks(s, unit string) []rank {
	tr := regexp.MustCompile(`(?s)<tr[^>]*>(.*?)</tr>`)
	td := regexp.MustCompile(`(?s)<t[dh][^>]*>(.*?)</t[dh]>`)
	var rows []rank
	for _, row := range tr.FindAllString(s, -1) {
		cells := td.FindAllString(row, -1)
		i := 4
		if unit == "district" {
			i = 3
		}
		if len(cells) <= i {
			continue
		}
		r := rank{Rank: int(number(text(cells[0]))), Name: text(cells[1]), Price: number(text(cells[i]))}
		if r.Rank <= 0 || r.Price <= 0 {
			continue
		}
		if i == 4 {
			r.Parent = text(cells[2])
		}
		if len(cells) > i+1 {
			r.MoM = text(cells[i+1])
		}
		if len(cells) > i+2 {
			r.YoY = text(cells[i+2])
		}
		rows = append(rows, r)
	}
	return rows
}

func (d *downloader) ranking(ctx context.Context, dir string, opt FetchOptions) error {
	if _, err := time.Parse("2006-01", opt.Month); err != nil {
		return err
	}
	var codes map[string]string
	if err := read(dir+"/raw/creprice/_codes.json", &codes); err != nil {
		return err
	}
	code := codes[opt.City]
	if code == "" {
		return fmt.Errorf("unknown city %q", opt.City)
	}
	units := []string{"district", "town", "ha"}
	kind, prefix := "sale", "creprice"
	if opt.Source == "rent" {
		units = []string{"city", "district"}
		kind, prefix = "rent", "creprice_rent"
	}
	validUnits := 0
	pending := map[string]any{}
	for _, unit := range units {
		q := map[string]any{"di": "all", "pi": "guangdong", "ci": code, "dt": "month", "pt": 11, "ty": kind, "un": unit, "in": "Price", "mn": opt.Month}
		raw, err := json.Marshal(q)
		if err != nil {
			return err
		}
		target := "https://www.creprice.cn/ranklist/" + url.QueryEscape(base64.URLEncoding.EncodeToString(raw)) + ".html"
		if kind == "rent" {
			target = "https://www.creprice.cn/rank/priceRank1.html?do=getList&parms=" + url.QueryEscape(base64.StdEncoding.EncodeToString(raw))
		}
		b, err := d.request(ctx, target, "")
		if err != nil {
			return err
		}
		result := map[string]any{"city": opt.City, "code": code, "month": opt.Month, "unit": unit, "fetched_at": stamp()}
		if kind == "rent" {
			var response struct {
				Rows  []rentRank
				Month string
			}
			if err := json.Unmarshal(b, &response); err != nil {
				return err
			}
			if len(response.Rows) == 0 || response.Month != opt.Month {
				return fmt.Errorf("missing rent data for %s", opt.Month)
			}
			result["response"] = json.RawMessage(b)
		} else {
			rows := parseRanks(string(b), unit)
			if len(rows) == 0 {
				// A missing level is common in smaller cities. Never discard a populated cache.
				var previous ranking
				if read(dir+"/raw/"+prefix+"/"+opt.City+"__"+unit+".json", &previous) != nil || len(previous.Rows) > 0 {
					return fmt.Errorf("no %s ranks found", unit)
				}
				rows = []rank{}
			}
			if len(rows) > 0 {
				validUnits++
			}
			result["rows"] = rows
		}
		pending[unit] = result
	}
	if kind == "sale" && validUnits == 0 {
		return fmt.Errorf("no sale ranks for %s", opt.City)
	}
	for _, unit := range units {
		if err := store(dir+"/raw/"+prefix+"/"+opt.City+"__"+unit+".json", pending[unit]); err != nil {
			return err
		}
	}
	return nil
}
