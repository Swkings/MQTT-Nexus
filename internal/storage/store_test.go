package storage

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func openStore(t *testing.T, dir string) *Store {
	t.Helper()
	s, err := Open(dir)
	check(t, err)
	t.Cleanup(func() { check(t, s.Close()) })
	return s
}

func message(topic, payload string, timestamp int64) Message {
	return Message{BrokerID: "main", Topic: topic, Payload: payload, Timestamp: timestamp, QoS: 1}
}

func TestLiveWindow(t *testing.T) {
	s := openStore(t, t.TempDir())
	q := LogQuery{Limit: 2, Revision: -1}
	msgs := []Message{message("a", "1", 1), message("b", "2", 2), message("a", "3", 3), message("a", "4", 4)}
	check(t, s.Append(msgs))
	page, err := s.Read(q)
	check(t, err)
	if !page.Reset || page.Cursor != 4 || len(page.Rows) != 3 ||
		page.Rows[0].Payload != "4" || page.Rows[1].Payload != "3" || page.Rows[2].Payload != "2" {
		t.Fatalf("incorrect receive order or limit: %+v", page)
	}
	data, err := json.Marshal(page)
	check(t, err)
	if !strings.Contains(string(data), `"counts":[["a",3],["b",1]]`) ||
		!strings.Contains(string(data), `"brokerId":"main"`) {
		t.Fatalf("incorrect wire format: %s", data)
	}
	q.Revision, q.After = page.Revision, page.Cursor
	next, err := s.Read(q)
	check(t, err)
	if next.Counts == nil || len(next.Counts) != 0 || next.Rows == nil || len(next.Rows) != 0 {
		t.Fatalf("unchanged page should return empty arrays: %+v", next)
	}
	q.Topic, q.Refresh = new("b"), true
	selected, err := s.Read(q)
	check(t, err)
	if !selected.ReplaceRows || len(selected.Rows) != 1 || selected.Rows[0].Topic != "b" {
		t.Fatalf("bad selection: %+v", selected)
	}
	check(t, s.Append([]Message{message("a", "5", 5), message("b", strings.Repeat("x", viewBytes), 6), message("b", "7", 7)}))
	q.Refresh = false
	incremental, err := s.Read(q)
	check(t, err)
	if !incremental.ReplaceRows || len(incremental.Counts) != 2 || len(incremental.Rows) != 1 ||
		incremental.Rows[0].Payload != "7" {
		t.Fatal("oversized intervening rows must replace stale payloads but keep counts")
	}
	check(t, s.Clear())
	cleared, err := s.Read(q)
	check(t, err)
	if !cleared.Reset || len(cleared.Rows) != 0 || len(cleared.Counts) != 0 {
		t.Fatal("clear should reset live data")
	}
}

func TestIndexBounds(t *testing.T) {
	var idx liveIndex
	for i := range maxOffsets + 500 {
		idx.add(string(rune('a'+i%60)), position{length: 100})
	}
	page, selected := idx.selectPage(LogQuery{Limit: 20})
	if idx.all.Len() != maxOffsets || len(page.Counts) != 60 || len(selected) != feedLimit {
		t.Fatalf("unexpected index bounds: %d %d %d", idx.all.Len(), len(page.Counts), len(selected))
	}
	for range maxHistory + 500 {
		idx.add("temp", position{length: 100})
	}
	if n := len(idx.topics["temp"].entries); n != maxHistory || idx.topics["temp"].count != maxHistory+500 {
		t.Fatalf("per-topic count/offset bounds failed: %d", n)
	}
}

func TestRotationAndSnapshots(t *testing.T) {
	root := t.TempDir()
	s := openStore(t, root)
	pad := strings.Repeat("温\n", 500)
	batch := make([]Message, 1020)
	for i := range batch {
		batch[i] = message("line/temp", pad, int64(i))
	}
	check(t, s.Append(batch[:499]))
	check(t, s.Close())
	s = openStore(t, root)
	check(t, s.Append(batch[499:]))
	files, err := s.segments("b-main/line/temp")
	check(t, err)
	if len(files) != 3 {
		t.Fatalf("rotation created %d files", len(files))
	}
	lines := make(map[int]string)
	for _, file := range files {
		data, err := s.root.ReadFile(file.name)
		check(t, err)
		content := string(data)
		n := strings.Count(content, "\n")
		lines[n] += content
	}
	if lines[20] == "" || !strings.Contains(lines[500], `"segmentTime":[500,999]}`) {
		t.Fatal("expected two segments of 500, last segment of 20 with known bounds on second")
	}
	q := HistoryQuery{BrokerID: "main", Topic: "line/temp", Limit: 50, From: new(int64(490)), To: new(int64(1010))}
	first, err := s.History(q)
	check(t, err)
	if first.Next == nil || first.Start == nil || len(first.Rows) != 50 {
		t.Fatal("missing page cursors")
	}
	check(t, s.Append([]Message{message("line/temp", "during query", 1010)}))
	want := int64(1010)
	for page := first; ; {
		for _, row := range page.Rows {
			if row.Timestamp != want || row.Payload != pad {
				t.Fatalf("snapshot order, expected %d, got %d", want, row.Timestamp)
			}
			want--
		}
		if page.Next == nil {
			break
		}
		q.Cursor = page.Next
		page, err = s.History(q)
		check(t, err)
	}
	if want != 489 {
		t.Fatalf("missing rows, next expected %d", want)
	}
	q.Cursor = first.Start
	again, err := s.History(q)
	check(t, err)
	if !reflect.DeepEqual(again, first) {
		t.Fatal("snapshot changed during concurrent append")
	}
	q.Cursor = nil
	next, err := s.History(q)
	check(t, err)
	if next.Rows[0].Payload != "during query" {
		t.Fatal("new search should see new rows")
	}
	q.Cursor = first.Next
	if _, err := s.History(q); !errors.Is(err, errExpired) {
		t.Fatalf("stale cursor should fail, got %v", err)
	}
}

func TestLegacyFilesAndDamagedRecords(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "b-main", "%41", "%00", "%e6%b8%a9")
	check(t, os.MkdirAll(dir, 0700))
	name := filepath.Join(dir, "messages-1740000000000-fe646140-561c-4bfa-b2eb-6841f51fa2e0.jsonl")
	const row = `{"timestamp":42,"brokerId":"main","topic":"A//温","qos":2,"payload":"AP+A","encoding":"base64"}`
	original := row + "\r\n{}\r\n" + row + "\r\n" + `{"topic":`
	check(t, os.WriteFile(name, []byte(original), 0600))
	check(t, os.WriteFile(filepath.Join(root, settingsFile), []byte(`{"maxFileMiB":3,"retentionDays":0}`), 0600))
	s := openStore(t, root)
	info, err := s.Settings()
	check(t, err)
	if info.Location != root || info.Settings != (Settings{3, 500, 0}) {
		t.Fatalf("unexpected settings: %+v", info)
	}
	q := HistoryQuery{BrokerID: "main", Topic: "A//温", Limit: 1}
	first, err := s.History(q)
	check(t, err)
	if first.Skipped != 2 || first.Next == nil || len(first.Rows) != 1 ||
		first.Rows[0].Encoding != "base64" || first.Rows[0].Payload != "AP+A" {
		t.Fatalf("legacy page: %+v", first)
	}
	q.Cursor = first.Next
	second, err := s.History(q)
	check(t, err)
	if second.Next != nil || len(second.Rows) != 1 || second.Rows[0].ID == first.Rows[0].ID {
		t.Fatal("equal timestamps need stable position IDs")
	}
	check(t, s.Append([]Message{message(q.Topic, "new", 3)}))
	data, err := os.ReadFile(name)
	check(t, err)
	if string(data) != original {
		t.Fatal("interrupted segment was modified")
	}
	check(t, os.Remove(name))
	if _, err := s.History(q); !errors.Is(err, errExpired) {
		t.Fatalf("deleted segment should expire cursor, got %v", err)
	}
}

func TestSearchLargeRecordsAndTopics(t *testing.T) {
	s := openStore(t, t.TempDir())
	topics := []string{"a", "a/b", "A", "a/../b", "a/./b", "a/\\/b", "a/%00/b", "con", "温度", "/empty//", strings.Repeat("a/", 100), strings.Repeat("x", 160)}
	for _, topic := range topics {
		check(t, s.Append([]Message{message(topic, "value", 1)}))
	}
	matches, err := s.HistoryTopics("main", "")
	check(t, err)
	slices.Sort(topics)
	if !slices.Equal(matches, topics) {
		t.Fatalf("topic roundtrip: got %q, want %q", matches, topics)
	}
	matches, err = s.HistoryTopics("main", "EMPTY")
	check(t, err)
	if !slices.Equal(matches, []string{"/empty//"}) {
		t.Fatal(matches)
	}
	matches, err = s.HistoryTopics("other", "")
	check(t, err)
	if matches == nil || len(matches) != 0 {
		t.Fatalf("unexpected broker suggestions: %v", matches)
	}
	big := strings.Repeat("值\n\x00", 250000)
	check(t, s.Append([]Message{message("a", big, 2), message("a", "newer", 3)}))
	q := HistoryQuery{BrokerID: "main", Topic: "a", Limit: 10}
	for _, want := range []string{"newer", big, "value"} {
		page, err := s.History(q)
		check(t, err)
		if len(page.Rows) != 1 || page.Rows[0].Payload != want {
			t.Fatalf("history byte limit/UTF-8 mismatch: rows %d, skipped %d", len(page.Rows), page.Skipped)
		}
		q.Cursor = page.Next
	}
	if q.Cursor != nil {
		t.Fatal("unexpected empty page")
	}
}

func TestRetentionAndSettings(t *testing.T) {
	root := t.TempDir()
	s := openStore(t, root)
	check(t, s.Append([]Message{message("old", "1", 1), message("new", "2", 2)}))
	files, err := s.segments("b-main/old")
	check(t, err)
	old := filepath.Join(root, files[0].name)
	manual := filepath.Join(filepath.Dir(old), "manual.jsonl")
	check(t, os.WriteFile(manual, []byte("keep"), 0600))
	aged := time.Now().Add(-2 * day)
	for _, name := range []string{old, manual} {
		check(t, os.Chtimes(name, aged, aged))
	}
	check(t, s.Configure(Settings{2, 600, 0}))
	_, err = os.Stat(old)
	check(t, err)
	if err := s.Configure(Settings{2, 499, 1}); err == nil {
		t.Fatal("invalid settings accepted")
	}
	check(t, s.Configure(Settings{2, 600, 1}))
	if _, err := os.Stat(old); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("expired file retained: %v", err)
	}
	_, err = os.Stat(manual)
	check(t, err)
	page, err := s.Read(LogQuery{Limit: 50})
	check(t, err)
	if !page.Reset || len(page.Rows) != 1 || page.Rows[0].Topic != "new" {
		t.Fatalf("unexpected live view after expiry: %+v", page)
	}
	check(t, s.Close())
	s = openStore(t, root)
	info, err := s.Settings()
	check(t, err)
	if info.Settings != (Settings{2, 600, 1}) {
		t.Fatalf("settings did not survive restart: %+v", info)
	}
}

func TestLinksAndModes(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("requires symlink privileges and Unix permission bits")
	}
	root := t.TempDir()
	s := openStore(t, root)
	external := t.TempDir()
	check(t, os.Symlink(external, filepath.Join(root, "b-main")))
	if err := s.Append([]Message{message("temp", "x", 1)}); err == nil {
		t.Fatal("linked broker directory accepted")
	}
	check(t, os.Remove(filepath.Join(root, "b-main")))
	check(t, s.Append([]Message{message("temp", "x", 1)}))
	files, err := s.segments("b-main/temp")
	check(t, err)
	original := filepath.Join(root, files[0].name)
	info, err := os.Stat(original)
	check(t, err)
	if info.Mode().Perm() != 0600 {
		t.Fatalf("unsafe file permissions: %o", info.Mode().Perm())
	}
	check(t, os.Link(original, filepath.Join(external, "copy")))
	check(t, s.Append([]Message{message("temp", "y", 2)}))
	after, err := os.Stat(original)
	check(t, err)
	if info.Size() != after.Size() {
		t.Fatal("hard link modified")
	}
}

func TestConcurrentHistoryAndRecording(t *testing.T) {
	s := openStore(t, t.TempDir())
	var wg sync.WaitGroup
	for i := range 3 {
		wg.Go(func() {
			for j := range 50 {
				var err error
				switch i {
				case 0:
					err = s.Append([]Message{message("a", strings.Repeat("x", 1024), int64(j))})
				case 1:
					_, err = s.History(HistoryQuery{BrokerID: "main", Topic: "a", Limit: 10})
				case 2:
					_, err = s.HistoryTopics("main", "")
					s.CancelHistory()
				}
				if err != nil && !errors.Is(err, context.Canceled) {
					t.Error(err)
					return
				}
			}
		})
	}
	wg.Wait()
	page, err := s.Read(LogQuery{Limit: 100})
	check(t, err)
	if len(page.Rows) != 50 {
		t.Fatalf("lost rows: %d", len(page.Rows))
	}
}

func TestHistoryGuards(t *testing.T) {
	s := openStore(t, t.TempDir())
	q := HistoryQuery{BrokerID: "main", Topic: "a", Limit: 1}
	for _, invalid := range []HistoryQuery{
		{BrokerID: "main", Topic: "a/+", Limit: 1},
		{BrokerID: "main", Topic: "a", Limit: 101},
		{BrokerID: "main", Topic: "a", Limit: 10, From: new(int64(2)), To: new(int64(1))},
	} {
		if _, err := s.History(invalid); err == nil {
			t.Fatalf("invalid query accepted: %+v", invalid)
		}
	}
	check(t, s.Append([]Message{message("a", "one", 1), message("a", "two", 2)}))
	first, err := s.History(q)
	check(t, err)
	q.Cursor = first.Next
	q.BrokerID = "different"
	if _, err := s.History(q); !errors.Is(err, errExpired) {
		t.Fatalf("cross-broker cursor accepted: %v", err)
	}
	q.BrokerID = "main"
	snap, ctx, err := s.startSearch(q)
	check(t, err)
	s.CancelHistory()
	err = s.scan(ctx, snap.files[0], q.Cursor.End, q, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled scan should stop before touching the file: %v", err)
	}
}

func TestStartupRetention(t *testing.T) {
	dir := t.TempDir()
	s := openStore(t, dir)
	check(t, s.Append([]Message{message("a", "old", 1)}))
	files, err := s.segments("b-main/a")
	check(t, err)
	check(t, s.Close())
	name := filepath.Join(dir, files[0].name)
	aged := time.Now().Add(-8 * day)
	check(t, os.Chtimes(name, aged, aged))
	settings := filepath.Join(dir, settingsFile)
	check(t, os.WriteFile(settings, []byte(`{"maxFileMiB":1}`), 0600))
	if bad, err := Open(dir); err == nil {
		bad.Close()
		t.Fatal("missing retention accepted")
	}
	_, err = os.Stat(name)
	check(t, err)
	check(t, os.WriteFile(settings, []byte(`{"maxFileMiB":1,"retentionDays":7}`), 0600))
	openStore(t, dir)
	if _, err := os.Stat(name); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("startup cleanup left a stale file: %v", err)
	}
}
