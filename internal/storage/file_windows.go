package storage

import (
	"io/fs"
	"os"
	"syscall"
)

const fileFlags = 0

// Windows only exposes the link count on an open handle.
func linked(fs.FileInfo) bool {
	return false
}

func singleLink(f *os.File, _ fs.FileInfo) bool {
	var info syscall.ByHandleFileInformation
	return syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info) == nil && info.NumberOfLinks == 1
}
