package item

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// What whoever reported may still do with their report: change it or take it
// back, while it waits for review and nobody on the team has acted on it.

var (
	// ErrLocked is a report that is no longer its reporter's to change.
	ErrLocked = errors.New("the report can no longer be changed by its reporter")
	// ErrChanged is a report that changed after the reviewer read it.
	ErrChanged = errors.New("the report changed after it was read")
)

// reporterHolds is the condition itself, written into every statement that
// changes something on the reporter's say-so: one statement is atomic, so a
// decision taken at the same moment cannot slip between a check and a write.
const reporterHolds = ` AND moderation_state = 'pending' AND touched_at IS NULL`

// Editable says whether whoever reported it may still change or delete it.
func (i Item) Editable() bool { return i.Moderation == Pending && !i.Touched }

// Touch records that the team acted on a report. The first time is the one
// kept, and it is never undone: a status put back is still a report that was
// being worked on.
func (s Store) Touch(id int64, now time.Time) error {
	if _, err := s.DB.Exec(`UPDATE item SET touched_at = COALESCE(touched_at, ?) WHERE id = ?`,
		now.Unix(), id); err != nil {
		return fmt.Errorf("marking the report as handled: %w", err)
	}
	return nil
}

// ReporterEdit rewrites what the reporter wrote: the title, the description and
// the answers. The kind stays. The answers are replaced as a whole.
//
// Several statements, so the caller hands in a Store on a transaction.
func (s Store) ReporterEdit(id int64, title, body string, fields []Field) error {
	title, body = strings.TrimSpace(title), strings.TrimSpace(body)
	if err := checkText(title, body); err != nil {
		return err
	}
	res, err := s.DB.Exec(`UPDATE item SET title = ?, body = ?, body_hash = ?, revision = revision + 1
		WHERE id = ?`+reporterHolds, title, body, BodyHash(title, body), id)
	if err != nil {
		return fmt.Errorf("editing the report: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("editing the report: %w", err)
	} else if n == 0 {
		return ErrLocked
	}
	if _, err := s.DB.Exec(`DELETE FROM item_field WHERE item_id = ?`, id); err != nil {
		return fmt.Errorf("replacing the answers: %w", err)
	}
	return s.writeFields(id, fields)
}

// ReporterChanged counts a change that is not in the text, a picture added, so
// that whoever read the report before it is told so.
func (s Store) ReporterChanged(id int64) error {
	res, err := s.DB.Exec(`UPDATE item SET revision = revision + 1 WHERE id = ?`+reporterHolds, id)
	if err != nil {
		return fmt.Errorf("marking the report as changed: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("marking the report as changed: %w", err)
	} else if n == 0 {
		return ErrLocked
	}
	return nil
}

// ReporterDelete removes a report its reporter takes back, with everything
// hanging from it.
func (s Store) ReporterDelete(id int64) error {
	res, err := s.DB.Exec(`DELETE FROM item WHERE id = ?`+reporterHolds, id)
	if err != nil {
		return fmt.Errorf("deleting the report: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("deleting the report: %w", err)
	} else if n == 0 {
		return ErrLocked
	}
	return nil
}

// MayChangeComments says whether whoever reported may still change or take back
// their own messages: while the team has not closed the report. Closing it is
// the team saying the conversation has its answer.
func (i Item) MayChangeComments() bool { return !i.Status.Closes() }

// ReporterEditComment rewrites a message its reporter wrote, published or not,
// and sends it back to the team: what was read is no longer what says it. A
// message the team turned down stays turned down. The report being open is the
// caller's to check, with the item in hand.
func (s Store) ReporterEditComment(id int64, body string) error {
	body = strings.TrimSpace(body)
	if body == "" {
		return fmt.Errorf("a comment needs something in it")
	}
	if tooLong(body, maxComment) {
		return fmt.Errorf("the comment is longer than %d characters", maxComment)
	}
	res, err := s.DB.Exec(`UPDATE comment SET body = ?, moderation_state = ?, revision = revision + 1
		WHERE id = ? AND author_kind = ? AND moderation_state IN (?, ?)`,
		body, string(Pending), id, string(AuthorReporter), string(Pending), string(Published))
	if err != nil {
		return fmt.Errorf("editing the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("editing the comment: %w", err)
	} else if n == 0 {
		return ErrLocked
	}
	return nil
}

// ReporterDeleteComment takes back a message its reporter wrote, with its
// pictures.
func (s Store) ReporterDeleteComment(id int64) error {
	res, err := s.DB.Exec(`DELETE FROM comment WHERE id = ? AND author_kind = ? AND moderation_state IN (?, ?)`,
		id, string(AuthorReporter), string(Pending), string(Published))
	if err != nil {
		return fmt.Errorf("deleting the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("deleting the comment: %w", err)
	} else if n == 0 {
		return ErrLocked
	}
	return nil
}
