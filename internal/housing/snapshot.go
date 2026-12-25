package housing

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

func dataset(cities any, source, stamp string) map[string]any {
	return map[string]any{"cities": cities, "meta": map[string]string{"source": source, "fetchedAt": stamp}}
}

func layerData(l layer, codes map[string]int) map[string]any {
	data := map[string]any{}
	for name, features := range l {
		data[name] = map[string]any{"city": name, "adcode": codes[name], "directTownCity": direct(codes[name]), "features": map[string]any{"type": "FeatureCollection", "features": features}}
	}
	return map[string]any{"cities": data, "meta": map[string]string{"source": "© OpenStreetMap contributors", "license": "ODbL 1.0"}}
}

func encode(dir, name string, data any) error {
	b, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if name != "roads" {
		if err := publish(filepath.Join(dir, name+".json"), b); err != nil {
			return err
		}
	}
	return scriptBytes(dir, name, b)
}

func writeScript(dir, name string, data any) error {
	b, err := json.Marshal(data)
	if err != nil {
		return err
	}
	return scriptBytes(dir, name, b)
}
func scriptBytes(dir, name string, b []byte) error {
	prefix := []byte("window.GD_" + strings.ToUpper(name) + " = ")
	return publish(filepath.Join(dir, name+".js"), append(append(prefix, b...), ';', '\n'))
}

// Rebuild constructs every layer from cached raw inputs. Stage the entire build
// before publishing so malformed inputs cannot overwrite a working snapshot.
func Rebuild(dir string) error { return refresh(dir, true) }

// UpdatePrices reuses the installed geometry and only publishes market data.
func UpdatePrices(dir string) error { return refresh(dir, false) }

func refresh(dir string, full bool) error {
	stage, err := os.MkdirTemp(dir, ".staging-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	var a atlas
	if full {
		a, err = loadAtlas(dir)
	} else {
		err = read(filepath.Join(dir, "geo.json"), &a)
	}
	if err != nil {
		return err
	}
	codes := map[string]int{}
	names := map[string]map[string]string{}
	for _, f := range a.Province.Features {
		city := strings.TrimSuffix(f.P.Name, "市")
		codes[city] = f.P.Adcode
		if !direct(f.P.Adcode) {
			names[city] = map[string]string{}
			for _, d := range a.Cities[f.P.Adcode].Features {
				names[city][normalized(d.P.Name)] = d.P.Name
			}
		}
	}
	prices, rent, month, err := ranks(dir, a)
	if err != nil {
		return err
	}
	market, listings, stamp, err := markets(dir, codes, names)
	if err != nil {
		return err
	}
	maps := map[string]layer{}
	if full {
		streets, err := boundaries(dir, a, market, nil)
		if err != nil {
			return err
		}
		maps["streets"] = streets
		maps["local_streets"], err = supplementalStreets(dir, streets, market)
		if err != nil {
			return err
		}
		maps["subcommunities"], err = boundaries(dir, a, market, streets)
		if err != nil {
			return err
		}
		roadData, err := roads(dir)
		if err != nil {
			return err
		}
		if err := encode(stage, "roads", roadData); err != nil {
			return err
		}
		if err := encode(stage, "geo", a); err != nil {
			return err
		}
	}
	for _, name := range []string{"streets", "subcommunities", "local_streets"} {
		if full {
			if err := writeMap(stage, name, maps[name], codes); err != nil {
				return err
			}
		} else {
			maps[name], err = readMap(dir, name)
			if err != nil {
				return fmt.Errorf("run build first: %w", err)
			}
		}
		values, err := priceLayer(maps[name], market, name == "subcommunities")
		if err != nil {
			return err
		}
		if err := encode(stage, name+"_prices", values); err != nil {
			return err
		}
	}
	for name, data := range map[string]any{
		"prices":   map[string]any{"cities": prices, "meta": map[string]string{"month": month, "source": "中国房价行情"}},
		"rent":     map[string]any{"cities": rent, "meta": map[string]string{"source": "中国房价行情"}},
		"fang":     dataset(market, "房天下小区参考价与整租挂牌", stamp),
		"listings": dataset(listings, "房天下整租挂牌", stamp),
	} {
		if err := encode(stage, name, data); err != nil {
			return err
		}
	}
	if err := buildPlaces(dir, stage, full); err != nil {
		return err
	}
	entries, err := os.ReadDir(stage)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if err := os.Rename(filepath.Join(stage, entry.Name()), filepath.Join(dir, entry.Name())); err != nil {
			return err
		}
	}
	return nil
}
