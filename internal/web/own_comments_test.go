package web

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// writes sends a message as the reporter holding the follow link, and returns
// its id.
func (i *instance) writes(t *testing.T, id, token, body string) string {
	t.Helper()
	added := decode(t, i.do(http.MethodPost, "/api/items/"+id+"/comments", map[string]string{"body": body, "token": token}))
	n, ok := added["id"].(float64)
	if !ok {
		t.Fatalf("no message came back: %v", added)
	}
	return strconv.FormatInt(int64(n), 10)
}

// waitingBodies are the messages the reporter is told are waiting, by id.
func waitingBodies(t *testing.T, public *instance, id, token string) map[string]string {
	t.Helper()
	got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))
	out := map[string]string{}
	rows, _ := got["waiting"].([]any)
	for _, raw := range rows {
		row, _ := raw.(map[string]any)
		out[strconv.FormatInt(int64(row["id"].(float64)), 10)], _ = row["body"].(string)
	}
	return out
}

func TestAReporterChangesTheirOwnMessageAndItGoesBackToTheTeam(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}))
	message := public.writes(t, id, token, "it also fails on export")
	_ = status(t, team.do(http.MethodPost, "/api/comments/"+message+"/moderation", map[string]string{"state": "published"}))
	path := "/api/comments/" + message + "/mine"

	// Published, so it is on the page for everybody and theirs to change.
	thread := func(who *instance, suffix string) []any {
		rows, _ := decode(t, who.do(http.MethodGet, "/api/items/"+id+suffix, nil))["comments"].([]any)
		return rows
	}
	if rows := thread(team.anonymous(), ""); len(rows) != 1 {
		t.Fatalf("the published message is not on the page: %v", rows)
	}
	mine, _ := thread(public, "?k="+token)[0].(map[string]any)
	if mine["own"] != true || mine["editable"] != true {
		t.Errorf("the reporter is not offered their own message: %v", mine)
	}
	if other, _ := thread(team.anonymous(), "")[0].(map[string]any); other["own"] != nil || other["editable"] != nil {
		t.Errorf("a stranger is offered somebody's message: %v", other)
	}

	if got := status(t, public.asReporter(http.MethodPatch, path, map[string]string{"body": "only on export of big files"}, token)); got != http.StatusNoContent {
		t.Fatalf("changing the message answered %d", got)
	}
	// It left the page and is waiting again, with the new words.
	if rows := thread(team.anonymous(), ""); len(rows) != 0 {
		t.Errorf("a changed message stayed on the page unread: %v", rows)
	}
	if waiting := waitingBodies(t, public, id, token); waiting[message] != "only on export of big files" {
		t.Errorf("the reporter is told %v is waiting", waiting)
	}
	// And the team finds it in their queue.
	queue, _ := json.Marshal(decode(t, team.do(http.MethodGet, "/api/orgs/codigosh/repos/lastboard/comments", nil)))
	if !strings.Contains(string(queue), "only on export of big files") {
		t.Errorf("the team's queue does not hold the change: %s", queue)
	}
	// Changing it again while it waits is theirs too.
	if got := status(t, public.asReporter(http.MethodPatch, path, map[string]string{"body": "second thoughts"}, token)); got != http.StatusNoContent {
		t.Errorf("changing it while it waits answered %d", got)
	}
	if got := status(t, public.asReporter(http.MethodPatch, path, map[string]string{"body": "   "}, token)); got != http.StatusBadRequest {
		t.Errorf("an empty message answered %d", got)
	}
}

func TestOnlyWhoWroteAMessageChangesIt(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	_, other := public.submit("codigosh", "lastboard", "bug", "another report")
	message := public.writes(t, id, token, "mine")
	visitor := decode(t, team.anonymous().do(http.MethodPost, "/api/items/"+id+"/comments", map[string]string{"body": "me too"}))["id"].(float64)
	theirs := strconv.FormatInt(int64(visitor), 10)
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/reply", map[string]string{"body": "which version?"}))

	cases := map[string]struct{ message, token string }{
		"no link":                     {message, ""},
		"another report's link":       {message, other},
		"nonsense":                    {message, "x"},
		"a visitor's message":         {theirs, token},
		"a message that is not there": {"99999", token},
	}
	for name, c := range cases {
		for _, method := range []string{http.MethodPatch, http.MethodDelete} {
			if got := status(t, public.asReporter(method, "/api/comments/"+c.message+"/mine", map[string]string{"body": "x"}, c.token)); got != http.StatusNotFound {
				t.Errorf("%s, %s answered %d", name, method, got)
			}
		}
	}
	// The team's reply is not the reporter's to rewrite either.
	rows, _ := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))["comments"].([]any)
	for _, raw := range rows {
		if row, _ := raw.(map[string]any); row["author"] == "team" && row["own"] != nil {
			t.Errorf("the team's own message is offered to the reporter: %v", row)
		}
	}
	if waiting := waitingBodies(t, public, id, token); waiting[message] != "mine" {
		t.Errorf("the refused attempts changed the message: %v", waiting)
	}
	// Nobody else is told what waits.
	if got := decode(t, team.anonymous().do(http.MethodGet, "/api/items/"+id, nil))["waiting"]; got != nil {
		t.Errorf("a stranger is told what waits: %v", got)
	}
}

func TestAMessageIsTheirsUntilTheTeamClosesTheReport(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}))
	message := public.writes(t, id, token, "still happening")
	path := "/api/comments/" + message + "/mine"

	// Working on the report is not closing it.
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "confirmed"}))
	if got := status(t, public.asReporter(http.MethodPatch, path, map[string]string{"body": "still on 1.4"}, token)); got != http.StatusNoContent {
		t.Fatalf("a confirmed report locked the message: %d", got)
	}

	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "closed"}))
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		resp := public.asReporter(method, path, map[string]string{"body": "too late"}, token)
		if resp.StatusCode != http.StatusConflict {
			t.Errorf("%s on a closed report answered %d", method, resp.StatusCode)
			_ = resp.Body.Close()
			continue
		}
		if got := decode(t, resp)["error"]; got != "error.comment_locked" {
			t.Errorf("%s on a closed report said %v", method, got)
		}
	}
	got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))
	waiting, _ := got["waiting"].([]any)
	comments, _ := got["comments"].([]any)
	for _, raw := range append(comments, waiting...) {
		if row, _ := raw.(map[string]any); row["editable"] == true {
			t.Errorf("a closed report still offers its messages: %v", row)
		}
	}

	// Reopened, they are theirs again.
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "confirmed"}))
	if got := status(t, public.asReporter(http.MethodPatch, path, map[string]string{"body": "back again"}, token)); got != http.StatusNoContent {
		t.Errorf("a reopened report kept the message locked: %d", got)
	}
}

func TestATurnedDownMessageStaysTurnedDown(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	message := public.writes(t, id, token, "buy my thing")
	_ = status(t, team.do(http.MethodPost, "/api/comments/"+message+"/moderation", map[string]string{"state": "rejected"}))
	path := "/api/comments/" + message + "/mine"
	for _, method := range []string{http.MethodPatch, http.MethodDelete} {
		if got := status(t, public.asReporter(method, path, map[string]string{"body": "now respectable"}, token)); got != http.StatusConflict {
			t.Errorf("%s on a rejected message answered %d", method, got)
		}
	}
}

func TestAReporterTakesAMessageBack(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	message := public.writes(t, id, token, "never mind")
	if got := status(t, public.asReporter(http.MethodDelete, "/api/comments/"+message+"/mine", nil, token)); got != http.StatusNoContent {
		t.Fatalf("taking it back answered %d", got)
	}
	if waiting := waitingBodies(t, public, id, token); len(waiting) != 0 {
		t.Errorf("the message is still waiting: %v", waiting)
	}
	queue, _ := json.Marshal(decode(t, team.do(http.MethodGet, "/api/orgs/codigosh/repos/lastboard/comments", nil)))
	if strings.Contains(string(queue), "never mind") {
		t.Errorf("the team's queue still holds it: %s", queue)
	}
	if got := status(t, public.asReporter(http.MethodDelete, "/api/comments/"+message+"/mine", nil, token)); got != http.StatusNotFound {
		t.Errorf("taking back what is gone answered %d", got)
	}
}

// Publishing names the text that was read: a message changed after it was
// opened is not published unseen, and the refusal is not the team acting.
func TestPublishingAMessageIsRefusedWhenItChangedAfterItWasRead(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	message := public.writes(t, id, token, "first words")
	revision := func() float64 {
		rows, _ := decode(t, team.do(http.MethodGet, "/api/orgs/codigosh/repos/lastboard/comments", nil))["comments"].([]any)
		for _, raw := range rows {
			if row, _ := raw.(map[string]any); strconv.FormatInt(int64(row["id"].(float64)), 10) == message {
				return row["revision"].(float64)
			}
		}
		t.Fatalf("the message is not in the queue: %v", rows)
		return 0
	}
	read := revision()

	_ = status(t, public.asReporter(http.MethodPatch, "/api/comments/"+message+"/mine", map[string]string{"body": "other words"}, token))
	resp := team.do(http.MethodPost, "/api/comments/"+message+"/moderation", map[string]any{"state": "published", "revision": read})
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("publishing words that were not read answered %d", resp.StatusCode)
	}
	if got := decode(t, resp)["error"]; got != "error.comment_changed" {
		t.Errorf("the refusal said %v", got)
	}
	// A refusal is nothing done: the report is still the reporter's.
	if got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))["editable"]; got != true {
		t.Errorf("a refused publication locked the report: %v", got)
	}
	if got := status(t, team.do(http.MethodPost, "/api/comments/"+message+"/moderation", map[string]any{"state": "published", "revision": revision()})); got != http.StatusOK {
		t.Errorf("publishing what was read answered %d", got)
	}
}

// The team changes the answers with the words, under the permission they have
// to change the words.
func TestTheTeamChangesTheAnswersWithTheReport(t *testing.T) {
	team, public, _, _ := pictureSetup(t)
	team.asks("codigosh", "lastboard", true, true)
	id, _ := public.submitWith("codigosh", "lastboard", "bug", "crash while importing", map[string]string{"version": "1.4.2", "steps": "open it"})
	_ = status(t, team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}))

	answers := func() string {
		raw, _ := json.Marshal(decode(t, team.do(http.MethodGet, "/api/items/"+id, nil))["fields"])
		return string(raw)
	}
	change := map[string]any{"title": "crash while importing", "body": "b", "fields": map[string]string{"version": "1.4.3", "steps": "open it, then import"}}

	if got := status(t, team.anonymous().do(http.MethodPatch, "/api/items/"+id, change)); got < 400 {
		t.Fatalf("somebody without a seat changed the answers: %d", got)
	}
	if got := answers(); !strings.Contains(got, "1.4.2") {
		t.Fatalf("a refused change moved the answers: %s", got)
	}
	if got := status(t, team.do(http.MethodPatch, "/api/items/"+id, change)); got != http.StatusOK {
		t.Fatalf("the team's change answered %d", got)
	}
	if got := answers(); !strings.Contains(got, "1.4.3") || !strings.Contains(got, "then import") || strings.Contains(got, "1.4.2") {
		t.Errorf("the answers read %s", got)
	}
	// Without the answers, the words change and the answers stay.
	_ = status(t, team.do(http.MethodPatch, "/api/items/"+id, map[string]string{"title": "crash while importing!", "body": "b"}))
	if got := answers(); !strings.Contains(got, "1.4.3") {
		t.Errorf("changing only the words dropped the answers: %s", got)
	}
	// An answer cleared is cleared.
	_ = status(t, team.do(http.MethodPatch, "/api/items/"+id, map[string]any{"title": "crash while importing", "body": "b", "fields": map[string]string{"version": "", "steps": "x"}}))
	if got := answers(); strings.Contains(got, "1.4.3") {
		t.Errorf("a cleared answer stayed: %s", got)
	}
}
