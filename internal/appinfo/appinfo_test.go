package appinfo

import (
	"strings"
	"testing"
	"testing/fstest"
)

func fixture(version string) fstest.MapFS {
	return fstest.MapFS{
		"build/config.yml": {Data: []byte(`version: '3'
info:
  productName: Example
  productIdentifier: org.example.test
  description: Example application
  companyName: Example company
  version: "0.0.1"
`)},
		"version.yaml":          {Data: []byte(version)},
		"frontend/package.json": {Data: []byte(`{"version":"9.9.9"}`)},
	}
}

func TestVersionComesOnlyFromVersionYAML(t *testing.T) {
	for _, contents := range []string{"version: 12.0.34", "version: \"12.0.34\" # stable release\r\n"} {
		info, err := Read(fixture(contents))
		if err != nil {
			t.Fatal(err)
		}
		want := Info{ProductName: "Example", ProductIdentifier: "org.example.test", Description: "Example application",
			CompanyName: "Example company", Version: "12.0.34"}
		if info != want {
			t.Fatalf("Read() = %+v, want %+v", info, want)
		}
	}
	files := fixture("")
	delete(files, "version.yaml")
	if _, err := Read(files); err == nil || !strings.Contains(err.Error(), "version.yaml") {
		t.Fatalf("missing version.yaml: %v", err)
	}
}

func TestInvalidVersionsFailBeforePackaging(t *testing.T) {
	for _, value := range []string{"", "v1.2.3", "01.2.3", "1.-2.3", "1.2", "1.2.3.4", "1.2.3-beta", "1.2.65536", "abc", "[", "1.2.3\nversion: 2.3.4"} {
		t.Run(value, func(t *testing.T) {
			if _, err := Read(fixture("version: " + value)); err == nil || !strings.Contains(err.Error(), "version.yaml") {
				t.Fatalf("version %q: %v", value, err)
			}
		})
	}
}
