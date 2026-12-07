package web

import (
	"net/http"
	"testing"
)

// Every page outside the panel ends with the front page's footer. It travels with the name and the
// mark, which each page asks for anyway, so that drawing it costs no request of its own — and it is
// the footer this visitor may follow, not the one the operator composed.
func TestTheInstanceCarriesTheFootEveryPageEndsWith(t *testing.T) {
	team := newInstance(t)
	team.claim()
	team.createOrg("codigosh")
	team.createRepoWith("codigosh", "hidden", map[string]any{"roadmap_public": false})

	page := map[string]any{
		"bands": []map[string]any{{
			"id": "b", "columns": "1",
			"cells": [][]map[string]any{{{"id": "l", "kind": "links", "links": []map[string]any{
				{"label": "Board", "to": "board", "scope": "codigosh/hidden"},
			}}}},
		}},
		"settings": map[string]any{
			"title":              "Only for the front page",
			"footer_text":        "Made by hand",
			"footer_hide_credit": true,
			"footer": []map[string]any{
				{"label": "Privacy", "to": "url", "url": "https://example.com/privacy"},
				{"label": "Plans", "to": "roadmap", "scope": "codigosh/hidden"},
			},
		},
	}
	if got := status(t, team.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}

	foot := func(who *instance) map[string]any {
		got, _ := decode(t, who.do(http.MethodGet, "/api/instance", nil))["foot"].(map[string]any)
		return got
	}

	stranger := foot(team.anonymous())
	if stranger["footer_text"] != "Made by hand" || stranger["footer_hide_credit"] != true {
		t.Errorf("the foot's words and choices: %v", stranger)
	}
	if links, _ := stranger["footer"].([]any); len(links) != 1 {
		t.Errorf("a stranger is given the links they may follow, got %v", links)
	}
	if _, there := stranger["title"]; there {
		t.Errorf("the foot carries what belongs to the front page alone: %v", stranger)
	}
	if links, _ := foot(team)["footer"].([]any); len(links) != 2 {
		t.Errorf("the team keeps both links, got %v", links)
	}
}
