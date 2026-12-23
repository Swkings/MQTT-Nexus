// Package storage manages per-broker, per-topic JSONL message logs on the desktop.
package storage

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sync"
	"time"
)

const (
	mib       = 1024 * 1024
	viewBytes = 2 * mib
	day       = 24 * time.Hour
)

type Message struct {
	Timestamp int64  `json:"timestamp"`
	BrokerID  string `json:"brokerId"`
	Topic     string `json:"topic"`
	QoS       byte   `json:"qos"`
	Payload   string `json:"payload"`
	Encoding  string `json:"encoding,omitempty"`
}

type LogRow struct {
	Message
	ID    string `json:"id"`
	Bytes int    `json:"bytes"`
}

type Settings struct {
	MaxFileMiB    int `json:"maxFileMiB"`
	MinMessages   int `json:"minMessages"`
	RetentionDays int `json:"retentionDays"`
}

type SettingsInfo struct {
	Settings
	Location string `json:"location"`
}

func (v Settings) validate() error {
	if v.MinMessages < 500 || int64(v.MinMessages) > 1<<53-1 {
		return errors.New("a file must contain at least 500 messages before rotation")
	}
	if v.MaxFileMiB < 1 || v.MaxFileMiB > 1024 || v.RetentionDays < 0 || v.RetentionDays > 3650 {
		return errors.New("expected 1–1024 MiB and 0–3650 retention days")
	}
	return nil
}

type Store struct {
	// Serialize appends, live reads, policy changes and retention. Historical
	// searches hold this lock only while capturing their immutable file lengths.
	mu                  sync.Mutex
	root                *os.Root
	done                chan struct{}
	settings            Settings
	active              map[string]*activeSegment
	live                liveIndex
	snapshot            *snapshot
	search, suggestions context.CancelFunc
}

func Open(directory string) (*Store, error) {
	dir, err := filepath.Abs(directory)
	if err != nil {
		return nil, err
	}
	if directory == "" || dir == filepath.Dir(dir) {
		return nil, errors.New("expected a dedicated message directory")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	info, err := os.Lstat(dir)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, errors.New("expected a message directory without symbolic links")
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0700 {
		if err := os.Chmod(dir, 0700); err != nil {
			return nil, err
		}
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	s := &Store{
		root: root, done: make(chan struct{}), active: make(map[string]*activeSegment),
		settings: Settings{MaxFileMiB: 1, MinMessages: 500, RetentionDays: 7},
	}
	if err := s.loadSettings(); err != nil {
		root.Close()
		return nil, fmt.Errorf("cannot load message storage settings from %s: %w", dir, err)
	}
	s.cleanup()
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-s.done:
				return
			case <-ticker.C:
				s.cleanup()
			}
		}
	}()
	return s, nil
}

const settingsFile = "settings.json"

func (s *Store) loadSettings() error {
	f, _, err := s.openFile(settingsFile, os.O_RDONLY)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()
	const maxSize = 64 * 1024
	data, err := io.ReadAll(io.LimitReader(f, maxSize+1))
	if err != nil {
		return err
	}
	if len(data) > maxSize {
		return errors.New("message storage settings are too large")
	}
	// Older releases did not have a minimum message count. Missing/invalid
	// retention must never silently enable automatic deletion.
	v := Settings{MinMessages: 500, RetentionDays: -1}
	if err := json.Unmarshal(data, &v); err != nil {
		return err
	}
	s.settings = v
	return v.validate()
}

func (s *Store) Settings() (SettingsInfo, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return SettingsInfo{}, fs.ErrClosed
	}
	return SettingsInfo{Settings: s.settings, Location: s.root.Name()}, nil
}

func (s *Store) Configure(value Settings) error {
	if err := value.validate(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return fs.ErrClosed
	}
	tmp := settingsFile + "." + uuid() + ".tmp"
	f, err := s.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer s.root.Remove(tmp)
	if err := errors.Join(json.NewEncoder(f).Encode(value), f.Close()); err != nil {
		return err
	}
	if err := s.root.Rename(tmp, settingsFile); err != nil {
		return err
	}
	s.settings = value
	return s.expire(time.Now())
}

func (s *Store) cleanup() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed() {
		if err := s.expire(time.Now()); err != nil {
			slog.Error("Message cleanup failed", "error", err)
		}
	}
}

func (s *Store) expire(now time.Time) error {
	if s.settings.RetentionDays == 0 {
		return nil
	}
	cutoff := now.Add(-time.Duration(s.settings.RetentionDays) * day)
	deleted := make(map[string]bool)
	defer s.live.forget(deleted)
	return s.walkLogs(context.Background(), ".", func(name string, info fs.FileInfo) error {
		if info.ModTime().After(cutoff) {
			return nil
		}
		f, current, err := s.openFile(name, os.O_RDONLY)
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, errUnsafe) {
			return nil
		}
		if err != nil {
			return err
		}
		f.Close()
		if !os.SameFile(current, info) || current.ModTime().After(cutoff) || current.Size() != info.Size() {
			return nil
		}
		if err := s.root.Remove(name); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		deleted[name] = true
		dir := path.Dir(name)
		if seg := s.active[dir]; seg != nil && seg.name == name {
			delete(s.active, dir)
		}
		for ; dir != "."; dir = path.Dir(dir) {
			if err := s.root.Remove(dir); err != nil {
				break // A sibling segment or topic still uses this directory.
			}
		}
		return nil
	})
}

// Clear resets the live window without deleting saved messages or invalidating a history page.
func (s *Store) Clear() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return fs.ErrClosed
	}
	s.live = liveIndex{cursor: s.live.cursor, revision: s.live.revision + 1}
	return nil
}

func (s *Store) closed() bool {
	select {
	case <-s.done:
		return true
	default:
		return false
	}
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return nil
	}
	close(s.done)
	s.cancelHistory()
	return s.root.Close()
}
