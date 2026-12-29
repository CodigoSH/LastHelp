package database

import (
	"errors"
	"io/fs"
	"log/slog"
	"os"
)

// The database holds the password hashes, the forge tokens and what reporters
// wrote, and SQLite creates its files with whatever the process mask allows,
// which on most systems is readable by every account on the machine.

// keepPrivate makes a missing database one only its owner can read, before
// SQLite creates it, and closes an existing one to everybody else. It only ever
// narrows: a mode somebody set by hand that already shuts others out is left as
// it is. The -wal and -shm files follow the database, and the ones already
// there are closed with it.
func keepPrivate(path string) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	switch {
	case err == nil:
		_ = f.Close()
	case !errors.Is(err, fs.ErrExist):
		return // whatever is wrong, opening the database says it
	}
	for _, name := range []string{path, path + "-wal", path + "-shm"} {
		info, err := os.Stat(name)
		if err != nil || info.Mode().Perm()&0o007 == 0 {
			continue
		}
		if err := os.Chmod(name, 0o600); err != nil {
			slog.Warn("the database is readable by other accounts and could not be closed", "file", name, "error", err)
		}
	}
}
