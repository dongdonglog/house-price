package housing_test

import (
	"gd-house-price/internal/housing"
	"strings"
	"testing"
)

func TestVerified(t *testing.T) {
	header := "city,district,town,village,lane,kind,market,unit,date,area,price\n"
	row := "广州,天河区,甲街道,乙村,三巷,公寓,整租,a,2026-12-01,50,1800\n"
	for _, tt := range []struct {
		name, body string
		ok         bool
	}{
		{"valid", row, true}, {"duplicate", row + row, false}, {"bad date", strings.Replace(row, "12-01", "02-30", 1), false}, {"zero area", strings.Replace(row, ",50,", ",0,", 1), false}, {"NaN", strings.Replace(row, "1800", "NaN", 1), false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			groups, err := housing.Verified(strings.NewReader(header + tt.body))
			if (err == nil) != tt.ok {
				t.Fatalf("err=%v", err)
			}
			if tt.ok && (len(groups) != 2 || groups[0].Name != "乙村三巷" || groups[1].Name != "乙村") {
				t.Fatalf("%+v", groups)
			}
		})
	}
}
