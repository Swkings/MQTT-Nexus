package updater

import (
	"compress/gzip"
	"debug/elf"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

const linuxPackageBinary = "/usr/bin/mqtt-nexus"

func platformTarget(version string) (target, error) {
	exe, err := os.Executable()
	if err != nil {
		return target{}, err
	}
	// os.Executable strips the kernel's " (deleted)" suffix. If an external
	// installer already swapped the executable, its path may name a newer build.
	running, err := os.Stat("/proc/self/exe")
	if err != nil {
		return target{}, err
	}
	if current, err := os.Lstat(exe); err != nil || !os.SameFile(running, current) {
		return target{}, errors.New("installation changed, restart MQTT Nexus before updating")
	}
	return linuxTarget(version, exe, os.Getenv("APPIMAGE"), os.Getenv("APPDIR"))
}

func linuxTarget(version, executable, appImage, appDir string) (target, error) {
	if runtime.GOARCH != "amd64" && runtime.GOARCH != "arm64" {
		return target{}, fmt.Errorf("unsupported Linux architecture %s", runtime.GOARCH)
	}
	stem := "MQTT-Nexus-" + version + "-linux-" + runtime.GOARCH
	if executable == linuxPackageBinary {
		return linuxPackageTarget(stem, runLinuxCommand)
	}

	dest, name := executable, stem+".gz"
	image := appImage != ""
	if image {
		// APPIMAGE may be inherited from a different application that launched us.
		if !filepath.IsAbs(appDir) || executable != filepath.Join(appDir, "usr", "bin", "mqtt-nexus") {
			return target{}, errors.New("cannot identify the running MQTT Nexus AppImage")
		}
		dest, name = appImage, stem+".AppImage"
	}
	current, err := os.Lstat(dest)
	if err != nil {
		return target{}, err
	}
	if !filepath.IsAbs(dest) || !current.Mode().IsRegular() || current.Mode().Perm()&0111 == 0 {
		return target{}, fmt.Errorf("invalid update destination %s", dest)
	}
	if image {
		f, err := os.Open(dest)
		if err != nil {
			return target{}, err
		}
		defer f.Close()
		if err := verifyAppImage(f); err != nil {
			return target{}, fmt.Errorf("invalid current AppImage: %w", err)
		}
	}
	return target{name: name, install: func(path string) error {
		if !filepath.IsAbs(path) || filepath.Base(path) != name {
			return errors.New("unexpected Linux update path")
		}
		return replaceLinuxBinary(path, dest, current, image)
	}}, nil
}

func replaceLinuxBinary(path, dest string, current os.FileInfo, image bool) error {
	src, err := os.Open(path)
	if err != nil {
		return err
	}
	defer src.Close()
	var data io.Reader = src
	if !image {
		gz, err := gzip.NewReader(src)
		if err != nil {
			return err
		}
		defer gz.Close()
		data = gz
	}

	// Stage on the same filesystem. The running process keeps its original inode
	// while existing command symlinks resolve to the new one on the next launch.
	tmp, err := os.CreateTemp(filepath.Dir(dest), ".mqtt-nexus-update-*")
	if err != nil {
		return fmt.Errorf("cannot stage the update beside %s: %w", dest, err)
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	const maxSize = 512 << 20
	n, err := io.Copy(tmp, io.LimitReader(data, maxSize+1))
	if err != nil {
		return err
	}
	if n > maxSize {
		return errors.New("unpacked Linux update exceeds 512 MiB")
	}
	if image {
		err = verifyAppImage(tmp)
	} else {
		err = verifyBinary(tmp.Name())
	}
	if err != nil {
		return err
	}
	if err := tmp.Chmod(current.Mode().Perm()); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	latest, err := os.Lstat(dest)
	if err != nil || !os.SameFile(current, latest) {
		return errors.New("installation changed during download, restart MQTT Nexus and retry")
	}
	return os.Rename(tmp.Name(), dest)
}

func verifyAppImage(f *os.File) error {
	binary, err := elf.NewFile(f)
	if err != nil {
		return fmt.Errorf("invalid Linux executable: %w", err)
	}
	machine := elf.EM_X86_64
	if runtime.GOARCH == "arm64" {
		machine = elf.EM_AARCH64
	}
	if binary.Class != elf.ELFCLASS64 || binary.Data != elf.ELFDATA2LSB || binary.Machine != machine ||
		(binary.Type != elf.ET_EXEC && binary.Type != elf.ET_DYN) || binary.Entry == 0 {
		return fmt.Errorf("expected a Linux %s executable", runtime.GOARCH)
	}
	var signature [3]byte
	if _, err := f.ReadAt(signature[:], 8); err != nil {
		return err
	}
	if signature != [3]byte{'A', 'I', 2} {
		return errors.New("expected a type 2 AppImage")
	}
	return nil
}

func runLinuxCommand(program string, args ...string) (string, error) {
	output, err := exec.Command(program, args...).CombinedOutput()
	return strings.TrimSpace(string(output)), err
}

func linuxPackageTarget(stem string, run func(string, ...string) (string, error)) (target, error) {
	// Some distributions have both tools installed. Check who owns this exact path.
	deb, err := run("/usr/bin/dpkg-query", "-S", linuxPackageBinary)
	owner, file, _ := strings.Cut(deb, ": ")
	pkg, _, _ := strings.Cut(owner, ":")
	var name, tool, flag string
	if err == nil && pkg == "mqtt-nexus" && file == linuxPackageBinary {
		name, tool, flag = stem+".deb", "/usr/bin/dpkg", "-i"
	} else {
		rpm, err := run("/usr/bin/rpm", "-q", "--queryformat", "%{NAME}", "-f", linuxPackageBinary)
		if err != nil || rpm != "mqtt-nexus" {
			return target{}, errors.New("cannot determine the DEB or RPM package owning /usr/bin/mqtt-nexus")
		}
		name, tool, flag = stem+".rpm", "/usr/bin/rpm", "-U"
	}
	return target{name: name, install: func(path string) error {
		if !filepath.IsAbs(path) || filepath.Base(path) != name {
			return errors.New("unexpected Linux package path")
		}
		out, err := run("/usr/bin/pkexec", tool, flag, path)
		if err != nil {
			return fmt.Errorf("system package installation with pkexec failed: %w %s", err, out)
		}
		return nil
	}}, nil
}
