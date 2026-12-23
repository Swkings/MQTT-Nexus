package desktop

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/Swkings/MQTT-Nexus/internal/mqttclient"
	"github.com/Swkings/MQTT-Nexus/internal/storage"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestDesktopLifecycle(t *testing.T) {
	dir := t.TempDir()
	open := func() *Service {
		service := New(dir, "")
		if err := service.ServiceStartup(t.Context(), application.ServiceOptions{}); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if err := service.ServiceShutdown(); err != nil {
				t.Error(err)
			}
		})
		return service
	}
	s := open()
	if err := s.SetPreferences(map[string]string{"mqtt_brokers": "[]"}); err != nil {
		t.Fatal(err)
	}
	settings := storage.Settings{MaxFileMiB: 3, MinMessages: 600, RetentionDays: 0}
	if err := s.Configure(settings); err != nil {
		t.Fatal(err)
	}
	record := storage.Message{Timestamp: 1, BrokerID: "local", Topic: "sensor/test", Payload: "data"}
	if err := s.messages.Append([]storage.Message{record}); err != nil {
		t.Fatal(err)
	}
	page, err := s.Read(storage.LogQuery{Limit: 5})
	if err != nil || len(page.Rows) != 1 {
		t.Fatal("live page", page, err)
	}

	// The WebView is reloaded without unmounting React.
	state, err := s.Initialize()
	if err != nil || state.Preferences["mqtt_brokers"] != "[]" {
		t.Fatal("reload", state, err)
	}
	page, err = s.Read(storage.LogQuery{Limit: 5})
	if err != nil || len(page.Rows) != 0 || !page.Reset {
		t.Fatal("stale live page", page, err)
	}
	if err := s.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	if err := s.Connect("session", "mqtt://127.0.0.1", mqttclient.Options{}); !errors.Is(err, os.ErrClosed) {
		t.Fatal("accepted a session after shutdown", err)
	}

	s = open()
	info, err := s.Settings()
	if err != nil || info.Settings != settings || info.Location != filepath.Join(dir, "messages") {
		t.Fatal("settings", info, err)
	}
	topics, err := s.HistoryTopics("local", "test")
	if err != nil || len(topics) != 1 || topics[0] != record.Topic {
		t.Fatal("topics", topics, err)
	}
	history, err := s.History(storage.HistoryQuery{BrokerID: "local", Topic: record.Topic, Limit: 10})
	if err != nil || len(history.Rows) != 1 || history.Rows[0].Message != record {
		t.Fatal("history", history, err)
	}
}

func TestDevelopmentBuildCannotInstallUpdates(t *testing.T) {
	s := New("", "")
	if update, err := s.CheckForUpdates(t.Context()); err != nil || update.Status != "unavailable" {
		t.Fatal(update, err)
	}
	if err := s.InstallUpdate(t.Context(), "2.0.0"); err == nil {
		t.Fatal("installed a version that was not offered")
	}
}
