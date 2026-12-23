// Package desktop binds the React workspace to the native MQTT and storage services.
package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/Swkings/MQTT-Nexus/internal/mqttclient"
	"github.com/Swkings/MQTT-Nexus/internal/profile"
	"github.com/Swkings/MQTT-Nexus/internal/storage"
	"github.com/Swkings/MQTT-Nexus/internal/updater"
	"github.com/wailsapp/wails/v3/pkg/application"
)

type Service struct {
	dir       string
	updates   *updater.Manager
	prefs     *profile.Preferences
	messages  *storage.Store
	client    *mqttclient.Client
	lifecycle sync.Mutex
	closed    bool
}

func New(dir, version string) *Service {
	return &Service{dir: dir, updates: updater.New(version)}
}

type SessionEvent struct {
	ID    string           `json:"id"`
	Event mqttclient.Event `json:"event"`
}

func (s *Service) ServiceStartup(context.Context, application.ServiceOptions) error {
	prefs, err := profile.Open(s.dir)
	if err != nil {
		return err
	}
	messages, err := storage.Open(filepath.Join(s.dir, "messages"))
	if err != nil {
		return err
	}
	s.prefs, s.messages = prefs, messages
	s.client = mqttclient.New(messages.Append, func(id string, event mqttclient.Event) {
		if event.Type == "error" {
			slog.Error("MQTT", "error", event.Message)
		}
		application.Get().Event.Emit("mqtt:event", SessionEvent{ID: id, Event: event})
	})
	return nil
}

func (s *Service) ServiceShutdown() error {
	s.updates.Close()
	s.lifecycle.Lock()
	defer s.lifecycle.Unlock()
	s.closed = true
	return errors.Join(s.client.Close(), s.messages.Close())
}

type InitialState struct {
	Platform    string            `json:"platform"`
	Preferences map[string]string `json:"preferences"`
}

// A WebView reload can skip React's effect cleanup. Drain the old session before
// returning the initial state to the new renderer.
func (s *Service) Initialize() (InitialState, error) {
	s.lifecycle.Lock()
	defer s.lifecycle.Unlock()
	if err := s.client.Close(); err != nil {
		return InitialState{}, err
	}
	s.messages.CancelHistory()
	if err := s.messages.Clear(); err != nil {
		return InitialState{}, err
	}
	return InitialState{Platform: runtime.GOOS, Preferences: s.prefs.Values()}, nil
}

func (s *Service) SetPreferences(changes map[string]string) error { return s.prefs.Set(changes) }

func (s *Service) Connect(id, url string, options mqttclient.Options) error {
	s.lifecycle.Lock()
	defer s.lifecycle.Unlock()
	if s.closed {
		return os.ErrClosed
	}
	return s.client.Connect(id, url, options)
}

func (s *Service) Execute(id string, command mqttclient.Command) error {
	return s.client.Execute(id, command)
}

func (s *Service) Disconnect(id string) error { return s.client.Disconnect(id) }

func (s *Service) Settings() (storage.SettingsInfo, error) { return s.messages.Settings() }

func (s *Service) Configure(value storage.Settings) error {
	if err := s.client.Flush(); err != nil {
		return err
	}
	return s.messages.Configure(value)
}

func (s *Service) Read(query storage.LogQuery) (storage.LogPage, error) {
	return s.messages.Read(query)
}

func (s *Service) Clear() error {
	if err := s.client.Flush(); err != nil {
		return err
	}
	return s.messages.Clear()
}

func (s *Service) History(query storage.HistoryQuery) (storage.HistoryPage, error) {
	if query.Cursor == nil {
		if err := s.client.Flush(); err != nil {
			return storage.HistoryPage{}, err
		}
	}
	return s.messages.History(query)
}

func (s *Service) HistoryTopics(brokerID, search string) ([]string, error) {
	return s.messages.HistoryTopics(brokerID, search)
}

func (s *Service) CancelHistory() { s.messages.CancelHistory() }

func (s *Service) OpenFolder() error {
	settings, err := s.messages.Settings()
	if err != nil {
		return err
	}
	return application.Get().Browser.OpenFile(settings.Location)
}

func (s *Service) ExportConfig(backup string) (bool, error) {
	if !json.Valid([]byte(backup)) {
		return false, errors.New("invalid configuration backup")
	}
	path, err := application.Get().Dialog.SaveFile().
		SetFilename("mqtt-nexus-config-"+time.Now().Format(time.DateOnly)+".json").
		AddFilter("JSON", "*.json").PromptForSingleSelection()
	if err != nil || path == "" {
		return false, err
	}
	if err := profile.WritePrivateFile(path, []byte(backup)); err != nil {
		return false, err
	}
	return true, nil
}

func (s *Service) CopyText(text string) error {
	if !application.Get().Clipboard.SetText(text) {
		return errors.New("failed to copy text")
	}
	return nil
}
