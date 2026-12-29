package database

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// A restore is done in two halves: the copy is left waiting beside the database
// while the server runs, and takes its place when the server next starts, before
// anything opens it.
//
// It cannot be swapped while the database is open. SQLite pairs a database with
// its journal by name, so renaming the file alone leaves the journal of the old
// one to be applied to the new one, which undoes the restore, and takes away the
// old one without its latest work.

// pendingMark is what follows the database's own name in a copy waiting to take
// its place. The time it was asked for comes after.
const pendingMark = ".restore-"

const restoreStamp = "2006-01-02-150405"

// StageRestore leaves candidate waiting to replace the database at path, and
// drops any copy that was already waiting. It returns the name the current
// database will be kept under, beside it.
func StageRestore(path, candidate string, at time.Time) (string, error) {
	stamp := at.UTC().Format(restoreStamp)
	earlier, err := pendingRestores(path)
	if err != nil {
		return "", err
	}
	pending := path + pendingMark + stamp
	if err := os.Rename(candidate, pending); err != nil {
		return "", fmt.Errorf("staging the restore: %w", err)
	}
	for _, old := range earlier {
		if old == pending {
			continue
		}
		if err := os.Remove(old); err != nil {
			return "", fmt.Errorf("dropping the restore that was waiting: %w", err)
		}
	}
	return keptName(stamp), nil
}

// ApplyRestore puts a waiting copy in the place of the database, keeping what
// was there. It returns the path of the kept database, or "" when nothing was
// set aside. Only for a process that has not opened the database yet and is the
// one that serves it.
//
// Each step is a rename, and a start that was cut short in the middle carries on
// from where it was: the journal goes first, so that it is never left behind a
// database that has gone.
func ApplyRestore(path string) (string, error) {
	waiting, err := pendingRestores(path)
	if err != nil || len(waiting) == 0 {
		return "", err
	}
	pending := waiting[len(waiting)-1]
	stamp := pending[strings.LastIndex(pending, pendingMark)+len(pendingMark):]
	kept := filepath.Join(filepath.Dir(path), keptName(stamp))

	// Before it takes the place: a copy brings back every session it was taken
	// with, the ones closed since included. Cut short here, the next start does
	// it again.
	if err := forgetSignIns(pending); err != nil {
		return "", fmt.Errorf("ending the sign-ins the restored copy brings: %w", err)
	}

	present, err := exists(path)
	if err != nil {
		return "", err
	}
	if present {
		taken, err := exists(kept)
		if err != nil {
			return "", err
		}
		if taken {
			return "", fmt.Errorf("cannot keep the current database: %s already exists", kept)
		}
		if err := os.Rename(path+"-wal", kept+"-wal"); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return "", fmt.Errorf("keeping the journal: %w", err)
		}
		if err := os.Rename(path, kept); err != nil {
			return "", fmt.Errorf("keeping the current database: %w", err)
		}
	}
	// An index of the journal that has just gone.
	if err := os.Remove(path + "-shm"); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", fmt.Errorf("removing the old journal index: %w", err)
	}
	if err := os.Rename(pending, path); err != nil {
		return "", fmt.Errorf("putting the restored database in place: %w", err)
	}

	// So that the kept database is one file, which is what somebody will copy.
	// If it cannot be done the file and its journal are still both there.
	if err := fold(kept); err != nil {
		slog.Warn("the kept database still has its journal beside it: keep both files together",
			"database", kept, "error", err)
	}
	if !present {
		return "", nil
	}
	return kept, nil
}

func keptName(stamp string) string { return "lasthelp-replaced-" + stamp + ".db" }

// pendingRestores lists the copies waiting for the database at path, oldest first.
func pendingRestores(path string) ([]string, error) {
	dir := filepath.Dir(path)
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		// Opening the database is what says that its folder is missing.
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("looking for a restore to apply: %w", err)
	}
	prefix := filepath.Base(path) + pendingMark
	found := []string{}
	for _, entry := range entries {
		stamp, ok := strings.CutPrefix(entry.Name(), prefix)
		if !ok {
			continue
		}
		if _, err := time.Parse(restoreStamp, stamp); err != nil {
			continue
		}
		found = append(found, filepath.Join(dir, entry.Name()))
	}
	slices.Sort(found)
	return found, nil
}

func exists(path string) (bool, error) {
	_, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// forgetSignIns empties the tables of sessions and of sign-ins under way. A
// copy from an older version lacks some of them.
func forgetSignIns(path string) error {
	// Not a database: there is nothing in it to forget, and refusing here would
	// keep the server from starting.
	if !looksLikeSQLite(path) {
		return nil
	}
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(path))
	if err != nil {
		return err
	}
	for _, table := range []string{"session", "sign_in_challenge", "passkey_challenge"} {
		var present int
		if err = db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?`, table).Scan(&present); err != nil {
			break
		}
		if present == 0 {
			continue
		}
		if _, err = db.Exec(`DELETE FROM ` + table); err != nil {
			break
		}
	}
	return errors.Join(err, db.Close())
}

// looksLikeSQLite reads the sixteen bytes every SQLite database starts with.
func looksLikeSQLite(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer func() { _ = f.Close() }()
	header := make([]byte, 16)
	_, err = io.ReadFull(f, header)
	return err == nil && string(header) == "SQLite format 3\x00"
}

// fold writes what is in a database's journal into the database itself.
func fold(path string) error {
	if present, err := exists(path + "-wal"); err != nil || !present {
		return err
	}
	db, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		return err
	}
	_, err = db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
	return errors.Join(err, db.Close())
}
