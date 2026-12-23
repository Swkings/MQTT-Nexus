// Package updater installs verified assets from the project's stable GitHub releases.
package updater

import (
	"context"
	"crypto/sha256"
	"debug/buildinfo"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"golang.org/x/mod/semver"
)

const (
	repository  = "Swkings/MQTT-Nexus"
	releaseAPI  = "https://api.github.com/repos/" + repository + "/releases/latest"
	maxDownload = 256 << 20
)

type Update struct {
	Status  string `json:"status"`
	Current string `json:"current"`
	Version string `json:"version,omitempty"`
	Size    int64  `json:"size,omitempty"`
	Message string `json:"message,omitempty"`
}

type Progress struct {
	Phase    string `json:"phase"`
	Received int64  `json:"received"`
	Total    int64  `json:"total"`
}

type target struct {
	name    string
	install func(path string) error
}

// Reject a valid download packaged for another program or architecture.
func verifyBinary(path string) error {
	info, err := buildinfo.ReadFile(path)
	if err != nil || info.Path != "github.com/"+repository {
		return errors.New("expected an MQTT Nexus executable")
	}
	var platform, arch string
	for _, setting := range info.Settings {
		switch setting.Key {
		case "GOOS":
			platform = setting.Value
		case "GOARCH":
			arch = setting.Value
		}
	}
	if platform != runtime.GOOS || arch != runtime.GOARCH {
		return errors.New("the update is for a different operating system or architecture")
	}
	return nil
}

// Keep the destination, URL and digest on the native side. The WebView can
// only accept a version that was offered by the most recent successful check.
type offer struct {
	target
	version, url, digest string
	size                 int64
}

type Manager struct {
	current      string
	client       http.Client
	selectTarget func(string) (target, error)
	ctx          context.Context
	cancel       context.CancelFunc
	mu           sync.Mutex
	pending      *offer
	installed    string
}

func New(version string) *Manager {
	ctx, cancel := context.WithCancel(context.Background())
	return &Manager{
		current: version, selectTarget: platformTarget, ctx: ctx, cancel: cancel,
		client: http.Client{CheckRedirect: checkRedirect},
	}
}

// Stop downloads on quit, but let an installation already replacing files finish.
func (m *Manager) Close() {
	m.cancel()
	m.mu.Lock()
	m.mu.Unlock()
}

func checkRedirect(req *http.Request, via []*http.Request) error {
	if len(via) < 5 && req.URL.Scheme == "https" && req.URL.User == nil {
		switch req.URL.Host {
		case "api.github.com", "github.com", "release-assets.githubusercontent.com",
			"objects.githubusercontent.com", "github-releases.githubusercontent.com":
			return nil
		}
	}
	return errors.New("unexpected redirect while updating MQTT Nexus")
}

func (m *Manager) get(ctx context.Context, url string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MQTT-Nexus/"+m.current)
	req.Header.Set("Accept-Encoding", "identity")
	if url == releaseAPI {
		req.Header.Set("Accept", "application/vnd.github+json")
	}
	res, err := m.client.Do(req)
	if err != nil {
		// Avoid exposing signed redirect URLs in errors shown in the UI.
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, errors.New("could not reach GitHub. Check your network connection and try again")
	}
	if res.StatusCode != http.StatusOK {
		res.Body.Close()
		return nil, fmt.Errorf("GitHub returned HTTP %d while updating MQTT Nexus", res.StatusCode)
	}
	return res, nil
}

var errBusy = errors.New("another update operation is in progress")

func (m *Manager) Check(ctx context.Context) (Update, error) {
	if !m.mu.TryLock() {
		return Update{}, errBusy
	}
	defer m.mu.Unlock()
	if err := m.ctx.Err(); err != nil {
		return Update{}, err
	}
	m.pending = nil
	result := Update{Status: "unavailable", Current: m.current}
	if m.installed != "" {
		result.Status, result.Version = "installed", m.installed
		return result, nil
	}
	if m.current == "" {
		result.Message = "Update checks are available in installed desktop builds."
		return result, nil
	}
	if !semver.IsValid("v" + m.current) {
		return Update{}, errors.New("invalid installed version")
	}

	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	stop := context.AfterFunc(m.ctx, cancel)
	defer stop()
	res, err := m.get(ctx, releaseAPI)
	if err != nil {
		return Update{}, err
	}
	defer res.Body.Close()
	var release struct {
		Tag        string `json:"tag_name"`
		Draft      bool   `json:"draft"`
		Prerelease bool   `json:"prerelease"`
		Assets     []struct {
			Name   string `json:"name"`
			Size   int64  `json:"size"`
			Digest string `json:"digest"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&release); err != nil {
		return Update{}, errors.New("invalid GitHub release data")
	}
	version := strings.TrimPrefix(release.Tag, "v")
	if strings.HasPrefix(release.Tag, "V") {
		version = release.Tag[1:]
	}
	if !semver.IsValid("v" + version) {
		return Update{}, errors.New("invalid release version")
	}
	if semver.Compare("v"+version, "v"+m.current) <= 0 {
		result.Status = "current"
		return result, nil
	}
	if release.Draft || release.Prerelease || semver.Prerelease("v"+version) != "" {
		return Update{}, errors.New("expected a stable GitHub release")
	}
	result.Version = version
	t, err := m.selectTarget(version)
	if err != nil {
		result.Message = err.Error()
		return result, nil
	}
	for _, a := range release.Assets {
		if a.Name != t.name {
			continue
		}
		digest, ok := strings.CutPrefix(a.Digest, "sha256:")
		sum, err := hex.DecodeString(digest)
		if !ok || err != nil || len(sum) != sha256.Size || a.Size <= 0 || a.Size > maxDownload {
			return Update{}, errors.New("the update is missing a valid size or SHA-256 checksum")
		}
		m.pending = &offer{
			target: t, version: version, size: a.Size, digest: strings.ToLower(digest),
			url: "https://github.com/" + repository + "/releases/download/" + release.Tag + "/" + t.name,
		}
		result.Status, result.Size = "available", a.Size
		return result, nil
	}
	result.Message = fmt.Sprintf("Release %s does not include %s. Check again after the package is published.", version, t.name)
	return result, nil
}

func (m *Manager) Install(ctx context.Context, version string, emit func(Progress)) error {
	if !m.mu.TryLock() {
		return errBusy
	}
	defer m.mu.Unlock()
	if err := m.ctx.Err(); err != nil {
		return err
	}
	update := m.pending
	if update == nil || update.version != version {
		return errors.New("check for updates again before installing")
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	stop := context.AfterFunc(m.ctx, cancel)
	defer stop()
	dir, err := os.MkdirTemp("", "mqtt-nexus-update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, update.name)
	emit(Progress{Phase: "downloading", Total: update.size})
	res, err := m.get(ctx, update.url)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.ContentLength >= 0 && res.ContentLength != update.size {
		return errors.New("unexpected update download size")
	}
	if err := update.download(path, res.Body, emit); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	emit(Progress{Phase: "installing", Received: update.size, Total: update.size})
	if err := update.install(path); err != nil {
		return fmt.Errorf("could not install MQTT Nexus %s: %w", version, err)
	}
	m.pending = nil
	m.installed = version
	return nil
}

func (u *offer) download(path string, body io.Reader, emit func(Progress)) error {
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	hash := sha256.New()
	progress := &counter{total: u.size, emit: emit}
	n, err := io.Copy(io.MultiWriter(file, hash, progress), io.LimitReader(body, u.size+1))
	closeErr := file.Close()
	if err != nil {
		return fmt.Errorf("update download failed: %w", err)
	}
	if closeErr != nil {
		return closeErr
	}
	if n != u.size {
		return errors.New("unexpected update download size")
	}
	emit(Progress{Phase: "verifying", Received: n, Total: n})
	if hex.EncodeToString(hash.Sum(nil)) != u.digest {
		return errors.New("update checksum mismatch. No files were installed")
	}
	return nil
}

type counter struct {
	total, received int64
	last            time.Time
	emit            func(Progress)
}

func (c *counter) Write(data []byte) (int, error) {
	c.received += int64(len(data))
	if time.Since(c.last) >= 100*time.Millisecond || c.received == c.total {
		c.last = time.Now()
		c.emit(Progress{Phase: "downloading", Received: min(c.received, c.total), Total: c.total})
	}
	return len(data), nil
}
