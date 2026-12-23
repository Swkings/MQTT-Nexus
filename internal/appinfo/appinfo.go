// Package appinfo shares application metadata between Wails and the packaging tools.
package appinfo

import (
	"fmt"
	"io/fs"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

type Info struct {
	ProductName       string `yaml:"productName" json:"productName"`
	ProductIdentifier string `yaml:"productIdentifier" json:"productIdentifier"`
	CompanyName       string `yaml:"companyName" json:"companyName"`
	Description       string `yaml:"description" json:"description"`
	Version           string `yaml:"-" json:"version"`
}

// Read works with both the embedded desktop files and the checkout on disk.
func Read(root fs.FS) (Info, error) {
	var config struct {
		Info Info `yaml:"info"`
	}
	if err := readYAML(root, "build/config.yml", &config); err != nil {
		return Info{}, err
	}
	if config.Info.ProductName == "" || config.Info.ProductIdentifier == "" {
		return Info{}, fmt.Errorf("build/config.yml: missing product name or identifier")
	}
	var release struct {
		Version string `yaml:"version"`
	}
	if err := readYAML(root, "version.yaml", &release); err != nil {
		return Info{}, err
	}
	// Native Windows version resources allow 16 bits per component.
	parts := strings.Split(release.Version, ".")
	if len(parts) != 3 {
		return Info{}, fmt.Errorf("version.yaml: expected version in major.minor.patch format")
	}
	for _, part := range parts {
		n, err := strconv.ParseUint(part, 10, 16)
		if err != nil || strconv.FormatUint(n, 10) != part {
			return Info{}, fmt.Errorf("version.yaml: each component must be 0..65535 without leading zeros")
		}
	}
	config.Info.Version = release.Version
	return config.Info, nil
}

func readYAML(root fs.FS, name string, out any) error {
	data, err := fs.ReadFile(root, name)
	if err != nil {
		return err
	}
	if err := yaml.Unmarshal(data, out); err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	return nil
}
