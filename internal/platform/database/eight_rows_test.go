package database

import (
	"strings"
	"testing"
)

// A list of reports saved without a number of rows showed eight, and goes on showing eight. A number
// somebody chose stays, what is not a list of reports gets none, and it happens once.
func TestUpdatingKeepsEightRowsOnListsThatSaidNone(t *testing.T) {
	db := open(t)
	const page = `{"bands":[{"id":"x","cells":[[` +
		`{"id":"a","kind":"reports"},{"id":"b","kind":"reports","rows":3},{"id":"c","kind":"boards"}]]}]}`
	put := func() {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO settings (key, value) VALUES ('landing_layout', ?)
			ON CONFLICT (key) DO UPDATE SET value = excluded.value`, page); err != nil {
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

	put()
	if _, err := db.Exec(`PRAGMA user_version = 29`); err != nil {
		t.Fatal(err)
	}
	got := update()
	if strings.Count(got, `"rows"`) != 2 || !strings.Contains(got, `"rows":8`) || !strings.Contains(got, `"rows":3`) {
		t.Errorf("want eight on the one that said none and nothing else touched: %s", got)
	}
	put()
	if again := update(); again != page {
		t.Errorf("the update ran a second time: %s", again)
	}
}
