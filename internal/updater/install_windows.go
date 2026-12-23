package updater

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func platformTarget(version string) (target, error) {
	if runtime.GOARCH != "amd64" && runtime.GOARCH != "arm64" {
		return target{}, fmt.Errorf("unsupported Windows architecture %s", runtime.GOARCH)
	}
	exe, err := os.Executable()
	if err != nil {
		return target{}, err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return target{}, err
	}
	if !filepath.IsAbs(exe) || !strings.EqualFold(filepath.Ext(exe), ".exe") {
		return target{}, errors.New("cannot identify the running MQTT Nexus executable")
	}
	// Stat an open handle to capture the Windows file ID before the download.
	f, err := os.Open(exe)
	if err != nil {
		return target{}, err
	}
	defer f.Close()
	current, err := f.Stat()
	if err != nil {
		return target{}, err
	}
	name := "MQTT-Nexus-Portable-" + version + "-" + runtime.GOARCH + ".exe"
	return target{name: name, install: func(path string) error {
		if !filepath.IsAbs(path) || filepath.Base(path) != name {
			return errors.New("unexpected Windows update path")
		}
		if err := replaceWindowsBinary(path, exe, current); err != nil {
			return err
		}
		updateRegistration(exe, version)
		return nil
	}}, nil
}

func replaceWindowsBinary(path, exe string, current os.FileInfo) error {
	src, err := os.Open(path)
	if err != nil {
		return err
	}
	defer src.Close()
	staged, err := os.CreateTemp(filepath.Dir(exe), ".mqtt-nexus-update-*.tmp")
	if err != nil {
		return fmt.Errorf("cannot stage the update beside %s: %w", exe, err)
	}
	defer os.Remove(staged.Name())
	defer staged.Close()
	if _, err := io.Copy(staged, src); err != nil {
		return err
	}
	if err := staged.Sync(); err != nil {
		return err
	}
	if err := staged.Close(); err != nil {
		return err
	}
	if err := verifyBinary(staged.Name()); err != nil {
		return err
	}
	latest, err := os.Lstat(exe)
	if err != nil || !latest.Mode().IsRegular() || !os.SameFile(current, latest) {
		return errors.New("installation changed during download, restart MQTT Nexus and retry")
	}
	return swapWindowsBinary(exe, staged.Name())
}

// A running Windows executable can be renamed but cannot be overwritten.
// Never overwrite another file if the destination changes between steps.
func swapWindowsBinary(exe, staged string) error {
	backup := staged + ".previous"
	if err := moveWindowsFile(exe, backup); err != nil {
		return fmt.Errorf("cannot move the running executable aside: %w", err)
	}
	if err := moveWindowsFile(staged, exe); err != nil {
		if restoreErr := moveWindowsFile(backup, exe); restoreErr != nil {
			return fmt.Errorf("replacement failed (%v), restore %s manually: %w", err, backup, restoreErr)
		}
		return fmt.Errorf("original executable restored: %w", err)
	}
	if err := os.Remove(backup); err != nil {
		// The original image can remain locked until the user quits.
		slog.Warn("Previous executable can be removed after exit", "path", backup, "error", err)
	}
	return nil
}

func moveWindowsFile(from, to string) error {
	src, err := windows.UTF16PtrFromString(from)
	if err != nil {
		return err
	}
	dst, err := windows.UTF16PtrFromString(to)
	if err != nil {
		return err
	}
	return windows.MoveFileEx(src, dst, windows.MOVEFILE_WRITE_THROUGH)
}

// The NSIS install, a task install and portable copies can coexist. Only
// refresh the uninstall entry pointing to this exact NSIS executable.
func updateRegistration(exe, version string) {
	if !strings.EqualFold(filepath.Base(exe), "mqtt-nexus.exe") {
		return
	}
	const uninstall = `Software\Microsoft\Windows\CurrentVersion\Uninstall\MQTT Nexus`
	key, err := registry.OpenKey(registry.CURRENT_USER, uninstall, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_32KEY)
	if err != nil {
		return
	}
	defer key.Close()
	icon, _, err := key.GetStringValue("DisplayIcon")
	if err != nil || !strings.EqualFold(filepath.Clean(icon), exe) {
		return
	}
	uninstaller, _, err := key.GetStringValue("UninstallString")
	if err != nil || !strings.EqualFold(uninstaller, `"`+filepath.Join(filepath.Dir(exe), "Uninstall.exe")+`"`) {
		return
	}
	if err := key.SetStringValue("DisplayVersion", version); err != nil {
		slog.Warn("Could not update the Windows uninstall entry", "error", err)
	}
}
