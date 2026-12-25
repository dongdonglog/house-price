package housing

import (
	"fmt"
	"io"
	"slices"
	"strings"
)

// Accuracy prints approximate area ratios, not surveyed coverage.
func Accuracy(w io.Writer, dir string, cities []string) error {
	a, err := loadAtlas(dir)
	if err != nil {
		return err
	}
	var streets struct {
		Cities map[string]struct{ Features struct{ Features []boundary } }
	}
	if err := read(dir+"/streets.json", &streets); err != nil {
		return err
	}
	for _, f := range a.Province.Features {
		name := strings.TrimSuffix(f.P.Name, "市")
		if direct(f.P.Adcode) || len(cities) > 0 && !slices.Contains(cities, name) {
			continue
		}
		sums := map[string]float64{}
		for _, b := range streets.Cities[name].Features.Features {
			district, _ := b.P["districtGeoName"].(string)
			sums[district] += b.G.area()
		}
		for _, district := range a.Cities[f.P.Adcode].Features {
			area := district.G.area()
			if area <= 0 {
				continue
			}
			covered := sums[district.P.Name]
			if _, err := fmt.Fprintf(w, "%s %s %.2f / %.2f km² %.1f%%\n", name, district.P.Name, covered, area, 100*covered/area); err != nil {
				return err
			}
		}
	}
	return nil
}
