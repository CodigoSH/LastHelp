package web

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// asReporter is a request from somebody holding a follow link.
func (i *instance) asReporter(method, path string, body any, followToken string) *http.Response {
	i.t.Helper()
	var payload []byte
	if body != nil {
		var err error
		if payload, err = json.Marshal(body); err != nil {
			i.t.Fatal(err)
		}
	}
	req, err := http.NewRequest(method, i.server.URL+path, bytes.NewReader(payload))
	if err != nil {
		i.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	if token := i.csrf(); token != "" {
		req.Header.Set("X-CSRF-Token", token)
	}
	if followToken != "" {
		req.Header.Set(FollowTokenHeader, followToken)
	}
	resp, err := i.client.Do(req)
	if err != nil {
		i.t.Fatal(err)
	}
	return resp
}

func reworded(title string) map[string]any {
	return map[string]any{"title": title, "body": "rewritten: " + title,
		"fields": map[string]string{"version": "2.0", "steps": "open it, import"}}
}

func TestAReporterChangesAReportWaitingForReview(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	team.asks("codigosh", "lastboard", true, true)
	path := "/api/items/" + id + "/report"

	if got := status(t, public.asReporter(http.MethodPatch, path, reworded("crash on export"), token)); got != http.StatusNoContent {
		t.Fatalf("the reporter's change answered %d", got)
	}
	got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))
	if got["title"] != "crash on export" || got["body"] != "rewritten: crash on export" {
		t.Errorf("the report reads %q / %q", got["title"], got["body"])
	}
	if got["editable"] != true || got["revision"] != float64(1) {
		t.Errorf("editable=%v revision=%v, want true and 1", got["editable"], got["revision"])
	}
	answers, _ := json.Marshal(got["fields"])
	if !strings.Contains(string(answers), "open it, import") {
		t.Errorf("the answers read %s", answers)
	}
	// The same text again is this report, not a second copy of it.
	if got := status(t, public.asReporter(http.MethodPatch, path, reworded("crash on export"), token)); got != http.StatusNoContent {
		t.Errorf("saving without changes answered %d", got)
	}
	// The team reads it without the reporter's link, and it is not "editable" to them.
	if seen := decode(t, team.do(http.MethodGet, "/api/items/"+id, nil)); seen["editable"] != false {
		t.Errorf("the team is told it may edit as the reporter: %v", seen["editable"])
	}
}

func TestOnlyTheFollowLinkChangesOrDeletesAReport(t *testing.T) {
	team, public, id, _ := pictureSetup(t)
	_, other := public.submit("codigosh", "lastboard", "bug", "another one")
	path := "/api/items/" + id + "/report"
	for name, token := range map[string]string{"no token": "", "another report's": other, "nonsense": "x"} {
		for _, method := range []string{http.MethodPatch, http.MethodDelete} {
			if got := status(t, public.asReporter(method, path, reworded("mine now"), token)); got != http.StatusNotFound {
				t.Errorf("%s with %s answered %d", method, name, got)
			}
		}
	}
	if got := decode(t, team.do(http.MethodGet, "/api/items/"+id, nil))["title"]; got != "crash on import" {
		t.Errorf("the title is now %q", got)
	}
}

// What is refused in a new report is refused in a changed one.
func TestAChangeGoesThroughTheSameFilters(t *testing.T) {
	_, public, id, token := pictureSetup(t)
	path := "/api/items/" + id + "/report"
	links := reworded("links")
	links["body"] = strings.Repeat("http://example.com/a ", 20)
	for name, body := range map[string]map[string]any{
		"too many links": links,
		"no title":       reworded("  "),
	} {
		if got := status(t, public.asReporter(http.MethodPatch, path, body, token)); got != http.StatusBadRequest {
			t.Errorf("%s answered %d", name, got)
		}
	}
	got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))
	if got["title"] != "crash on import" || got["revision"] != float64(0) {
		t.Errorf("a refused change left %q at revision %v", got["title"], got["revision"])
	}
}

// Every way the team has of doing something with a report ends the reporter's
// time to change it, including the ones that leave it waiting.
func TestOnceTheTeamActsTheReportIsNoLongerTheReporters(t *testing.T) {
	team, public, _, _ := pictureSetup(t)
	stranger := team.anonymous()

	comment := func(id string) string {
		added := decode(t, stranger.do(http.MethodPost, "/api/items/"+id+"/comments",
			map[string]string{"body": "me too " + id}))
		n, ok := added["id"].(float64)
		if !ok {
			t.Fatalf("no message to work on: %v", added)
		}
		return strconv.FormatInt(int64(n), 10)
	}
	must := func(name string, resp *http.Response) {
		t.Helper()
		if code := status(t, resp); code >= 300 {
			t.Fatalf("%s: the team's own action answered %d", name, code)
		}
	}
	acts := map[string]func(id, token string){
		"a status": func(id, _ string) {
			must("status", team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "confirmed"}))
		},
		"a status put back": func(id, _ string) {
			must("status", team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "confirmed"}))
			must("status back", team.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "new"}))
		},
		"a reply": func(id, _ string) {
			must("reply", team.do(http.MethodPost, "/api/items/"+id+"/reply", map[string]string{"body": "which version?"}))
		},
		"a team edit": func(id, _ string) {
			must("edit", team.do(http.MethodPatch, "/api/items/"+id, map[string]string{"title": "tidied " + id, "body": "b"}))
		},
		"asking for an issue": func(id, _ string) {
			must("issue", team.do(http.MethodPost, "/api/items/"+id+"/issue", nil))
		},
		"being merged": func(id, _ string) {
			into, _ := public.submit("codigosh", "lastboard", "bug", "survivor of "+id)
			must("merge", team.do(http.MethodPost, "/api/items/"+id+"/merge", map[string]string{"into": into}))
		},
		"being merged into": func(id, _ string) {
			other, _ := public.submit("codigosh", "lastboard", "bug", "duplicate of "+id)
			must("merge", team.do(http.MethodPost, "/api/items/"+other+"/merge", map[string]string{"into": id}))
		},
		"reviewing a message": func(id, _ string) {
			must("review", team.do(http.MethodPost, "/api/comments/"+comment(id)+"/moderation", map[string]string{"state": "published"}))
		},
		"rewriting a message": func(id, _ string) {
			must("rewrite", team.do(http.MethodPatch, "/api/comments/"+comment(id), map[string]string{"body": "tidied"}))
		},
		"deleting a message": func(id, _ string) {
			must("delete", team.do(http.MethodDelete, "/api/comments/"+comment(id), nil))
		},
		"taking a picture out": func(id, token string) {
			added := decode(t, public.picture(http.MethodPost, "/api/items/"+id+"/images", aPhoto(t), token))
			url, _ := added["url"].(string)
			must("remove", team.do(http.MethodDelete, url, nil))
		},
		"publishing": func(id, _ string) {
			must("publish", team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"}))
		},
		"rejecting": func(id, _ string) {
			must("reject", team.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "rejected"}))
		},
	}

	for name, act := range acts {
		id, token := public.submit("codigosh", "lastboard", "bug", "report for "+name)
		path := "/api/items/" + id + "/report"
		act(id, token)
		for _, method := range []string{http.MethodPatch, http.MethodDelete} {
			resp := public.asReporter(method, path, reworded("after "+name), token)
			if resp.StatusCode != http.StatusConflict {
				t.Errorf("after %s, %s answered %d", name, method, resp.StatusCode)
				_ = resp.Body.Close()
				continue
			}
			if got := decode(t, resp)["error"]; got != "error.report_locked" {
				t.Errorf("after %s, %s said %v", name, method, got)
			}
		}
		if got := decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))["editable"]; got != false {
			t.Errorf("after %s the page still offers to edit: %v", name, got)
		}
	}
}

// The reporter writing more is not the team acting.
func TestAReportersOwnMessageDoesNotLockTheReport(t *testing.T) {
	_, public, id, token := pictureSetup(t)
	_ = status(t, public.do(http.MethodPost, "/api/items/"+id+"/comments", map[string]string{"body": "also on import", "token": token}))
	if got := status(t, public.asReporter(http.MethodPatch, "/api/items/"+id+"/report", reworded("still mine"), token)); got != http.StatusNoContent {
		t.Errorf("after their own message the change answered %d", got)
	}
}

// Publishing names the version that was read: what was written afterwards is
// not published unseen, whether it is text or a picture.
func TestPublishingIsRefusedWhenTheReportChangedAfterItWasRead(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	publish := func(revision any) int {
		return status(t, team.do(http.MethodPost, "/api/items/"+id+"/moderation",
			map[string]any{"state": "published", "revision": revision}))
	}
	read := decode(t, team.do(http.MethodGet, "/api/items/"+id, nil))["revision"]

	_ = status(t, public.asReporter(http.MethodPatch, "/api/items/"+id+"/report", reworded("something else"), token))
	if got := publish(read); got != http.StatusConflict {
		t.Fatalf("publishing text that was not read answered %d", got)
	}
	read = decode(t, team.do(http.MethodGet, "/api/items/"+id, nil))["revision"]
	_ = status(t, public.picture(http.MethodPost, "/api/items/"+id+"/images", aPhoto(t), token))
	if got := publish(read); got != http.StatusConflict {
		t.Fatalf("publishing a picture that was not seen answered %d", got)
	}
	if got := status(t, team.anonymous().do(http.MethodGet, "/api/items/"+id, nil)); got != http.StatusNotFound {
		t.Fatalf("the refused publish left the report readable: %d", got)
	}
	read = decode(t, team.do(http.MethodGet, "/api/items/"+id, nil))["revision"]
	if got := publish(read); got != http.StatusOK {
		t.Errorf("publishing what was read answered %d", got)
	}
}

func TestPublishingManyLeavesTheOnesThatChanged(t *testing.T) {
	team, public, changed, token := pictureSetup(t)
	same, _ := public.submit("codigosh", "lastboard", "bug", "left as sent")
	_ = status(t, public.asReporter(http.MethodPatch, "/api/items/"+changed+"/report", reworded("moved on"), token))

	done := decode(t, team.do(http.MethodPost, "/api/reports/bulk",
		map[string]any{"ids": []string{changed, same}, "state": "published", "revisions": map[string]int{changed: 0, same: 0}}))
	if done["done"] != float64(1) || done["skipped"] != float64(1) {
		t.Errorf("bulk publishing answered %v", done)
	}
}

func TestAReporterTakesAReportBack(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	added := decode(t, public.picture(http.MethodPost, "/api/items/"+id+"/images", aPhoto(t), token))
	url, _ := added["url"].(string)

	if got := status(t, public.asReporter(http.MethodDelete, "/api/items/"+id+"/report", nil, token)); got != http.StatusNoContent {
		t.Fatalf("deleting answered %d", got)
	}
	for _, path := range []string{"/api/items/" + id, url} {
		if got := status(t, team.do(http.MethodGet, path, nil)); got != http.StatusNotFound {
			t.Errorf("the team still gets %d for %s", got, path)
		}
	}
}

// A question the project stopped asking is no longer on the form, so saving the
// form does not erase what was answered to it.
func TestAnswersToQuestionsNoLongerAskedSurviveAChange(t *testing.T) {
	team, public, id, token := pictureSetup(t)
	team.asks("codigosh", "lastboard", true, true)
	path := "/api/items/" + id + "/report"
	_ = status(t, public.asReporter(http.MethodPatch, path, reworded("with a version"), token))
	team.asks("codigosh", "lastboard", false, false)

	after := reworded("saved again")
	after["fields"] = map[string]string{}
	if got := status(t, public.asReporter(http.MethodPatch, path, after, token)); got != http.StatusNoContent {
		t.Fatalf("the change answered %d", got)
	}
	answers, _ := json.Marshal(decode(t, public.do(http.MethodGet, "/api/items/"+id+"?k="+token, nil))["fields"])
	if !strings.Contains(string(answers), "2.0") || !strings.Contains(string(answers), "open it, import") {
		t.Errorf("the answers from before are gone: %s", answers)
	}
}
