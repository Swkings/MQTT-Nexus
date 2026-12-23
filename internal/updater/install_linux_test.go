package updater

import (
	"bytes"
	"compress/gzip"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestLinuxRejectsInvalidUpdateWithoutChangingInstallation(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "mqtt-nexus")
	if err := os.WriteFile(exe, []byte("installed"), 0750); err != nil {
		t.Fatal(err)
	}
	update, err := linuxTarget("2.0.1", exe, "", "")
	if err != nil || update.name != "MQTT-Nexus-2.0.1-linux-"+runtime.GOARCH+".gz" {
		t.Fatalf("unexpected target %q, %v", update.name, err)
	}

	var buf bytes.Buffer
	w := gzip.NewWriter(&buf)
	if _, err := w.Write([]byte("not a Go executable")); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	for _, data := range [][]byte{[]byte("not gzip"), buf.Bytes()[:buf.Len()-1], buf.Bytes()} {
		path := filepath.Join(t.TempDir(), update.name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		if err := update.install(path); err == nil {
			t.Fatal("unexpectedly accepted invalid update")
		}
	}
	if data, err := os.ReadFile(exe); err != nil || string(data) != "installed" {
		t.Fatalf("original installation changed: %q %v", data, err)
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
		t.Fatalf("unexpected leftover files: %v %v", files, err)
	}
}

func TestLinuxAppImageUpdatesOnlyTheOuterImage(t *testing.T) {
	dir := t.TempDir()
	mount := filepath.Join(dir, "mount")
	exe := filepath.Join(mount, "usr", "bin", "mqtt-nexus")
	if err := os.MkdirAll(filepath.Dir(exe), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(exe, []byte("mounted"), 0755); err != nil {
		t.Fatal(err)
	}
	// Put the type 2 AppImage marker into a private copy of the test executable.
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	elf, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	image := filepath.Join(dir, "MQTT Nexus.AppImage")
	if err := os.WriteFile(image, elf, 0750); err != nil {
		t.Fatal(err)
	}
	if _, err := linuxTarget("2.1.0", exe, image, mount); err == nil {
		t.Fatal("accepted an ordinary ELF as an AppImage")
	}
	copy(elf[8:], "AI\x02")
	if err := os.WriteFile(image, elf, 0750); err != nil {
		t.Fatal(err)
	}
	if _, err := linuxTarget("2.1.0", exe, image, dir); err == nil {
		t.Fatal("accepted an unrelated AppImage mount")
	}
	update, err := linuxTarget("2.1.0", exe, image, mount)
	if err != nil || update.name != "MQTT-Nexus-2.1.0-linux-"+runtime.GOARCH+".AppImage" {
		t.Fatalf("unexpected AppImage target %q, %v", update.name, err)
	}
	path := filepath.Join(dir, update.name)
	if err := os.WriteFile(path, append(elf, '2'), 0600); err != nil {
		t.Fatal(err)
	}
	if err := update.install(path); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(image); err != nil || info.Size() != int64(len(elf)+1) || info.Mode().Perm() != 0750 {
		t.Fatalf("outer image not updated: %v %v", info, err)
	}
	if data, err := os.ReadFile(exe); err != nil || string(data) != "mounted" {
		t.Fatalf("mounted executable was touched: %q %v", data, err)
	}
	if err := update.install(path); err == nil {
		t.Fatal("reused a stale update after the destination had changed")
	}
}

func TestLinuxPackageSelectionAndAuthorisation(t *testing.T) {
	for _, tc := range []struct{ format, debOwner, rpmOwner, tool, flag string }{
		{"deb", "mqtt-nexus:amd64", "", "/usr/bin/dpkg", "-i"},
		{"rpm", "another-package", "mqtt-nexus", "/usr/bin/rpm", "-U"},
		{"unknown", "mqtt-nexus-dev", "other", "", ""},
	} {
		t.Run(tc.format, func(t *testing.T) {
			var invoked []string
			denied := errors.New("authorization denied")
			run := func(program string, args ...string) (string, error) {
				switch program {
				case "/usr/bin/dpkg-query":
					return tc.debOwner + ": " + linuxPackageBinary, nil
				case "/usr/bin/rpm":
					return tc.rpmOwner, nil
				case "/usr/bin/pkexec":
					invoked = args
					return "", denied
				}
				t.Fatalf("unexpected command %s", program)
				return "", nil
			}
			update, err := linuxPackageTarget("fixture", run)
			if tc.format == "unknown" {
				if err == nil || invoked != nil {
					t.Fatal("selected an installer without package ownership")
				}
				return
			}
			if err != nil || update.name != "fixture."+tc.format {
				t.Fatalf("unexpected package %q, %v", update.name, err)
			}
			path := filepath.Join(t.TempDir(), update.name)
			if err := update.install(path); !errors.Is(err, denied) || !strings.Contains(err.Error(), "pkexec") {
				t.Fatalf("expected system authorization error, got %v", err)
			}
			if !slices.Equal(invoked, []string{tc.tool, tc.flag, path}) {
				t.Fatalf("unexpected installer arguments %q", invoked)
			}
		})
	}
}
