package item

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Approve publishes something that was waiting.
func (s Store) Approve(id int64, now time.Time) error {
	return s.setModeration(id, Published, now)
}

// ApproveRevision publishes the report only if it is still the one that was
// read, so nothing its reporter wrote afterwards is published unseen.
func (s Store) ApproveRevision(id int64, revision int, now time.Time) error {
	res, err := s.DB.Exec(`UPDATE item SET moderation_state = ?,
		published_at = COALESCE(published_at, ?) WHERE id = ? AND revision = ?`,
		string(Published), now.Unix(), id, revision)
	if err != nil {
		return fmt.Errorf("publishing: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("publishing: %w", err)
	}
	if n == 0 {
		var there int
		if err := s.DB.QueryRow(`SELECT count(*) FROM item WHERE id = ?`, id).Scan(&there); err != nil {
			return fmt.Errorf("publishing: %w", err)
		}
		if there == 0 {
			return ErrNotFound
		}
		return ErrChanged
	}
	return nil
}

// Reject hides it without deleting it.
//
// Kept rather than removed, and for a reason worth stating: without the
// rejected pile there is no way to find out who is being turned away by
// mistake, and a moderation queue nobody can audit is one that quietly starts
// rejecting a language, a phrasing, or a person.
func (s Store) Reject(id int64, now time.Time) error {
	return s.setModeration(id, Rejected, now)
}

// MarkSpam is Reject plus a signal. What it marks is what teaches the filters,
// which is why it is a different verb rather than a checkbox on the same one.
func (s Store) MarkSpam(id int64, now time.Time) error {
	return s.setModeration(id, Spam, now)
}

func (s Store) setModeration(id int64, state Moderation, now time.Time) error {
	published := any(nil)
	if state == Published {
		published = now.Unix()
	}
	res, err := s.DB.Exec(`UPDATE item SET moderation_state = ?,
		published_at = COALESCE(published_at, ?) WHERE id = ?`, string(state), published, id)
	if err != nil {
		return fmt.Errorf("moderating: %w", err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	// A report turned down is on no page, so neither are its pictures, and
	// nothing waits for an hourly sweep to make that true.
	if state == Rejected || state == Spam {
		return s.forgetImagesOf(id)
	}
	return nil
}

// SetStatus moves something along its own vocabulary.
//
// The status set is per kind and closed. A status nobody wrote a screen for
// renders as blank, so it is refused here rather than stored.
func (s Store) SetStatus(id int64, status Status, now time.Time) error {
	var kind, current string
	if err := s.DB.QueryRow(`SELECT kind, status FROM item WHERE id = ?`, id).Scan(&kind, &current); err != nil {
		return ErrNotFound
	}
	if !validStatus(Kind(kind), status) {
		return fmt.Errorf("a %s cannot be %q; it may be one of %v", kind, status, StatusesFor(Kind(kind)))
	}
	// Choosing the status it already has is not a change: it keeps its day and
	// adds nothing to the history.
	if string(status) == current {
		return s.Touch(id, now)
	}

	closed := any(nil)
	if status.Closes() {
		closed = now.Unix()
	}
	_, err := s.DB.Exec(`UPDATE item SET status = ?, closed_at = ?, status_changed_at = ? WHERE id = ?`,
		string(status), closed, now.Unix(), id)
	if err != nil {
		return fmt.Errorf("setting the status: %w", err)
	}
	if _, err := s.DB.Exec(`INSERT INTO item_status_change (item_id, from_status, to_status, at)
		VALUES (?, ?, ?, ?)`, id, current, string(status), now.Unix()); err != nil {
		return fmt.Errorf("keeping the change of status: %w", err)
	}
	return s.Touch(id, now)
}

// StatusChange is one move from a status to another, and the day it happened.
type StatusChange struct {
	From, To Status
	At       time.Time
}

// History is every change of status the item has had, the first first. Empty
// for one that has never changed, and for what was moved before changes were
// kept without a day to say when.
func (s Store) History(id int64) ([]StatusChange, error) {
	rows, err := s.DB.Query(`SELECT from_status, to_status, at FROM item_status_change
		WHERE item_id = ? ORDER BY at, id`, id)
	if err != nil {
		return nil, fmt.Errorf("reading the history: %w", err)
	}
	defer rows.Close()
	out := []StatusChange{}
	for rows.Next() {
		var from, to string
		var at int64
		if err := rows.Scan(&from, &to, &at); err != nil {
			return nil, fmt.Errorf("reading the history: %w", err)
		}
		out = append(out, StatusChange{From: Status(from), To: Status(to), At: time.Unix(at, 0)})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("reading the history: %w", err)
	}
	return out, nil
}

// Merge folds a duplicate into the one that survives, moving its votes across.
//
// The votes move rather than being added: two people who voted both items must
// count once afterwards, which is what the primary key on (item, voter) gives
// for free, and adding the counts would double them.
func (s Store) Merge(duplicateID, survivorID int64, now time.Time) error {
	if duplicateID == survivorID {
		return errors.New("an item cannot be merged into itself")
	}

	if _, err := s.DB.Exec(`INSERT INTO vote (item_id, voter_id, created_at)
		SELECT ?, voter_id, created_at FROM vote WHERE item_id = ?
		ON CONFLICT (item_id, voter_id) DO NOTHING`, survivorID, duplicateID); err != nil {
		return fmt.Errorf("moving the votes: %w", err)
	}
	if _, err := s.DB.Exec(`UPDATE item SET vote_count =
		(SELECT count(*) FROM vote WHERE item_id = ?) WHERE id = ?`,
		survivorID, survivorID); err != nil {
		return fmt.Errorf("recounting: %w", err)
	}
	// The pictures on the duplicate itself go with its votes, after the ones
	// the survivor already has: the duplicate is about to be turned down, and a
	// turned-down report keeps nothing. Pictures on its messages stay with
	// those messages, which stay with the duplicate.
	if _, err := s.DB.Exec(`UPDATE item_image SET item_id = ?, position = position +
			(SELECT count(*) FROM item_image WHERE item_id = ? AND comment_id IS NULL)
		WHERE item_id = ? AND comment_id IS NULL`, survivorID, survivorID, duplicateID); err != nil {
		return fmt.Errorf("moving the pictures: %w", err)
	}
	res, err := s.DB.Exec(`UPDATE item SET merged_into = ?, moderation_state = ?, closed_at = ?, status_changed_at = ?
		WHERE id = ?`, survivorID, string(Rejected), now.Unix(), now.Unix(), duplicateID)
	if err != nil {
		return fmt.Errorf("merging: %w", err)
	}
	if n, err := res.RowsAffected(); err == nil && n == 0 {
		return ErrNotFound
	}
	// The one that survives now carries somebody else's votes and pictures.
	if err := s.Touch(survivorID, now); err != nil {
		return err
	}
	return s.Touch(duplicateID, now)
}

// Filter narrows a listing.
type Filter struct {
	RepoID int64
	// RepoIDs is several boards at once, which is what the panel's own listing
	// needs: somebody who triages four repositories wants one screen, not four.
	// When it is set RepoID is ignored; when both are empty nothing matches,
	// which is the direction a mistake here should fail in.
	RepoIDs []int64
	Kind    Kind   // empty for both
	Status  Status // empty for any
	// Statuses is several at once. When it is set Status is ignored: the front
	// page asks for "the ones that are finished", which is two statuses in two
	// different vocabularies — an idea is done, a bug is closed.
	Statuses   []Status
	Moderation Moderation // empty for published only
	// Moderations is several at once, for the team's archive. When it is set Moderation and AnyModeration are
	// ignored; the caller has said exactly which states it means.
	Moderations []Moderation
	// AnyModeration returns every state, including what is still waiting for a
	// person. It has to be asked for by name: the public listing leaves the
	// zero value alone and therefore cannot show something unreviewed by
	// accident, which is the whole reason the default is "published" and not
	// "everything".
	AnyModeration bool
	Search        string // empty for everything
	// AsTyped reads Search as something still being written: its last word
	// matches any word it begins, so "dar" already finds "dark". A search box
	// that answers while somebody types needs it; one that answers a finished
	// question does not.
	AsTyped    bool
	SortByVote bool
	// SortOldest is what has been left the longest first, by the day of its last change of status. For a team
	// working through a queue the useful question is not what arrived last but what nobody has touched for longest.
	SortOldest bool
	// SortByActivity is what changed status last first, which is the day it was reported for what has not
	// changed. Without it a report the team moved yesterday stays where the day it was reported put it.
	SortByActivity bool
	// ChangedSince keeps what last changed at or after this moment (seconds), and ChangedBefore what last changed
	// before it. The day of the last change of status, or the day it was reported for what has not changed: the same
	// day the list is ordered by and the rows show. For "the last week" and for "what has been left more than a
	// month"; zero means no limit on that side.
	ChangedSince  int64
	ChangedBefore int64
	// During keeps what happened between two moments. The zero value is no limit.
	During Span
	// Unanswered keeps what no member of the team has written on. Asked for by
	// name, and the caller says which states it means: a report that was closed
	// without a word is a different question from one still waiting for one.
	Unanswered bool
	// AssigneeID keeps what this account is responsible for; 0 is everything.
	AssigneeID int64
	// SortByClosed is newest finished first, and takes only what has actually
	// finished: an item with no closing time has not, whatever its status says,
	// and sorting those by a null would put them somewhere arbitrary.
	SortByClosed bool
	Limit        int
	Offset       int
}

// Span is two moments, from the first and short of the second, and what has to have happened between them: the report
// came in, or it was resolved. With both, either is enough.
type Span struct {
	From, To           int64
	Received, Resolved bool
}

// List returns what matches, newest or most-wanted first.
//
// The default is published items only. A caller that wants the queue asks for
// it by name, which means the public listing cannot accidentally include
// something waiting for a human.
func (s Store) List(f Filter) ([]Item, error) {
	where, args := f.where()
	query := `SELECT ` + itemColumns + ` FROM item WHERE ` + where

	switch {
	case f.SortByVote:
		query += ` ORDER BY vote_count DESC, created_at DESC, id DESC`
	case f.SortByClosed:
		query += ` ORDER BY closed_at DESC, id DESC`
	case f.SortOldest:
		query += ` ORDER BY max(status_changed_at, created_at) ASC, id ASC`
	case f.SortByActivity:
		// max() because a row written without the column reads 0, and has not changed since it was reported.
		query += ` ORDER BY max(status_changed_at, created_at) DESC, id DESC`
	default:
		// With the id to break a tie: two reports made in the same second must not swap places between two requests.
		query += ` ORDER BY created_at DESC, id DESC`
	}

	limit := f.Limit
	if limit <= 0 || limit > 200 {
		// Every listing is bounded. An unbounded query over a table the public
		// can add rows to is a page that gets slower every week and then stops.
		limit = 50
	}
	query += fmt.Sprintf(" LIMIT %d OFFSET %d", limit, max(f.Offset, 0))

	rows, err := s.DB.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("listing items: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var out []Item
	for rows.Next() {
		it, err := s.scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// Tally is how many items a filter matches, without the limit: what a list
// says it is showing some of. It reads the same conditions List does, from
// the same function, so the two cannot disagree about what "these" are.
func (s Store) Tally(f Filter) (int, error) {
	where, args := f.where()
	var n int
	if err := s.DB.QueryRow(`SELECT count(*) FROM item WHERE `+where, args...).Scan(&n); err != nil {
		return 0, fmt.Errorf("counting items: %w", err)
	}
	return n, nil
}

// Spread is Tally by status: how many of what a filter matches are in each.
func (s Store) Spread(f Filter) (map[Status]int, error) {
	where, args := f.where()
	rows, err := s.DB.Query(`SELECT status, count(*) FROM item WHERE `+where+` GROUP BY status`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting items by status: %w", err)
	}
	defer func() { _ = rows.Close() }()
	out := map[Status]int{}
	for rows.Next() {
		var st Status
		var n int
		if err := rows.Scan(&st, &n); err != nil {
			return nil, err
		}
		out[st] = n
	}
	return out, rows.Err()
}

// where is the filter as SQL conditions and their arguments: one place, for
// both the list and its count.
func (f Filter) where() (string, []any) {
	where := []string{"merged_into IS NULL"}
	var args []any

	if len(f.RepoIDs) > 0 {
		where = append(where, "repo_id IN ("+placeholders(len(f.RepoIDs))+")")
		for _, id := range f.RepoIDs {
			args = append(args, id)
		}
	} else {
		where = append(where, "repo_id = ?")
		args = append(args, f.RepoID)
	}

	switch {
	case len(f.Moderations) > 0:
		where = append(where, "moderation_state IN ("+placeholders(len(f.Moderations))+")")
		for _, m := range f.Moderations {
			args = append(args, string(m))
		}
	case f.AnyModeration:
		// Every state, asked for by name.
	case f.Moderation == "":
		where = append(where, "moderation_state = ?")
		args = append(args, string(Published))
	default:
		where = append(where, "moderation_state = ?")
		args = append(args, string(f.Moderation))
	}
	if f.Kind != "" {
		where = append(where, "kind = ?")
		args = append(args, string(f.Kind))
	}
	switch {
	case len(f.Statuses) > 0:
		where = append(where, "status IN ("+placeholders(len(f.Statuses))+")")
		for _, st := range f.Statuses {
			args = append(args, string(st))
		}
	case f.Status != "":
		where = append(where, "status = ?")
		args = append(args, string(f.Status))
	}
	// max() because a row written without the column reads 0, and has not changed since it was reported.
	if f.ChangedSince > 0 {
		where = append(where, "max(status_changed_at, created_at) >= ?")
		args = append(args, f.ChangedSince)
	}
	if f.ChangedBefore > 0 {
		where = append(where, "max(status_changed_at, created_at) < ?")
		args = append(args, f.ChangedBefore)
	}
	var during []string
	if f.During.Received {
		during = append(during, "(created_at >= ? AND created_at < ?)")
		args = append(args, f.During.From, f.During.To)
	}
	if f.During.Resolved {
		during = append(during, "(closed_at >= ? AND closed_at < ? AND status IN ('"+string(StatusDone)+"', '"+string(StatusClosed)+"'))")
		args = append(args, f.During.From, f.During.To)
	}
	if len(during) > 0 {
		where = append(where, "("+strings.Join(during, " OR ")+")")
	}
	if f.SortByClosed {
		where = append(where, "closed_at IS NOT NULL")
	}
	if f.Unanswered {
		where = append(where, "NOT EXISTS (SELECT 1 FROM comment c WHERE c.item_id = item.id AND c.author_kind = ?)")
		args = append(args, string(AuthorTeam))
	}
	if f.AssigneeID != 0 {
		where = append(where, "assignee_id = ?")
		args = append(args, f.AssigneeID)
	}

	// The search is a subquery rather than a join, on purpose. item_fts has its
	// own title and body columns, so joining it makes every unqualified column
	// ambiguous and forces the select list to be rewritten with a prefix — and
	// a helper that rewrites a column list by splitting on commas breaks on the
	// COALESCE that is already in it. This needs no rewriting at all.
	if q := strings.TrimSpace(f.Search); q != "" {
		where = append(where, "id IN (SELECT rowid FROM item_fts WHERE item_fts MATCH ?)")
		args = append(args, ftsQuery(q, f.AsTyped))
	}
	return strings.Join(where, " AND "), args
}

// Similar is the "this looks like these three" hint, shown while somebody is
// still typing a title.
//
// FTS5 over the text we already store, rather than embeddings from a paid API
// that would also be shown everything the public writes. It finds less; it
// costs nothing, runs instantly, and never leaves the binary.
func (s Store) Similar(repoID int64, title string, limit int) ([]Item, error) {
	if strings.TrimSpace(title) == "" {
		return nil, nil
	}
	if limit <= 0 {
		limit = 3
	}
	return s.List(Filter{RepoID: repoID, Search: title, SortByVote: true, Limit: limit})
}

// ftsQuery turns what somebody typed into something FTS5 will accept.
//
// Every token is quoted, because the syntax has operators — NEAR, OR, a bare
// asterisk, an unbalanced quote — and a title containing one would otherwise be
// a syntax error rather than a search. This is the same class of bug as an
// unescaped quote in SQL, and it is not solved by parameters: the parameter is
// the query language.
//
// asTyped marks the last token as a prefix. The asterisk goes outside the
// quotes, where FTS5 reads it as the prefix operator on a quoted string rather
// than as part of what is searched for.
func ftsQuery(input string, asTyped bool) string {
	fields := strings.Fields(input)
	quoted := make([]string, 0, len(fields))
	for _, f := range fields {
		f = strings.ReplaceAll(f, `"`, "")
		if f == "" {
			continue
		}
		quoted = append(quoted, `"`+f+`"`)
	}
	if len(quoted) == 0 {
		return `""`
	}
	if asTyped {
		quoted[len(quoted)-1] += "*"
	}
	return strings.Join(quoted, " OR ")
}

// placeholders is the "?, ?, ?" for an IN clause of a known length.
//
// The values are still bound; only the number of slots is built by hand, which
// is the one thing a parameter cannot carry.
func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?, ", n), ", ")
}

// countable is the set of columns Counts may group by.
//
// A whitelist rather than a quoted identifier: the column name goes into the
// query as text, and the only safe way to put a caller's string there is to not
// put a caller's string there.
var countable = map[string]bool{"status": true, "kind": true, "moderation_state": true}

// Load is the work in one repository: what is waiting for the team, and what is
// published and still open, by kind.
type Load struct{ Pending, Bugs, Ideas int }

// Loads is the work in each of these repositories, in one query. A repository
// with nothing in it is not in the map, which reads as zeros.
func (s Store) Loads(repoIDs []int64) (map[int64]Load, error) {
	out := map[int64]Load{}
	if len(repoIDs) == 0 {
		return out, nil
	}
	open := OpenStatuses()
	args := make([]any, 0, 1+2*(len(open)+1)+len(repoIDs))
	args = append(args, string(Pending))
	for _, kind := range []Kind{Bug, Idea} {
		args = append(args, string(Published), string(kind))
		for _, status := range open {
			args = append(args, string(status))
		}
	}
	for _, id := range repoIDs {
		args = append(args, id)
	}
	ofKind := `COALESCE(SUM(moderation_state = ? AND kind = ? AND status IN (` + placeholders(len(open)) + `)), 0)`
	rows, err := s.DB.Query(
		`SELECT repo_id, COALESCE(SUM(moderation_state = ?), 0), `+ofKind+`, `+ofKind+`
		   FROM item
		  WHERE merged_into IS NULL AND repo_id IN (`+placeholders(len(repoIDs))+`)
		  GROUP BY repo_id`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting the work of each repository: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var id int64
		var l Load
		if err := rows.Scan(&id, &l.Pending, &l.Bugs, &l.Ideas); err != nil {
			return nil, fmt.Errorf("counting the work of each repository: %w", err)
		}
		out[id] = l
	}
	return out, rows.Err()
}

// Counts groups the items of these boards by one column.
//
// It is what lets a listing say how many are waiting before anybody clicks the
// tab that shows them — and it counts in the database, so a portal that has
// been useful for two years opens as fast as one installed this morning.
func (s Store) Counts(repoIDs []int64, column string) (map[string]int, error) {
	out := map[string]int{}
	if len(repoIDs) == 0 {
		return out, nil
	}
	if !countable[column] {
		return nil, fmt.Errorf("counting by %q is not something this counts by", column)
	}

	args := make([]any, 0, len(repoIDs))
	for _, id := range repoIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(
		`SELECT `+column+`, count(*) FROM item
		  WHERE merged_into IS NULL AND repo_id IN (`+placeholders(len(repoIDs))+`)
		  GROUP BY `+column, args...)
	if err != nil {
		return nil, fmt.Errorf("counting items: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var key string
		var n int
		if err := rows.Scan(&key, &n); err != nil {
			return nil, err
		}
		out[key] = n
	}
	return out, rows.Err()
}

// TotalByKind is how many reports of each kind each board has had: published
// and not folded into another, answered or not. It is the open and the closed
// tab of the board's own page added together, so the front page and the page
// behind it cannot disagree.
//
// A total, not the open ones: on a team that answers what comes in, the open
// count sits at zero, and a card saying zero reads as a board where nothing is
// ever fixed or built.
//
// Counted in the database in one query for every board asked about, because the
// front page is the one strangers load.
func (s Store) TotalByKind(repoIDs []int64) (map[int64]map[Kind]int, error) {
	out := map[int64]map[Kind]int{}
	if len(repoIDs) == 0 {
		return out, nil
	}

	args := make([]any, 0, len(repoIDs))
	for _, id := range repoIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(`SELECT repo_id, kind, count(*) FROM item
		WHERE merged_into IS NULL AND moderation_state = '`+string(Published)+`'
		  AND repo_id IN (`+placeholders(len(repoIDs))+`)
		GROUP BY repo_id, kind`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting reports: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var repoID int64
		var kind string
		var n int
		if err := rows.Scan(&repoID, &kind, &n); err != nil {
			return nil, err
		}
		if out[repoID] == nil {
			out[repoID] = map[Kind]int{}
		}
		out[repoID][Kind(kind)] = n
	}
	return out, rows.Err()
}

// Standing is how a board's reports are spread over what is being done with them, and how many votes they gathered.
//
// The same reading the roadmap makes of both vocabularies: a confirmed bug and a planned idea are both coming. What
// was refused is in none of them, as in Counts.
type Standing struct {
	New        int
	Planned    int
	InProgress int
	Done       int
	Votes      int
}

// Standings is that for each board asked about, published reports only, in one query.
func (s Store) Standings(repoIDs []int64) (map[int64]Standing, error) {
	out := map[int64]Standing{}
	if len(repoIDs) == 0 {
		return out, nil
	}
	args := make([]any, 0, len(repoIDs))
	for _, id := range repoIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(`SELECT repo_id, status, count(*), COALESCE(sum(vote_count), 0) FROM item
		WHERE merged_into IS NULL AND moderation_state = '`+string(Published)+`'
		  AND repo_id IN (`+placeholders(len(repoIDs))+`)
		GROUP BY repo_id, status`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting reports by state: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var repoID int64
		var status string
		var n, votes int
		if err := rows.Scan(&repoID, &status, &n, &votes); err != nil {
			return nil, err
		}
		at := out[repoID]
		at.Votes += votes
		switch Status(status) {
		case StatusNew:
			at.New += n
		case StatusPlanned, StatusConfirmed:
			at.Planned += n
		case StatusInProgress:
			at.InProgress += n
		case StatusDone, StatusClosed:
			at.Done += n
		}
		out[repoID] = at
	}
	return out, rows.Err()
}

// Counts is how much has come in and where it got to.
//
// Three numbers and no more. "Received" is everything a person let through,
// "Done" is what was actually put right, and "Open" is what is still waiting on
// somebody. Anything refused is in neither of the last two on purpose: it is
// not open and it was not done, and counting it as either would be the page
// saying something that is not so.
type Counts struct {
	Received int
	Open     int
	Done     int
}

// Count answers all three in one query.
//
// One query rather than three because this runs on the public front page, and
// because three would be three snapshots of three different instants: a report
// published between the first and the third would be received and not counted
// anywhere else.
func (s Store) Count(repoIDs []int64) (Counts, error) {
	var out Counts
	if len(repoIDs) == 0 {
		return out, nil
	}

	args := make([]any, 0, len(repoIDs)+6)
	for _, id := range repoIDs {
		args = append(args, id)
	}
	for _, st := range []Status{StatusDone, StatusClosed} {
		args = append(args, string(st))
	}
	// Every state that is an answer, counted from the vocabulary rather than
	// written out: a hand-counted list of placeholders is one status away from
	// a query that no longer matches its arguments.
	answers := ClosedStatuses()
	for _, st := range answers {
		args = append(args, string(st))
	}

	query := `SELECT
			count(*),
			sum(CASE WHEN status IN (?, ?) THEN 1 ELSE 0 END),
			sum(CASE WHEN status NOT IN (` + placeholders(len(answers)) + `) THEN 1 ELSE 0 END)
		FROM item
		WHERE merged_into IS NULL AND moderation_state = '` + string(Published) + `'
		  AND repo_id IN (` + placeholders(len(repoIDs)) + `)`

	// The repository ids come first in the WHERE, so they go first in the args.
	ordered := make([]any, 0, len(args))
	ordered = append(ordered, args[len(repoIDs):]...)
	ordered = append(ordered, args[:len(repoIDs)]...)

	var done, open sql.NullInt64
	err := s.DB.QueryRow(query, ordered...).Scan(&out.Received, &done, &open)
	if err != nil {
		return Counts{}, fmt.Errorf("counting reports: %w", err)
	}
	out.Done = int(done.Int64)
	out.Open = int(open.Int64)
	return out, nil
}
