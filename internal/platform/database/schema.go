package database

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// migrations is the whole history of this schema, append-only.
//
// Nothing here is ever renumbered, reworded into a different meaning, or
// deleted. A database in the wild stores the number of the last step it ran, so
// changing what a number means changes what that database believes about
// itself.
var migrations = []migration{
	{
		version: 1,
		name:    "initial schema",
		stmts: []string{
			// --- The structure: an organisation is a forge connection ------
			//
			// The credential lives here because the forge will not let it live
			// anywhere else: a GitHub fine-grained token is bound to a single
			// owner and cannot span two organisations, and GitLab issues group
			// tokens per group. Two organisations are two connections whether
			// we like it or not.
			`CREATE TABLE organization (
				id                 INTEGER PRIMARY KEY,
				slug               TEXT    NOT NULL UNIQUE,
				name               TEXT    NOT NULL,
				forge_kind         TEXT    NOT NULL,
				base_url           TEXT    NOT NULL,
				forge_owner        TEXT    NOT NULL,
				token_enc          BLOB,
				webhook_secret_enc BLOB,
				created_at         INTEGER NOT NULL
			)`,

			// Only the repositories the operator wants feedback for. A project
			// spread over twenty repositories registers the one it wants
			// reports in, rather than making a reporter guess.
			`CREATE TABLE repository (
				id              INTEGER PRIMARY KEY,
				org_id          INTEGER NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
				slug            TEXT    NOT NULL,
				name            TEXT    NOT NULL,
				forge_repo      TEXT    NOT NULL,
				accepts_bugs    INTEGER NOT NULL DEFAULT 1,
				accepts_ideas   INTEGER NOT NULL DEFAULT 1,
				moderation_mode TEXT    NOT NULL DEFAULT 'all',
				notify_config   TEXT    NOT NULL DEFAULT '{}',
				created_at      INTEGER NOT NULL,
				UNIQUE (org_id, slug)
			)`,

			// --- The team --------------------------------------------------
			//
			// Named app_user because `user` is a keyword in enough engines that
			// somebody porting a query will trip over it.
			`CREATE TABLE app_user (
				id               INTEGER PRIMARY KEY,
				username         TEXT    NOT NULL UNIQUE,
				password_hash    TEXT    NOT NULL,
				is_administrator INTEGER NOT NULL DEFAULT 0,
				disabled         INTEGER NOT NULL DEFAULT 0,
				avatar           TEXT    NOT NULL DEFAULT '',
				dashboard        TEXT    NOT NULL DEFAULT '',
				created_at       INTEGER NOT NULL
			)`,

			// The administrator is a flag on the account, not a row here: it is
			// a property of the server rather than of any one organisation.
			// Everything else is scoped, and a person who helps with four
			// repositories has four rows.
			`CREATE TABLE membership (
				id         INTEGER PRIMARY KEY,
				user_id    INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
				scope_kind TEXT    NOT NULL,
				scope_id   INTEGER NOT NULL,
				role       TEXT    NOT NULL,
				created_at INTEGER NOT NULL,
				UNIQUE (user_id, scope_kind, scope_id)
			)`,

			`CREATE TABLE session (
				token_hash TEXT    PRIMARY KEY,
				user_id    INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
				created_at INTEGER NOT NULL,
				expires_at INTEGER NOT NULL,
				last_seen  INTEGER NOT NULL
			)`,

			// --- What the public writes -------------------------------------
			//
			// A bug and an idea share this table because they share almost
			// everything: moderation, comments, the link to an issue, search.
			// They differ in two things — only ideas are voted, and only bugs
			// carry form fields — and both of those are enforced in the domain,
			// where the reason can be written down, rather than by splitting
			// the table and duplicating the other 90%.
			//
			// follow_token_hash is a hash, like a session: a leaked database
			// must not hand anybody the ability to reply as the reporter.
			`CREATE TABLE item (
				id                INTEGER PRIMARY KEY,
				public_id         TEXT    NOT NULL UNIQUE,
				repo_id           INTEGER NOT NULL REFERENCES repository(id) ON DELETE CASCADE,
				kind              TEXT    NOT NULL,
				title             TEXT    NOT NULL,
				body              TEXT    NOT NULL,
				status            TEXT    NOT NULL,
				moderation_state  TEXT    NOT NULL DEFAULT 'pending',
				vote_count        INTEGER NOT NULL DEFAULT 0,
				body_hash         TEXT    NOT NULL DEFAULT '',
				author_email_enc  BLOB,
				follow_token_hash TEXT    NOT NULL,
				merged_into       INTEGER REFERENCES item(id) ON DELETE SET NULL,
				created_at        INTEGER NOT NULL,
				published_at      INTEGER,
				closed_at         INTEGER
			)`,

			`CREATE INDEX item_by_repo ON item (repo_id, moderation_state, status)`,
			`CREATE INDEX item_by_public_id ON item (public_id)`,
			// The flood of copy-paste spam is the same text over and over, and
			// this is what makes noticing it a lookup rather than a read.
			`CREATE INDEX item_by_body_hash ON item (body_hash)`,

			// The answers are stored with the label they were asked under, not
			// only the key. Renaming or deleting a field later must not rewrite
			// what somebody already sent.
			`CREATE TABLE item_field (
				id       INTEGER PRIMARY KEY,
				item_id  INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
				key      TEXT    NOT NULL,
				label    TEXT    NOT NULL,
				value    TEXT    NOT NULL,
				position INTEGER NOT NULL DEFAULT 0
			)`,
			`CREATE INDEX item_field_by_item ON item_field (item_id, position)`,

			// Four types and no more. A form with fifteen field types is a
			// questionnaire nobody fills in.
			`CREATE TABLE field_def (
				id       INTEGER PRIMARY KEY,
				repo_id  INTEGER NOT NULL REFERENCES repository(id) ON DELETE CASCADE,
				key      TEXT    NOT NULL,
				label    TEXT    NOT NULL,
				type     TEXT    NOT NULL,
				required INTEGER NOT NULL DEFAULT 0,
				options  TEXT    NOT NULL DEFAULT '',
				position INTEGER NOT NULL DEFAULT 0,
				UNIQUE (repo_id, key)
			)`,

			// The voter identity is a random id from a signed cookie, never the
			// address: behind a household router or a mobile carrier the
			// address is shared, and keying votes on it would let one neighbour
			// spend everybody else's vote.
			`CREATE TABLE vote (
				item_id    INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
				voter_id   TEXT    NOT NULL,
				created_at INTEGER NOT NULL,
				PRIMARY KEY (item_id, voter_id)
			)`,

			`CREATE TABLE comment (
				id               INTEGER PRIMARY KEY,
				item_id          INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
				author_kind      TEXT    NOT NULL,
				author_ref       TEXT    NOT NULL DEFAULT '',
				body             TEXT    NOT NULL,
				moderation_state TEXT    NOT NULL DEFAULT 'pending',
				created_at       INTEGER NOT NULL
			)`,
			`CREATE INDEX comment_by_item ON comment (item_id, created_at)`,

			// echo_fingerprint is what stops the loop. Every write we send
			// leaves its mark here, and the webhook that comes back carrying it
			// is our own change arriving as news.
			`CREATE TABLE issue_link (
				item_id          INTEGER PRIMARY KEY REFERENCES item(id) ON DELETE CASCADE,
				repo_id          INTEGER NOT NULL REFERENCES repository(id) ON DELETE CASCADE,
				forge_number     INTEGER NOT NULL,
				forge_url        TEXT    NOT NULL,
				last_state       TEXT    NOT NULL DEFAULT '',
				last_synced_at   INTEGER,
				echo_fingerprint TEXT    NOT NULL DEFAULT ''
			)`,
			`CREATE INDEX issue_link_by_number ON issue_link (repo_id, forge_number)`,

			// --- The machinery ----------------------------------------------
			//
			// No call to a forge is made from a handler. Forges rate-limit and
			// forges go down, and a request that fails because somebody else's
			// server is having a bad afternoon is a report that got lost.
			`CREATE TABLE outbox (
				id              INTEGER PRIMARY KEY,
				kind            TEXT    NOT NULL,
				payload         TEXT    NOT NULL,
				attempts        INTEGER NOT NULL DEFAULT 0,
				next_attempt_at INTEGER NOT NULL,
				last_error      TEXT    NOT NULL DEFAULT '',
				created_at      INTEGER NOT NULL
			)`,
			`CREATE INDEX outbox_due ON outbox (next_attempt_at)`,

			// Deliveries are replayed, by the forge and by anybody who captured
			// one. Bounded on purpose: an unbounded table keyed on something a
			// caller controls is a way to fill the disk.
			`CREATE TABLE webhook_delivery (
				org_id      INTEGER NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
				delivery_id TEXT    NOT NULL,
				received_at INTEGER NOT NULL,
				PRIMARY KEY (org_id, delivery_id)
			)`,
			`CREATE INDEX webhook_delivery_age ON webhook_delivery (received_at)`,

			// Single-use, so a token that was spent cannot be spent again.
			`CREATE TABLE form_token (
				token_hash TEXT    PRIMARY KEY,
				used_at    INTEGER NOT NULL,
				expires_at INTEGER NOT NULL
			)`,
			`CREATE INDEX form_token_expiry ON form_token (expires_at)`,

			`CREATE TABLE settings (
				key   TEXT PRIMARY KEY,
				value TEXT NOT NULL
			)`,

			// --- Search ------------------------------------------------------
			//
			// One index serves both jobs: showing a reporter the three things
			// that look like what they are about to send, and the public
			// search. An external-content table keeps the text in `item` and
			// the triggers keep the index honest — the alternative is a second
			// copy of every title and body that drifts the first time somebody
			// edits one.
			`CREATE VIRTUAL TABLE item_fts USING fts5(
				title, body, content='item', content_rowid='id'
			)`,
			`CREATE TRIGGER item_fts_after_insert AFTER INSERT ON item BEGIN
				INSERT INTO item_fts (rowid, title, body) VALUES (new.id, new.title, new.body);
			END`,
			`CREATE TRIGGER item_fts_after_delete AFTER DELETE ON item BEGIN
				INSERT INTO item_fts (item_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
			END`,
			`CREATE TRIGGER item_fts_after_update AFTER UPDATE ON item BEGIN
				INSERT INTO item_fts (item_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
				INSERT INTO item_fts (rowid, title, body) VALUES (new.id, new.title, new.body);
			END`,
		},
	},
	{
		version: 2,
		name:    "opaque webhook address per organisation",
		// The address a forge delivers to must not be guessable from anything
		// public, and it must identify the connection on its own — because the
		// receiver is chosen from this record and never from the request's
		// headers. Forgejo sends GitHub's headers as well as its own, so a
		// server that decided what a delivery was by looking at them would let
		// the caller choose which verification it faced.
		//
		// Added by ALTER rather than only in the CREATE above, because the
		// CREATE only ever runs on a fresh install and every database that
		// already exists gets this column from here.
		stmts: []string{
			`ALTER TABLE organization ADD COLUMN hook_id TEXT NOT NULL DEFAULT ''`,
			// After the ALTER, never before: an index on a column that does not
			// exist yet fails with "no such column" on every existing database
			// and on none of the new ones.
			`CREATE INDEX organization_by_hook ON organization (hook_id)`,
		},
	},
	{
		version: 3,
		name:    "accounts are named by a username, not an address",
		// An address was never what this column held: it identified the account
		// and nothing was ever sent to it. Asking somebody setting up their own
		// server for an email address they will never receive anything at is
		// asking for information to store and not use.
		//
		// RENAME COLUMN rather than a rebuild, and skipped when the column is
		// already called username — which is every database created by the
		// CREATE above, and this migration runs on those too.
		fn: renameEmailToUsername,
	},
	{
		version: 4,
		name:    "an account can carry a picture",
		// Stored as a data URL in the row rather than as a file on disk: it is
		// one small image per account, it has to survive a backup, and a backup
		// that is one file only stays one file if nothing lives outside it.
		// The size bound is enforced where it is uploaded.
		stmts: []string{},
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "app_user", "avatar", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 5,
		name:    "an account keeps its own dashboard",
		// The order and the visibility of the overview's cards, as JSON. Per
		// account rather than per browser: somebody who arranges their dashboard
		// on a desktop and opens it on a laptop has not arranged anything if it
		// lives in localStorage.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "app_user", "dashboard", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 6,
		name:    "an account keeps its own language",
		// Per account rather than per browser, for the same reason as the
		// dashboard: a language chosen on a desktop and not on the laptop is a
		// setting that did not take.
		//
		// Empty means "not chosen", which is not the same as English: an empty
		// value follows the browser, and English is what everything falls back
		// to when the browser asks for a language this does not have.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "app_user", "language", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 7,
		name:    "secrets are stored as they are given",
		// The three sealed columns become plain ones beside them.
		//
		// What was sealed — a forge token, a webhook secret, the address of
		// somebody who asked to be told when their report moved — is the
		// operator's own data on the operator's own machine, and the key that
		// opened it sat in the same directory. Against the one thing encryption
		// at rest can cover, a copy of the file leaving the machine, a key that
		// travels beside the data protects nothing. The boundary is the backup,
		// and that is where the password belongs.
		//
		// The old columns are left exactly where they are. A migration that
		// deletes one re-breaks every database old enough to still need it, and
		// the rule holds even when the column is one this code no longer reads.
		fn: func(tx *sql.Tx) error {
			for _, c := range []struct{ table, column string }{
				{"organization", "token"},
				{"organization", "webhook_secret"},
				{"item", "author_email"},
			} {
				if err := addColumn(tx, c.table, c.column, "TEXT NOT NULL DEFAULT ''"); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		version: 8,
		name:    "a picture an operator puts on the front page",
		// Bytes, not a data URL in the layout.
		//
		// The layout is one JSON value read on every render of the public page
		// and bounded at a few thousand characters; a photograph encoded into
		// it would blow that bound and be re-read by every visitor. The layout
		// keeps a reference, the bytes live here, and they are served with a
		// long cache because the name of a row never changes what is in it.
		fn: func(tx *sql.Tx) error {
			_, err := tx.Exec(`CREATE TABLE IF NOT EXISTS landing_image (
				id          TEXT PRIMARY KEY,
				bytes       BLOB NOT NULL,
				content_type TEXT NOT NULL,
				created_at  TEXT NOT NULL
			)`)
			return err
		},
	},
	{
		version: 9,
		name:    "an account has one name",
		// The username is the name: the one you sign
		// in with is the one your replies carry. A second, "display" name made
		// renaming yourself change something other than what you sign in with.
		//
		// Skipped where the column never existed — every database created by
		// the CREATE above.
		fn: func(tx *sql.Tx) error {
			has, err := hasColumn(tx, "app_user", "display_name")
			if err != nil || !has {
				return err
			}
			_, err = tx.Exec(`ALTER TABLE app_user DROP COLUMN display_name`)
			return err
		},
	},
	{
		version: 10,
		name:    "a repository can carry an icon",
		// A data URL in the row, like an account's picture: one small image
		// per repository that has to survive a backup, and a backup that is one
		// file only stays one file if nothing lives outside it. Bounded where
		// it is uploaded, and small, because lists of repositories carry it.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "repository", "icon", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 11,
		name:    "an organisation can carry an icon",
		// The same as a repository's, for the same reasons: a data URL in the
		// row, small, bounded where it is uploaded.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "organization", "icon", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 12,
		name:    "a report and its replies can carry pictures",
		// One row per picture, at the two sizes the pages use: a thumbnail the
		// report shows and the full one somebody opens. A picture belongs to a
		// report, or to one message on it when comment_id is set, and goes with
		// it: deleting either deletes the picture.
		//
		// Whether a picture may be seen is not stored here. It follows what it
		// belongs to — a report waiting for review has pictures waiting with
		// it — so there is no second state that could disagree with the first.
		//
		// accepts_images is the switch a team turns off when pictures give it
		// trouble. On by default, so every board has them once this ships.
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`CREATE TABLE IF NOT EXISTS item_image (
					id         TEXT    PRIMARY KEY,
					item_id    INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
					comment_id INTEGER REFERENCES comment(id) ON DELETE CASCADE,
					position   INTEGER NOT NULL,
					full       BLOB    NOT NULL,
					full_type  TEXT    NOT NULL,
					width      INTEGER NOT NULL,
					height     INTEGER NOT NULL,
					thumb      BLOB    NOT NULL,
					thumb_type TEXT    NOT NULL,
					bytes      INTEGER NOT NULL,
					created_at INTEGER NOT NULL
				)`,
				`CREATE INDEX IF NOT EXISTS item_image_by_item ON item_image (item_id, comment_id, position)`,
				`CREATE INDEX IF NOT EXISTS item_image_by_comment ON item_image (comment_id)`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return addColumn(tx, "repository", "accepts_images", "INTEGER NOT NULL DEFAULT 1")
		},
	},
	{
		version: 13,
		name:    "a team reply remembers which account wrote it",
		// A reply was signed by copying the name of whoever wrote it into the
		// comment, so renaming the account left every earlier reply under the
		// old name. The account is stored beside the name now and the name is read
		// from it, which is what lets a rename reach what was already written; the
		// copy stays as the answer for a reply whose account has gone.
		//
		// Replies written before this carry only the copy. They are matched to the
		// account that has that name today, which is right unless two people held
		// the same name at different times; where nobody has it, the reply keeps
		// the name it was signed with. Safe to run again: it only fills what is empty.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "comment", "author_id", "INTEGER REFERENCES app_user(id) ON DELETE SET NULL"); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE comment
				SET author_id = (SELECT id FROM app_user WHERE username = comment.author_ref)
				WHERE author_kind = 'team' AND author_id IS NULL AND author_ref <> ''`)
			return err
		},
	},
	{
		version: 14,
		name:    "a bug is in progress or declined like an idea",
		// A bug had two states of its own for what an idea already said:
		// "in_forge" for being worked on and "not_reproducible" for being turned
		// down. Two words for one thing, on a page that lists both kinds side by
		// side and a roadmap that shows both in one column. A bug now uses the
		// states an idea does, and the rows that were in the old ones move to
		// them. Nothing is lost: what a team meant by "could not reproduce" was
		// always in its reply. Safe to run again — once the rows have moved there
		// is nothing left to move.
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`UPDATE item SET status = 'in_progress' WHERE status = 'in_forge'`,
				`UPDATE item SET status = 'declined' WHERE status = 'not_reproducible'`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		version: 15,
		name:    "an organisation and a repository can be private",
		// Everything was public. A team may want a board only it can see, so each
		// level gets a switch; 0 stays public, which is what every existing row
		// already was, and nothing changes for anybody who does not touch it.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "organization", "is_private", "INTEGER NOT NULL DEFAULT 0"); err != nil {
				return err
			}
			return addColumn(tx, "repository", "is_private", "INTEGER NOT NULL DEFAULT 0")
		},
	},
	{
		version: 16,
		name:    "a browser can be subscribed to push notifications",
		// One row per browser an account turned notifications on in. The address
		// is unique because it names one browser at one push service: a browser
		// handed to another account moves to whoever subscribes it now. Nobody has
		// a row until a browser asks for one.
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`CREATE TABLE IF NOT EXISTS push_subscription (
					id         INTEGER PRIMARY KEY,
					user_id    INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
					endpoint   TEXT    NOT NULL UNIQUE,
					p256dh     TEXT    NOT NULL,
					auth       TEXT    NOT NULL,
					label      TEXT    NOT NULL DEFAULT '',
					created_at INTEGER NOT NULL,
					last_ok_at INTEGER
				)`,
				`CREATE INDEX IF NOT EXISTS push_subscription_by_user ON push_subscription (user_id)`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		version: 17,
		name:    "a project chooses whether its problem form asks for a version and for steps",
		// Both questions were asked of every problem, which suits software and
		// nothing else. Each becomes a switch. 1 is what every existing row already
		// did, so a project that exists keeps asking them; a new one is created with
		// both off, by the code that creates it, not by this default.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "repository", "asks_version", "INTEGER NOT NULL DEFAULT 1"); err != nil {
				return err
			}
			return addColumn(tx, "repository", "asks_steps", "INTEGER NOT NULL DEFAULT 1")
		},
	},
	{
		version: 18,
		name:    "a project's own question says which kind of report it is asked of",
		// field_def has been in the schema since the first version, with no code
		// writing to it, so no row exists anywhere for this default to change; it
		// is "both" so that one written before the column, were there any, would
		// keep being asked of everything.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "field_def", "applies_to", "TEXT NOT NULL DEFAULT 'both'")
		},
	},
	{
		version: 19,
		name:    "a session remembers the browser and the address it was last used from",
		// So the account can see where it is signed in and close what it does not
		// recognise. A session open before this has neither until its next use in
		// a new hour fills them in; until then the list calls it an unknown device.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "session", "user_agent", "TEXT NOT NULL DEFAULT ''"); err != nil {
				return err
			}
			return addColumn(tx, "session", "ip", "TEXT NOT NULL DEFAULT ''")
		},
	},
	{
		version: 20,
		name:    "an account can ask for a code from an authenticator app after its password",
		// two_step is an account's authenticator secret, kept as it was given like
		// every other secret here: a key beside the database would protect nothing.
		// enabled is 0 while it is still being scanned; last_step is the period of
		// the last code accepted, so no code is accepted twice. recovery_code keeps
		// only the hash of each code and when it was spent. sign_in_challenge is a
		// sign-in that has passed the password and waits for the code: the hash of
		// what the browser holds, whose it is, until when, and how many wrong codes
		// it has had. Nobody has a second step until they turn it on.
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`CREATE TABLE IF NOT EXISTS two_step (
					user_id    INTEGER PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
					secret     TEXT    NOT NULL,
					enabled    INTEGER NOT NULL DEFAULT 0,
					last_step  INTEGER NOT NULL DEFAULT 0,
					created_at INTEGER NOT NULL
				)`,
				`CREATE TABLE IF NOT EXISTS recovery_code (
					id        INTEGER PRIMARY KEY,
					user_id   INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
					code_hash TEXT    NOT NULL,
					used_at   INTEGER
				)`,
				`CREATE INDEX IF NOT EXISTS recovery_code_by_user ON recovery_code (user_id)`,
				`CREATE TABLE IF NOT EXISTS sign_in_challenge (
					token_hash TEXT    PRIMARY KEY,
					user_id    INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
					expires_at INTEGER NOT NULL,
					attempts   INTEGER NOT NULL DEFAULT 0
				)`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		version: 21,
		name:    "an account can sign in with a passkey instead of its password",
		// passkey is each passkey's public key — never anything secret: the
		// private half never leaves the person's device — with the id the device
		// knows it by, its signature counter and the name its owner gave it.
		// passkey_handle is the id a device stores for the account: random, so it
		// says nothing about the account to whoever reads the device.
		// passkey_challenge is a challenge handed to a browser, by its hash, until
		// it is answered or runs out: one to add a passkey, for an account signed
		// in; one to sign in, for nobody yet. Nobody has a passkey until they add one.
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`CREATE TABLE IF NOT EXISTS passkey (
					id            INTEGER PRIMARY KEY,
					user_id       INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
					credential_id TEXT    NOT NULL UNIQUE,
					public_key    BLOB    NOT NULL,
					alg           INTEGER NOT NULL,
					sign_count    INTEGER NOT NULL DEFAULT 0,
					name          TEXT    NOT NULL DEFAULT '',
					created_at    INTEGER NOT NULL,
					last_used_at  INTEGER
				)`,
				`CREATE INDEX IF NOT EXISTS passkey_by_user ON passkey (user_id)`,
				`CREATE TABLE IF NOT EXISTS passkey_handle (
					user_id INTEGER PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
					handle  BLOB    NOT NULL UNIQUE
				)`,
				`CREATE TABLE IF NOT EXISTS passkey_challenge (
					challenge_hash TEXT    PRIMARY KEY,
					purpose        TEXT    NOT NULL,
					user_id        INTEGER REFERENCES app_user(id) ON DELETE CASCADE,
					expires_at     INTEGER NOT NULL
				)`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		version: 22,
		name:    "a project chooses whether its ideas are voted and whether its roadmap is public",
		// Both on, as every project has been until now: nothing changes for one
		// that exists, and a new one is made with whatever its team chose.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "repository", "votes_on", "INTEGER NOT NULL DEFAULT 1"); err != nil {
				return err
			}
			return addColumn(tx, "repository", "roadmap_public", "INTEGER NOT NULL DEFAULT 1")
		},
	},
	{
		version: 23,
		name:    "whoever reported can change a report until the team acts on it",
		// revision counts the reporter's changes, so that publishing names the text
		// that was read. touched_at is when the team first did anything with the
		// report; from then on it is no longer the reporter's to change.
		//
		// A report already waiting when this runs may have been worked on: a
		// status, a merge, a team reply or an issue says so, and marks it.
		fn: func(tx *sql.Tx) error {
			if err := addColumn(tx, "item", "revision", "INTEGER NOT NULL DEFAULT 0"); err != nil {
				return err
			}
			if err := addColumn(tx, "item", "touched_at", "INTEGER"); err != nil {
				return err
			}
			_, err := tx.Exec(`UPDATE item SET touched_at = created_at WHERE touched_at IS NULL AND (
				status <> 'new' OR merged_into IS NOT NULL
				OR EXISTS (SELECT 1 FROM item d WHERE d.merged_into = item.id)
				OR EXISTS (SELECT 1 FROM comment c WHERE c.item_id = item.id AND c.author_kind = 'team')
				OR EXISTS (SELECT 1 FROM issue_link l WHERE l.item_id = item.id))`)
			return err
		},
	},
	{
		version: 24,
		name:    "a message counts its changes, so that publishing names the text that was read",
		// A message its author changes goes back to the team, and the team may
		// have it open: revision is how publishing says which text it read.
		fn: func(tx *sql.Tx) error {
			return addColumn(tx, "comment", "revision", "INTEGER NOT NULL DEFAULT 0")
		},
	},
	{
		version: 25,
		name:    "every change of status is kept with the day it happened",
		// created_at is the day it was reported and never moves. status_changed_at
		// is when the status last changed, and what the team's list is ordered by.
		//
		// What happened before this ran cannot be known beyond what the report
		// already says: a closed one has the day it closed, and is given that as
		// its single change; one moved to a status that does not close has no day
		// kept, so it takes the day the team first touched it, and no change is
		// invented for it. The history is exact from here on.
		fn: func(tx *sql.Tx) error {
			if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS item_status_change (
				id          INTEGER PRIMARY KEY,
				item_id     INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
				from_status TEXT    NOT NULL,
				to_status   TEXT    NOT NULL,
				at          INTEGER NOT NULL
			)`); err != nil {
				return err
			}
			if _, err := tx.Exec(`CREATE INDEX IF NOT EXISTS item_status_change_by_item ON item_status_change (item_id, at, id)`); err != nil {
				return err
			}
			has, err := hasColumn(tx, "item", "status_changed_at")
			if err != nil || has {
				return err
			}
			if err := addColumn(tx, "item", "status_changed_at", "INTEGER NOT NULL DEFAULT 0"); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE item SET status_changed_at = COALESCE(closed_at, touched_at, created_at)`); err != nil {
				return err
			}
			_, err = tx.Exec(`INSERT INTO item_status_change (item_id, from_status, to_status, at)
				SELECT id, 'new', status, closed_at FROM item WHERE closed_at IS NOT NULL AND status <> 'new'`)
			return err
		},
	},
	{
		version: 26,
		name:    "a report has notes for the team and somebody responsible",
		// A table of its own and not one more kind of comment: a dozen queries
		// read comment for a public page, a feed, a count or a link its reporter
		// holds, and a note must reach none of them. Kept apart, a query that
		// forgets about notes cannot show one.
		//
		// author_ref is the name it was signed with, for the day the account is
		// gone, as a reply keeps it. An account that is deleted leaves its notes
		// and lets go of its reports.
		fn: func(tx *sql.Tx) error {
			if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS item_note (
				id         INTEGER PRIMARY KEY AUTOINCREMENT,
				item_id    INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
				author_id  INTEGER REFERENCES app_user(id) ON DELETE SET NULL,
				author_ref TEXT    NOT NULL,
				body       TEXT    NOT NULL,
				created_at INTEGER NOT NULL
			)`); err != nil {
				return err
			}
			if _, err := tx.Exec(`CREATE INDEX IF NOT EXISTS item_note_by_item ON item_note (item_id, created_at, id)`); err != nil {
				return err
			}
			if err := addColumn(tx, "item", "assignee_id", "INTEGER REFERENCES app_user(id) ON DELETE SET NULL"); err != nil {
				return err
			}
			_, err := tx.Exec(`CREATE INDEX IF NOT EXISTS item_by_assignee ON item (assignee_id)`)
			return err
		},
	},
	{
		version: 27,
		name:    "a front page made from a theme shows the way to its whole lists",
		// Two themes were saved with that link left out, because it led away from
		// the page; it opens over it now. Only what those themes put there is
		// touched, once: whoever leaves the link out from here on keeps it so.
		fn: showWayToWholeLists,
	},
	{
		// A device taken off the list stays off: the browser it was still holds
		// its subscription and puts it back the next time it opens the panel.
		version: 28,
		name:    "a device taken off the push list stays off",
		fn: func(tx *sql.Tx) error {
			_, err := tx.Exec(`CREATE TABLE IF NOT EXISTS push_removed (
				user_id INTEGER NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
				ref     TEXT    NOT NULL,
				PRIMARY KEY (user_id, ref)
			)`)
			return err
		},
	},
	{
		// One channel for the server and one for each project become a list of
		// them. What was chosen is the first entry, and is taken out of where it
		// was, so that a channel removed later does not leave its token behind.
		version: 29,
		name:    "notification channels are a list",
		fn: func(tx *sql.Tx) error {
			for _, stmt := range []string{
				`CREATE TABLE IF NOT EXISTS channel (
					id         INTEGER PRIMARY KEY AUTOINCREMENT,
					repo_id    INTEGER REFERENCES repository(id) ON DELETE CASCADE,
					config     TEXT    NOT NULL,
					last_at    INTEGER NOT NULL DEFAULT 0,
					last_error TEXT    NOT NULL DEFAULT ''
				)`,
				`CREATE INDEX IF NOT EXISTS channel_by_repo ON channel (repo_id)`,
				`INSERT INTO channel (repo_id, config) SELECT id, notify_config FROM repository
				 WHERE CASE WHEN json_valid(notify_config) THEN COALESCE(json_extract(notify_config, '$.kind'), '') ELSE '' END <> ''
				 ORDER BY id`,
				`INSERT INTO channel (repo_id, config) SELECT NULL, value FROM settings
				 WHERE key = 'notify_channel'
				 AND CASE WHEN json_valid(value) THEN COALESCE(json_extract(value, '$.kind'), '') ELSE '' END NOT IN ('', 'server')`,
				`UPDATE repository SET notify_config = '{}'`,
				`DELETE FROM settings WHERE key = 'notify_channel'`,
			} {
				if _, err := tx.Exec(stmt); err != nil {
					return err
				}
			}
			return nil
		},
	},
	{
		// A list of reports saved without a number of rows showed eight up to
		// 1.4.8, and five is what an unset one means now. Those keep their
		// eight, once; a list made from here on follows the new number.
		version: 30,
		name:    "a list of reports saved without a number of rows keeps eight",
		fn:      keepEightRows,
	},
}

// keepEightRows writes the old number on the lists of reports that have none.
func keepEightRows(tx *sql.Tx) error {
	return editPage(tx, func(module map[string]any) bool {
		if module["kind"] != "reports" || module["rows"] != nil {
			return false
		}
		module["rows"] = 8
		return true
	})
}

// showWayToWholeLists clears hide_more from the modules the themes "doors" and "deck" made with it.
func showWayToWholeLists(tx *sql.Tx) error {
	made := map[string]string{"door-bug": "door", "door-idea": "door", "most-voted": "deck", "recently-done": "cards"}
	return editPage(tx, func(module map[string]any) bool {
		id, _ := module["id"].(string)
		if variant, ours := made[id]; ours && module["variant"] == variant && module["hide_more"] == true {
			delete(module, "hide_more")
			return true
		}
		return false
	})
}

// editPage hands every module of the stored front page to edit, and saves the page when one says it
// changed. A page that cannot be read is left as it is, which is what the front page itself does with one.
func editPage(tx *sql.Tx, edit func(module map[string]any) bool) error {
	var stored string
	err := tx.QueryRow(`SELECT value FROM settings WHERE key = 'landing_layout'`).Scan(&stored)
	if errors.Is(err, sql.ErrNoRows) || strings.TrimSpace(stored) == "" {
		return nil
	}
	if err != nil {
		return err
	}
	var page map[string]any
	read := json.NewDecoder(strings.NewReader(stored))
	read.UseNumber()
	if read.Decode(&page) != nil {
		return nil
	}
	changed := false
	bands, _ := page["bands"].([]any)
	for _, b := range bands {
		band, _ := b.(map[string]any)
		cells, _ := band["cells"].([]any)
		for _, c := range cells {
			modules, _ := c.([]any)
			for _, m := range modules {
				if module, ok := m.(map[string]any); ok && edit(module) {
					changed = true
				}
			}
		}
	}
	if !changed {
		return nil
	}
	out, err := json.Marshal(page)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE settings SET value = ? WHERE key = 'landing_layout'`, string(out))
	return err
}

// renameEmailToUsername is a no-op on any database that already has the column.
func renameEmailToUsername(tx *sql.Tx) error {
	has, err := hasColumn(tx, "app_user", "username")
	if err != nil || has {
		return err
	}
	_, err = tx.Exec(`ALTER TABLE app_user RENAME COLUMN email TO username`)
	return err
}
