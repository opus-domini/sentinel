//go:build linux || darwin

package services

import "syscall"

func collectDiskUsage(path string) diskSample {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return diskSample{}
	}
	// Total = blocks * block size, Available = free blocks available to unprivileged users.
	bsize := uint64(stat.Bsize)
	total := int64(stat.Blocks * bsize)
	free := int64(stat.Bavail * bsize)
	used := total - free
	if used < 0 {
		used = 0
	}
	inodesTotal := int64(stat.Files)
	inodesFree := int64(stat.Ffree)
	inodesUsed := inodesTotal - inodesFree
	if inodesUsed < 0 {
		inodesUsed = 0
	}
	return diskSample{
		usedBytes:   used,
		totalBytes:  total,
		freeBytes:   free,
		inodesUsed:  inodesUsed,
		inodesTotal: inodesTotal,
	}
}
