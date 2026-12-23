package storage

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

type HistoryCursor struct {
	Snapshot string `json:"snapshot"`
	File     int    `json:"file"`
	End      int64  `json:"end"` // Exclusive end for reverse scans, inclusive start for forward scans.
}

type HistoryQuery struct {
	BrokerID string         `json:"brokerId"`
	Topic    string         `json:"topic"`
	From     *int64         `json:"from,omitempty"`
	To       *int64         `json:"to,omitempty"`
	Limit    int            `json:"limit"`
	Order    string         `json:"order,omitempty"`
	Since    string         `json:"since,omitempty"`
	Cursor   *HistoryCursor `json:"cursor,omitempty"`
}

type HistoryPage struct {
	Snapshot string         `json:"snapshot,omitempty"`
	Rows     []LogRow       `json:"rows"`
	Start    *HistoryCursor `json:"start,omitempty"`
	Next     *HistoryCursor `json:"next,omitempty"`
	More     bool           `json:"more,omitempty"`
	Skipped  int            `json:"skipped"`
}

type snapshot struct {
	id, key string
	files   []segment
	// Set only on the temporary scan used to poll for new records.
	offsets map[string]int64
}

var errExpired = errors.New("the history snapshot has expired. Run the search again")
var errBroker = errors.New("choose a saved broker")

const maxTimestamp = 8640000000000000

func validString(s string) bool {
	return len(s) > 0 && len(s) <= 65535 && !strings.ContainsRune(s, 0) && utf8.ValidString(s)
}

func validTopic(s string) bool {
	return validString(s) && !strings.ContainsAny(s, "+#")
}

func (q HistoryQuery) validate() error {
	if !validString(q.BrokerID) {
		return errBroker
	}
	if !validTopic(q.Topic) {
		return errors.New("enter an exact topic without wildcards")
	}
	for _, v := range []*int64{q.From, q.To} {
		if v != nil && (*v < -maxTimestamp || *v > maxTimestamp) {
			return errors.New("enter a valid date and time")
		}
	}
	if q.From != nil && q.To != nil && *q.From > *q.To {
		return errors.New("start time must be before or equal to end time")
	}
	if q.Limit < 1 || q.Limit > 100 {
		return errors.New("page size must be between 1 and 100")
	}
	if q.Order != "" && q.Order != "asc" && q.Order != "desc" {
		return errors.New("invalid history order")
	}
	if q.Since != "" && q.Cursor != nil {
		return errors.New("cannot refresh and page through history at the same time")
	}
	return nil
}

// CancelSearch stops the message scan while the topic tree can still load.
func (s *Store) CancelSearch() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cancelSearch()
}

func (s *Store) cancelSearch() {
	if s.search != nil {
		s.search()
	}
}

func (s *Store) CancelHistory() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cancelHistory()
}

func (s *Store) cancelHistory() {
	s.cancelSearch()
	if s.suggestions != nil {
		s.suggestions()
	}
}

func (s *Store) startSearch(q HistoryQuery) (*snapshot, context.Context, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed() {
		return nil, nil, fs.ErrClosed
	}
	s.cancelSearch()
	c, since := q.Cursor, q.Since
	q.Cursor, q.Since = nil, ""
	if q.Order == "" {
		q.Order = "desc"
	}
	key, err := json.Marshal(q)
	if err != nil {
		return nil, nil, err
	}
	snap := s.snapshot
	if c != nil {
		if snap == nil || snap.key != string(key) || snap.id != c.Snapshot ||
			c.File < 0 || c.File >= len(snap.files) || c.End < 0 || c.End > snap.files[c.File].size {
			return nil, nil, errExpired
		}
	} else {
		if since != "" && (snap == nil || snap.key != string(key) || snap.id != since) {
			return nil, nil, errExpired
		}
		files, err := s.segments(topicDir(q.BrokerID, q.Topic))
		if err != nil {
			return nil, nil, err
		}
		if since != "" {
			// Rotation or a concurrent writer can change a segment's sort position.
			// Match by name and leave the original page cursors untouched.
			offsets := make(map[string]int64, len(snap.files))
			for _, file := range snap.files {
				offsets[file.name] = file.size
			}
			snap = &snapshot{id: since, files: files, offsets: offsets}
		} else {
			if q.Order == "asc" {
				slices.Reverse(files)
			}
			snap = &snapshot{id: uuid(), key: string(key), files: files}
			s.snapshot = snap
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.search = cancel
	return snap, ctx, nil
}

func (q HistoryQuery) forward() bool { return q.Order == "asc" && q.Since == "" }

func (q HistoryQuery) cursor(id string, file int, start, end int64) *HistoryCursor {
	if q.forward() {
		end = start
	}
	return &HistoryCursor{Snapshot: id, File: file, End: end}
}

func (q HistoryQuery) outside(low, high int64) bool {
	return q.From != nil && high < *q.From || q.To != nil && low > *q.To
}

var segmentTime = regexp.MustCompile(`,"segmentTime":\[(-?[0-9]+),(-?[0-9]+)\]}\n$`)

// History snapshots keep only filenames and byte lengths. Appending to a file
// never shifts previous pages, and scanning a large range does not block MQTT.
func (s *Store) History(q HistoryQuery) (HistoryPage, error) {
	page := HistoryPage{Rows: []LogRow{}}
	if err := q.validate(); err != nil {
		return page, err
	}
	snap, ctx, err := s.startSearch(q)
	if err != nil {
		return page, err
	}
	page.Snapshot = snap.id
	if len(snap.files) == 0 {
		return page, nil
	}
	cursor := q.Cursor
	if cursor == nil {
		cursor = q.cursor(snap.id, 0, 0, snap.files[0].size)
	}
	if q.Since == "" {
		page.Start = cursor
	}
	size := 0
	for i := cursor.File; i < len(snap.files); i++ {
		if err := ctx.Err(); err != nil {
			return page, err
		}
		file := snap.files[i]
		begin, end := snap.offsets[file.name], file.size
		if i == cursor.File {
			if q.forward() {
				begin = cursor.End
			} else {
				end = cursor.End
			}
		}
		if begin > end {
			return HistoryPage{}, errExpired
		}
		if begin == end {
			continue
		}
		base := path.Base(file.name)
		err := s.scan(ctx, file, begin, end, q, func(msg Message, start, stop int64, valid bool) bool {
			if !valid {
				page.Skipped++
				return true
			}
			if msg.BrokerID != q.BrokerID || msg.Topic != q.Topic || q.outside(msg.Timestamp, msg.Timestamp) {
				return true
			}
			length := int(stop - start)
			// One matching row of lookahead avoids a trailing empty page.
			if len(page.Rows) == q.Limit || size > 0 && size+length > viewBytes {
				if q.Since != "" {
					page.More = true
				} else {
					page.Next = q.cursor(snap.id, i, start, stop)
				}
				return false
			}
			id := fmt.Sprintf("%s-%d", base, start)
			page.Rows = append(page.Rows, LogRow{Message: msg, ID: id, Bytes: length})
			size += length
			return true
		})
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, io.EOF) {
			return HistoryPage{}, errExpired
		}
		if err != nil || page.Next != nil || page.More {
			return page, err
		}
	}
	return page, nil
}

type visitRecord func(msg Message, start, end int64, valid bool) bool

func (s *Store) scan(ctx context.Context, seg segment, begin, end int64, q HistoryQuery, visit visitRecord) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	f, _, err := s.openFile(seg.name, os.O_RDONLY)
	if err != nil {
		return err
	}
	defer f.Close()
	// Trust explicit range markers only. Filesystem times and message clocks
	// can differ, and older segments do not have a recorded range.
	if end == seg.size && end-begin >= mib && (q.From != nil || q.To != nil) {
		var tail [96]byte
		if _, err := f.ReadAt(tail[:], end-int64(len(tail))); err != nil {
			return err
		}
		if bounds := segmentTime.FindSubmatch(tail[:]); bounds != nil {
			low, e1 := strconv.ParseInt(string(bounds[1]), 10, 64)
			high, e2 := strconv.ParseInt(string(bounds[2]), 10, 64)
			if e1 == nil && e2 == nil && low <= high && q.outside(low, high) {
				return nil
			}
		}
	}
	if q.forward() {
		return forwardRecords(ctx, f, begin, end, visit)
	}
	return reverseRecords(ctx, f, begin, end, visit)
}

func parseRecord(data []byte) (Message, bool) {
	// Pointers distinguish an absent or null field from a valid zero value.
	var v struct {
		BrokerID  string  `json:"brokerId"`
		Topic     string  `json:"topic"`
		Timestamp *int64  `json:"timestamp"`
		QoS       *byte   `json:"qos"`
		Payload   *string `json:"payload"`
		Encoding  string  `json:"encoding"`
	}
	if !utf8.Valid(data) || json.Unmarshal(data, &v) != nil || v.Timestamp == nil ||
		*v.Timestamp < -maxTimestamp || *v.Timestamp > maxTimestamp || v.Payload == nil ||
		v.QoS == nil || *v.QoS > 2 || !validString(v.BrokerID) || !validTopic(v.Topic) {
		return Message{}, false
	}
	return Message{
		BrokerID: v.BrokerID, Topic: v.Topic, Timestamp: *v.Timestamp,
		QoS: *v.QoS, Payload: *v.Payload, Encoding: v.Encoding,
	}, true
}

// Read only the frozen section of a file, including a possible final record
// without a newline. Check cancellation even inside very large payloads.
func forwardRecords(ctx context.Context, f *os.File, begin, end int64, visit visitRecord) error {
	reader := bufio.NewReaderSize(io.NewSectionReader(f, begin, end-begin), 64*1024)
	var line []byte
	for offset := begin; offset < end; {
		if err := ctx.Err(); err != nil {
			return err
		}
		part, err := reader.ReadSlice('\n')
		offset += int64(len(part))
		switch err {
		case nil:
			part = part[:len(part)-1]
		case bufio.ErrBufferFull:
			if offset < end {
				line = append(line, part...)
				continue
			}
		case io.EOF:
			if offset < end {
				return err
			}
		default:
			return err
		}
		if len(line) > 0 {
			part = append(line, part...)
			line = nil
		}
		if len(part) > 0 {
			msg, valid := parseRecord(part)
			if !visit(msg, begin, begin+int64(len(part)), valid) {
				break
			}
		}
		begin = offset
	}
	return ctx.Err()
}

// Scan backwards from an exclusive byte boundary. Only a record spanning
// multiple 64 KiB blocks needs assembly. Embedded JSON newlines are escaped.
func reverseRecords(ctx context.Context, f *os.File, begin, end int64, visit visitRecord) error {
	var fragments [][]byte
	record := func(head []byte, start int64) bool {
		if len(fragments) > 0 {
			data := make([]byte, end-start)
			n := copy(data, head)
			for i := len(fragments) - 1; i >= 0; i-- {
				n += copy(data[n:], fragments[i])
			}
			fragments = nil
			head = data
		}
		msg, valid := parseRecord(head)
		return visit(msg, start, end, valid)
	}
	buf := make([]byte, min(64*1024, end-begin))
	for offset := end; offset > begin; {
		if err := ctx.Err(); err != nil {
			return err
		}
		block := buf[:min(int64(len(buf)), offset-begin)]
		offset -= int64(len(block))
		if _, err := f.ReadAt(block, offset); err != nil {
			return err
		}
		for {
			lf := bytes.LastIndexByte(block, '\n')
			if lf < 0 {
				break
			}
			start := offset + int64(lf) + 1
			if start < end && !record(block[lf+1:], start) {
				return nil
			}
			block = block[:lf]
			end = start - 1
		}
		if offset == begin && end > begin {
			record(block, begin)
		} else if len(block) > 0 {
			fragments = append(fragments, bytes.Clone(block))
		}
	}
	return ctx.Err()
}

func (s *Store) HistoryTopics(brokerID, search string) ([]string, error) {
	if !validString(brokerID) {
		return nil, errBroker
	}
	s.mu.Lock()
	if s.closed() {
		s.mu.Unlock()
		return nil, fs.ErrClosed
	}
	if s.suggestions != nil {
		s.suggestions()
	}
	ctx, cancel := context.WithCancel(context.Background())
	s.suggestions = cancel
	s.mu.Unlock()
	defer cancel()

	folder := "b-" + safePart(brokerID)
	matches := []string{}
	seen := make(map[string]bool)
	term := strings.ToLower(search)
	err := s.walkLogs(ctx, folder, func(name string, info fs.FileInfo) error {
		dir := path.Dir(name)
		if seen[dir] || info.Size() == 0 {
			return nil
		}
		relative := strings.TrimPrefix(dir, folder+"/")
		var topic string
		if strings.Contains(relative, "~") {
			// Hashed path levels cannot be decoded. Recover the original name from disk.
			err := s.scan(ctx, segment{name: name, size: info.Size()}, 0, info.Size(), HistoryQuery{},
				func(msg Message, _, _ int64, valid bool) bool {
					if valid && msg.BrokerID == brokerID && topicDir(brokerID, msg.Topic) == dir {
						topic = msg.Topic
						return false
					}
					return true
				})
			if err != nil {
				return err
			}
		} else {
			// A zero byte cannot occur in an MQTT name. %00 is the marker for
			// an empty level, while a literal percent sign is encoded as %25.
			value, err := url.PathUnescape(strings.ReplaceAll(relative, "%00", ""))
			if err != nil || topicDir(brokerID, value) != dir {
				return nil
			}
			topic = value
		}
		if validTopic(topic) {
			seen[dir] = true
			if strings.Contains(strings.ToLower(topic), term) {
				matches = append(matches, topic)
			}
		}
		if len(matches) == 50 {
			return fs.SkipAll
		}
		return nil
	})
	slices.Sort(matches)
	return matches, err
}
