package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/config"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// running is a server started the way main starts it, and stopped the way a restart stops it.
type running struct {
	t      *testing.T
	db     *sql.DB
	server *httptest.Server
	client *http.Client
}

func start(t *testing.T, dbPath string, jar http.CookieJar) *running {
	t.Helper()
	db, err := openDatabase(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	app, err := web.New(config.Config{DBFile: dbPath, KeyFile: dbPath + ".key"}, db)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(app)
	return &running{t: t, db: db, server: server, client: &http.Client{Jar: jar}}
}

func (r *running) stop() {
	r.server.Close()
	_ = r.db.Close()
}

func (r *running) send(method, path, contentType string, body []byte) []byte {
	r.t.Helper()
	at, err := url.Parse(r.server.URL)
	if err != nil {
		r.t.Fatal(err)
	}
	token := func() string {
		for _, c := range r.client.Jar.Cookies(at) {
			if c.Name == middleware.CSRFCookie {
				return c.Value
			}
		}
		return ""
	}
	if token() == "" {
		resp, err := r.client.Get(r.server.URL + "/api/status")
		if err != nil {
			r.t.Fatal(err)
		}
		_ = resp.Body.Close()
	}
	req, err := http.NewRequest(method, r.server.URL+path, bytes.NewReader(body))
	if err != nil {
		r.t.Fatal(err)
	}
	// The owner's, typed again where it is asked for.
	req.Header.Set(web.PasswordHeader, url.PathEscape("a good long passphrase"))
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	req.Header.Set(middleware.CSRFHeader, token())
	resp, err := r.client.Do(req)
	if err != nil {
		r.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	got, err := io.ReadAll(resp.Body)
	if err != nil {
		r.t.Fatal(err)
	}
	if resp.StatusCode >= 300 {
		r.t.Fatalf("%s %s: %d %s", method, path, resp.StatusCode, got)
	}
	return got
}

func (r *running) post(path string, body map[string]string) {
	r.t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		r.t.Fatal(err)
	}
	r.send(http.MethodPost, path, "application/json", raw)
}

func (r *running) organization(slug string) {
	r.t.Helper()
	r.post("/api/organizations", map[string]string{
		"slug": slug, "name": slug, "forge": "forgejo",
		"base_url": "https://git.example.com", "forge_owner": slug,
	})
}

func (r *running) restore(backup []byte) (kept string) {
	r.t.Helper()
	var form bytes.Buffer
	w := multipart.NewWriter(&form)
	part, err := w.CreateFormFile("backup", "lasthelp.db")
	if err != nil {
		r.t.Fatal(err)
	}
	if _, err := part.Write(backup); err != nil {
		r.t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		r.t.Fatal(err)
	}
	var answer struct {
		Kept string `json:"kept"`
	}
	if err := json.Unmarshal(r.send(http.MethodPost, "/api/restore", w.FormDataContentType(), form.Bytes()), &answer); err != nil {
		r.t.Fatal(err)
	}
	return answer.Kept
}

// organizationsIn reads a database file on its own, from a copy of that one file: what is only in a
// journal beside it does not count, because whoever takes the file away does not take the journal.
func organizationsIn(t *testing.T, path string) []string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	alone := filepath.Join(t.TempDir(), "alone.db")
	if err := os.WriteFile(alone, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", alone)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = db.Close() }()
	return organizations(t, db)
}

func organizations(t *testing.T, db *sql.DB) []string {
	t.Helper()
	rows, err := db.Query(`SELECT slug FROM organization ORDER BY slug`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	slugs := []string{}
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			t.Fatal(err)
		}
		slugs = append(slugs, slug)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return slugs
}

// A restore from the panel takes effect when the server starts again. What comes up then holds what
// the copy held and nothing else, and the database that was set aside holds everything there was,
// what was written after the restore was asked for included.
func TestARestoreTakesEffectOnRestart(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "lasthelp.db")
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}

	first := start(t, dbPath, jar)
	first.post("/api/setup", map[string]string{"username": "owner", "password": "a good long passphrase"})
	first.organization("before")
	backup := first.send(http.MethodPost, "/api/backup", "", nil)
	first.organization("after")
	kept := first.restore(backup)
	first.organization("meanwhile")
	// Stopped without closing the database: a restart that replaces the process closes nothing,
	// and a journal is left beside the file.
	first.server.Close()
	t.Cleanup(func() { _ = first.db.Close() })

	second := start(t, dbPath, jar)
	defer second.stop()

	if got, want := organizations(t, second.db), []string{"before"}; !slices.Equal(got, want) {
		t.Errorf("after the restart there are %v, want %v", got, want)
	}
	if got, want := organizationsIn(t, filepath.Join(dir, kept)), []string{"after", "before", "meanwhile"}; !slices.Equal(got, want) {
		t.Errorf("the database set aside holds %v, want %v", got, want)
	}
	left, err := filepath.Glob(dbPath + ".restore-*")
	if err != nil {
		t.Fatal(err)
	}
	if len(left) != 0 {
		t.Errorf("a restore already applied is still waiting: %v", left)
	}
}
