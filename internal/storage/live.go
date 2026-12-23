package storage

import (
	"container/list"
	"encoding/json"
	"io/fs"
	"os"
	"strconv"
)

const (
	maxOffsets    = 50000
	maxHistory    = 1000
	feedLimit     = 500
	maxTopicBytes = 4 * mib
)

type LogQuery struct {
	Topic    *string `json:"topic"`
	Limit    int     `json:"limit"`
	After    int64   `json:"after"`
	Revision int64   `json:"revision"`
	Refresh  bool    `json:"refresh,omitempty"`
}

type LogPage struct {
	Rows        []LogRow `json:"rows"`
	Counts      [][2]any `json:"counts"`
	Revision    int64    `json:"revision"`
	Cursor      int64    `json:"cursor"`
	Reset       bool     `json:"reset"`
	ReplaceRows bool     `json:"replaceRows"`
}

type position struct {
	file   string
	offset int64
	length int
}

type entry struct {
	position
	topic    *topicIndex
	sequence int64
}

type topicIndex struct {
	name    string
	count   int64
	entries []*list.Element
}

// The global list and per-topic queues share offsets. Neither retains payloads.
type liveIndex struct {
	all              list.List
	topics           map[string]*topicIndex
	topicBytes       int
	cursor, revision int64
}

func (idx *liveIndex) add(name string, p position) {
	if idx.topics == nil {
		idx.topics = make(map[string]*topicIndex)
	}
	t := idx.topics[name]
	if t == nil {
		t = &topicIndex{name: name}
		idx.topics[name] = t
		idx.topicBytes += len(name)
	}
	idx.cursor++
	t.count++
	el := idx.all.PushBack(entry{p, t, idx.cursor})
	t.entries = append(t.entries, el)
	if len(t.entries) > maxHistory {
		idx.dropOldest(t)
	}
	for idx.all.Len() > maxOffsets || idx.topicBytes > maxTopicBytes {
		idx.dropOldest(idx.all.Front().Value.(entry).topic)
	}
}

func (idx *liveIndex) dropOldest(t *topicIndex) {
	idx.all.Remove(t.entries[0])
	t.entries[0] = nil
	t.entries = t.entries[1:]
	if len(t.entries) == 0 {
		delete(idx.topics, t.name)
		idx.topicBytes -= len(t.name)
		idx.revision++
	}
}

func (idx *liveIndex) forget(files map[string]bool) {
	if len(files) == 0 {
		return
	}
	for name, t := range idx.topics {
		kept := t.entries[:0]
		for _, el := range t.entries {
			if files[el.Value.(entry).file] {
				idx.all.Remove(el)
			} else {
				kept = append(kept, el)
			}
		}
		clear(t.entries[len(kept):])
		t.entries = kept
		if len(kept) == 0 {
			delete(idx.topics, name)
			idx.topicBytes -= len(name)
		}
	}
	idx.revision++
}

func (idx *liveIndex) selectPage(q LogQuery) (LogPage, []entry) {
	page := LogPage{
		Rows: []LogRow{}, Counts: [][2]any{}, Cursor: idx.cursor, Revision: idx.revision,
		Reset: idx.revision != q.Revision,
	}
	after := min(max(0, q.After), idx.cursor)
	if page.Reset {
		after = 0
	}
	limit := min(max(1, q.Limit), maxHistory)
	maxRows := feedLimit
	if q.Topic != nil {
		maxRows = limit
	}
	var selected []entry
	counts := make(map[*topicIndex]int)
	changed := make(map[*topicIndex]bool)
	size, full := 0, false
	for el := idx.all.Back(); el != nil; el = el.Prev() {
		e := el.Value.(entry)
		if e.sequence <= after && (!q.Refresh || full) {
			break
		}
		t := e.topic
		// A selected topic restricts payloads, never the sidebar counts.
		if e.sequence > after && !changed[t] {
			changed[t] = true
			page.Counts = append(page.Counts, [2]any{t.name, t.count})
		}
		if full || q.Topic != nil && *q.Topic != t.name || counts[t] >= limit {
			continue
		}
		if size != 0 && size+e.length > viewBytes {
			full = true
			continue
		}
		counts[t]++
		size += e.length
		selected = append(selected, e)
		full = size >= viewBytes || len(selected) == maxRows
	}
	page.ReplaceRows = full || q.Refresh
	return page, selected
}

func (s *Store) Read(q LogQuery) (LogPage, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return LogPage{}, fs.ErrClosed
	}
	page, selected := s.live.selectPage(q)
	page.Rows = make([]LogRow, len(selected))
	files := make(map[string][]int)
	for i, e := range selected {
		files[e.file] = append(files[e.file], i)
	}
	for name, indices := range files {
		if err := s.readRows(name, indices, selected, page.Rows); err != nil {
			return LogPage{}, err
		}
	}
	return page, nil
}

func (s *Store) readRows(name string, indices []int, selected []entry, rows []LogRow) error {
	f, _, err := s.openFile(name, os.O_RDONLY)
	if err != nil {
		return err
	}
	defer f.Close()
	// Adjacent positions in the same topic file share a single disk read.
	for len(indices) > 0 {
		last := selected[indices[0]]
		start, n := last.offset, 1
		for n < len(indices) {
			prev := selected[indices[n]]
			if prev.offset+int64(prev.length) != start {
				break
			}
			start = prev.offset
			n++
		}
		block := make([]byte, last.offset+int64(last.length)-start)
		if _, err := f.ReadAt(block, start); err != nil {
			return err
		}
		for _, i := range indices[:n] {
			e := selected[i]
			pos := e.offset - start
			if err := json.Unmarshal(block[pos:pos+int64(e.length)], &rows[i].Message); err != nil {
				return err
			}
			rows[i].ID = strconv.FormatInt(e.sequence, 10)
			rows[i].Bytes = e.length
		}
		indices = indices[n:]
	}
	return nil
}
