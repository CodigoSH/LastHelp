package account

import (
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
)

// TestWhoWorksOnABoardIsWhoMayTriageIt: the list of people a report can be given
// to is written in SQL and the permission in authz, and this is what keeps them
// one rule. Every kind of role, at every level, on this board, the one next to
// it and another organisation's.
func TestWhoWorksOnABoardIsWhoMayTriageIt(t *testing.T) {
	s := store(t)
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'acme', 'Acme', 'none', '', '', 0), (2, 'other', 'Other', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'atlas', 'Atlas', '', 0), (2, 1, 'web', 'Web', '', 0), (3, 2, 'far', 'Far', '', 0)`,
	} {
		if _, err := s.DB.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	orgOf := map[int64]int64{1: 1, 2: 1, 3: 2}

	var ids []int64
	person := func(name string, admin bool) int64 {
		u, err := s.Create(name, "a good long passphrase", admin, epoch)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, u.ID)
		return u.ID
	}
	grant := func(name string, scope authz.Scope, role authz.Role) int64 {
		id := person(name, false)
		if err := s.Grant(id, scope, role, epoch); err != nil {
			t.Fatal(err)
		}
		return id
	}
	person("admin", true)
	person("nobody", false)
	for _, role := range []authz.Role{authz.RoleOwner, authz.RoleCollaborator} {
		grant("org-"+string(role), authz.Organization(1), role)
		grant("repo-"+string(role), authz.Repository(1, 1), role)
		grant("far-"+string(role), authz.Organization(2), role)
	}
	off := grant("left", authz.Repository(1, 1), authz.RoleCollaborator)
	if err := s.SetDisabled(off, true); err != nil {
		t.Fatal(err)
	}

	sizes, err := s.TeamSizes([]int64{1, 2, 3})
	if err != nil {
		t.Fatal(err)
	}
	for repo, org := range orgOf {
		team, err := s.TeamOf(repo)
		if err != nil {
			t.Fatal(err)
		}
		listed := map[int64]bool{}
		for _, m := range team {
			listed[m.ID] = true
		}
		if sizes[repo] != len(team) {
			t.Errorf("board %d is counted as %d people and lists %d", repo, sizes[repo], len(team))
		}
		for _, id := range ids {
			actor, err := s.Actor(id)
			if err != nil && id != off {
				t.Fatal(err)
			}
			want := id != off && actor.Can(authz.Triage, authz.Repository(repo, org))
			if listed[id] != want {
				t.Errorf("account %d on board %d: listed %v, may triage %v", id, repo, listed[id], want)
			}
		}
	}
}

// A role given in place of another can be the one that ends the access: the
// reports go with it, as they do when it is taken away.
func TestARoleReplacedLetsGoOfWhatItNoLongerReaches(t *testing.T) {
	s := store(t)
	u, err := s.Create("olga", "a good long passphrase", false, epoch)
	if err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{
		`INSERT INTO organization (id, slug, name, forge_kind, base_url, forge_owner, created_at) VALUES (1, 'acme', 'Acme', 'none', '', '', 0)`,
		`INSERT INTO repository (id, org_id, slug, name, forge_repo, created_at) VALUES (1, 1, 'atlas', 'Atlas', '', 0)`,
		`INSERT INTO item (id, public_id, repo_id, kind, title, body, status, moderation_state, follow_token_hash, created_at) VALUES (1, 'one', 1, 'bug', 't', 'b', 'new', 'published', 'h', 0)`,
	} {
		if _, err := s.DB.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	has := func(role authz.Role) bool {
		t.Helper()
		if err := s.Grant(u.ID, authz.Organization(1), role, epoch); err != nil {
			t.Fatal(err)
		}
		var n int
		if err := s.DB.QueryRow(`SELECT count(*) FROM item WHERE assignee_id = ?`, u.ID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n == 1
	}
	has(authz.RoleOwner)
	if _, err := s.DB.Exec(`UPDATE item SET assignee_id = ?`, u.ID); err != nil {
		t.Fatal(err)
	}
	if !has(authz.RoleOwner) {
		t.Error("given the same role again, she lost her report")
	}
	if has(authz.RoleCollaborator) {
		t.Error("she no longer works on the board and still has its report")
	}
}
