//go:build !production

package main

import "os"

// Wails proxies Vite during "wails3 dev". Plain "go run ." uses the last web build.
var assets = os.DirFS("frontend/dist")

const devTools = true
