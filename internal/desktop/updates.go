package desktop

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"golang.org/x/mod/semver"
)

type Update struct {
	Status  string `json:"status"`
	Version string `json:"version,omitempty"`
	Message string `json:"message,omitempty"`
}

const releaseAPI = "https://api.github.com/repos/Swkings/MQTT-Nexus/releases/latest"
const releases = "https://github.com/Swkings/MQTT-Nexus/releases/latest"

func (s *Service) CheckForUpdates(ctx context.Context) (Update, error) {
	if s.local {
		return Update{Status: "unavailable", Message: "Update this local build with task update:app in the project directory."}, nil
	}
	if s.version == "" {
		return Update{Status: "unavailable", Message: "Update checks are available in packaged desktop builds."}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	result, err := latestRelease(ctx, releaseAPI, s.version)
	if err == nil && result.Status == "manual" {
		err = application.Get().Browser.OpenURL(releases)
	}
	return result, err
}

func latestRelease(ctx context.Context, endpoint, current string) (Update, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return Update{}, err
	}
	request.Header.Set("Accept", "application/vnd.github+json")
	request.Header.Set("User-Agent", "MQTT-Nexus")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return Update{}, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return Update{}, fmt.Errorf("GitHub returned HTTP %d while checking for updates", response.StatusCode)
	}
	var release struct {
		Tag string `json:"tag_name"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&release); err != nil {
		return Update{}, err
	}
	latest := strings.TrimPrefix(strings.TrimPrefix(release.Tag, "v"), "V")
	if !semver.IsValid("v"+latest) || !semver.IsValid("v"+current) {
		return Update{}, errors.New("invalid release version")
	}
	if semver.Compare("v"+latest, "v"+current) > 0 {
		return Update{Status: "manual", Version: latest}, nil
	}
	return Update{Status: "current", Version: current}, nil
}
