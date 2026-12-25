// Package housing builds offline datasets from cached listings and map records.
package housing

import (
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
)

type Sample struct {
	Date  string  `json:"date"`
	Area  float64 `json:"area"`
	Price float64 `json:"price"`
}

type Group struct {
	City     string   `json:"city"`
	District string   `json:"district"`
	Town     string   `json:"town"`
	Name     string   `json:"name"`
	Kind     string   `json:"kind"`
	Market   string   `json:"market"`
	Records  []Sample `json:"records"`
}

// Verified keeps distinct housing types and markets separate. Identifiers are
// used only for deduplication and never included in the browser dataset.
func Verified(r io.Reader) ([]Group, error) {
	reader := csv.NewReader(r)
	header, err := reader.Read()
	if err != nil {
		return nil, fmt.Errorf("read header: %w", err)
	}
	if strings.TrimPrefix(strings.Join(header, ","), "\ufeff") != "city,district,town,village,lane,kind,market,unit,date,area,price" || len(header) != 11 {
		return nil, fmt.Errorf("invalid columns, see verified.example.csv")
	}
	seen := make(map[[3]string]bool)
	index := make(map[[7]string]int)
	groups := []Group{}
	for n := 2; ; n++ {
		fields, err := reader.Read()
		if err == io.EOF {
			return groups, nil
		}
		if err != nil {
			return nil, fmt.Errorf("row %d: %w", n, err)
		}
		for i, v := range fields {
			fields[i] = strings.TrimSpace(v)
			if fields[i] == "" && i != 4 {
				return nil, fmt.Errorf("row %d: missing %s", n, header[i])
			}
		}
		city, district, town, village, lane := fields[0], fields[1], fields[2], fields[3], fields[4]
		kind, market, unit, date := fields[5], fields[6], fields[7], fields[8]
		if market != "整租" && market != "合租" && market != "出售" {
			return nil, fmt.Errorf("row %d: invalid market", n)
		}
		id := [3]string{city, market, unit}
		if seen[id] {
			return nil, fmt.Errorf("row %d: duplicate unit", n)
		}
		seen[id] = true
		if _, err := time.Parse(time.DateOnly, date); err != nil {
			return nil, fmt.Errorf("row %d: %w", n, err)
		}
		area, ae := strconv.ParseFloat(fields[9], 64)
		price, pe := strconv.ParseFloat(fields[10], 64)
		if ae != nil || pe != nil || !(area > 0 && area < 1e5 && price > 0 && price < 1e11) {
			return nil, fmt.Errorf("row %d: invalid area or price", n)
		}
		streets := []string{lane}
		if lane != "" {
			streets = append(streets, "")
		}
		for _, street := range streets {
			key := [7]string{city, district, town, village, street, kind, market}
			i, ok := index[key]
			if !ok {
				i = len(groups)
				index[key] = i
				groups = append(groups, Group{City: city, District: district, Town: town, Name: village + street, Kind: kind, Market: market})
			}
			groups[i].Records = append(groups[i].Records, Sample{date, area, price})
		}
	}
}
