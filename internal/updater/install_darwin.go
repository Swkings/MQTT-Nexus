package updater

import (
	"archive/zip"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"golang.org/x/sys/unix"
)

const (
	bundleID       = "com.mqtt-nexus.app"
	localAttribute = "com.mqtt-nexus.local"
	macExecutable  = "Contents/MacOS/MQTT Nexus"
)

func platformTarget(version string) (target, error) {
	if runtime.GOARCH != "amd64" && runtime.GOARCH != "arm64" {
		return target{}, fmt.Errorf("unsupported macOS architecture %s", runtime.GOARCH)
	}
	exe, err := os.Executable()
	if err != nil {
		return target{}, err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return target{}, err
	}
	app := filepath.Dir(filepath.Dir(filepath.Dir(exe)))
	if !filepath.IsAbs(app) || filepath.Ext(app) != ".app" || exe != filepath.Join(app, macExecutable) {
		return target{}, errors.New("start MQTT Nexus from its installed .app bundle to update")
	}
	if err := checkBundleValue(app, "CFBundleIdentifier", bundleID); err != nil {
		return target{}, err
	}
	if err := unix.Access(filepath.Dir(app), unix.W_OK|unix.X_OK); err != nil {
		return target{}, fmt.Errorf("move MQTT Nexus to a writable Applications folder before updating: %w", err)
	}
	current, err := os.Stat(exe)
	if err != nil {
		return target{}, err
	}
	name := "MQTT-Nexus-" + version + "-darwin-" + runtime.GOARCH + ".zip"
	return target{name: name, install: func(path string) error {
		if !filepath.IsAbs(path) || filepath.Base(path) != name {
			return errors.New("unexpected macOS update path")
		}
		return replaceMacBundle(path, app, version, current)
	}}, nil
}

func checkBundleValue(app, key, expected string) error {
	plist := filepath.Join(app, "Contents", "Info.plist")
	value, err := exec.Command("/usr/bin/plutil", "-extract", key, "raw", "-o", "-", plist).Output()
	if err != nil || strings.TrimSpace(string(value)) != expected {
		return fmt.Errorf("expected %s %s in %s", key, expected, app)
	}
	return nil
}

func unpackBundle(path, stage string) error {
	archive, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer archive.Close()
	// This app only ships regular files. Exclude links and escaping paths
	// before letting ditto restore macOS metadata and executable permissions.
	var total uint64
	for _, file := range archive.File {
		if !fs.ValidPath(strings.TrimSuffix(file.Name, "/")) || (!file.Mode().IsRegular() && !file.Mode().IsDir()) {
			return errors.New("unexpected entry in macOS update archive")
		}
		if file.UncompressedSize64 > 512<<20-total {
			return errors.New("unpacked macOS update exceeds 512 MiB")
		}
		total += file.UncompressedSize64
	}
	if out, err := exec.Command("/usr/bin/ditto", "-x", "-k", path, stage).CombinedOutput(); err != nil {
		return fmt.Errorf("could not extract macOS update: %w %s", err, out)
	}
	return nil
}

// Local source builds originally stored the marker in signed Resources. Keep
// it on the bundle directory across upgrades without changing signed files.
func preserveLocalMarker(app, next string) error {
	value, err := os.ReadFile(filepath.Join(app, "Contents/Resources/mqtt-nexus-local.id"))
	if errors.Is(err, os.ErrNotExist) {
		value = make([]byte, len(bundleID))
		n, attrErr := unix.Getxattr(app, localAttribute, value)
		if errors.Is(attrErr, unix.ENOATTR) || errors.Is(attrErr, unix.ENOTSUP) {
			return nil
		}
		if attrErr != nil {
			return attrErr
		}
		value = value[:n]
	} else if err != nil {
		return err
	}
	if string(value) != bundleID {
		return errors.New("unexpected MQTT Nexus local installation marker")
	}
	return unix.Setxattr(next, localAttribute, value, 0)
}

func verifyBundleSignature(app, next string) error {
	// Current release builds are ad hoc signed. A Developer ID installation
	// must continue to come from the same Apple developer team.
	info, err := exec.Command("/usr/bin/codesign", "--display", "--verbose=4", app).CombinedOutput()
	if err != nil {
		return fmt.Errorf("cannot inspect the current macOS signing identity: %w", err)
	}
	requirement := `-R=identifier "` + bundleID + `"`
	for line := range strings.Lines(string(info)) {
		if team, ok := strings.CutPrefix(strings.TrimSpace(line), "TeamIdentifier="); ok && team != "not set" {
			requirement += ` and anchor apple generic and certificate leaf[subject.OU] = "` + team + `"`
			break
		}
	}
	out, err := exec.Command("/usr/bin/codesign", "--verify", "--strict", "--deep", requirement, next).CombinedOutput()
	if err != nil {
		return fmt.Errorf("macOS update signature verification failed: %w %s", err, out)
	}
	return nil
}

func replaceMacBundle(path, app, version string, current os.FileInfo) error {
	stage, err := os.MkdirTemp(filepath.Dir(app), ".mqtt-nexus-update-*")
	if err != nil {
		return fmt.Errorf("cannot stage the update beside %s: %w", app, err)
	}
	defer os.RemoveAll(stage)
	if err := unpackBundle(path, stage); err != nil {
		return err
	}
	next := filepath.Join(stage, "MQTT Nexus.app")
	for key, value := range map[string]string{
		"CFBundleIdentifier":         bundleID,
		"CFBundleExecutable":         "MQTT Nexus",
		"CFBundleShortVersionString": version,
	} {
		if err := checkBundleValue(next, key, value); err != nil {
			return err
		}
	}
	exe := filepath.Join(next, macExecutable)
	if info, err := os.Lstat(exe); err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0111 == 0 {
		return errors.New("missing executable in the macOS update bundle")
	}
	if err := verifyBinary(exe); err != nil {
		return err
	}
	if err := preserveLocalMarker(app, next); err != nil {
		return err
	}
	if err := verifyBundleSignature(app, next); err != nil {
		return err
	}
	latest, err := os.Lstat(filepath.Join(app, macExecutable))
	if err != nil || !os.SameFile(current, latest) {
		return errors.New("installation changed during download, restart MQTT Nexus and retry")
	}
	// Exchange the entire bundle atomically. On failure the running app stays
	// in place. On success the old bundle is now inside our staging directory.
	if err := unix.RenamexNp(next, app, unix.RENAME_SWAP); err != nil {
		return fmt.Errorf("cannot replace %s, check folder permissions: %w", app, err)
	}
	return nil
}
