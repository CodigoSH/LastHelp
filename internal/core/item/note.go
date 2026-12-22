package item

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Note is something the team writes for itself on a report.
//
// It is not a Comment. Whoever reported it never learns it exists: it is on no
// public page, in no feed, in no issue and in no count, it sends no notice, and
// it does not mark the report as touched, which would end the time its reporter
// may change it and so say that something happened.
type Note struct {
	ID        int64
	ItemID    int64
	AuthorID  int64  // the account that wrote it, 0 once it is gone
	AuthorRef string // its name now, or the one it signed with once it is gone
	Body      string
	CreatedAt time.Time
	// Avatar is the author's picture, empty for none. PublicAvatar says it is
	// already served to anybody, beside a reply of theirs.
	Avatar       string
	PublicAvatar bool
}

// ErrBadNote is a note with nothing in it, or too much.
var ErrBadNote = errors.New("a note needs between one character and the limit")

func noteBody(body string) (string, error) {
	body = strings.TrimSpace(body)
	if body == "" || tooLong(body, maxComment) {
		return "", ErrBadNote
	}
	return body, nil
}

// AddNote keeps a note on a report, whatever state the report is in: what the
// team has to say to itself does not end when the conversation does.
func (s Store) AddNote(itemID, userID int64, name, body string, now time.Time) (int64, error) {
	body, err := noteBody(body)
	if err != nil {
		return 0, err
	}
	res, err := s.DB.Exec(`INSERT INTO item_note (item_id, author_id, author_ref, body, created_at)
		VALUES (?, ?, ?, ?, ?)`, itemID, userID, name, body, now.Unix())
	if err != nil {
		if strings.Contains(err.Error(), "FOREIGN KEY constraint failed") {
			return 0, ErrNotFound
		}
		return 0, fmt.Errorf("storing the note: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, fmt.Errorf("storing the note: %w", err)
	}
	return id, nil
}

// Notes is what the team wrote on a report, the first first.
func (s Store) Notes(itemID int64) ([]Note, error) {
	rows, err := s.DB.Query(`SELECT n.id, n.item_id, COALESCE(n.author_id, 0), COALESCE(u.username, n.author_ref),
		n.body, n.created_at, COALESCE(u.avatar, ''),
		EXISTS (SELECT 1 FROM comment c WHERE c.author_id = u.id AND c.author_kind = ?)
		FROM item_note n LEFT JOIN app_user u ON u.id = n.author_id
		WHERE n.item_id = ? ORDER BY n.created_at, n.id`, string(AuthorTeam), itemID)
	if err != nil {
		return nil, fmt.Errorf("reading the notes: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var out []Note
	for rows.Next() {
		var n Note
		var created int64
		if err := rows.Scan(&n.ID, &n.ItemID, &n.AuthorID, &n.AuthorRef, &n.Body, &created, &n.Avatar, &n.PublicAvatar); err != nil {
			return nil, fmt.Errorf("reading the notes: %w", err)
		}
		n.CreatedAt = time.Unix(created, 0)
		out = append(out, n)
	}
	return out, rows.Err()
}

// NoteByID is one note, as much of it as deciding who may change it takes.
func (s Store) NoteByID(id int64) (Note, error) {
	n := Note{ID: id}
	err := s.DB.QueryRow(`SELECT item_id, COALESCE(author_id, 0) FROM item_note WHERE id = ?`, id).Scan(&n.ItemID, &n.AuthorID)
	if errors.Is(err, sql.ErrNoRows) {
		return Note{}, ErrNotFound
	}
	if err != nil {
		return Note{}, fmt.Errorf("reading the note: %w", err)
	}
	return n, nil
}

// EditNote rewrites a note. Who wrote it and when stay.
func (s Store) EditNote(id int64, body string) error {
	body, err := noteBody(body)
	if err != nil {
		return err
	}
	return s.oneNote("editing", `UPDATE item_note SET body = ? WHERE id = ?`, body, id)
}

// DeleteNote removes a note for good.
func (s Store) DeleteNote(id int64) error {
	return s.oneNote("deleting", `DELETE FROM item_note WHERE id = ?`, id)
}

func (s Store) oneNote(doing, query string, args ...any) error {
	res, err := s.DB.Exec(query, args...)
	if err != nil {
		return fmt.Errorf("%s the note: %w", doing, err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	return nil
}

// Assign makes an account responsible for a report, or nobody with 0, and says
// whether that changed anything: giving a report to whoever has it already is
// not news to them. Whether the account works on the board is the caller's to
// have asked.
//
// It leaves the report as it was for everybody outside the team, as a note does.
func (s Store) Assign(itemID, userID int64) (changed bool, err error) {
	var who any // NULL for nobody
	if userID != 0 {
		who = userID
	}
	res, err := s.DB.Exec(`UPDATE item SET assignee_id = ? WHERE id = ? AND assignee_id IS NOT ?`, who, itemID, who)
	if err != nil {
		return false, fmt.Errorf("assigning the report: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("assigning the report: %w", err)
	}
	return n > 0, nil
}

// Assignees is the name of everybody responsible for one of these reports, by
// account.
func (s Store) Assignees(items []Item) (map[int64]string, error) {
	out := map[int64]string{}
	var args []any
	for _, it := range items {
		if _, seen := out[it.AssigneeID]; it.AssigneeID == 0 || seen {
			continue
		}
		out[it.AssigneeID] = ""
		args = append(args, it.AssigneeID)
	}
	if len(args) == 0 {
		return out, nil
	}
	rows, err := s.DB.Query(`SELECT id, username FROM app_user WHERE id IN (`+placeholders(len(args))+`)`, args...)
	if err != nil {
		return nil, fmt.Errorf("reading who is responsible: %w", err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int64
		var name string
		if err := rows.Scan(&id, &name); err != nil {
			return nil, fmt.Errorf("reading who is responsible: %w", err)
		}
		out[id] = name
	}
	return out, rows.Err()
}
