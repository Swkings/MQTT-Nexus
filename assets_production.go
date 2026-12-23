//go:build production

package main

import "embed"

//go:embed dist
var assets embed.FS

const devTools = false
