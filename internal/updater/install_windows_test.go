package updater

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestWindowsTargetAndInvalidDownload(t *testing.T) {
	tgt, err := platformTarget("2.1.0")
	if err != nil || tgt.name != "MQTT-Nexus-Portable-2.1.0-"+runtime.GOARCH+".exe" {
		t.Fatalf("unexpected portable update name %q: %v", tgt.name, err)
	}
	dir := t.TempDir()
	exe, download := filepath.Join(dir, "mqtt-nexus.exe"), filepath.Join(dir, tgt.name)
	if err := os.WriteFile(exe, []byte("old"), 0600); err != nil {
		t.Fatal(err)
	}
	current, err := os.Stat(exe)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(download, []byte("wrong executable"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := replaceWindowsBinary(download, exe, current); err == nil {
		t.Fatal("unexpectedly accepted a non-application download")
	}
	if data, err := os.ReadFile(exe); err != nil || string(data) != "old" {
		t.Fatalf("installation changed: %q, %v", data, err)
	}
}

func TestWindowsSwapAndRollback(t *testing.T) {
	dir := t.TempDir()
	exe, next := filepath.Join(dir, "MQTT Nexus.exe"), filepath.Join(dir, "replacement.tmp")
	if err := os.WriteFile(exe, []byte("previous"), 0600); err != nil {
		t.Fatal(err)
	}
	// Missing staged file forces a failure after the first rename.
	if err := swapWindowsBinary(exe, next); err == nil {
		t.Fatal("missing staged file accepted")
	}
	if data, err := os.ReadFile(exe); err != nil || string(data) != "previous" {
		t.Fatalf("missing restored executable: %q, %v", data, err)
	}
	if err := os.WriteFile(next, []byte("updated"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := swapWindowsBinary(exe, next); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(exe); err != nil || string(data) != "updated" {
		t.Fatalf("wrong executable: %q, %v", data, err)
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
		t.Fatalf("unexpected leftover files: %v, %v", files, err)
	}
}
