package web

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
	"time"
)

// sheetSetup is a front page with one module of each kind that opens a panel, over two projects: atlas, with a report
// in each state, and orbit, with one planned idea.
func sheetSetup(t *testing.T) (team, stranger *instance) {
	t.Helper()
	team = newInstance(t)
	team.claim()
	team.createOrg("codigosh")
	team.createRepo("codigosh", "atlas")
	team.createRepo("codigosh", "orbit")
	stranger = team.anonymous()

	put := func(repo, kind, title string, statuses ...string) {
		id, _ := stranger.submit("codigosh", repo, kind, title)
		team.publish(id)
		for _, st := range statuses {
			if got := status(t, team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": st})); got >= 300 {
				t.Fatalf("%s to %s answered %d", title, st, got)
			}
		}
	}
	put("atlas", "bug", "the import stops")
	put("atlas", "bug", "the export stops", "confirmed")
	put("atlas", "idea", "a dark mode", "in_progress")
	put("atlas", "idea", "a calendar", "done")
	put("atlas", "idea", "a jukebox", "declined")
	put("orbit", "idea", "a telescope", "planned")
	// Waiting for the team: no number may give it away.
	stranger.submit("codigosh", "atlas", "bug", "the queue stops")

	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1", "cells": [][]map[string]any{{
		{"id": "road", "kind": "roadmap", "variant": "path"},
		{"id": "newest", "kind": "reports", "show": "latest"},
		{"id": "finished", "kind": "reports", "show": "recently_done"},
		{"id": "year", "kind": "statistics", "variant": "pulse"},
		{"id": "round", "kind": "statistics", "variant": "ring"},
		{"id": "month", "kind": "calendar"},
		{"id": "words", "kind": "text", "html": "<p>Mine.</p>"},
	}}}}}
	if got := status(t, team.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}
	return team, stranger
}

type sheetPage struct {
	total  int
	states map[string]int
	titles []string
}

func sheetOf(t *testing.T, who *instance, query string) sheetPage {
	t.Helper()
	body := decode(t, who.do(http.MethodGet, "/api/landing/sheets/"+query, nil))
	total, ok := body["total"].(float64)
	if !ok {
		t.Fatalf("%s answered %v", query, body)
	}
	out := sheetPage{total: int(total), states: map[string]int{}}
	for k, v := range body["states"].(map[string]any) {
		out.states[k] = int(v.(float64))
	}
	for _, it := range body["items"].([]any) {
		out.titles = append(out.titles, it.(map[string]any)["title"].(string))
	}
	slices.Sort(out.titles)
	return out
}

func (p sheetPage) is(t *testing.T, what string, titles ...string) {
	t.Helper()
	slices.Sort(titles)
	if !slices.Equal(p.titles, titles) || p.total != len(titles) {
		t.Errorf("%s holds %q and says %d, want %q", what, p.titles, p.total, titles)
	}
}

func TestAPanelHoldsWhatItsBubbleCounts(t *testing.T) {
	_, stranger := sheetSetup(t)
	tallies := frontPage(t, stranger, "")["tallies"].(map[string]any)
	if tallies["words"] != nil {
		t.Error("a module of words was counted")
	}
	for _, id := range []string{"road", "newest", "finished"} {
		tally, ok := tallies[id].(map[string]any)
		if !ok {
			t.Fatalf("%s has no tally", id)
		}
		for _, state := range []string{"new", "planned", "in_progress", "done", "declined"} {
			if got := sheetOf(t, stranger, id+"?state="+state); got.total != int(tally[state].(float64)) && (id != "finished" || state == "done") {
				t.Errorf("%s has %v on its %s bubble and %d in its panel", id, tally[state], state, got.total)
			}
		}
	}
	road := sheetOf(t, stranger, "road")
	road.is(t, "the road", "the import stops", "the export stops", "a dark mode", "a calendar", "a telescope")
	if want := map[string]int{"new": 1, "planned": 2, "in_progress": 1, "done": 1, "declined": 0}; fmt.Sprint(road.states) != fmt.Sprint(want) {
		t.Errorf("the road's states are %v, want %v", road.states, want)
	}
	sheetOf(t, stranger, "road?state=planned").is(t, "planned", "the export stops", "a telescope")
	// The road has nothing to do with what was turned down, so asking for it is asking for nothing.
	sheetOf(t, stranger, "road?state=declined").is(t, "declined, on the road")
	sheetOf(t, stranger, "road?state=nonsense").is(t, "a state that is not one")
	// The panel of what was finished opens on it and lets the visitor go on to the rest.
	sheetOf(t, stranger, "finished?state=done").is(t, "finished", "a calendar")
	sheetOf(t, stranger, "finished?state=new").is(t, "new, from what was finished", "the import stops")
}

func TestAPanelIsNarrowedAndReadAPageAtATime(t *testing.T) {
	_, stranger := sheetSetup(t)
	sheetOf(t, stranger, "road?board=codigosh/orbit").is(t, "one project", "a telescope")
	sheetOf(t, stranger, "road?board=codigosh/nothing").is(t, "a project that is not there")

	found := sheetOf(t, stranger, "road?q=stops")
	found.is(t, "a search", "the import stops", "the export stops")
	if found.states["done"] != 1 {
		t.Error("searching changed what the states count: the tabs would come and go under the words")
	}
	first, second := sheetOf(t, stranger, "road?limit=3"), sheetOf(t, stranger, "road?limit=3&offset=3")
	all := append(first.titles, second.titles...)
	slices.Sort(all)
	if len(first.titles) != 3 || first.total != 5 || len(slices.Compact(all)) != 5 {
		t.Errorf("two pages of three hold %q and %q of %d", first.titles, second.titles, first.total)
	}
	for _, bad := range []string{"from=1", "to=1", "from=a&to=b", "from=5&to=5", "from=9&to=5"} {
		if got := stranger.status(http.MethodGet, "/api/landing/sheets/year?"+bad); got != http.StatusBadRequest {
			t.Errorf("%s answered %d", bad, got)
		}
	}
	for _, id := range []string{"words", "nothing"} {
		if got := stranger.status(http.MethodGet, "/api/landing/sheets/"+id); got != http.StatusNotFound {
			t.Errorf("%s, which has no panel, answered %d", id, got)
		}
	}
}

func TestAPanelOfAMonthHoldsWhatHappenedInIt(t *testing.T) {
	team, stranger := sheetSetup(t)
	now := team.now().UTC()
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	span := fmt.Sprintf("from=%d&to=%d", first.Unix(), first.AddDate(0, 1, 0).Unix())
	before := fmt.Sprintf("from=%d&to=%d", first.AddDate(0, -1, 0).Unix(), first.Unix())

	resolved := sheetOf(t, stranger, "year?what=resolved&"+span)
	resolved.is(t, "resolved this month", "a calendar")
	received := sheetOf(t, stranger, "year?what=received&"+span)
	received.is(t, "received this month", "the import stops", "the export stops", "a dark mode", "a calendar", "a jukebox", "a telescope")
	sheetOf(t, stranger, "month?"+before).is(t, "the month before")

	// The month drawn on the page says the same numbers its panel opens with.
	content := frontPage(t, stranger, "")["content"].(map[string]any)
	year := content["year"].(map[string]any)
	months := year["months"].([]any)
	last := months[len(months)-1].(map[string]any)
	if int(last["received"].(float64)) != received.total || int(last["resolved"].(float64)) != resolved.total {
		t.Errorf("the year says %v and %v, its panels %d and %d", last["received"], last["resolved"], received.total, resolved.total)
	}
	if rows := year["month"].(map[string]any)["received"].([]any); len(rows) != rowsOfAMonth {
		t.Errorf("the month that runs starts with %d rows", len(rows))
	}
	if per := content["round"].(map[string]any)["by_project"].([]any); len(per) != 2 {
		t.Errorf("the ring says it comes from %v", per)
	}
}

func TestNoNumberOfTheFrontPageGivesAwayAPrivateProject(t *testing.T) {
	team, stranger := sheetSetup(t)
	if got := change(t, team, "orbit", map[string]any{"roadmap_public": false}); got != http.StatusOK {
		t.Fatalf("closing the roadmap answered %d", got)
	}
	planned := func(who *instance, id string) (bubble, panel int) {
		tally := frontPage(t, who, "")["tallies"].(map[string]any)[id].(map[string]any)
		return int(tally["planned"].(float64)), sheetOf(t, who, id+"?state=planned").total
	}
	if b, p := planned(stranger, "road"); b != 1 || p != 1 {
		t.Errorf("with the roadmap closed the road says %d and %d, want 1", b, p)
	}
	if b, p := planned(stranger, "newest"); b != 2 || p != 2 {
		t.Errorf("a closed roadmap took reports off a list: %d and %d, want 2", b, p)
	}

	if got := change(t, team, "orbit", map[string]any{"private": true}); got != http.StatusOK {
		t.Fatalf("hiding the project answered %d", got)
	}
	if b, p := planned(stranger, "newest"); b != 1 || p != 1 {
		t.Errorf("a stranger is told of a private project: %d and %d, want 1", b, p)
	}
	sheetOf(t, stranger, "newest?board=codigosh/orbit").is(t, "a private project, to a stranger")
	sheetOf(t, team, "newest?board=codigosh/orbit").is(t, "a private project, to its team", "a telescope")
	per := frontPage(t, stranger, "")["content"].(map[string]any)["round"].(map[string]any)["by_project"].([]any)
	if len(per) != 1 {
		t.Errorf("the ring names a private project: %v", per)
	}
}
