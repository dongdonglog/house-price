package housing

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSupplementalStreets(t *testing.T) {
	dir := t.TempDir()
	if l, err := supplementalStreets(dir, nil, nil); err != nil || len(l) != 0 {
		t.Fatal(err)
	}
	for _, path := range []string{"private", "raw/areacity"} {
		if err := os.MkdirAll(filepath.Join(dir, path), 0755); err != nil {
			t.Fatal(err)
		}
	}
	csv := "4417,44,1,阳江,,,441700,阳江市\n441702,4417,2,江城,,,441702,江城区\n441702106,441702,3,双捷,,,441702106,双捷镇\n"
	if err := os.WriteFile(filepath.Join(dir, "raw/areacity/guangdong.csv"), []byte(csv), 0644); err != nil {
		t.Fatal(err)
	}
	b := boundary{Type: "Feature", P: map[string]any{"name": "双捷镇", "districtGeoName": "江城区", "city": "阳江", "directoryCode": "441702106"}, G: geometry{{{{111, 21}, {112, 21}, {112, 22}, {111, 21}}}}}
	path := filepath.Join(dir, "private/street-gaps.json")
	if err := store(path, []boundary{b, b}); err != nil {
		t.Fatal(err)
	}
	markets := map[string]*market{"阳江": {Adcode: 441700}}
	local, err := supplementalStreets(dir, nil, markets)
	if err != nil || len(local["阳江"]) != 1 || local["阳江"][0].P["osmId"] != nil {
		t.Fatal(local, err)
	}
	if l, err := supplementalStreets(dir, local, markets); err != nil || len(l) != 0 {
		t.Fatal(l, err)
	}
	b.P["districtGeoName"] = "阳东区"
	if err := store(path, []boundary{b}); err != nil {
		t.Fatal(err)
	}
	if _, err := supplementalStreets(dir, nil, markets); err == nil {
		t.Fatal("wrong district accepted")
	}
}
