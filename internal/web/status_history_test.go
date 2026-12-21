package web

import (
	"net/http"
	"reflect"
	"sort"
	"testing"
	"time"
)

// The team's list is ordered by what changed last, not by the day of the
// report, and a report carries the days it went through each status.
func TestTheTeamSeesTheDayOfEachStatusAndOrdersByTheLastChange(t *testing.T) {
	admin, _, _ := teamSetup(t)
	public := admin.anonymous()

	first, _ := public.submit("acme", "atlas", "bug", "first reported")
	admin.tick.advance(24 * time.Hour)
	second, _ := public.submit("acme", "atlas", "bug", "second reported")
	for _, id := range []string{first, second} {
		_ = admin.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}).Body.Close()
	}
	// Two days after the second was reported, the first one is confirmed.
	admin.tick.advance(48 * time.Hour)
	resp := admin.do(http.MethodPost, "/api/items/"+first+"/status", map[string]string{"status": "confirmed"})
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("confirming answered %d", resp.StatusCode)
	}
	_ = resp.Body.Close()

	top := func(query string) string {
		resp := admin.do(http.MethodGet, "/api/reports?board=acme/atlas"+query, nil)
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s answered %d", query, resp.StatusCode)
		}
		rows := decode(t, resp)["items"].([]any)
		if len(rows) != 2 {
			t.Fatalf("%s lists %d reports, want 2", query, len(rows))
		}
		return rows[0].(map[string]any)["title"].(string)
	}
	if got := top(""); got != "first reported" {
		t.Errorf("by default the first is %q, want the one that changed last", got)
	}
	if got := top("&sort=reported"); got != "second reported" {
		t.Errorf("by the day reported the first is %q, want the newest report", got)
	}
	// The second was reported a day after the first but the first was moved since: what nobody has touched longest is the second.
	if got := top("&sort=oldest"); got != "second reported" {
		t.Errorf("oldest first is %q, want what has been left the longest", got)
	}
	if resp := admin.do(http.MethodGet, "/api/reports?sort=changed", nil); resp.StatusCode != http.StatusBadRequest {
		t.Errorf("an order that does not exist answered %d, want 400", resp.StatusCode)
	}

	detail := decode(t, admin.do(http.MethodGet, "/api/items/"+first, nil))
	history, _ := detail["history"].([]any)
	if len(history) != 1 {
		t.Fatalf("the report carries %d changes, want 1: %v", len(history), detail["history"])
	}
	change := history[0].(map[string]any)
	if change["from"] != "new" || change["to"] != "confirmed" {
		t.Errorf("the change is %v→%v, want new→confirmed", change["from"], change["to"])
	}
	created, changed := detail["created_at"].(float64), detail["status_changed_at"].(float64)
	// The test clock also moves a few seconds on its own with each read, so three days is "at least, and within a minute".
	if change["at"].(float64) != changed || changed-created < 72*3600 || changed-created > 72*3600+60 {
		t.Errorf("reported at %v, changed at %v (change says %v), want the change three days after", created, changed, change["at"])
	}

	// One that never changed carries an empty list, not nothing.
	quiet := decode(t, admin.do(http.MethodGet, "/api/items/"+second, nil))
	if list, ok := quiet["history"].([]any); !ok || len(list) != 0 {
		t.Errorf("a report that never changed carries %v, want an empty list", quiet["history"])
	}
}

// Every filter of the reports screen means the same day as the rows and the default order: the last change
// of status, or the day it was reported for what has not changed. Each is asked on its own and with the
// others, and the counts on the switches agree with the rows each one then shows.
func TestEveryFilterOfTheReportsScreenFollowsTheDayOfTheLastChange(t *testing.T) {
	admin, _, _ := teamSetup(t)
	public := admin.anonymous()

	make := func(kind, title string) string {
		id, _ := public.submit("acme", "atlas", kind, title)
		_ = admin.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}).Body.Close()
		return id
	}
	move := func(id, status string) {
		resp := admin.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": status})
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("moving to %s answered %d", status, resp.StatusCode)
		}
		_ = resp.Body.Close()
	}

	// Three reports from long ago; two are moved only now, so reported 40 days ago and changed 2 days ago.
	stale := make("bug", "stale bug")
	_ = stale
	moved := make("bug", "moved bug")
	shipped := make("idea", "shipped idea")
	// A session lasts 30 days without being seen, so the team opens the panel half way through.
	admin.tick.advance(20 * 24 * time.Hour)
	_ = admin.do(http.MethodGet, "/api/reports", nil).Body.Close()
	admin.tick.advance(20 * 24 * time.Hour)
	fresh := make("idea", "fresh idea")
	_ = fresh
	move(moved, "confirmed")
	admin.tick.advance(time.Hour)
	move(shipped, "done")
	admin.tick.advance(2 * 24 * time.Hour)

	ask := func(query string) ([]string, map[string]any) {
		resp := admin.do(http.MethodGet, "/api/reports?board=acme/atlas&"+query, nil)
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s answered %d", query, resp.StatusCode)
		}
		body := decode(t, resp)
		var titles []string
		for _, raw := range body["items"].([]any) {
			titles = append(titles, raw.(map[string]any)["title"].(string))
		}
		sort.Strings(titles)
		return titles, body["counts"].(map[string]any)
	}
	for _, c := range []struct {
		query string
		want  []string
	}{
		{"age=day", nil},
		{"age=week", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=month", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=older", []string{"stale bug"}},
		{"age=week&kind=bug", []string{"moved bug"}},
		{"age=week&kind=idea", []string{"fresh idea", "shipped idea"}},
		{"age=older&kind=idea", nil},
		{"age=week&state=open", []string{"fresh idea", "moved bug"}},
		{"age=week&state=closed", []string{"shipped idea"}},
		{"age=older&state=open", []string{"stale bug"}},
		{"age=older&state=closed", nil},
		{"age=week&state=closed&outcome=done", []string{"shipped idea"}},
		{"age=week&status=confirmed", []string{"moved bug"}},
		{"age=older&status=confirmed", nil},
		{"age=week&moderation=published", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=week&moderation=rejected", nil},
		{"age=week&reply=none", []string{"fresh idea", "moved bug"}},
		{"age=older&reply=none", []string{"stale bug"}},
		{"age=week&q=moved", []string{"moved bug"}},
		{"age=older&q=moved", nil},
		{"age=older&q=stale", []string{"stale bug"}},
		{"age=week&sort=votes", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=week&sort=oldest", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=week&sort=reported", []string{"fresh idea", "moved bug", "shipped idea"}},
		{"age=older&sort=reported&kind=bug&state=open&reply=none&q=stale", []string{"stale bug"}},
	} {
		got, _ := ask(c.query)
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s lists %v, want %v", c.query, got, c.want)
		}
	}

	// The switches count what pressing them would show, with the date filter on.
	_, counts := ask("age=week")
	state := counts["state"].(map[string]any)
	if state["open"] != float64(2) || state["closed"] != float64(1) {
		t.Errorf("with the last week the switches count %v, want 2 open and 1 closed", state)
	}
	_, counts = ask("age=older")
	state = counts["state"].(map[string]any)
	if state["open"] != float64(1) || state["closed"] != float64(0) {
		t.Errorf("with what is older the switches count %v, want 1 open and none closed", state)
	}

	// And the order: by default the one that changed last, which is the idea shipped an hour after the other was
	// reported, and the stale one at the other end.
	rows := func(query string) []string {
		resp := admin.do(http.MethodGet, "/api/reports?board=acme/atlas&"+query, nil)
		var out []string
		for _, raw := range decode(t, resp)["items"].([]any) {
			out = append(out, raw.(map[string]any)["title"].(string))
		}
		return out
	}
	if got := rows(""); got[0] != "shipped idea" || got[len(got)-1] != "stale bug" {
		t.Errorf("by default the order is %v, want the newest change first and the stale bug last", got)
	}
	if got := rows("sort=oldest"); got[0] != "stale bug" {
		t.Errorf("oldest first lists %v, want the stale bug first", got)
	}
}

// The public board's Newest is what changed last: the report closed most recently heads Closed even when it
// came in first, and the row carries the day of that change.
func TestThePublicBoardListsTheMostRecentlyClosedFirst(t *testing.T) {
	admin, _, _ := teamSetup(t)
	public := admin.anonymous()

	make := func(title string) string {
		id, _ := public.submit("acme", "atlas", "bug", title)
		_ = admin.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}).Body.Close()
		return id
	}
	move := func(id, status string) {
		resp := admin.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": status})
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("moving to %s answered %d", status, resp.StatusCode)
		}
		_ = resp.Body.Close()
	}
	reportedFirst := make("reported first")
	admin.tick.advance(24 * time.Hour)
	reportedSecond := make("reported second")
	admin.tick.advance(24 * time.Hour)
	untouched := make("untouched")
	admin.tick.advance(24 * time.Hour)
	move(reportedSecond, "closed")
	admin.tick.advance(24 * time.Hour)
	move(reportedFirst, "closed")
	_ = untouched

	titles := func(query string) []string {
		resp := public.do(http.MethodGet, "/api/orgs/acme/repos/atlas/items?"+query, nil)
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("%s answered %d", query, resp.StatusCode)
		}
		var out []string
		for _, raw := range decode(t, resp)["items"].([]any) {
			out = append(out, raw.(map[string]any)["title"].(string))
		}
		return out
	}
	if got := titles("state=closed"); !reflect.DeepEqual(got, []string{"reported first", "reported second"}) {
		t.Errorf("Closed lists %v, want the one closed last first", got)
	}
	if got := titles("state=closed&outcome=done"); len(got) != 2 || got[0] != "reported first" {
		t.Errorf("Closed and done lists %v, want the one closed last first", got)
	}
	if got := titles("state=open"); !reflect.DeepEqual(got, []string{"untouched"}) {
		t.Errorf("Open lists %v", got)
	}
	// Moving the open one puts it first among what is open, by the day it was moved.
	other := make("reported after")
	admin.tick.advance(time.Hour)
	move(untouched, "confirmed")
	_ = other
	if got := titles("state=open"); !reflect.DeepEqual(got, []string{"untouched", "reported after"}) {
		t.Errorf("Open lists %v, want the one moved last first", got)
	}
	// The row carries the day of its last change.
	resp := public.do(http.MethodGet, "/api/orgs/acme/repos/atlas/items?state=closed", nil)
	rows := decode(t, resp)["items"].([]any)
	row := rows[0].(map[string]any)
	if row["status_changed_at"].(float64) <= row["created_at"].(float64) {
		t.Errorf("the closed row carries %v after being reported at %v, want a later day", row["status_changed_at"], row["created_at"])
	}
}
