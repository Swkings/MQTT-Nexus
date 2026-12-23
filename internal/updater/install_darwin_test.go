package updater

import (
	"archive/zip"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"golang.org/x/sys/unix"
)

func TestMacBundleReplacement(t *testing.T) {
	// Use a private native test binary and the same ad hoc signing and ZIP
	// tools as the packaging script. Neither bundle is launched.
	root := t.TempDir()
	write := func(path, data string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	run := func(program string, args ...string) {
		t.Helper()
		cmd := exec.Command(program, args...)
		cmd.Dir = root
		cmd.Env = append(os.Environ(), "GOWORK=off")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%s: %v %s", program, err, out)
		}
	}
	write(filepath.Join(root, "go.mod"), "module github.com/"+repository+"\n")
	write(filepath.Join(root, "main.go"), "package main\nfunc main() {}\n")
	bundle := func(dir, version string, local bool) string {
		t.Helper()
		app := filepath.Join(root, dir, "MQTT Nexus.app")
		write(filepath.Join(app, "Contents/Info.plist"), `<?xml version="1.0"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.mqtt-nexus.app</string>
<key>CFBundleExecutable</key><string>MQTT Nexus</string>
<key>CFBundleShortVersionString</key><string>`+version+`</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>`)
		if local {
			write(filepath.Join(app, "Contents/Resources/mqtt-nexus-local.id"), bundleID)
		}
		run("go", "build", "-o", filepath.Join(app, macExecutable), ".")
		run("/usr/bin/codesign", "--force", "--sign", "-", app)
		return app
	}
	app := bundle("installed", "2.0.0", true)
	next := bundle("incoming", "2.1.0", false)
	archive := filepath.Join(root, "release.zip")
	run("/usr/bin/ditto", "-c", "-k", "--keepParent", next, archive)
	current, err := os.Stat(filepath.Join(app, macExecutable))
	if err != nil {
		t.Fatal(err)
	}
	if err := replaceMacBundle(archive, app, "2.2.0", current); err == nil {
		t.Fatal("unexpectedly installed a bundle for the wrong version")
	}
	if err := replaceMacBundle(archive, app, "2.1.0", current); err != nil {
		t.Fatal(err)
	}
	if err := checkBundleValue(app, "CFBundleShortVersionString", "2.1.0"); err != nil {
		t.Fatal(err)
	}
	run("/usr/bin/codesign", "--verify", "--strict", app)
	buf := make([]byte, len(bundleID))
	if _, err := unix.Getxattr(app, localAttribute, buf); err != nil || string(buf) != bundleID {
		t.Fatalf("lost task install marker: %q, %v", buf, err)
	}
}

func TestMacRejectsUnsafeZipEntries(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bad.zip")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	w := zip.NewWriter(f)
	if _, err := w.Create("../other"); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	if err := unpackBundle(path, filepath.Join(dir, "staging")); err == nil {
		t.Fatal("accepted a path outside the application staging directory")
	}
}
