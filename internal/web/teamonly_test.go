package web

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/account"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/notify"
)

func accountID(t *testing.T, team *instance, username string) int64 {
	t.Helper()
	var id int64
	if err := team.db().QueryRow(`SELECT id FROM app_user WHERE username = ?`, username).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// keptByTeam is what a report says to somebody who works on it.
func keptByTeam(t *testing.T, who *instance, id string) map[string]any {
	t.Helper()
	part, _ := decode(t, who.do(http.MethodGet, "/api/items/"+id, nil))["team"].(map[string]any)
	return part
}

func (i *instance) assign(t *testing.T, id string, user int64) int {
	t.Helper()
	return status(t, i.do(http.MethodPut, "/api/items/"+id+"/assignee", map[string]any{"user": user}))
}

func (i *instance) note(t *testing.T, id, body string) string {
	t.Helper()
	resp := i.do(http.MethodPost, "/api/items/"+id+"/notes", map[string]string{"body": body})
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("the note answered %d", resp.StatusCode)
	}
	return strconv.FormatInt(int64(decode(t, resp)["id"].(float64)), 10)
}

// TestWhatTheTeamKeepsToItselfReachesNobodyElse is the promise of the whole
// thing. A note and the name of who has the report are looked for, as text, in
// everything a stranger and the reporter can ask for.
func TestWhatTheTeamKeepsToItselfReachesNobodyElse(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	grantOnBoard(t, team, "zenobia", "lastboard")
	team.publish(id)
	before, _ := io.ReadAll(public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil).Body)

	const secret = "do-not-publish-this"
	noteID := team.note(t, id, secret)
	if got := team.assign(t, id, accountID(t, team, "zenobia")); got != http.StatusOK {
		t.Fatalf("assigning answered %d", got)
	}

	stranger := team.anonymous()
	pages := map[string]*instance{
		"/api/items/" + id:                                                 stranger,
		"/api/items/" + id + "?k=" + token:                                 public,
		"/api/orgs/codigosh/repos/lastboard":                               stranger,
		"/api/orgs/codigosh/repos/lastboard/items":                         stranger,
		"/api/orgs/codigosh/repos/lastboard/roadmap":                       stranger,
		"/api/orgs/codigosh/repos/lastboard/similar?title=crash+on+import": stranger,
		"/feed/codigosh/lastboard/atom.xml":                                stranger,
		"/i/" + id:                                                         stranger,
		"/codigosh/lastboard":                                              stranger,
		"/":                                                                stranger,
	}
	for path, who := range pages {
		resp := who.do(http.MethodGet, path, nil)
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Errorf("%s answered %d, so it proves nothing", path, resp.StatusCode)
		}
		for _, word := range []string{secret, "zenobia", "assignee", "\"notes\""} {
			if strings.Contains(string(body), word) {
				t.Errorf("%s says %q", path, word)
			}
		}
	}
	// And the reporter's own view is the same to the byte: nothing moved that
	// would tell them something happened.
	after, _ := io.ReadAll(public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil).Body)
	if string(before) != string(after) {
		t.Errorf("the reporter's view changed:\n%s\n%s", before, after)
	}

	// Asking for them by hand, with no session and with a role elsewhere.
	grantOnBoard(t, team, "outsider", "")
	for name, who := range map[string]*instance{"a stranger": stranger, "somebody with no role": team.signInAs("outsider")} {
		for _, try := range []struct{ method, path string }{
			{http.MethodPost, "/api/items/" + id + "/notes"},
			{http.MethodPatch, "/api/notes/" + noteID},
			{http.MethodDelete, "/api/notes/" + noteID},
			{http.MethodPut, "/api/items/" + id + "/assignee"},
		} {
			got := status(t, who.do(try.method, try.path, map[string]any{"body": "x", "user": 0}))
			if got < 400 {
				t.Errorf("%s got %d from %s %s", name, got, try.method, try.path)
			}
		}
	}
	if notes, _ := keptByTeam(t, team, id)["notes"].([]any); len(notes) != 1 {
		t.Errorf("the team has %d notes, want the one", len(notes))
	}
	if n := decode(t, team.do(http.MethodGet, "/api/reports?reply=none", nil)); len(n["items"].([]any)) != 1 {
		t.Error("a note counted as a reply: the report is no longer unanswered")
	}
}

// TestOnlyOneFileReadsTheNotes: a note is kept from the public by nothing else
// knowing about its table. A query of its own somewhere else is the way that
// stops being true.
func TestOnlyOneFileReadsTheNotes(t *testing.T) {
	allowed := map[string]bool{"note.go": true, "schema.go": true}
	err := filepath.WalkDir("..", func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if strings.Contains(string(raw), "item_note") && !allowed[filepath.Base(path)] {
			t.Errorf("%s reads the notes' table: ask item.Store.Notes for them", path)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// Its author and the administrator change a note; the rest of the team reads it.
func TestANoteIsChangedByItsAuthorAndTheAdministrator(t *testing.T) {
	team, _, id, _ := pictureSetup(t)
	grantOnBoard(t, team, "ana", "lastboard")
	grantOnBoard(t, team, "bea", "lastboard")
	ana, bea := team.signInAs("ana"), team.signInAs("bea")
	note := "/api/notes/" + ana.note(t, id, "look at the disk first")

	first := func(who *instance) map[string]any {
		notes, _ := keptByTeam(t, who, id)["notes"].([]any)
		if len(notes) == 0 {
			return nil
		}
		row, _ := notes[0].(map[string]any)
		return row
	}
	if n := first(bea); n["body"] != "look at the disk first" || n["name"] != "ana" || n["can_change"] != false {
		t.Errorf("somebody else on the team reads %v", n)
	}
	if first(ana)["can_change"] != true || first(team)["can_change"] != true {
		t.Error("its author and the administrator are not offered to change it")
	}
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		if got := status(t, bea.do(method, note, map[string]string{"body": "mine now"})); got != http.StatusForbidden {
			t.Errorf("%s by somebody else answered %d, want 403", method, got)
		}
	}
	for _, bad := range []string{"", "  \n", strings.Repeat("a", 10_001)} {
		if got := status(t, ana.do(http.MethodPatch, note, map[string]string{"body": bad})); got != http.StatusBadRequest {
			t.Errorf("a note of %d characters answered %d, want 400", len(bad), got)
		}
	}
	if got := status(t, ana.do(http.MethodPatch, note, map[string]string{"body": "the disk is fine"})); got != http.StatusOK {
		t.Errorf("its author changing it answered %d", got)
	}
	if first(bea)["body"] != "the disk is fine" {
		t.Errorf("after the change it reads %v", first(bea))
	}

	// Off the board but still signed in, their own note is as if it did not exist.
	role := func(role string) {
		t.Helper()
		if got := status(t, team.do(http.MethodPost, "/api/orgs/codigosh/team", map[string]string{"username": "ana", "repository": "lastboard", "role": role})); got != http.StatusOK {
			t.Fatalf("changing ana's role answered %d", got)
		}
	}
	role("")
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		if got := status(t, ana.do(method, note, map[string]string{"body": "x"})); got != http.StatusNotFound {
			t.Errorf("%s by its author, off the board, answered %d, want 404", method, got)
		}
	}
	role("collaborator")

	// With the account disabled, neither.
	accounts := account.Store{DB: team.db()}
	if err := accounts.SetDisabled(accountID(t, team, "ana"), true); err != nil {
		t.Fatal(err)
	}
	if got := status(t, ana.do(http.MethodPatch, note, map[string]string{"body": "x"})); got < 400 {
		t.Errorf("a disabled account changed its note: %d", got)
	}
	// The account going leaves what it wrote, signed.
	if err := accounts.Delete(accountID(t, team, "ana")); err != nil {
		t.Fatal(err)
	}
	if n := first(bea); n["name"] != "ana" || n["can_change"] != false {
		t.Errorf("after its author was deleted the note is %v", n)
	}
	if got := status(t, team.do(http.MethodDelete, note, nil)); got != http.StatusOK || first(team) != nil {
		t.Errorf("the administrator deleting it answered %d and left %v", got, first(team))
	}
}

func TestAClosedReportStillTakesNotes(t *testing.T) {
	team, _, id, _ := pictureSetup(t)
	for _, state := range []string{"published", "rejected"} {
		_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": state}))
		team.note(t, id, "after "+state)
	}
	if notes, _ := keptByTeam(t, team, id)["notes"].([]any); len(notes) != 2 {
		t.Errorf("%d notes kept, want 2", len(notes))
	}
}

func TestAReportIsGivenOnlyToWhoWorksOnItsBoard(t *testing.T) {
	team, _, id, _ := pictureSetup(t)
	team.createRepo("codigosh", "other")
	grantOnBoard(t, team, "ana", "lastboard")
	grantOnBoard(t, team, "next-door", "other")
	ana, alone := accountID(t, team, "ana"), accountID(t, team, "next-door")

	for name, who := range map[string]int64{"somebody from another board": alone, "an account that does not exist": 9999, "a negative number": -1} {
		if got := team.assign(t, id, who); got != http.StatusBadRequest {
			t.Errorf("giving it to %s answered %d, want 400", name, got)
		}
	}
	if got := status(t, team.do(http.MethodPut, "/api/items/"+id+"/assignee", map[string]any{})); got != http.StatusBadRequest {
		t.Errorf("naming nobody at all answered %d, want 400", got)
	}
	if team.assign(t, id, ana) != http.StatusOK || keptByTeam(t, team, id)["assignee"] != float64(ana) {
		t.Fatalf("ana was not given the report: %v", keptByTeam(t, team, id)["assignee"])
	}

	// The list says whose it is, and each sees their own under "mine".
	mine := func(who *instance) []any {
		body := decode(t, who.do(http.MethodGet, "/api/reports?assignee=me", nil))
		rows, _ := body["items"].([]any)
		if all := body["counts"].(map[string]any)["state"].(map[string]any)["all"]; all != float64(len(rows)) {
			t.Errorf("the count says %v and the list has %d", all, len(rows))
		}
		return rows
	}
	asAna := team.signInAs("ana")
	if rows := mine(team); len(rows) != 0 {
		t.Errorf("the administrator has %d reports of their own, want none", len(rows))
	}
	rows := mine(asAna)
	if len(rows) != 1 {
		t.Fatalf("ana has %d reports, want 1", len(rows))
	}
	if who, _ := rows[0].(map[string]any)["assignee"].(map[string]any); who["name"] != "ana" || who["me"] != true {
		t.Errorf("her row says %v", who)
	}
	if got := status(t, team.do(http.MethodGet, "/api/reports?assignee=ana", nil)); got != http.StatusBadRequest {
		t.Errorf("asking for somebody else's by name answered %d, want 400", got)
	}

	if team.assign(t, id, 0) != http.StatusOK || keptByTeam(t, team, id)["assignee"] != float64(0) {
		t.Error("the report could not be left with nobody")
	}
}

// Whoever loses the board loses its reports, by each way there is of losing it,
// and keeps the ones on the boards they still work on.
func TestLosingABoardLetsGoOfItsReports(t *testing.T) {
	ways := map[string]func(t *testing.T, team *instance, ana int64) int{
		"the role taken in the panel": func(t *testing.T, team *instance, ana int64) int {
			return status(t, team.do(http.MethodPost, "/api/orgs/codigosh/team", map[string]string{"username": "ana", "repository": "lastboard", "role": ""}))
		},
		"the account disabled": func(t *testing.T, team *instance, ana int64) int {
			return status(t, team.do(http.MethodPatch, "/api/people/"+strconv.FormatInt(ana, 10), map[string]any{"disabled": true}))
		},
		"the account deleted": func(t *testing.T, team *instance, ana int64) int {
			return status(t, team.do(http.MethodDelete, "/api/people/"+strconv.FormatInt(ana, 10), nil))
		},
	}
	for name, lose := range ways {
		t.Run(name, func(t *testing.T) {
			team, public, id, _ := pictureSetup(t)
			team.createRepo("codigosh", "other")
			grantOnBoard(t, team, "ana", "lastboard")
			ana := accountID(t, team, "ana")
			if got := status(t, team.do(http.MethodPost, "/api/orgs/codigosh/team", map[string]string{"username": "ana", "repository": "other", "role": "collaborator"})); got != http.StatusOK {
				t.Fatalf("the second board answered %d", got)
			}
			second, _ := public.submit("codigosh", "other", "bug", "another crash entirely")
			if team.assign(t, id, ana) != http.StatusOK || team.assign(t, second, ana) != http.StatusOK {
				t.Fatal("the reports were not given")
			}
			if got := lose(t, team, ana); got != http.StatusOK {
				t.Fatalf("it answered %d", got)
			}
			if got := keptByTeam(t, team, id)["assignee"]; got != float64(0) {
				t.Errorf("the report is still with account %v", got)
			}
			want := float64(0)
			if name == "the role taken in the panel" {
				want = float64(ana)
			}
			if got := keptByTeam(t, team, second)["assignee"]; got != want {
				t.Errorf("the report on the other board is with %v, want %v", got, want)
			}
		})
	}
}

// One person working alone has nobody to give a report to, and is told nothing
// about it anywhere.
func TestAloneNothingIsSaidAboutWhoHasIt(t *testing.T) {
	team, _, id, _ := pictureSetup(t)
	if team.assign(t, id, accountID(t, team, "owner")) != http.StatusOK {
		t.Fatal("not given")
	}
	body := decode(t, team.do(http.MethodGet, "/api/reports", nil))
	if row, _ := body["items"].([]any)[0].(map[string]any); body["shared"] != false || row["assignee"] != nil {
		t.Errorf("shared %v, the row says %v", body["shared"], row["assignee"])
	}
	grantOnBoard(t, team, "ana", "lastboard")
	body = decode(t, team.do(http.MethodGet, "/api/reports", nil))
	if row, _ := body["items"].([]any)[0].(map[string]any); body["shared"] != true || row["assignee"] == nil {
		t.Errorf("with two people: shared %v, the row says %v", body["shared"], row["assignee"])
	}
}

// The notice goes to the devices of whoever was given the report and nobody
// else's, once, and not at all to whoever takes one or no longer has it.
func TestWhoeverIsGivenAReportIsToldAndNobodyElse(t *testing.T) {
	team, srv := newPushInstance(t)
	team.claim()
	team.createOrg("codigosh")
	team.createRepo("codigosh", "lastboard")
	id, _ := team.anonymous().submit("codigosh", "lastboard", "bug", "crash on import")
	service := newPushService(t)
	who := map[string]int64{}
	for _, name := range []string{"owner", "ana", "bea", "quiet"} {
		c := team
		if name != "owner" {
			grantOnBoard(t, team, name, "lastboard")
			c = team.signInAs(name)
		}
		who[name] = accountID(t, team, name)
		if name == "quiet" {
			continue // never turned notifications on
		}
		if got := status(t, c.do(http.MethodPost, "/api/push/subscriptions", subscription(t, service.URL+"/"+name))); got != http.StatusOK {
			t.Fatalf("%s subscribing answered %d", name, got)
		}
	}
	run := func() []string {
		t.Helper()
		was := len(service.reached())
		if _, err := srv.bridge().Run(context.Background(), srv.now(), 20); err != nil {
			t.Fatal(err)
		}
		return service.reached()[was:]
	}
	_ = run()

	team.assign(t, id, who["ana"])
	if got := run(); len(got) != 1 || got[0] != "/ana" {
		t.Errorf("giving it to ana reached %v", got)
	}
	team.assign(t, id, who["ana"])
	if got := run(); len(got) != 0 {
		t.Errorf("giving it to who has it already reached %v", got)
	}
	team.assign(t, id, who["owner"])
	if got := run(); len(got) != 0 {
		t.Errorf("taking it oneself reached %v", got)
	}
	// Given and given again before the queue ran: only who has it now.
	team.assign(t, id, who["ana"])
	team.assign(t, id, who["bea"])
	if got := run(); len(got) != 1 || got[0] != "/bea" {
		t.Errorf("given to ana and then to bea, it reached %v", got)
	}
	team.assign(t, id, who["quiet"])
	if got := run(); len(got) != 0 {
		t.Errorf("somebody with no device: it reached %v", got)
	}
	var left int
	if err := team.db().QueryRow(`SELECT count(*) FROM outbox WHERE kind = 'tell_assignee'`).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 0 {
		t.Errorf("%d notices are still to be tried", left)
	}

	msg := notify.Message{Title: "Atlas", Body: "crash on import", URL: "/i/" + id, Kind: "assigned"}
	if p := srv.pushPayloadIn("es", msg); p.Title != "Atlas: Asignado a ti" || p.Body != "crash on import" || p.URL != "/i/"+id {
		t.Errorf("it says %+v", p)
	}
}

// What leaves with the operator's own record of a board: the notes apart from
// the comments, so that nobody reading it takes one for something public.
func TestTheExportKeepsNotesApartFromComments(t *testing.T) {
	team, _, id, _ := pictureSetup(t)
	team.note(t, id, "ask the vendor")
	team.assign(t, id, accountID(t, team, "owner"))
	body := decode(t, team.do(http.MethodGet, "/api/orgs/codigosh/repos/lastboard/export", nil))
	row, _ := body["items"].([]any)[0].(map[string]any)
	notes, _ := row["notes"].([]any)
	if len(notes) != 1 || notes[0].(map[string]any)["body"] != "ask the vendor" || row["comments"] != nil || row["assignee"] != "owner" {
		t.Errorf("the export carries notes %v, comments %v, assignee %v", notes, row["comments"], row["assignee"])
	}
}

// TestAnIssueIsOfferedOnlyWhereThereIsAForge follows the three things a project
// needs before an issue can be opened for it: a forge, a token for it, and which
// repository it is there.
func TestAnIssueIsOfferedOnlyWhereThereIsAForge(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.connected(t, "forgejo", "a long enough secret")
	id, _ := i.submit("codigosh", "lastboard", "bug", "It fails")

	offered := func(want bool, when string) {
		t.Helper()
		if got := keptByTeam(t, i, id)["can_link_issues"]; got != want {
			t.Errorf("%s: can_link_issues = %v, want %v", when, got, want)
		}
	}
	set := func(query string) {
		t.Helper()
		if _, err := i.db().Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	offered(false, "the project does not say which repository it is")
	set(`UPDATE repository SET forge_repo = 'CodigoSH/lastboard'`)
	offered(true, "connected")
	set(`UPDATE organization SET token = ''`)
	offered(false, "no token")
	set(`UPDATE organization SET token = 'a', forge_kind = 'none'`)
	offered(false, "no forge")
}
