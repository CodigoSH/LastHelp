package web

import (
	"bytes"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

func TestAFullDiskIsToldApart(t *testing.T) {
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "small.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`PRAGMA max_page_count = 4; CREATE TABLE t (b BLOB)`); err != nil {
		t.Fatal(err)
	}
	_, full := db.Exec(`INSERT INTO t VALUES (zeroblob(100000))`)
	if !diskFull(full) {
		t.Errorf("SQLite out of room read as something else: %v", full)
	}
	if !diskFull(fmt.Errorf("writing: %w", syscall.ENOSPC)) {
		t.Error("the system out of room read as something else")
	}
	if diskFull(nil) || diskFull(errors.New("permission denied")) {
		t.Error("another failure was called a full disk")
	}
}

func TestOneCopyAtATime(t *testing.T) {
	admin, srv := newPushInstance(t)
	admin.claim()

	srv.copies.Lock()
	for _, path := range []string{"/api/backup", "/api/restore"} {
		res := admin.do(http.MethodPost, path, nil)
		if key := decode(t, res)["error"]; res.StatusCode != http.StatusConflict || key != "error.copy_busy" {
			t.Errorf("%s during another copy answered %d %v", path, res.StatusCode, key)
		}
	}
	srv.copies.Unlock()

	if got := statusOf(admin, http.MethodPost, "/api/backup", nil); got != http.StatusOK {
		t.Errorf("a copy after the other one ended answered %d", got)
	}
}

// sendRestore uploads a file to be restored, as the panel does.
func sendRestore(t *testing.T, admin *instance, content []byte, passphrase ...string) (int, any) {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("backup", "copy.db")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatal(err)
	}
	for _, one := range passphrase {
		if err := form.WriteField("password", one); err != nil {
			t.Fatal(err)
		}
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodPost, admin.server.URL+"/api/restore", &body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	req.Header.Set("X-CSRF-Token", admin.csrf())
	req.Header.Set(PasswordHeader, url.PathEscape(admin.password))
	res, err := admin.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, decode(t, res)["error"]
}

// A database is soon larger than what an ordinary request may send, and its
// copy has to come back all the same.
func TestALargeCopyCanBeRestored(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	if _, err := admin.db().Exec(`CREATE TABLE ballast (b BLOB); INSERT INTO ballast VALUES (zeroblob(12582912))`); err != nil {
		t.Fatal(err)
	}
	res := admin.do(http.MethodPost, "/api/backup", nil)
	copied, err := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if err != nil || res.StatusCode != http.StatusOK || len(copied) < 12<<20 {
		t.Fatalf("the copy answered %d with %d bytes, %v", res.StatusCode, len(copied), err)
	}
	if status, key := sendRestore(t, admin, copied); status != http.StatusOK {
		t.Fatalf("restoring it answered %d %v", status, key)
	}
}

// An upload too large for memory goes to a temporary file, which has to be gone
// when the request is over, accepted or not.
func TestARefusedRestoreLeavesNoTemporaryFile(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)

	if status, key := sendRestore(t, admin, make([]byte, 12<<20)); key != "error.not_a_backup" {
		t.Fatalf("a file that is no database answered %d %v", status, key)
	}
	// The files are looked for more than once: the server answers before it has
	// finished with the request.
	var left []os.DirEntry
	for until := time.Now().Add(2 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		var err error
		if left, err = os.ReadDir(tmp); err != nil {
			t.Fatal(err)
		}
		if len(left) == 0 || time.Now().After(until) {
			break
		}
	}
	if len(left) != 0 {
		t.Errorf("%d temporary files left behind", len(left))
	}
}
