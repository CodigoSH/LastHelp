package database

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

func open(t *testing.T) *sql.DB {
	t.Helper()
	db, err := Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("opening the database: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return db
}

func TestAFreshDatabaseIsAtTheLatestVersion(t *testing.T) {
	db := open(t)

	got, err := userVersion(db)
	if err != nil {
		t.Fatal(err)
	}
	want := migrations[len(migrations)-1].version
	if got != want {
		t.Errorf("schema version is %d, want %d", got, want)
	}
}

func TestMigratingTwiceChangesNothing(t *testing.T) {
	db := open(t)

	// Open already migrated. Running it again is what happens on every restart,
	// and it has to be a no-op rather than an error or a second application.
	if err := Migrate(db); err != nil {
		t.Fatalf("second migration: %v", err)
	}
}

// TestItRefusesToRunOnANewerDatabase.
//
// With a beta channel and an updater, somebody eventually runs an older binary
// against a database a newer one wrote. The failure without this guard is not a
// crash — it is an old binary writing rows that ignore columns it does not know
// about, and nobody noticing until the new one comes back.
func TestItRefusesToRunOnANewerDatabase(t *testing.T) {
	db := open(t)

	future := migrations[len(migrations)-1].version + 5
	if _, err := db.Exec("PRAGMA user_version = " + itoa(future)); err != nil {
		t.Fatal(err)
	}

	err := Migrate(db)
	if err == nil {
		t.Fatal("migrating onto a newer schema succeeded; it must refuse")
	}
	if !strings.Contains(err.Error(), "newer version") {
		t.Errorf("the error does not say what is wrong, which is the whole point:\n%v", err)
	}
}

// TestForeignKeysAreOn is the test for a bug this house has already had.
//
// A pragma run as a statement after opening applies to whichever pooled
// connection happened to execute it, so referential integrity would hold for
// some queries and not others. Putting it in the DSN is what makes it apply to
// every connection — and this is what proves it did, rather than trusting that
// the string was spelled correctly.
func TestForeignKeysAreOn(t *testing.T) {
	db := open(t)

	var on int
	if err := db.QueryRow("PRAGMA foreign_keys").Scan(&on); err != nil {
		t.Fatal(err)
	}
	if on != 1 {
		t.Fatal("foreign_keys is off")
	}

	// And that it actually does something: deleting the organisation takes its
	// repositories with it.
	seedOrg(t, db)
	if _, err := db.Exec(`INSERT INTO repository (org_id, slug, name, forge_repo, created_at)
		VALUES (1, 'lastboard', 'Lastboard', 'CodigoSH/Lastboard', 0)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM organization WHERE id = 1`); err != nil {
		t.Fatal(err)
	}

	var left int
	if err := db.QueryRow(`SELECT count(*) FROM repository`).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 0 {
		t.Errorf("%d repositories survived their organisation; the cascade did not run", left)
	}
}

// TestAnOrphanCannotBeCreated is the other half: the constraint refuses a row
// that points at nothing, rather than silently accepting it.
func TestAnOrphanCannotBeCreated(t *testing.T) {
	db := open(t)

	_, err := db.Exec(`INSERT INTO repository (org_id, slug, name, forge_repo, created_at)
		VALUES (999, 'ghost', 'Ghost', 'nobody/ghost', 0)`)
	if err == nil {
		t.Fatal("a repository was created under an organisation that does not exist")
	}
}

// TestSearchFollowsTheItems.
//
// The FTS index is external-content: the text lives in `item` and triggers keep
// the index in step. If a trigger is wrong the index drifts, and the symptom is
// not an error — it is search quietly returning something that was edited an
// hour ago, or missing something that exists.
func TestSearchFollowsTheItems(t *testing.T) {
	db := open(t)
	seedRepo(t, db)

	insert := func(publicID, title, body string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO item
			(public_id, repo_id, kind, title, body, status, follow_token_hash, created_at)
			VALUES (?, 1, 'bug', ?, ?, 'new', 'x', 0)`, publicID, title, body); err != nil {
			t.Fatal(err)
		}
	}
	matches := func(query string) int {
		t.Helper()
		var n int
		if err := db.QueryRow(`SELECT count(*) FROM item_fts WHERE item_fts MATCH ?`, query).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	insert("aaa", "crash on import", "it closes when I import photos")
	if got := matches("import"); got != 1 {
		t.Fatalf("after insert, %d matches for 'import', want 1", got)
	}

	if _, err := db.Exec(`UPDATE item SET title = 'crash on export' WHERE public_id = 'aaa'`); err != nil {
		t.Fatal(err)
	}
	if got := matches("export"); got != 1 {
		t.Errorf("after update, %d matches for 'export', want 1 — the update trigger is not reindexing", got)
	}

	if _, err := db.Exec(`DELETE FROM item WHERE public_id = 'aaa'`); err != nil {
		t.Fatal(err)
	}
	if got := matches("export"); got != 0 {
		t.Errorf("after delete, %d matches remain — the delete trigger is leaving rows in the index", got)
	}
}

// TestAddColumnIsIdempotent covers the helper every later migration will use.
//
// It is exercised here rather than left until the first migration that needs
// it: a helper nobody has ever called is a helper nobody knows is broken.
func TestAddColumnIsIdempotent(t *testing.T) {
	db := open(t)

	run := func() error {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback() }()
		if err := addColumn(tx, "repository", "probe_column", "TEXT NOT NULL DEFAULT ''"); err != nil {
			return err
		}
		return tx.Commit()
	}

	if err := run(); err != nil {
		t.Fatalf("first add: %v", err)
	}
	if err := run(); err != nil {
		t.Fatalf("second add should be a no-op, got: %v", err)
	}

	var found bool
	rows, err := db.Query("SELECT name FROM pragma_table_info('repository')")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		if name == "probe_column" {
			found = true
		}
	}
	if !found {
		t.Error("the column was not added at all")
	}
}

// TestMigrationsAreNumberedInOrder guards the one property the whole scheme
// rests on: the stored number is an index into this list.
func TestMigrationsAreNumberedInOrder(t *testing.T) {
	for i, m := range migrations {
		if m.version != i+1 {
			t.Fatalf("migration %d is numbered %d: the list is renumbered or has a gap, "+
				"and every database in the wild stores one of these numbers", i, m.version)
		}
		if m.name == "" {
			t.Errorf("migration %d has no name; the error message on failure would say nothing", m.version)
		}
	}
}

func seedOrg(t *testing.T, db *sql.DB) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at)
		VALUES (1, 'codigosh', 'CodigoSH', 'forgejo', 'https://git.example.com', 'CodigoSH', 0)`); err != nil {
		t.Fatal(err)
	}
}

func seedRepo(t *testing.T, db *sql.DB) {
	t.Helper()
	seedOrg(t, db)
	if _, err := db.Exec(`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at)
		VALUES (1, 1, 'lastboard', 'Lastboard', 'CodigoSH/Lastboard', 0)`); err != nil {
		t.Fatal(err)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	return string(b)
}

// TestADatabaseFromTheOlderBinaryStillOpens.
//
// This is the check the house rule insists on: not "does it work on a fresh
// install", but "does it work on a database the previous version wrote". A
// migration is only ever wrong on data that already exists.
//
// The old database is built by running only the migrations that existed then,
// which is exactly what an older binary would have done.
func TestADatabaseFromTheOlderBinaryStillOpens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")

	old, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		t.Fatal(err)
	}
	// Only the first migration, as version 1 of this binary would have applied.
	if err := apply(old, migrations[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := old.Exec(`INSERT INTO organization
		(id, slug, name, forge_kind, base_url, forge_owner, created_at)
		VALUES (1, 'codigosh', 'CodigoSH', 'forgejo', '', '', 0)`); err != nil {
		t.Fatal(err)
	}
	if err := old.Close(); err != nil {
		t.Fatal(err)
	}

	// Now open it with today's binary.
	db, err := Open(path)
	if err != nil {
		t.Fatalf("a database written by the older version could not be opened: %v", err)
	}
	defer func() { _ = db.Close() }()

	var slug, hook string
	if err := db.QueryRow(`SELECT slug, hook_id FROM organization WHERE id = 1`).Scan(&slug, &hook); err != nil {
		t.Fatalf("the row from the old database did not survive: %v", err)
	}
	if slug != "codigosh" {
		t.Errorf("the row came back as %q", slug)
	}

	version, err := userVersion(db)
	if err != nil {
		t.Fatal(err)
	}
	if want := migrations[len(migrations)-1].version; version != want {
		t.Errorf("schema version is %d after upgrading, want %d", version, want)
	}
}

// TestRepliesFromBeforeAreMatchedToTheAccountThatHasTheName: a database written
// before replies remembered their author is opened by this binary, and each team
// reply is tied to the account called what it says, where there is one. A reply
// signed with a name nobody has today keeps it, and a message from a visitor is
// never given an account.
func TestRepliesFromBeforeAreMatchedToTheAccountThatHasTheName(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	old, err := sql.Open("sqlite", dsn(path))
	if err != nil {
		t.Fatal(err)
	}
	// Every migration the binary before this one had, and no later.
	for _, m := range migrations {
		if m.version >= 13 {
			break
		}
		if err := apply(old, m); err != nil {
			t.Fatal(err)
		}
	}
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'o', 'O', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'r', 'R', '', 0)`,
		`INSERT INTO app_user (id, username, password_hash, created_at) VALUES (5, 'ana', 'x', 0)`,
		`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, body_hash, follow_token_hash, created_at)
			VALUES (1, 'p', 1, 'idea', 't', 'b', 'new', 'published', 'h', 'f', 0)`,
		`INSERT INTO comment (id, item_id, author_kind, author_ref, body, moderation_state, created_at) VALUES (1, 1, 'team', 'ana', 'a', 'published', 0)`,
		`INSERT INTO comment (id, item_id, author_kind, author_ref, body, moderation_state, created_at) VALUES (2, 1, 'team', 'ghost', 'b', 'published', 0)`,
		`INSERT INTO comment (id, item_id, author_kind, author_ref, body, moderation_state, created_at) VALUES (3, 1, 'visitor', 'ana', 'c', 'pending', 0)`,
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

	who := func(id int) any {
		var by sql.NullInt64
		if err := db.QueryRow(`SELECT author_id FROM comment WHERE id = ?`, id).Scan(&by); err != nil {
			t.Fatal(err)
		}
		if !by.Valid {
			return nil
		}
		return by.Int64
	}
	if who(1) != int64(5) {
		t.Errorf("a reply signed by an account that exists is tied to %v, want account 5", who(1))
	}
	if who(2) != nil {
		t.Errorf("a reply signed with a name nobody has is tied to %v", who(2))
	}
	if who(3) != nil {
		t.Errorf("a visitor's message was given an account: %v", who(3))
	}
	var kept string
	if err := db.QueryRow(`SELECT author_ref FROM comment WHERE id = 2`).Scan(&kept); err != nil || kept != "ghost" {
		t.Errorf("the name the reply was signed with is %q (%v)", kept, err)
	}
}

// TestABugInTheOldStatesMovesToTheSharedOnes.
//
// A bug used to have words of its own for being worked on and for being turned
// down, and an installation that ran then still has rows in them. They have to
// follow the vocabulary — a row left in a state nothing draws is a blank chip —
// and nothing else may move: an idea in "in_progress" and a bug that was
// fixed stay exactly as they are.
func TestABugInTheOldStatesMovesToTheSharedOnes(t *testing.T) {
	db := open(t)

	if _, err := db.Exec(`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at)
		VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at)
		VALUES (1, 1, 'atlas', 'Atlas', '', 0)`); err != nil {
		t.Fatal(err)
	}
	row := func(id int, kind, status string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, follow_token_hash, created_at)
			VALUES (?, ?, 1, ?, 't', 'b', ?, 'published', 'h', 0)`, id, "p"+itoa(id), kind, status); err != nil {
			t.Fatal(err)
		}
	}
	row(1, "bug", "in_forge")
	row(2, "bug", "not_reproducible")
	row(3, "bug", "closed")
	row(4, "idea", "in_progress")
	row(5, "bug", "confirmed")

	// Back to the version before the move, as an installation that has not
	// updated yet, and migrate.
	if _, err := db.Exec("PRAGMA user_version = 13"); err != nil {
		t.Fatal(err)
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}

	got := map[int]string{}
	rows, err := db.Query(`SELECT id, status FROM item`)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int
		var status string
		if err := rows.Scan(&id, &status); err != nil {
			t.Fatal(err)
		}
		got[id] = status
	}
	for id, want := range map[int]string{1: "in_progress", 2: "declined", 3: "closed", 4: "in_progress", 5: "confirmed"} {
		if got[id] != want {
			t.Errorf("item %d is %q after the move, want %q", id, got[id], want)
		}
	}

	// And it is the last time: running it again moves nothing.
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
}

func TestEveryExistingOrganizationAndBoardStaysPublic(t *testing.T) {
	db := open(t)
	if _, err := db.Exec(`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at)
		VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at)
		VALUES (1, 1, 'atlas', 'Atlas', '', 0)`); err != nil {
		t.Fatal(err)
	}
	// An installation from before the choice existed, whose tables lack the column.
	for _, stmt := range []string{
		`ALTER TABLE organization DROP COLUMN is_private`,
		`ALTER TABLE repository DROP COLUMN is_private`,
		`PRAGMA user_version = 14`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	var a, b int
	if err := db.QueryRow(`SELECT (SELECT is_private FROM organization), (SELECT is_private FROM repository)`).Scan(&a, &b); err != nil {
		t.Fatal(err)
	}
	if a != 0 || b != 0 {
		t.Errorf("after the update the organisation is private=%d and the board private=%d, want both public", a, b)
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
}

// A project from before the version and steps became switches asked both of
// every problem. After the update it still does: what its reporters see does not
// change because the installation was updated.
func TestEveryExistingProjectKeepsAskingForTheVersionAndTheSteps(t *testing.T) {
	db := open(t)
	if _, err := db.Exec(`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at)
		VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at)
		VALUES (1, 1, 'atlas', 'Atlas', '', 0)`); err != nil {
		t.Fatal(err)
	}
	// An installation from before the switches, whose table lacks the columns.
	for _, stmt := range []string{
		`ALTER TABLE repository DROP COLUMN asks_version`,
		`ALTER TABLE repository DROP COLUMN asks_steps`,
		`PRAGMA user_version = 16`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	var version, steps int
	if err := db.QueryRow(`SELECT asks_version, asks_steps FROM repository WHERE id = 1`).Scan(&version, &steps); err != nil {
		t.Fatal(err)
	}
	if version != 1 || steps != 1 {
		t.Errorf("after the update the project asks version=%d steps=%d, want both as before", version, steps)
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
}

// field_def had no column saying which reports a question is put to. A row from
// before it — none is known to exist, the table had no writer — is asked of both.
func TestAQuestionFromBeforeIsAskedOfEveryReport(t *testing.T) {
	db := open(t)
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'atlas', 'Atlas', '', 0)`,
		`ALTER TABLE field_def DROP COLUMN applies_to`,
		`INSERT INTO field_def (repo_id, key, label, type) VALUES (1, 'f00000001', 'Room', 'short')`,
		`PRAGMA user_version = 17`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	var applies string
	if err := db.QueryRow(`SELECT applies_to FROM field_def WHERE key = 'f00000001'`).Scan(&applies); err != nil {
		t.Fatal(err)
	}
	if applies != "both" {
		t.Errorf("a question from before the column is asked of %q, want both", applies)
	}
}

// A session open before the list of sessions existed keeps working, and has no
// browser or address until it is next used.
func TestASessionFromBeforeKeepsWorking(t *testing.T) {
	db := open(t)
	for _, stmt := range []string{
		`INSERT INTO app_user (id, username, password_hash, created_at) VALUES (1, 'ana', 'x', 0)`,
		`ALTER TABLE session DROP COLUMN user_agent`,
		`ALTER TABLE session DROP COLUMN ip`,
		`INSERT INTO session (token_hash, user_id, created_at, expires_at, last_seen) VALUES ('ab', 1, 0, 99, 0)`,
		`PRAGMA user_version = 18`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	var agent, ip string
	var user int64
	if err := db.QueryRow(`SELECT user_id, user_agent, ip FROM session WHERE token_hash = 'ab'`).Scan(&user, &agent, &ip); err != nil {
		t.Fatal(err)
	}
	if user != 1 || agent != "" || ip != "" {
		t.Errorf("the session from before is (%d, %q, %q), want (1, \"\", \"\")", user, agent, ip)
	}
}

// A report already waiting when its reporter gained the right to change it may
// have been worked on. What shows that it was keeps it as the team left it.
func TestAReportTheTeamHadStartedOnStaysTheTeams(t *testing.T) {
	db := open(t)
	item := func(id int, status string) string {
		return fmt.Sprintf(`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, follow_token_hash, created_at)
			VALUES (%d, 'p%d', 1, 'bug', 't', 'b', '%s', 'h', 7)`, id, id, status)
	}
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'atlas', 'Atlas', '', 0)`,
		`ALTER TABLE item DROP COLUMN touched_at`,
		`ALTER TABLE item DROP COLUMN revision`,
		item(1, "new"), item(2, "confirmed"), item(3, "new"), item(4, "new"), item(5, "new"), item(6, "new"), item(7, "new"),
		`INSERT INTO comment (item_id, author_kind, body, created_at) VALUES (3, 'team', 'which?', 8)`,
		`INSERT INTO comment (item_id, author_kind, body, created_at) VALUES (4, 'reporter', 'more', 8)`,
		`INSERT INTO issue_link (item_id, repo_id, forge_number, forge_url) VALUES (5, 1, 1, 'u')`,
		`UPDATE item SET merged_into = 7 WHERE id = 6`,
		`PRAGMA user_version = 22`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("%s: %v", stmt, err)
		}
	}
	if err := Migrate(db); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[int]bool{1: false, 2: true, 3: true, 4: false, 5: true, 6: true, 7: true} {
		var touched bool
		var revision int
		if err := db.QueryRow(`SELECT touched_at IS NOT NULL, revision FROM item WHERE id = ?`, id).Scan(&touched, &revision); err != nil {
			t.Fatal(err)
		}
		if touched != want || revision != 0 {
			t.Errorf("report %d: touched=%v revision=%d, want %v and 0", id, touched, revision, want)
		}
	}
}
