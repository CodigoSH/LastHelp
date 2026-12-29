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

// A copy carries the sessions of the day it was taken, the ones closed since
// included, so restoring one signs everybody out.
func TestARestoredCopyBringsNoSignIns(t *testing.T) {
	dir := t.TempDir()
	path, candidate := filepath.Join(dir, "live.db"), filepath.Join(dir, "copy.db")
	for _, name := range []string{path, candidate} {
		db, err := Open(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, stmt := range []string{
			`INSERT INTO app_user (id, username, password_hash, created_at) VALUES (1, 'sam', 'x', 0)`,
			`INSERT INTO session (token_hash, user_id, expires_at, created_at, last_seen) VALUES ('h', 1, 99999999999, 0, 0)`,
			`INSERT INTO sign_in_challenge (token_hash, user_id, expires_at) VALUES ('h', 1, 99999999999)`,
		} {
			if _, err := db.Exec(stmt); err != nil {
				t.Fatal(err)
			}
		}
		if err := db.Close(); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := StageRestore(path, candidate, time.Unix(1_700_000_000, 0)); err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyRestore(path); err != nil {
		t.Fatal(err)
	}
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	var sessions, challenges, accounts int
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM session), (SELECT count(*) FROM sign_in_challenge),
		(SELECT count(*) FROM app_user)`).Scan(&sessions, &challenges, &accounts); err != nil {
		t.Fatal(err)
	}
	if sessions != 0 || challenges != 0 || accounts != 1 {
		t.Errorf("%d sessions, %d sign-ins and %d accounts came back", sessions, challenges, accounts)
	}
}
