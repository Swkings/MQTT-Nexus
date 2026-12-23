package storage

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"runtime"
	"time"
)

type activeSegment struct {
	segment
	records int
	bounds  *[2]int64
}

// The escaped directory key is at most 427 bytes. Keep the cache below the
// live index's 4 MiB topic name budget even for deep or hashed topic paths.
const maxActiveSegments = 8192

func (s *Store) full(size int64, count int) bool {
	return size >= int64(s.settings.MaxFileMiB)*mib && count >= s.settings.MinMessages
}

// Reuse a sparse file after restart or cache eviction. Only count delimiters,
// leaving an interrupted last line intact and the old timestamp range unknown.
func (s *Store) resume(dir string) (*activeSegment, error) {
	files, err := s.segments(dir)
	if err != nil || len(files) == 0 {
		return nil, err
	}
	last := &activeSegment{segment: files[0]}
	if last.size == 0 {
		return last, nil
	}
	f, _, err := s.openFile(last.name, os.O_RDONLY)
	if errors.Is(err, errUnsafe) || errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	chunk := make([]byte, min(last.size, 256*1024))
	if _, err := f.ReadAt(chunk[:1], last.size-1); err != nil {
		return nil, err
	}
	if chunk[0] != '\n' {
		return nil, nil
	}
	for off := int64(0); off < last.size; {
		part := chunk[:min(int64(len(chunk)), last.size-off)]
		if _, err := f.ReadAt(part, off); err != nil {
			return nil, err
		}
		last.records += bytes.Count(part, []byte{'\n'})
		if s.full(last.size, last.records) {
			return nil, nil
		}
		off += int64(len(part))
	}
	return last, nil
}

func (s *Store) writer(dir string) (*activeSegment, *os.File, error) {
	if err := s.checkDir(dir, true); err != nil {
		return nil, nil, err
	}
	seg := s.active[dir]
	delete(s.active, dir)
	if seg == nil {
		var err error
		seg, err = s.resume(dir)
		if err != nil {
			return nil, nil, err
		}
	}
	if seg != nil && !s.full(seg.size, seg.records) {
		f, info, err := s.openFile(seg.name, os.O_WRONLY|os.O_APPEND)
		if err == nil {
			expires := time.Duration(s.settings.RetentionDays) * day
			if info.Size() == seg.size && (expires == 0 || time.Since(info.ModTime()) < expires) {
				if runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
					if err := f.Chmod(0600); err != nil {
						f.Close()
						return nil, nil, err
					}
				}
				return seg, f, nil
			}
			f.Close()
		} else if !errors.Is(err, fs.ErrNotExist) && !errors.Is(err, errUnsafe) {
			return nil, nil, err
		}
	}
	name := fmt.Sprintf("%s/messages-%013d-%s.jsonl", dir, time.Now().UnixMilli(), uuid())
	f, err := s.root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return nil, nil, err
	}
	return &activeSegment{segment: segment{name: name}, bounds: new([2]int64)}, f, nil
}

// Append combines writes per topic and segment. Commit offsets in the original
// delivery order, even if writing one of the later segments fails.
func (s *Store) Append(batch []Message) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return fs.ErrClosed
	}
	groups := make(map[string][]int)
	for i, msg := range batch {
		if !validString(msg.BrokerID) || !validTopic(msg.Topic) || msg.QoS > 2 {
			return errors.New("invalid broker, topic or QoS in received message")
		}
		dir := topicDir(msg.BrokerID, msg.Topic)
		groups[dir] = append(groups[dir], i)
	}
	positions := make([]position, len(batch))
	defer func() {
		for i, p := range positions {
			if p.file != "" {
				s.live.add(batch[i].Topic, p)
			}
		}
	}()
	for dir, indices := range groups {
		for len(indices) > 0 {
			seg, f, err := s.writer(dir)
			if err != nil {
				return err
			}
			n, err := s.writeBatch(seg, f, batch, indices, positions)
			if err := errors.Join(err, f.Close()); err != nil {
				return err
			}
			// Only metadata is cached. A cache miss can always resume from disk.
			if len(s.active) >= maxActiveSegments {
				for key := range s.active {
					delete(s.active, key)
					break
				}
			}
			s.active[dir] = seg
			indices = indices[n:]
		}
	}
	return nil
}

func (s *Store) writeBatch(seg *activeSegment, f *os.File, batch []Message, indices []int, positions []position) (int, error) {
	var buf bytes.Buffer
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	n := 0
	for _, i := range indices {
		start := buf.Len()
		msg := batch[i]
		if err := encoder.Encode(msg); err != nil {
			return 0, err
		}
		n++
		full := s.full(seg.size+int64(buf.Len()), seg.records+n)
		if bounds := seg.bounds; bounds != nil {
			if seg.records+n == 1 {
				*bounds = [2]int64{msg.Timestamp, msg.Timestamp}
			}
			bounds[0] = min(bounds[0], msg.Timestamp)
			bounds[1] = max(bounds[1], msg.Timestamp)
			if full {
				// Only the segment's last line carries the exact bounds. Existing
				// offsets remain stable and no sidecar file needs updating.
				buf.Truncate(buf.Len() - 2)
				fmt.Fprintf(&buf, ",\"segmentTime\":[%d,%d]}\n", bounds[0], bounds[1])
			}
		}
		positions[i] = position{offset: seg.size + int64(start), length: buf.Len() - start}
		if full {
			break
		}
	}
	if _, err := f.Write(buf.Bytes()); err != nil {
		return 0, errors.Join(err, f.Truncate(seg.size))
	}
	for _, i := range indices[:n] {
		positions[i].file = seg.name
	}
	seg.records += n
	seg.size += int64(buf.Len())
	return n, nil
}
