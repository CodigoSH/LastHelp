package web

import (
	"net/http"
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
	if got := top("&sort=oldest"); got != "first reported" {
		t.Errorf("oldest first is %q", got)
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
