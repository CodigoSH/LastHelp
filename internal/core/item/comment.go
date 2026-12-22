package item

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Who wrote a comment. The three are kept apart because they are moderated
// differently and drawn differently: the team's word is the answer, the
// reporter's is the follow-up, a visitor's is a contribution that waits.
type Author string

const (
	AuthorTeam     Author = "team"
	AuthorReporter Author = "reporter"
	AuthorVisitor  Author = "visitor"
)

// Comment is one message on an item.
type Comment struct {
	ID         int64
	ItemID     int64
	Author     Author
	AuthorRef  string // the team member's name; empty for the others
	AuthorID   int64  // the account that wrote it, 0 for a stranger or a reply from before the link
	HasAvatar  bool   // whether that account has a picture of its own
	Body       string
	Moderation Moderation
	CreatedAt  time.Time
	// Revision counts the changes to its words; publishing names the one it read.
	Revision int
}

const maxComment = 10_000

// authorName is the name a message is shown under: the account's, as it is called
// now, or the copy written with the message when there is no account to ask. Every
// query that reads a message selects this and joins app_user as u.
const authorName = `COALESCE(u.username, c.author_ref)`

// Comment adds a message.
//
// Anything not written by the team waits for a human, including the reporter's
// own follow-up: the secret link proves who they are, not that what they wrote
// belongs on a public page.
func (s Store) Comment(itemID int64, author Author, authorRef, body string, now time.Time) (Comment, error) {
	return s.write(itemID, author, authorRef, 0, body, now)
}

// TeamReply is a reply from an account of the team. The account is stored with it
// and the name is read from the account, so the reply keeps the name its author
// has now rather than the one they had the day they wrote it; name is the copy
// kept for the day the account is gone.
func (s Store) TeamReply(itemID, userID int64, name, body string, now time.Time) (Comment, error) {
	return s.write(itemID, AuthorTeam, name, userID, body, now)
}

func (s Store) write(itemID int64, author Author, authorRef string, authorID int64, body string, now time.Time) (Comment, error) {
	body = strings.TrimSpace(body)
	if body == "" {
		return Comment{}, fmt.Errorf("a comment needs something in it")
	}
	if tooLong(body, maxComment) {
		return Comment{}, fmt.Errorf("the comment is longer than %d characters", maxComment)
	}

	// Before anything is written: a reply and a visitor's comment go through the
	// same rule, because the conversation closes for both at once.
	if err := s.mayWriteOn(itemID, author, now); err != nil {
		return Comment{}, err
	}

	moderation := Pending
	if author == AuthorTeam {
		moderation = Published
	}

	var by any // NULL for anybody who is not an account
	if authorID != 0 {
		by = authorID
	}
	res, err := s.DB.Exec(`INSERT INTO comment
		(item_id, author_kind, author_ref, author_id, body, moderation_state, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		itemID, string(author), authorRef, by, body, string(moderation), now.Unix())
	if err != nil {
		if strings.Contains(err.Error(), "FOREIGN KEY constraint failed") {
			return Comment{}, ErrNotFound
		}
		return Comment{}, fmt.Errorf("storing the comment: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return Comment{}, fmt.Errorf("storing the comment: %w", err)
	}
	if author == AuthorTeam {
		if err := s.Touch(itemID, now); err != nil {
			return Comment{}, err
		}
	}
	return Comment{
		ID: id, ItemID: itemID, Author: author, AuthorRef: authorRef,
		Body: body, Moderation: moderation, CreatedAt: now,
	}, nil
}

// CommentCounts is how many published messages each of these reports has: what
// anybody reading its page would count there. One waiting for the team is not
// among them, and a note never is, because it is not a comment. A report with
// none is not in the map, which reads as zero.
func (s Store) CommentCounts(itemIDs []int64) (map[int64]int, error) {
	out := map[int64]int{}
	if len(itemIDs) == 0 {
		return out, nil
	}
	args := []any{string(Published)}
	for _, id := range itemIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(`SELECT item_id, count(*) FROM comment
		WHERE moderation_state = ? AND item_id IN (`+placeholders(len(itemIDs))+`) GROUP BY item_id`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting the comments: %w", err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int64
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, fmt.Errorf("counting the comments: %w", err)
		}
		out[id] = n
	}
	return out, rows.Err()
}

// Comments returns the thread. Published only unless the caller asks for the
// queue, so the public listing cannot accidentally show something waiting.
func (s Store) Comments(itemID int64, moderation Moderation) ([]Comment, error) {
	if moderation == "" {
		moderation = Published
	}
	rows, err := s.DB.Query(`SELECT c.id, c.item_id, c.author_kind, `+authorName+`, c.body,
		c.moderation_state, c.created_at, COALESCE(c.author_id, 0), COALESCE(u.avatar, '') <> '', c.revision
		FROM comment c LEFT JOIN app_user u ON u.id = c.author_id
		WHERE c.item_id = ? AND c.moderation_state = ? ORDER BY c.created_at, c.id`,
		itemID, string(moderation))
	if err != nil {
		return nil, fmt.Errorf("reading the thread: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var out []Comment
	for rows.Next() {
		var (
			c       Comment
			author  string
			mod     string
			created int64
		)
		if err := rows.Scan(&c.ID, &c.ItemID, &author, &c.AuthorRef, &c.Body, &mod, &created, &c.AuthorID, &c.HasAvatar, &c.Revision); err != nil {
			return nil, fmt.Errorf("reading the thread: %w", err)
		}
		c.Author = Author(author)
		c.Moderation = Moderation(mod)
		c.CreatedAt = time.Unix(created, 0)
		out = append(out, c)
	}
	return out, rows.Err()
}

// TeamAvatar is the picture of an account, for the one place it is served to
// anybody: beside a reply on a public page.
//
// Only an account that has written a reply has one to show. The address of a picture
// is an account number, and a rule that answered for any account would let whoever
// counts upwards learn who has an account on this installation and what they look
// like; this answers for the ones whose name is already on a page.
func (s Store) TeamAvatar(userID int64) (string, bool) {
	var picture string
	err := s.DB.QueryRow(`SELECT u.avatar FROM app_user u
		WHERE u.id = ? AND u.avatar <> ''
		AND EXISTS (SELECT 1 FROM comment c WHERE c.author_id = u.id AND c.author_kind = 'team')`,
		userID).Scan(&picture)
	if err != nil {
		return "", false
	}
	return picture, true
}

// Waiting is every comment on a repository that a person has still to look at,
// newest first, each carrying the report it was written on.
//
// It exists because the rest of this file did not add up to anything: a
// visitor's comment was stored as Pending and ApproveComment had no caller, so
// the queue was write-only. The public page said "a person will read this
// before it appears" and no person could — the promise was in the interface
// and the way to keep it was missing.
type Waiting struct {
	Comment
	ItemPublicID string
	ItemTitle    string

	// RepoID, because the queue that spans boards has to say which board each
	// message came from. A decision about a message whose place the reader
	// cannot identify is a decision taken blind.
	RepoID int64
}

// WaitingCommentsOn is the same queue across several boards at once.
//
// The panel had a queue per board and nothing above them, so finding the board
// with a message waiting meant opening every board to look. The count beside
// Reports knows which ones have something; this is what lets a person act on it
// without going to fetch it board by board.
//
// The caller decides which boards: this package is not the one that knows who
// may read what. An empty list is an empty answer rather than every board,
// because "no boards" and "all boards" must not be one keystroke apart.
func (s Store) WaitingCommentsOn(repoIDs []int64, limit int) ([]Waiting, error) {
	if len(repoIDs) == 0 {
		return nil, nil
	}
	if limit <= 0 {
		limit = 50
	}

	holes := strings.TrimSuffix(strings.Repeat("?,", len(repoIDs)), ",")
	args := make([]any, 0, len(repoIDs)+2)
	for _, id := range repoIDs {
		args = append(args, id)
	}
	args = append(args, string(Pending), limit)

	rows, err := s.DB.Query(`SELECT c.id, c.item_id, c.author_kind, `+authorName+`, c.body,
		c.moderation_state, c.created_at, i.public_id, i.title, i.repo_id, c.revision
		FROM comment c
		LEFT JOIN app_user u ON u.id = c.author_id
		JOIN item i ON i.id = c.item_id
		WHERE i.repo_id IN (`+holes+`) AND c.moderation_state = ?
		ORDER BY c.created_at DESC, c.id DESC LIMIT ?`, args...)
	if err != nil {
		return nil, fmt.Errorf("reading the comment queue: %w", err)
	}
	defer func() { _ = rows.Close() }()
	return scanWaiting(rows)
}

func (s Store) WaitingComments(repoID int64, limit int) ([]Waiting, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := s.DB.Query(`SELECT c.id, c.item_id, c.author_kind, `+authorName+`, c.body,
		c.moderation_state, c.created_at, i.public_id, i.title, i.repo_id, c.revision
		FROM comment c
		LEFT JOIN app_user u ON u.id = c.author_id
		JOIN item i ON i.id = c.item_id
		WHERE i.repo_id = ? AND c.moderation_state = ?
		ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
		repoID, string(Pending), limit)
	if err != nil {
		return nil, fmt.Errorf("reading the comment queue: %w", err)
	}
	defer func() { _ = rows.Close() }()
	return scanWaiting(rows)
}

// scanWaiting reads the eleven columns both queues select.
//
// Shared rather than written twice: the two queries differ in their WHERE and
// in nothing else, and a second copy of this loop is a second place to forget a
// column the day one is added.
func scanWaiting(rows *sql.Rows) ([]Waiting, error) {
	var out []Waiting
	for rows.Next() {
		var (
			w       Waiting
			author  string
			mod     string
			created int64
		)
		if err := rows.Scan(&w.ID, &w.ItemID, &author, &w.AuthorRef, &w.Body, &mod, &created,
			&w.ItemPublicID, &w.ItemTitle, &w.RepoID, &w.Revision); err != nil {
			return nil, fmt.Errorf("reading the comment queue: %w", err)
		}
		w.Author = Author(author)
		w.Moderation = Moderation(mod)
		w.CreatedAt = time.Unix(created, 0)
		out = append(out, w)
	}
	return out, rows.Err()
}

// CommentItem is which report a comment belongs to, which is what authorising
// a decision about it needs: the rules are written about repositories, and a
// comment id on its own names nothing they can answer about.
func (s Store) CommentItem(commentID int64) (Item, error) {
	var itemID int64
	if err := s.DB.QueryRow(`SELECT item_id FROM comment WHERE id = ?`, commentID).Scan(&itemID); err != nil {
		return Item{}, ErrNotFound
	}
	return s.ByID(itemID)
}

// CommentByID is one message, whatever its state: who wrote it decides who may
// add a picture to it, and its state whether the picture may be seen.
func (s Store) CommentByID(id int64) (Comment, error) {
	var c Comment
	var author, moderation string
	var created int64
	err := s.DB.QueryRow(`SELECT c.id, c.item_id, c.author_kind, `+authorName+`, c.body, c.moderation_state, c.created_at, c.revision
		FROM comment c LEFT JOIN app_user u ON u.id = c.author_id WHERE c.id = ?`, id).Scan(&c.ID, &c.ItemID, &author, &c.AuthorRef, &c.Body, &moderation, &created, &c.Revision)
	if errors.Is(err, sql.ErrNoRows) {
		return Comment{}, ErrNotFound
	}
	if err != nil {
		return Comment{}, fmt.Errorf("reading the comment: %w", err)
	}
	c.Author, c.Moderation, c.CreatedAt = Author(author), Moderation(moderation), time.Unix(created, 0)
	return c, nil
}

// DeleteComment removes a comment or a team reply for good. Rejecting hides
// one and keeps it; this is for what should not be kept at all.
func (s Store) DeleteComment(id int64) error {
	res, err := s.DB.Exec(`DELETE FROM comment WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("deleting the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	return nil
}

// EditComment rewrites a comment or a team reply, with the limits it was
// written under. Who wrote it and whether it is published do not change: a
// correction is not a new message, and not a way round the queue.
func (s Store) EditComment(id int64, body string) error {
	body = strings.TrimSpace(body)
	if body == "" {
		return fmt.Errorf("a comment needs something in it")
	}
	if tooLong(body, maxComment) {
		return fmt.Errorf("the comment is longer than %d characters", maxComment)
	}
	res, err := s.DB.Exec(`UPDATE comment SET body = ?, revision = revision + 1 WHERE id = ?`, body, id)
	if err != nil {
		return fmt.Errorf("editing the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	return nil
}

// ApproveComment publishes one that was waiting, as the text that was read: a
// message its author changed since is refused, and has to be read again.
func (s Store) ApproveComment(id int64, revision int) error {
	res, err := s.DB.Exec(`UPDATE comment SET moderation_state = ? WHERE id = ? AND revision = ?`,
		string(Published), id, revision)
	if err != nil {
		return fmt.Errorf("approving the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil {
		return fmt.Errorf("approving the comment: %w", err)
	} else if n == 0 {
		var there int
		if err := s.DB.QueryRow(`SELECT count(*) FROM comment WHERE id = ?`, id).Scan(&there); err != nil {
			return fmt.Errorf("approving the comment: %w", err)
		}
		if there == 0 {
			return ErrNotFound
		}
		return ErrChanged
	}
	return nil
}

// RejectComment hides one without deleting it, for the same reason a rejected
// item is kept: a queue nobody can audit starts turning people away invisibly.
func (s Store) RejectComment(id int64) error {
	res, err := s.DB.Exec(`UPDATE comment SET moderation_state = ? WHERE id = ?`, string(Rejected), id)
	if err != nil {
		return fmt.Errorf("rejecting the comment: %w", err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	// The words are kept for audit; the pictures are not — a picture is the
	// thing most likely to be why a message was turned down.
	if _, err := s.DB.Exec(`DELETE FROM item_image WHERE comment_id = ?`, id); err != nil {
		return fmt.Errorf("removing the message's pictures: %w", err)
	}
	return nil
}

// PendingOnBoard is what is waiting for a person on one board.
//
// Returned per board, with the organisation beside it, because the caller has
// to decide board by board whether this account may see it at all. Summing here
// would mean this package deciding who may look — and the whole point of
// keeping that in one place is that it is decided in one place.
type PendingOnBoard struct {
	RepoID   int64
	OrgID    int64
	Reports  int
	Messages int
}

// PendingByBoard counts what is waiting on every board, whoever is asking.
//
// Two queries rather than one join: a board with pending comments and no
// pending reports has to appear, and so does the reverse, which a single join
// over both tables does not give without an outer join per side. Boards with
// nothing waiting are left out entirely — the common case is that most of them
// have nothing, and a caller summing an absent board adds zero either way.
func (s Store) PendingByBoard() ([]PendingOnBoard, error) {
	byRepo := map[int64]*PendingOnBoard{}

	add := func(query string, into func(*PendingOnBoard, int)) error {
		rows, err := s.DB.Query(query, string(Pending))
		if err != nil {
			return fmt.Errorf("counting what is waiting: %w", err)
		}
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			var repoID, orgID int64
			var n int
			if err := rows.Scan(&repoID, &orgID, &n); err != nil {
				return fmt.Errorf("counting what is waiting: %w", err)
			}
			if byRepo[repoID] == nil {
				byRepo[repoID] = &PendingOnBoard{RepoID: repoID, OrgID: orgID}
			}
			into(byRepo[repoID], n)
		}
		return rows.Err()
	}

	if err := add(`
		SELECT i.repo_id, r.org_id, COUNT(*)
		FROM item i JOIN repository r ON r.id = i.repo_id
		WHERE i.moderation_state = ?
		GROUP BY i.repo_id, r.org_id`,
		func(p *PendingOnBoard, n int) { p.Reports = n }); err != nil {
		return nil, err
	}

	if err := add(`
		SELECT i.repo_id, r.org_id, COUNT(*)
		FROM comment c
		JOIN item i ON i.id = c.item_id
		JOIN repository r ON r.id = i.repo_id
		WHERE c.moderation_state = ?
		GROUP BY i.repo_id, r.org_id`,
		func(p *PendingOnBoard, n int) { p.Messages = n }); err != nil {
		return nil, err
	}

	out := make([]PendingOnBoard, 0, len(byRepo))
	for _, p := range byRepo {
		out = append(out, *p)
	}
	return out, nil
}
