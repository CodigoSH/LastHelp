package database

import "testing"

// A database from before the history existed: what it already says about a
// report is all that is known, and the update must not invent more. A closed
// report keeps the day it closed as its one change; one moved to a status that
// does not close has no day kept, so it takes the day the team first touched
// it and gets no change; one never touched stays on the day it was reported.
func TestUpdatingKeepsWhatAnOlderReportAlreadySays(t *testing.T) {
	db := open(t)
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'atlas', 'Atlas', '', 0)`,
		// An installation from before the history, whose table lacks the column.
		`DROP TABLE item_status_change`,
		`ALTER TABLE item DROP COLUMN status_changed_at`,
		`PRAGMA user_version = 24`,
		`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, follow_token_hash, created_at, closed_at, touched_at)
			VALUES (1, 'closed', 1, 'bug', 'closed', 'b', 'closed', 'published', 'h1', 1000, 2000, 1500)`,
		`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, follow_token_hash, created_at, closed_at, touched_at)
			VALUES (2, 'moved', 1, 'bug', 'moved', 'b', 'confirmed', 'published', 'h2', 1000, NULL, 1500)`,
		`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, follow_token_hash, created_at, closed_at, touched_at)
			VALUES (3, 'quiet', 1, 'bug', 'quiet', 'b', 'new', 'published', 'h3', 1000, NULL, NULL)`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}

	for id, want := range map[int]int64{1: 2000, 2: 1500, 3: 1000} {
		var got int64
		if err := db.QueryRow(`SELECT status_changed_at FROM item WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("report %d changed status at %d, want %d", id, got, want)
		}
	}
	for id, want := range map[int]int{1: 1, 2: 0, 3: 0} {
		var got int
		if err := db.QueryRow(`SELECT count(*) FROM item_status_change WHERE item_id = ?`, id).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("report %d has %d changes kept, want %d", id, got, want)
		}
	}
	var from, to string
	var at int64
	if err := db.QueryRow(`SELECT from_status, to_status, at FROM item_status_change WHERE item_id = 1`).Scan(&from, &to, &at); err != nil {
		t.Fatal(err)
	}
	if from != "new" || to != "closed" || at != 2000 {
		t.Errorf("the closed report's change is %s→%s at %d, want new→closed at 2000", from, to, at)
	}

	// Run again, as every start does: nothing is added a second time.
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	var total int
	if err := db.QueryRow(`SELECT count(*) FROM item_status_change`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 1 {
		t.Errorf("after a second start there are %d changes kept, want 1", total)
	}
}
