package updater

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

// Route the real release and asset requests to a test server without exposing
// any server, file or destination overrides through the desktop bridge.
func testManager(t *testing.T, handler http.HandlerFunc) *Manager {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	m := New("1.3.0")
	t.Cleanup(m.Close)
	m.client.Transport = transportFunc(func(req *http.Request) (*http.Response, error) {
		if req.URL.Scheme != "https" || req.Header.Get("Accept-Encoding") != "identity" {
			t.Errorf("unexpected request %v", req)
		}
		cloned := req.Clone(req.Context())
		cloned.URL.Scheme, cloned.URL.Host = "http", server.Listener.Addr().String()
		return http.DefaultTransport.RoundTrip(cloned)
	})
	m.selectTarget = func(version string) (target, error) {
		return target{name: "package-" + version, install: func(string) error {
			t.Fatal("unexpected installation")
			return nil
		}}, nil
	}
	return m
}

func TestCheckReleases(t *testing.T) {
	for _, tc := range []struct{ tag, status string }{
		{"1.3.0", "current"}, {"V1.3.0-rc.1", "current"}, {"v1.2.9", "current"},
		{"v1.10.0", "unavailable"}, {"2.0.0", "unavailable"},
		{"v2.0.0-beta", ""}, {"v2.0.0/other", ""}, {"bad", ""},
	} {
		t.Run(tc.tag, func(t *testing.T) {
			m := testManager(t, func(w http.ResponseWriter, r *http.Request) {
				if "https://"+r.Host+r.URL.Path != releaseAPI {
					t.Errorf("unexpected release request %s %s", r.Host, r.URL)
				}
				fmt.Fprintf(w, `{"tag_name":%q,"assets":[{"name":"wrong-architecture"}]}`, tc.tag)
			})
			result, err := m.Check(t.Context())
			if (err != nil) != (tc.status == "") || result.Status != tc.status {
				t.Fatal(result, err)
			}
			if m.pending != nil {
				t.Fatal("offered an incompatible update")
			}
		})
	}
}

func releaseData(content string) string {
	return fmt.Sprintf(`{"tag_name":"v2.0.0","assets":[
		{"name":"package-2.0.0","size":%d,"digest":"sha256:%x","browser_download_url":"https://invalid.example/other"}
	]}`, len(content), sha256.Sum256([]byte(content)))
}

func TestVerifiedUpdate(t *testing.T) {
	const content = "new build"
	m := testManager(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.Host + r.URL.Path {
		case "api.github.com/repos/Swkings/MQTT-Nexus/releases/latest":
			io.WriteString(w, releaseData(content))
		case "github.com/Swkings/MQTT-Nexus/releases/download/v2.0.0/package-2.0.0":
			io.WriteString(w, content)
		default:
			t.Errorf("unexpected request %s %s", r.Host, r.URL)
			w.WriteHeader(http.StatusNotFound)
		}
	})
	var downloaded string
	m.selectTarget = func(version string) (target, error) {
		return target{name: "package-" + version, install: func(path string) error {
			data, err := os.ReadFile(path)
			if err != nil || string(data) != content || filepath.Base(path) != "package-2.0.0" {
				t.Fatal("bad download", string(data), err)
			}
			downloaded = path
			return nil
		}}, nil
	}
	result, err := m.Check(t.Context())
	if err != nil || result.Status != "available" || result.Current != "1.3.0" || result.Version != "2.0.0" || result.Size != int64(len(content)) {
		t.Fatal(result, err)
	}
	if err := m.Install(t.Context(), "2.1.0", nil); err == nil {
		t.Fatal("accepted an unchecked version")
	}
	var phases []string
	err = m.Install(t.Context(), result.Version, func(p Progress) {
		phases = append(phases, p.Phase)
		if p.Total != result.Size || p.Received > p.Total {
			t.Fatal("invalid progress", p)
		}
	})
	if err != nil || !slices.Equal(slices.Compact(phases), []string{"downloading", "verifying", "installing"}) {
		t.Fatal(err, phases)
	}
	if _, err := os.Stat(downloaded); downloaded == "" || !os.IsNotExist(err) {
		t.Fatal("expected a cleaned up installation", downloaded, err)
	}
	if result, err := m.Check(t.Context()); err != nil || result.Status != "installed" || result.Version != "2.0.0" {
		t.Fatal(result, err)
	}
	if err := m.Install(t.Context(), "2.0.0", nil); err == nil {
		t.Fatal("duplicate installation")
	}
}

func TestRejectUnverifiedUpdate(t *testing.T) {
	for _, tc := range []struct{ name, metadata, content, message string }{
		{"invalid checksum", strings.Replace(releaseData("valid"), "sha256:", "", 1), "", "checksum"},
		{"oversized", strings.Replace(releaseData("valid"), `"size":5`, `"size":999999999`, 1), "", "size"},
		{"draft", strings.Replace(releaseData("valid"), "{", `{"draft":true,`, 1), "", "stable"},
		{"corrupt", releaseData("valid"), "wrong", "checksum"},
		{"short", releaseData("valid"), "v", "size"},
		{"long", releaseData("valid"), "valid more", "size"},
		{"HTTP failure", "", "", "HTTP 403"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := testManager(t, func(w http.ResponseWriter, r *http.Request) {
				if tc.metadata == "" {
					w.WriteHeader(http.StatusForbidden)
				} else if r.Host == "api.github.com" {
					io.WriteString(w, tc.metadata)
				} else {
					w.(http.Flusher).Flush() // exercise chunked downloads without Content-Length
					io.WriteString(w, tc.content)
				}
			})
			result, err := m.Check(t.Context())
			if err == nil {
				err = m.Install(t.Context(), result.Version, func(Progress) {})
			}
			if err == nil || !strings.Contains(err.Error(), tc.message) {
				t.Fatal("expected failure containing", tc.message, result, err)
			}
		})
	}
}

func TestStopDownloadOnExit(t *testing.T) {
	started := make(chan struct{})
	m := testManager(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Host == "api.github.com" {
			io.WriteString(w, releaseData("valid"))
			return
		}
		close(started)
		<-r.Context().Done()
	})
	result, err := m.Check(t.Context())
	if err != nil || result.Status != "available" {
		t.Fatal(result, err)
	}
	done := make(chan error, 1)
	go func() { done <- m.Install(t.Context(), result.Version, func(Progress) {}) }()
	<-started
	if err := m.Install(t.Context(), result.Version, nil); !errors.Is(err, errBusy) {
		t.Fatal("duplicate install", err)
	}
	m.Close()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestUpdateRedirects(t *testing.T) {
	for _, url := range []string{
		"https://release-assets.githubusercontent.com/files/1", "http://github.com/file",
		"https://github.com.example.org/file", "https://user@github.com/file", "https://127.0.0.1/file",
	} {
		req, _ := http.NewRequest(http.MethodGet, url, nil)
		if allowed := checkRedirect(req, nil) == nil; allowed != (req.URL.Host == "release-assets.githubusercontent.com") {
			t.Fatal("unexpected redirect decision", url)
		}
	}
}
