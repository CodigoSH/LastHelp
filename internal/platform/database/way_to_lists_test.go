package database

import (
	"strings"
	"testing"
)

// The link to the whole list comes back to the pages two themes were saved without it on, and to nothing else: not to
// a module the operator made, nor to one of the theme's they gave another design. Once.
func TestUpdatingShowsTheWayToTheWholeListsAThemeHid(t *testing.T) {
	db := open(t)
	const page = `{"bands":[{"id":"x","cells":[[` +
		`{"id":"door-bug","kind":"reports","variant":"door","hide_more":true,"rows":3},` +
		`{"id":"most-voted","kind":"reports","variant":"podium","hide_more":true},` +
		`{"id":"mine","kind":"reports","variant":"door","hide_more":true}]]}],"settings":{"title":"Kept"}}`
	put := func(value string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO settings (key, value) VALUES ('landing_layout', ?)
			ON CONFLICT (key) DO UPDATE SET value = excluded.value`, value); err != nil {
			t.Fatal(err)
		}
	}
	update := func() string {
		t.Helper()
		if err := Migrate(db); err != nil {
			t.Fatal(err)
		}
		var got string
		if err := db.QueryRow(`SELECT value FROM settings WHERE key = 'landing_layout'`).Scan(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	before := func() {
		t.Helper()
		if _, err := db.Exec(`PRAGMA user_version = 26`); err != nil {
			t.Fatal(err)
		}
	}

	put(page)
	before()
	got := update()
	if strings.Count(got, "hide_more") != 2 {
		t.Errorf("only the theme's own module gets its link back: %s", got)
	}
	for _, kept := range []string{`"rows":3`, `"title":"Kept"`} {
		if !strings.Contains(got, kept) {
			t.Errorf("the page lost %s: %s", kept, got)
		}
	}
	put(page)
	if again := update(); again != page {
		t.Errorf("hiding the link after the update did not last: %s", again)
	}
	put(`{not a page`)
	before()
	if kept := update(); kept != `{not a page` {
		t.Errorf("a page that cannot be read was changed: %s", kept)
	}
}
