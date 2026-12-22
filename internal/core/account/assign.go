package account

import (
	"fmt"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
)

// Who may be the one responsible for a report: whoever may triage the board it
// is on, and nobody else.
//
// This is authz's rule for Triage asked the other way round. authz answers "may
// this person triage this board"; a list of people to choose from needs "who may
// triage this board", for every board of a screen at once, and that is a
// question for the database. TestWhoWorksOnABoardIsWhoMayTriageIt holds the two
// to the same answer. It reads the account as u and the board as r, and takes
// the arguments worksOnArgs gives.
const worksOn = `u.disabled = 0 AND (u.is_administrator = 1 OR EXISTS (
	SELECT 1 FROM membership m WHERE m.user_id = u.id AND (
		(m.scope_kind = ? AND m.role = ? AND m.scope_id = r.id) OR
		(m.scope_kind = ? AND m.role = ? AND m.scope_id = r.org_id))))`

func worksOnArgs() []any {
	return []any{
		string(authz.ScopeRepository), string(authz.RoleCollaborator),
		string(authz.ScopeOrganization), string(authz.RoleOwner),
	}
}

// Member is somebody who works on a board, as much of them as a list shows.
type Member struct {
	ID       int64
	Username string
}

// TeamOf is everybody who works on a board, by name.
func (s Store) TeamOf(repoID int64) ([]Member, error) {
	rows, err := s.DB.Query(`SELECT u.id, u.username FROM app_user u JOIN repository r ON r.id = ?
		WHERE `+worksOn+` ORDER BY u.username COLLATE NOCASE, u.id`,
		append([]any{repoID}, worksOnArgs()...)...)
	if err != nil {
		return nil, fmt.Errorf("listing who works on a board: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var out []Member
	for rows.Next() {
		var m Member
		if err := rows.Scan(&m.ID, &m.Username); err != nil {
			return nil, fmt.Errorf("listing who works on a board: %w", err)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// TeamSizes is how many people work on each of these boards.
func (s Store) TeamSizes(repoIDs []int64) (map[int64]int, error) {
	out := map[int64]int{}
	if len(repoIDs) == 0 {
		return out, nil
	}
	args := worksOnArgs()
	for _, id := range repoIDs {
		args = append(args, id)
	}
	rows, err := s.DB.Query(`SELECT r.id, count(*) FROM repository r JOIN app_user u ON `+worksOn+`
		WHERE r.id IN (`+strings.TrimSuffix(strings.Repeat("?, ", len(repoIDs)), ", ")+`)
		GROUP BY r.id`, args...)
	if err != nil {
		return nil, fmt.Errorf("counting who works on each board: %w", err)
	}
	defer func() { _ = rows.Close() }()

	for rows.Next() {
		var id int64
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, fmt.Errorf("counting who works on each board: %w", err)
		}
		out[id] = n
	}
	return out, rows.Err()
}

// ReleaseReports takes an account off every report it is responsible for on a
// board it no longer works on, so that no report waits for somebody who cannot
// open it. Reports on the boards it still works on stay with it.
//
// Every way of losing access here ends in it: a role taken or changed, and an
// account disabled. Deleting an account needs nothing, because the column lets
// go by itself.
func (s Store) ReleaseReports(userID int64) error {
	if _, err := s.DB.Exec(`UPDATE item SET assignee_id = NULL
		WHERE assignee_id = ? AND NOT EXISTS (
			SELECT 1 FROM app_user u JOIN repository r ON r.id = item.repo_id
			WHERE u.id = item.assignee_id AND `+worksOn+`)`,
		append([]any{userID}, worksOnArgs()...)...); err != nil {
		return fmt.Errorf("letting go of an account's reports: %w", err)
	}
	return nil
}
