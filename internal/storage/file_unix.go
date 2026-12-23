//go:build unix

package storage

import (
	"io/fs"
	"os"
	"syscall"
)

const fileFlags = syscall.O_NOFOLLOW | syscall.O_NONBLOCK

func linked(info fs.FileInfo) bool {
	return info.Sys().(*syscall.Stat_t).Nlink != 1
}

func singleLink(_ *os.File, info fs.FileInfo) bool {
	return !linked(info)
}
