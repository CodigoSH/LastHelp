package item

import (
	"fmt"
	"time"
)

// Month is how much came in and how much was resolved in one calendar month.
type Month struct {
	Received int
	Resolved int
}

// ByMonth is that for each month since a moment, keyed "2026-04", over these boards. Published reports only, and
// resolved means done: what the team turned down is not something it resolved.
//
// The months are cut in UTC. A report sent at midnight may fall in the month before for somebody east of it, which
// moves one report between two points of a line drawn from a year of them.
func (s Store) ByMonth(repoIDs []int64, since time.Time) (map[string]Month, error) {
	out := map[string]Month{}
	if len(repoIDs) == 0 {
		return out, nil
	}
	published := `merged_into IS NULL AND moderation_state = '` + string(Published) + `' AND repo_id IN (` + placeholders(len(repoIDs)) + `)`
	args := make([]any, 0, 2*(len(repoIDs)+1))
	for range 2 {
		for _, id := range repoIDs {
			args = append(args, id)
		}
		args = append(args, since.Unix())
	}
	rows, err := s.DB.Query(`
		SELECT strftime('%Y-%m', created_at, 'unixepoch'), count(*), 0 FROM item WHERE `+published+` AND created_at >= ? GROUP BY 1
		UNION ALL
		SELECT strftime('%Y-%m', closed_at, 'unixepoch'), 0, count(*) FROM item WHERE `+published+` AND closed_at >= ?
			AND status IN ('`+string(StatusDone)+`', '`+string(StatusClosed)+`') GROUP BY 1`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting reports by month: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var month string
		var received, resolved int
		if err := rows.Scan(&month, &received, &resolved); err != nil {
			return nil, err
		}
		at := out[month]
		at.Received += received
		at.Resolved += resolved
		out[month] = at
	}
	return out, rows.Err()
}

// Happening is one thing that happened to a report on a day: it came in, or it was done.
type Happening struct {
	PublicID string
	RepoID   int64
	Title    string
	Kind     Kind
	Done     bool
	At       int64
}

// Happened is everything received and everything done between two moments, oldest first, published reports only.
func (s Store) Happened(repoIDs []int64, from, to time.Time, received, done bool, limit int) ([]Happening, error) {
	out := []Happening{}
	if len(repoIDs) == 0 || (!received && !done) {
		return out, nil
	}
	published := `merged_into IS NULL AND moderation_state = '` + string(Published) + `' AND repo_id IN (` + placeholders(len(repoIDs)) + `)`
	var query string
	var args []any
	add := func(column, extra string, isDone int) {
		if query != "" {
			query += " UNION ALL "
		}
		query += fmt.Sprintf(`SELECT public_id, repo_id, title, kind, %d, %s AS at FROM item WHERE %s AND %s >= ? AND %s < ?%s`,
			isDone, column, published, column, column, extra)
		for _, id := range repoIDs {
			args = append(args, id)
		}
		args = append(args, from.Unix(), to.Unix())
	}
	if received {
		add("created_at", "", 0)
	}
	if done {
		add("closed_at", ` AND status IN ('`+string(StatusDone)+`', '`+string(StatusClosed)+`')`, 1)
	}
	rows, err := s.DB.Query(query+` ORDER BY at, public_id LIMIT ?`, append(args, limit)...)
	if err != nil {
		return nil, fmt.Errorf("reading what happened: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var h Happening
		if err := rows.Scan(&h.PublicID, &h.RepoID, &h.Title, &h.Kind, &h.Done, &h.At); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// Oldest is when the first published report on these boards came in, and zero when there is none.
func (s Store) Oldest(repoIDs []int64) (int64, error) {
	if len(repoIDs) == 0 {
		return 0, nil
	}
	args := make([]any, 0, len(repoIDs))
	for _, id := range repoIDs {
		args = append(args, id)
	}
	var at int64
	err := s.DB.QueryRow(`SELECT COALESCE(min(created_at), 0) FROM item WHERE merged_into IS NULL AND moderation_state = '`+
		string(Published)+`' AND repo_id IN (`+placeholders(len(repoIDs))+`)`, args...).Scan(&at)
	if err != nil {
		return 0, fmt.Errorf("finding the first report: %w", err)
	}
	return at, nil
}

// VotedAmong is which of these reports a voter has a vote on.
func (s Store) VotedAmong(itemIDs []int64, voterID string) (map[int64]bool, error) {
	out := map[int64]bool{}
	if len(itemIDs) == 0 || voterID == "" {
		return out, nil
	}
	args := []any{voterID}
	for _, id := range itemIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(`SELECT item_id FROM vote WHERE voter_id = ? AND item_id IN (`+placeholders(len(itemIDs))+`)`, args...)
	if err != nil {
		return nil, fmt.Errorf("checking the votes: %w", err)
	}
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}
