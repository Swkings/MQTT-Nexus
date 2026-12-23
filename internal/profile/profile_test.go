package profile

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
	"unicode/utf16"

	"github.com/syndtr/goleveldb/leveldb"
)

func TestLegacyImport(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "Local Storage", "leveldb")
	db, err := leveldb.OpenFile(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	const brokers = `[{"id":"local","name":"设备🌍"}]`
	utf, err := binary.Append([]byte{0}, binary.LittleEndian, utf16.Encode([]rune(brokers)))
	if err != nil {
		t.Fatal(err)
	}
	for key, value := range map[string][]byte{
		"_file://\x00\x01mqtt_brokers":                       utf,
		"_file://\x00\x01mqtt_saved_hosts":                   []byte("\x01[\"caf\xe9\"]"),
		"_https://example.org\x00\x01mqtt_saved_credentials": []byte("\x01[]"),
		"_file://\x00\x01other":                              []byte("\x01[]"),
	} {
		if err := db.Put([]byte(key), value, nil); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	p, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	values := p.Values()
	if len(values) != 2 || values["mqtt_brokers"] != brokers || values["mqtt_saved_hosts"] != `["café"]` {
		t.Fatalf("unexpected migration: %v", values)
	}
	if err := p.Set(map[string]string{"mqtt_brokers": "[]"}); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(dir)
	if err != nil || reopened.Values()["mqtt_brokers"] != "[]" {
		t.Fatal("migration repeated", err)
	}
	if err := os.Remove(filepath.Join(dir, "preferences.json")); err != nil {
		t.Fatal(err)
	}
	original, err := Open(dir)
	if err != nil || original.Values()["mqtt_brokers"] != brokers {
		t.Fatal("legacy profile changed", err)
	}
}

func TestSavePreferencesTogether(t *testing.T) {
	dir := t.TempDir()
	p, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Set(map[string]string{"mqtt_brokers": "[]", "mqtt_saved_hosts": "[]"}); err != nil {
		t.Fatal(err)
	}
	if err := p.Set(map[string]string{"mqtt_brokers": "[{}]", "mqtt_saved_hosts": "{"}); err == nil {
		t.Fatal("accepted invalid batch")
	}
	saved, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, values := range []map[string]string{p.Values(), saved.Values()} {
		if values["mqtt_brokers"] != "[]" || values["mqtt_saved_hosts"] != "[]" {
			t.Fatalf("partial import: %v", values)
		}
	}
}

func TestDoNotReplaceBrokenPreferences(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "preferences.json")
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(dir); err == nil {
		t.Fatal("corrupt data accepted")
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "{" {
		t.Fatal("corrupt file replaced")
	}
}

func TestSelectDirectoryPrefersSavedData(t *testing.T) {
	root := t.TempDir()
	dev := filepath.Join(root, "mqtt-nexus")
	packaged := filepath.Join(root, "MQTT Nexus")
	expect := func(want string) {
		t.Helper()
		got, err := selectDirectory(root)
		if err != nil || got != want {
			t.Fatalf("selected %q, want %q: %v", got, want, err)
		}
	}
	put := func(dir, origin string) {
		t.Helper()
		db, err := leveldb.OpenFile(filepath.Join(dir, "Local Storage", "leveldb"), nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Put([]byte("_"+origin+"\x00\x01mqtt_brokers"), []byte("\x01[]"), nil); err != nil {
			t.Fatal(err)
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
	}
	log := func(dir string) {
		t.Helper()
		path := filepath.Join(dir, "messages", "b-main", "temp")
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(path, "messages-1740000000000-fe646140-561c-4bfa-b2eb-6841f51fa2e0.jsonl"), []byte("{}\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	expect(dev)
	put(dev, "http://localhost:3000")
	if err := os.MkdirAll(filepath.Join(dev, "messages"), 0700); err != nil {
		t.Fatal(err)
	}
	log(packaged)
	expect(packaged)
	log(dev)
	put(packaged, "file://")
	expect(packaged)
	if _, err := os.Stat(filepath.Join(packaged, "preferences.json")); !os.IsNotExist(err) {
		t.Fatalf("selection must not migrate data: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dev, "preferences.json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	expect(dev)
}

func TestSelectDirectoryRejectsUnreadableLegacyData(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "mqtt-nexus", "messages"), 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "MQTT Nexus", "Local Storage", "leveldb")
	db, err := leveldb.OpenFile(path, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if dir, err := selectDirectory(root); err == nil || dir != "" {
		t.Fatalf("selected %q while the old profile was locked", dir)
	}
}
