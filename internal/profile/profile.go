// Package profile persists the same preferences that the web app keeps in localStorage.
package profile

import (
	"cmp"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"unicode/utf16"

	"github.com/syndtr/goleveldb/leveldb"
	"github.com/syndtr/goleveldb/leveldb/opt"
)

var keys = []string{
	"mqtt_brokers", "mqtt_saved_hosts", "mqtt_saved_credentials",
	"mqtt_saved_topic_templates", "mqtt_nexus_theme", "mqtt_favorite_topics",
}

type Preferences struct {
	mu     sync.Mutex
	path   string
	values map[string]string
}

func Directory() (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return selectDirectory(root)
}

// The development app also created empty messages and Local Storage folders.
// Prefer an existing migration, then the packaged app's file-origin data.
func selectDirectory(root string) (string, error) {
	dirs := []string{
		filepath.Join(root, "mqtt-nexus"),
		filepath.Join(root, "MQTT Nexus"),
		filepath.Join(root, "MQTT-Nexus"),
	}
	for _, dir := range dirs {
		if _, err := os.Stat(filepath.Join(dir, "preferences.json")); err == nil {
			return dir, nil
		} else if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
	}
	var legacy string
	for _, dir := range dirs {
		db := filepath.Join(dir, "Local Storage", "leveldb")
		files, err := os.ReadDir(db)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		legacy = cmp.Or(legacy, dir)
		if len(files) == 0 {
			continue
		}
		if _, err := os.Stat(filepath.Join(db, "CURRENT")); err != nil {
			return "", fmt.Errorf("incomplete previous desktop profile: %w", err)
		}
		p := Preferences{values: make(map[string]string)}
		if err := p.importLegacy(db); err != nil {
			return "", fmt.Errorf("cannot read %s, close the old app and retry: %w", db, err)
		}
		if len(p.values) > 0 {
			return dir, nil
		}
	}
	var fallback string
	for _, dir := range dirs {
		found := false
		err := filepath.WalkDir(filepath.Join(dir, "messages"), func(_ string, entry os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if matches, _ := filepath.Match("messages-*.jsonl", entry.Name()); matches && entry.Type().IsRegular() {
				found = true
				return filepath.SkipAll
			}
			return nil
		})
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		if found {
			return dir, nil
		}
		fallback = cmp.Or(fallback, dir)
	}
	return cmp.Or(fallback, legacy, dirs[0]), nil
}

func Open(dir string) (*Preferences, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	p := &Preferences{path: filepath.Join(dir, "preferences.json"), values: make(map[string]string)}
	data, err := os.ReadFile(p.path)
	switch {
	case err == nil:
		if json.Unmarshal(data, &p.values) != nil || p.values == nil {
			return nil, fmt.Errorf("cannot load %s, original file preserved", p.path)
		}
	case errors.Is(err, os.ErrNotExist):
		if err := p.importLegacy(filepath.Join(dir, "Local Storage", "leveldb")); err != nil {
			return nil, fmt.Errorf("cannot import the previous desktop profile, close the old app and retry: %w", err)
		}
		if len(p.values) > 0 {
			if err := p.save(p.values); err != nil {
				return nil, err
			}
		}
	default:
		return nil, err
	}
	return p, nil
}

// Chromium stores localStorage strings as Latin-1 (1) or little-endian UTF-16 (0).
func decodeString(b []byte) (string, error) {
	if len(b) > 0 {
		switch b[0] {
		case 1:
			runes := make([]rune, len(b)-1)
			for i, v := range b[1:] {
				runes[i] = rune(v)
			}
			return string(runes), nil
		case 0:
			if len(b)%2 == 1 {
				units := make([]uint16, len(b)/2)
				for i := range units {
					units[i] = binary.LittleEndian.Uint16(b[1+i*2:])
				}
				return string(utf16.Decode(units)), nil
			}
		}
	}
	return "", errors.New("invalid Chromium string")
}

func (p *Preferences) importLegacy(path string) error {
	if _, err := os.Stat(filepath.Join(path, "CURRENT")); errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	db, err := leveldb.OpenFile(path, &opt.Options{ReadOnly: true, ErrorIfMissing: true})
	if err != nil {
		return err
	}
	defer db.Close()
	// Only import the packaged application's file origin, never arbitrary web origins.
	for _, key := range keys {
		value, err := db.Get([]byte("_file://\x00\x01"+key), nil)
		if errors.Is(err, leveldb.ErrNotFound) {
			continue
		}
		if err != nil {
			return err
		}
		if p.values[key], err = decodeString(value); err != nil {
			return fmt.Errorf("%s: %w", key, err)
		}
	}
	return nil
}

func (p *Preferences) Values() map[string]string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return maps.Clone(p.values)
}

// Set commits a whole import or a single edit in one file replacement.
func (p *Preferences) Set(changes map[string]string) error {
	if len(changes) == 0 {
		return errors.New("empty preferences")
	}
	for key, value := range changes {
		if !slices.Contains(keys, key) || !json.Valid([]byte(value)) {
			return errors.New("invalid preference")
		}
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	next := maps.Clone(p.values)
	maps.Copy(next, changes)
	if err := p.save(next); err != nil {
		return err
	}
	p.values = next
	return nil
}

func (p *Preferences) save(values map[string]string) error {
	data, err := json.Marshal(values)
	if err != nil {
		return err
	}
	return WritePrivateFile(p.path, data)
}

// Preferences and exported backups may contain credentials. Never leave a partial file.
func WritePrivateFile(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".mqtt-nexus-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if closeErr := f.Close(); err != nil || closeErr != nil {
		return errors.Join(err, closeErr)
	}
	return os.Rename(f.Name(), path)
}
