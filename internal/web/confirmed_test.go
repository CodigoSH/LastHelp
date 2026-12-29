package web

import (
	"fmt"
	"net/http"
	"testing"
)

// Keeping or taking an account takes the password again: an open session is not
// enough.
func TestDelicateActionsAskForThePasswordAgain(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	id, signIn := admin.person()
	person := fmt.Sprintf("/api/people/%d", id)

	delicate := []struct{ method, path string }{
		{http.MethodPost, "/api/me/passkeys/register/begin"},
		{http.MethodDelete, "/api/me/passkeys/1"},
		{http.MethodPost, "/api/me/profile"},
		{http.MethodPost, "/api/me/two-step/setup"},
		{http.MethodPost, "/api/people"},
		{http.MethodPatch, person},
		{http.MethodDelete, person},
		{http.MethodDelete, person + "/two-step"},
		{http.MethodPost, person + "/grants"},
		{http.MethodPost, "/api/backup"},
		{http.MethodPost, "/api/restore"},
	}
	password := admin.password
	for _, given := range []struct{ password, key string }{
		{"", "error.password_required"},
		{"not the passphrase", "error.password_wrong"},
	} {
		admin.password = given.password
		for _, d := range delicate[:4] {
			res := admin.do(d.method, d.path, map[string]any{})
			if key := decode(t, res)["error"]; res.StatusCode != http.StatusForbidden || key != given.key {
				t.Errorf("%s %s with %q answered %d %v", d.method, d.path, given.password, res.StatusCode, key)
			}
		}
		// Each wrong one counts towards the lock: a fresh count for the rest.
		admin.tick.advance(2 * 60 * 60 * 1e9)
		for _, d := range delicate[4:8] {
			if got := statusOf(admin, d.method, d.path, map[string]any{}); got != http.StatusForbidden {
				t.Errorf("%s %s with %q answered %d", d.method, d.path, given.password, got)
			}
		}
		admin.tick.advance(2 * 60 * 60 * 1e9)
		for _, d := range delicate[8:] {
			if got := statusOf(admin, d.method, d.path, map[string]any{}); got != http.StatusForbidden {
				t.Errorf("%s %s with %q answered %d", d.method, d.path, given.password, got)
			}
		}
		admin.tick.advance(2 * 60 * 60 * 1e9)
	}

	admin.password = password
	if got := statusOf(admin, http.MethodPatch, person, map[string]any{"disabled": false}); got != http.StatusOK {
		t.Errorf("with the right password it answered %d", got)
	}

	// Somebody who may not do it is refused as before, not asked.
	theirs, _ := signIn(samPassword)
	theirs.password = ""
	res := theirs.do(http.MethodPost, "/api/backup", nil)
	if key := decode(t, res)["error"]; key != "error.forbidden" {
		t.Errorf("somebody who is not the administrator was answered %v", key)
	}
}

func TestThePasswordAskedAgainCannotBeGuessed(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	right := admin.password
	admin.password = "not the passphrase"
	for range 5 {
		statusOf(admin, http.MethodPost, "/api/me/two-step/setup", nil)
	}
	admin.password = right
	if got := statusOf(admin, http.MethodPost, "/api/me/two-step/setup", nil); got != http.StatusTooManyRequests {
		t.Errorf("after five wrong ones the right one answered %d, want 429", got)
	}
}
