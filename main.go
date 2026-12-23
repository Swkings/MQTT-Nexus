package main

import (
	"embed"
	"fmt"
	"io"
	"log"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"

	"github.com/Swkings/MQTT-Nexus/internal/appinfo"
	"github.com/Swkings/MQTT-Nexus/internal/desktop"
	"github.com/Swkings/MQTT-Nexus/internal/profile"
	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed build/config.yml version.yaml
var metadata embed.FS

//go:embed build/appicon.png
var icon []byte

func main() {
	info, err := appinfo.Read(metadata)
	if err != nil {
		log.Fatal(err)
	}
	if len(os.Args) == 2 && os.Args[1] == "--version" {
		fmt.Println(info.Version)
		return
	}
	if home, err := os.UserHomeDir(); err == nil {
		dir := filepath.Join(home, ".mqtt-nexus")
		if os.MkdirAll(dir, 0700) == nil {
			if f, err := os.OpenFile(filepath.Join(dir, "main.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600); err == nil {
				defer f.Close()
				slog.SetDefault(slog.New(slog.NewTextHandler(io.MultiWriter(os.Stderr, f), &slog.HandlerOptions{Level: slog.LevelWarn})))
			}
		}
	}
	dir, err := profile.Directory()
	if err != nil {
		log.Fatal(err)
	}
	// Developers run a disposable binary. Only production builds may self-update.
	if devTools {
		info.Version = ""
	}
	app, _ := newDesktop(dir, info)
	if err := app.Run(); err != nil {
		slog.Error("MQTT Nexus stopped", "error", err)
		os.Exit(1)
	}
}

func newDesktop(dir string, info appinfo.Info) (*application.App, *application.WebviewWindow) {
	service := desktop.New(dir, info.Version)
	app := application.New(application.Options{
		Name:        info.ProductName,
		Description: info.Description,
		Icon:        icon,
		Services:    []application.Service{application.NewService(service)},
		Assets: application.AssetOptions{
			Handler:        application.BundledAssetFileServer(assets),
			Middleware:     contentPolicy,
			DisableLogging: true,
		},
		Logger:  slog.Default(),
		Mac:     application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		Windows: application.WindowsOptions{WebviewUserDataPath: filepath.Join(dir, "WebView2")},
		Linux:   application.LinuxOptions{ApplicationID: info.ProductIdentifier},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: info.ProductIdentifier,
			OnSecondInstanceLaunch: func(application.SecondInstanceData) {
				if win, ok := application.Get().Window.GetByName("main"); ok {
					if win.IsMinimised() {
						win.UnMinimise()
					}
					win.Show()
					win.Focus()
				}
			},
		},
	})
	window := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "main",
		Title:            info.ProductName,
		Frameless:        runtime.GOOS != "darwin",
		URL:              "/",
		Width:            1400,
		Height:           900,
		MinWidth:         1024,
		MinHeight:        768,
		BackgroundColour: application.NewRGB(15, 23, 42),
		DevToolsEnabled:  devTools,
		Mac: application.MacWindow{
			TitleBar:                application.MacTitleBarHiddenInsetUnified,
			InvisibleTitleBarHeight: 48,
		},
	})
	return app, window
}

func contentPolicy(next http.Handler) http.Handler {
	if devTools {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'")
		next.ServeHTTP(w, r)
	})
}
