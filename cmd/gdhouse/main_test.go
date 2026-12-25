package main

import (
	"context"
	"net/http/httptest"
	"testing"
)

func TestPublic(t *testing.T) {
	handler := public()
	for _, path := range []string{"/data/raw/geo/440000_full.json", "/data/verified.csv", "/data/raw%2Fa.js", "/go.mod", "/cmd/", "/assets/"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 404 {
			t.Errorf("%s got %d", path, w.Code)
		}
	}
}

func TestCLI(t *testing.T) {
	for _, args := range [][]string{nil, {"missing"}, {"fetch", "-source", "prices"}, {"fetch", "-unknown"}} {
		if err := run(context.Background(), args); err == nil {
			t.Errorf("unexpected success: %v", args)
		}
	}
	t.Setenv("GD_PORT", "0")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := run(ctx, []string{"serve"}); err != nil {
		t.Fatal(err)
	}
}

func TestCommandDispatch(t *testing.T) {
	// The package test directory has no data folder. Commands must report
	// missing inputs rather than successfully publishing an empty dataset.
	for _, args := range [][]string{{"places"}, {"build"}, {"accuracy", "广州"}, {"fetch", "-source", "parse", "-city", "广州"}} {
		if err := run(context.Background(), args); err == nil {
			t.Errorf("expected missing input for %v", args)
		}
	}
	for _, path := range []string{"/", "/index.html", "/assets/main.css", "/data/places.js"} {
		w := httptest.NewRecorder()
		public().ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if path == "/index.html" && w.Code != 302 {
			t.Fatal(w.Code)
		}
	}
}
