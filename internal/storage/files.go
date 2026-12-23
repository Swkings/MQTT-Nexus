package storage

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"
)

// Keep the browser and previous desktop versions' case-insensitive, portable paths.
func digest(s string) string {
	return fmt.Sprintf("~%x", sha256.Sum256([]byte(s)))
}

var device = regexp.MustCompile(`^(con|prn|aux|nul|com[0-9]|lpt[0-9])$`)

func safePart(s string) string {
	if s == "" {
		return "%00"
	}
	const hex = "0123456789abcdef"
	var buf strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '_' || c == '-' {
			buf.WriteByte(c)
		} else {
			buf.WriteByte('%')
			buf.WriteByte(hex[c>>4])
			buf.WriteByte(hex[c&15])
		}
		if buf.Len() > 100 {
			return digest(s)
		}
	}
	part := buf.String()
	if device.MatchString(part) {
		return fmt.Sprintf("%%%02x%s", part[0], part[1:])
	}
	return part
}

func topicDir(broker, topic string) string {
	dir := "b-" + safePart(broker)
	for depth := 0; ; depth++ {
		level, rest, more := strings.Cut(topic, "/")
		part := safePart(level)
		if depth >= 24 || len(dir)+len(part) > 360 {
			return dir + "/" + digest(topic)
		}
		dir += "/" + part
		if !more {
			return dir
		}
		topic = rest
	}
}

func uuid() string {
	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

var (
	logName   = regexp.MustCompile(`^messages-[0-9]{13}-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.jsonl$`)
	errUnsafe = errors.New("expected a regular message file without links")
)

// Root prevents traversal outside the profile. Refuse linked subdirectories too,
// so two topics cannot alias one another inside the profile.
func (s *Store) checkDir(dir string, create bool) error {
	for i := 0; i <= len(dir); i++ {
		if i < len(dir) && dir[i] != '/' {
			continue
		}
		name := dir[:i]
		info, err := s.root.Lstat(name)
		if create && errors.Is(err, fs.ErrNotExist) {
			if err := s.root.Mkdir(name, 0700); err != nil {
				return err
			}
			continue
		}
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("expected a private message directory at %s", name)
		}
		if create && runtime.GOOS != "windows" && info.Mode().Perm() != 0700 {
			if err := s.root.Chmod(name, 0700); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Store) openFile(name string, flag int) (*os.File, fs.FileInfo, error) {
	before, err := s.root.Lstat(name)
	if err != nil {
		return nil, nil, err
	}
	if !before.Mode().IsRegular() {
		return nil, nil, errUnsafe
	}
	f, err := s.root.OpenFile(name, flag|fileFlags, 0)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err == nil && (!info.Mode().IsRegular() || !os.SameFile(info, before) || !singleLink(f, info)) {
		err = errUnsafe
	}
	if err != nil {
		f.Close()
		return nil, nil, err
	}
	return f, info, nil
}

type segment struct {
	name  string
	size  int64
	mtime time.Time
}

// Only inspect direct files. Nested folders represent other MQTT topics.
func (s *Store) segments(dir string) ([]segment, error) {
	if err := s.checkDir(dir, false); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	entries, err := fs.ReadDir(s.root.FS(), dir)
	if err != nil {
		return nil, err
	}
	var files []segment
	for _, entry := range entries {
		if !entry.Type().IsRegular() || !logName.MatchString(entry.Name()) {
			continue
		}
		name := dir + "/" + entry.Name()
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if info.Mode().IsRegular() && !linked(info) {
			files = append(files, segment{name, info.Size(), info.ModTime()})
		}
	}
	slices.SortFunc(files, func(a, b segment) int {
		if c := b.mtime.Compare(a.mtime); c != 0 {
			return c
		}
		return strings.Compare(b.name, a.name)
	})
	return files, nil
}

// Cleanup and topic discovery only visit the generated segment filenames.
func (s *Store) walkLogs(ctx context.Context, dir string, visit func(string, fs.FileInfo) error) error {
	if dir != "." {
		// WalkDir follows a symlink if it is the start of the walk.
		if err := s.checkDir(dir, false); err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
	}
	return fs.WalkDir(s.root.FS(), dir, func(name string, entry fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if entry.IsDir() {
			if name != "." && (!strings.HasPrefix(name, "b-") || name == "b-" || strings.Count(name, "/") > 25) {
				return fs.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() || strings.Count(name, "/") < 2 || !logName.MatchString(path.Base(name)) {
			return nil
		}
		info, err := entry.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		if info.Mode().IsRegular() && !linked(info) {
			return visit(name, info)
		}
		return nil
	})
}
