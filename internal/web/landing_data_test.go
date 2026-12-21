package web

import (
	"net/http"
	"testing"
)

// designsPage saves a page with these modules, one under another.
func designsPage(t *testing.T, i *instance, modules ...map[string]any) {
	t.Helper()
	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1", "cells": [][]map[string]any{modules}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}
}

// What the front page draws from the database is what a stranger may read. Each design asks for it its own way, so
// each is checked: a project made private takes its reports out of the podium, the ring, the year and the month.
func TestADesignShowsNothingOfAPrivateProject(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	idea, _ := i.submit("acme", "atlas", "idea", "dark mode for the dashboard")
	if got := status(t, i.do(http.MethodPost, "/api/items/"+idea+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
		t.Fatalf("publishing: %d", got)
	}
	designsPage(t, i,
		map[string]any{"id": "podium", "kind": "reports", "variant": "podium"},
		map[string]any{"id": "ring", "kind": "statistics", "variant": "ring"},
		map[string]any{"id": "pulse", "kind": "statistics", "variant": "pulse"},
		map[string]any{"id": "month", "kind": "calendar"},
		map[string]any{"id": "told", "kind": "boards", "variant": "chapters"},
	)
	month := "/api/landing/calendars/month/" + i.now().UTC().Format("2006-01")
	seen := func() (podium, ring, year, told, events int) {
		visitor := i.anonymous()
		content, _ := frontPage(t, visitor, "")["content"].(map[string]any)
		podium = len(content["podium"].([]any))
		// With nothing published there is nothing to count, and the two that count are not there at all.
		if counts, ok := content["ring"].(map[string]any); ok {
			ring = len(counts["lists"].(map[string]any)["new"].([]any))
		}
		if counts, ok := content["pulse"].(map[string]any); ok {
			for _, m := range counts["months"].([]any) {
				year += int(m.(map[string]any)["received"].(float64))
			}
		}
		told = len(content["told"].([]any))
		body := decode(t, visitor.do(http.MethodGet, month, nil))
		events = len(body["events"].([]any))
		return
	}
	if a, b, c, d, e := seen(); a != 1 || b != 1 || c != 1 || d != 1 || e != 1 {
		t.Fatalf("a public project shows %d %d %d %d %d, want one of each", a, b, c, d, e)
	}
	if _, err := i.db().Exec(`UPDATE repository SET is_private = 1`); err != nil {
		t.Fatal(err)
	}
	if a, b, c, d, e := seen(); a+b+c+d+e != 0 {
		t.Errorf("a private project shows %d %d %d %d %d", a, b, c, d, e)
	}
}

// Another month of a calendar is asked for by the calendar's name: a module that is not one, and a month that is not
// a month, are not found.
func TestAMonthIsAskedOfACalendar(t *testing.T) {
	i := newInstance(t)
	i.claim()
	designsPage(t, i, map[string]any{"id": "list", "kind": "reports"}, map[string]any{"id": "month", "kind": "calendar"})
	for path, want := range map[string]int{
		"month/2026-04": http.StatusOK, "month/2026-13": http.StatusNotFound, "month/soon": http.StatusNotFound,
		"list/2026-04": http.StatusNotFound, "nobody/2026-04": http.StatusNotFound,
	} {
		if got := status(t, i.anonymous().do(http.MethodGet, "/api/landing/calendars/"+path, nil)); got != want {
			t.Errorf("%s answered %d, want %d", path, got, want)
		}
	}
}

// A vote from the front page: the design says which reports take one and which this visitor already voted for, and
// reading the page gives nobody a cookie.
func TestADesignKnowsWhatThisVisitorVoted(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	idea, _ := i.submit("acme", "atlas", "idea", "dark mode for the dashboard")
	_ = status(t, i.do(http.MethodPost, "/api/items/"+idea+"/moderation", map[string]string{"state": "published"}))
	designsPage(t, i, map[string]any{"id": "podium", "kind": "reports", "variant": "podium"})

	visitor := i.anonymous()
	first := func() map[string]any {
		content, _ := frontPage(t, visitor, "")["content"].(map[string]any)
		return content["podium"].([]any)[0].(map[string]any)
	}
	resp := visitor.do(http.MethodGet, "/api/landing", nil)
	for _, c := range resp.Cookies() {
		if c.Name == VoterCookie {
			t.Error("reading the front page gave the visitor a voter cookie")
		}
	}
	_ = resp.Body.Close()
	if row := first(); row["votable"] != true || row["voted"] == true {
		t.Errorf("before voting the row says %v", row)
	}
	if got := status(t, visitor.do(http.MethodPost, "/api/items/"+idea+"/votes", nil)); got >= 300 {
		t.Fatalf("voting: %d", got)
	}
	if row := first(); row["voted"] != true {
		t.Errorf("after voting the row says %v", row)
	}
}
