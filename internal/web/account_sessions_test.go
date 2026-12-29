package web

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/totp"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

const (
	samPassword = "another long passphrase"
	samNew      = "a different long passphrase"
)

// person makes an account called sam and returns its id and a way to sign a new
// browser in to it.
func (i *instance) person() (int64, func(password string) (*instance, int)) {
	i.t.Helper()
	res := i.do(http.MethodPost, "/api/people", map[string]any{"username": "sam", "password": samPassword})
	if res.StatusCode != http.StatusCreated {
		i.t.Fatalf("creating the person: %d", res.StatusCode)
	}
	_ = res.Body.Close()
	var id int64
	if err := i.db().QueryRow(`SELECT id FROM app_user WHERE username = 'sam'`).Scan(&id); err != nil {
		i.t.Fatal(err)
	}
	return id, func(password string) (*instance, int) {
		c := i.anonymous()
		c.password = password
		return c, statusOf(c, http.MethodPost, "/api/session", map[string]string{"username": "sam", "password": password})
	}
}

func signedIn(c *instance) bool { return statusOf(c, http.MethodGet, "/api/me", nil) == http.StatusOK }

func TestAnAdministratorsNewPasswordEndsThatPersonsSessions(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	id, signIn := admin.person()
	theirs, _ := signIn(samPassword)

	if got := statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id), map[string]any{"password": samNew}); got != http.StatusOK {
		t.Fatalf("resetting: %d", got)
	}
	if signedIn(theirs) {
		t.Error("the session opened with the old password still answers")
	}
	if !signedIn(admin) {
		t.Error("the administrator was signed out too")
	}
}

func TestAnAdministratorChangingTheirOwnPasswordThisWayStaysSignedIn(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	elsewhere := admin.anonymous()
	_ = statusOf(elsewhere, http.MethodPost, "/api/session", map[string]string{"username": "owner", "password": ownerPassword})
	var id int64
	if err := admin.db().QueryRow(`SELECT id FROM app_user WHERE username = 'owner'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id), map[string]any{"password": samNew}); got != http.StatusOK {
		t.Fatalf("changing: %d", got)
	}
	if !signedIn(admin) || signedIn(elsewhere) {
		t.Errorf("this session %v, the other %v: want this one only", signedIn(admin), signedIn(elsewhere))
	}
}

// A sign-in stopped at the code was opened with the old password, so it ends
// with whatever ends the sessions.
func TestASignInHalfWayDoesNotOutliveThePassword(t *testing.T) {
	for name, end := range map[string]func(admin, owner *instance, id int64){
		"reset by the administrator": func(admin, _ *instance, id int64) {
			statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id), map[string]any{"password": samNew})
		},
		"disabled and enabled again": func(admin, _ *instance, id int64) {
			statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id), map[string]any{"disabled": true})
			statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id), map[string]any{"disabled": false})
		},
		"changed by the person": func(_, theirs *instance, _ int64) {
			statusOf(theirs, http.MethodPost, "/api/me/password", map[string]string{"current": samPassword, "new": samNew})
		},
		"other sessions closed": func(_, theirs *instance, _ int64) {
			statusOf(theirs, http.MethodPost, "/api/sessions/close-others", nil)
		},
	} {
		t.Run(name, func(t *testing.T) {
			admin := newInstance(t)
			admin.claim()
			id, signIn := admin.person()
			theirs, _ := signIn(samPassword)
			secret, _ := theirs.turnOnTwoStep()

			stranger := admin.anonymous()
			res := stranger.do(http.MethodPost, "/api/session", map[string]string{"username": "sam", "password": samPassword})
			challenge, _ := decode(t, res)["challenge"].(string)
			if challenge == "" {
				t.Fatal("no challenge, so this proves nothing")
			}

			end(admin, theirs, id)

			admin.tick.advance(totp.Period)
			got := statusOf(stranger, http.MethodPost, "/api/session/second-step",
				map[string]string{"challenge": challenge, "code": totp.Code(secret, admin.now())})
			if got != http.StatusUnauthorized {
				t.Errorf("the old sign-in was finished: %d", got)
			}
		})
	}
}

func TestTurningTheSecondStepOnClosesTheOtherSessions(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	_, signIn := admin.person()
	here, _ := signIn(samPassword)
	there, _ := signIn(samPassword)

	here.turnOnTwoStep()

	if signedIn(there) {
		t.Error("a session opened without a code is still open")
	}
	if !signedIn(here) {
		t.Error("the session that turned it on was closed")
	}
}

func TestTheCurrentPasswordCannotBeGuessedFromASession(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	_, signIn := admin.person()
	theirs, _ := signIn(samPassword)
	change := func(current string) int {
		return statusOf(theirs, http.MethodPost, "/api/me/password", map[string]string{"current": current, "new": samNew})
	}
	for range 5 {
		if got := change("not the passphrase"); got != http.StatusForbidden {
			t.Fatalf("a wrong password answered %d", got)
		}
	}
	if got := change(samPassword); got != http.StatusTooManyRequests {
		t.Errorf("after five wrong ones the right one answered %d, want 429", got)
	}
}

func TestASecondStepCannotBeGuessedOrLeftHalfSetUp(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	_, signIn := admin.person()
	theirs, _ := signIn(samPassword)

	setUp := func() []byte {
		res := theirs.do(http.MethodPost, "/api/me/two-step/setup", nil)
		secret, err := totp.DecodeSecret(decode(t, res)["secret"].(string))
		if err != nil {
			t.Fatal(err)
		}
		return secret
	}
	enable := func(code string) int {
		return statusOf(theirs, http.MethodPost, "/api/me/two-step/enable", map[string]string{"code": code})
	}

	secret := setUp()
	admin.tick.advance(16 * time.Minute)
	if got := enable(totp.Code(secret, admin.now())); got != http.StatusConflict {
		t.Errorf("a secret drawn sixteen minutes ago answered %d", got)
	}

	secret = setUp()
	for range 5 {
		enable("000000")
	}
	if got := enable(totp.Code(secret, admin.now())); got != http.StatusTooManyRequests {
		t.Errorf("after five wrong codes the right one answered %d, want 429", got)
	}
}

// One change that cannot be made is no change at all.
func TestEditingAPersonSavesEverythingOrNothing(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	id, signIn := admin.person()

	got := statusOf(admin, http.MethodPatch, fmt.Sprintf("/api/people/%d", id),
		map[string]any{"username": "samantha", "password": "short"})
	if got != http.StatusBadRequest {
		t.Fatalf("a short password answered %d", got)
	}
	if _, status := signIn(samPassword); status != http.StatusOK {
		t.Error("the name was changed although the edit was refused")
	}
}

func TestAWriteFromAPageDrawnForAnotherAccountIsRefused(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	id, signIn := admin.person()
	theirs, _ := signIn(samPassword)

	write := func(drawnFor string) int {
		req, err := http.NewRequest(http.MethodPost, theirs.server.URL+"/api/sessions/close-others", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		req.Header.Set(middleware.CSRFHeader, theirs.csrf())
		req.Header.Set(middleware.AccountHeader, drawnFor)
		return status(t, mustDo(t, theirs, req))
	}
	if got := write(fmt.Sprint(id)); got != http.StatusOK {
		t.Fatalf("a page of the same account answered %d", got)
	}
	if got := write(fmt.Sprint(id - 1)); got != http.StatusConflict {
		t.Errorf("a page of another account answered %d, want 409", got)
	}
}
