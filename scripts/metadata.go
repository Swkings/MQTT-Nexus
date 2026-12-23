// Command metadata exposes the desktop application's YAML reader to the build tools.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"

	"github.com/Swkings/MQTT-Nexus/internal/appinfo"
)

func main() {
	version := flag.Bool("version", false, "print only the application version")
	flag.Parse()
	info, err := appinfo.Read(os.DirFS("."))
	if err != nil {
		log.Fatal(err)
	}
	if *version {
		fmt.Println(info.Version)
		return
	}
	if err := json.NewEncoder(os.Stdout).Encode(info); err != nil {
		log.Fatal(err)
	}
}
