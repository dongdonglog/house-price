// Command gdhouse serves the map and builds the public offline assets.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"gd-house-price/internal/housing"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if err := run(ctx, os.Args[1:]); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) < 1 {
		return fmt.Errorf("usage: gdhouse serve|build|update-prices|places|accuracy|fetch")
	}
	switch args[0] {
	case "accuracy":
		return housing.Accuracy(os.Stdout, "data", args[1:])
	case "fetch":
		var opt housing.FetchOptions
		fs := flag.NewFlagSet("fetch", flag.ContinueOnError)
		fs.StringVar(&opt.Source, "source", "", "geo, towns, roads, places, streets, communities, prices, rent, map, projects, trends, mobile, listings, parse")
		fs.StringVar(&opt.City, "city", "", "city without 市")
		fs.StringVar(&opt.Month, "month", "", "YYYY-MM for prices and rent")
		fs.IntVar(&opt.Pages, "pages", 1, "listing page count")
		if err := fs.Parse(args[1:]); err != nil {
			return err
		}
		return housing.Fetch(ctx, "data", opt)
	case "update-prices":
		return housing.UpdatePrices("data")
	case "build":
		return housing.Rebuild("data")
	case "places":
		return housing.Build("data")
	case "serve":
		port := os.Getenv("GD_PORT")
		if port == "" {
			port = "8791"
		}
		server := &http.Server{Addr: "127.0.0.1:" + port, Handler: public(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: time.Minute}
		done := make(chan error, 1)
		go func() { done <- server.ListenAndServe() }()
		log.Printf("http://%s", server.Addr)
		select {
		case err := <-done:
			return err
		case <-ctx.Done():
			shutdown, stop := context.WithTimeout(context.Background(), 5*time.Second)
			defer stop()
			if err := server.Shutdown(shutdown); err != nil {
				return err
			}
			if err := <-done; !errors.Is(err, http.ErrServerClosed) {
				return err
			}
			return nil
		}
	default:
		return fmt.Errorf("unknown command %q", args[0])
	}
}

// Only serve browser assets. Never expose raw pages or private CSV imports.
func public() http.Handler {
	mux := http.NewServeMux()
	for _, code := range []string{"110000", "310000", "330000", "350000", "430100", "320000", "510000"} {
		for _, file := range []string{"regions/" + code, "regions/" + code + "_streets", "regions/" + code + "_roads", "markets/" + code} {
			filePath := "data/" + file + ".js"
			mux.HandleFunc("GET /"+filePath, func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, filePath) })
		}
	}
	for _, layer := range []string{"local_streets", "local_streets_prices"} {
		name := "data/" + layer + ".js"
		mux.HandleFunc("GET /"+name, func(w http.ResponseWriter, r *http.Request) {
			if _, err := os.Stat(name); os.IsNotExist(err) {
				w.Header().Set("Content-Type", "application/javascript")
				fmt.Fprintf(w, "window.GD_%s = {};", strings.ToUpper(layer))
				return
			}
			http.ServeFile(w, r, name)
		})
	}
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) { http.ServeFile(w, r, "index.html") })
	for _, dir := range []string{"assets", "vendor", "data"} {
		mux.HandleFunc("GET /"+dir+"/{file}", func(w http.ResponseWriter, r *http.Request) {
			name := r.PathValue("file")
			if strings.ContainsAny(name, "/\\") || !(strings.HasSuffix(name, ".js") || dir == "assets" && (strings.HasSuffix(name, ".css") || strings.HasSuffix(name, ".png"))) {
				http.NotFound(w, r)
				return
			}
			http.ServeFile(w, r, dir+"/"+name)
		})
	}
	mux.HandleFunc("GET /index.html", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/", http.StatusFound) })
	return mux
}
