package database

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func mode(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestOnlyTheOwnerCanReadTheDatabaseAndItsCopies(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("file modes are not the permissions there")
	}
	path := filepath.Join(t.TempDir(), "new.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	for _, name := range []string{path, path + "-wal", path + "-shm"} {
		if got := mode(t, name); got&0o077 != 0 {
			t.Errorf("%s was created %o", filepath.Base(name), got)
		}
	}

	copied := path + ".copy"
	if err := Snapshot(db, copied); err != nil {
		t.Fatal(err)
	}
	if got := mode(t, copied); got&0o077 != 0 {
		t.Errorf("a copy was created %o", got)
	}
}

func TestAnExistingReadableDatabaseIsClosedAndNeverOpenedUp(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("file modes are not the permissions there")
	}
	for before, after := range map[os.FileMode]os.FileMode{0o644: 0o600, 0o664: 0o600, 0o640: 0o640, 0o400: 0o400} {
		path := filepath.Join(t.TempDir(), "old.db")
		db, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
		// A write-ahead log left behind by a process that did not close.
		wal := path + "-wal"
		for _, name := range []string{path, wal} {
			if name == wal {
				if err := os.WriteFile(wal, nil, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.Chmod(name, before); err != nil {
				t.Fatal(err)
			}
		}
		keepPrivate(path)
		for _, name := range []string{path, wal} {
			if got := mode(t, name); got != after {
				t.Errorf("%o became %o, want %o", before, got, after)
			}
		}
	}
}
