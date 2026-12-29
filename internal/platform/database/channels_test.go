package database

import (
	"database/sql"
	"path/filepath"
	"testing"
)

// TestTheChannelChosenBeforeIsTheFirstOfTheList: an installation that had a channel for the server and one
// for some projects finds each at the head of its list, with its token; a project with none has none; and
// nothing is left behind where they were kept, so that removing one removes its token.
func TestTheChannelChosenBeforeIsTheFirstOfTheList(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	old, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range migrations {
		if m.version >= 29 {
			break
		}
		if err := apply(old, m); err != nil {
			t.Fatal(err)
		}
	}
	repo := func(id, slug, config string) string {
		return `INSERT INTO repository (id, org_id, slug, name, forge_repo, notify_config, created_at)
			VALUES (` + id + `, 1, '` + slug + `', '` + slug + `', '', '` + config + `', 0)`
	}
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'o', 'O', 'none', '', '', 0)`,
		repo("1", "own", `{"kind":"ntfy","url":"https://ntfy.example/a","token":"tk_own"}`),
		repo("2", "shared", `{"kind":"server"}`),
		repo("3", "none", `{}`),
		repo("4", "off", `{"kind":""}`),
		repo("5", "broken", `not json`),
		`INSERT INTO settings (key, value) VALUES ('notify_channel', '{"kind":"gotify","url":"https://g.example","token":"tk_server"}')`,
	} {
		if _, err := old.Exec(stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	if err := old.Close(); err != nil {
		t.Fatal(err)
	}

	db, err := Open(path)
	if err != nil {
		t.Fatalf("the older database did not open: %v", err)
	}
	defer func() { _ = db.Close() }()

	var got string
	if err := db.QueryRow(`SELECT group_concat(line, ' ') FROM (
		SELECT COALESCE(repo_id, 0) || '=' || config AS line FROM channel ORDER BY id)`).Scan(&got); err != nil {
		t.Fatal(err)
	}
	want := `1={"kind":"ntfy","url":"https://ntfy.example/a","token":"tk_own"} 2={"kind":"server"} ` +
		`0={"kind":"gotify","url":"https://g.example","token":"tk_server"}`
	if got != want {
		t.Errorf("the lists are\n%s\nwant\n%s", got, want)
	}
	var left int
	if err := db.QueryRow(`SELECT (SELECT count(*) FROM repository WHERE notify_config <> '{}')
		+ (SELECT count(*) FROM settings WHERE key = 'notify_channel')`).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 0 {
		t.Errorf("%d channel(s) were left where they were kept before", left)
	}
}
