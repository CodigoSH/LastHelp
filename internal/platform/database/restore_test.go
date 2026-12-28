package database

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func holds(t *testing.T, path, want string) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != want {
		t.Errorf("%s holds %q, want %q", filepath.Base(path), got, want)
	}
}

// Only the last copy asked for is applied: an earlier one still waiting is dropped.
func TestTheLastRestoreAskedForWins(t *testing.T) {
	dir := t.TempDir()
	db := filepath.Join(dir, "lasthelp.db")
	at := time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC)

	for i, content := range []string{"first", "second"} {
		upload := filepath.Join(dir, "upload")
		put(t, upload, content)
		if _, err := StageRestore(db, upload, at.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := ApplyRestore(db); err != nil {
		t.Fatal(err)
	}
	holds(t, db, "second")
	if waiting, err := pendingRestores(db); err != nil || len(waiting) != 0 {
		t.Errorf("still waiting: %v (%v)", waiting, err)
	}
}

// A start cut short after the database had been set aside carries on: the waiting copy takes the
// empty place and what was set aside is left as it was.
func TestARestoreCutShortCarriesOn(t *testing.T) {
	dir := t.TempDir()
	db := filepath.Join(dir, "lasthelp.db")
	kept := filepath.Join(dir, "lasthelp-replaced-2026-01-10-120000.db")
	put(t, kept, "previous")
	put(t, db+".restore-2026-01-10-120000", "copy")

	got, err := ApplyRestore(db)
	if err != nil {
		t.Fatal(err)
	}
	if got != "" {
		t.Errorf("said it kept %q on this start", got)
	}
	holds(t, db, "copy")
	holds(t, kept, "previous")
}

// What was set aside is never written over, not even by a database made in the meantime.
func TestARestoreDoesNotWriteOverWhatWasKept(t *testing.T) {
	dir := t.TempDir()
	db := filepath.Join(dir, "lasthelp.db")
	kept := filepath.Join(dir, "lasthelp-replaced-2026-01-10-120000.db")
	put(t, kept, "previous")
	put(t, db, "newer")
	put(t, db+".restore-2026-01-10-120000", "copy")

	if _, err := ApplyRestore(db); err == nil {
		t.Fatal("it applied the restore over a database already kept")
	}
	holds(t, kept, "previous")
	holds(t, db, "newer")
}
