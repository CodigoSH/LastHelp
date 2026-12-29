package web

import (
	"net/http"
	"sync"
	"testing"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

func sessionCookie(t *testing.T, resp *http.Response) *http.Cookie {
	t.Helper()
	for _, c := range resp.Cookies() {
		if c.Name == middleware.SessionCookie {
			return c
		}
	}
	t.Fatalf("no session cookie in the answer (status %d)", resp.StatusCode)
	return nil
}

// Without "remember me" the session is the browser's: no date on the cookie, and
// a day without use ends it on the server too.
func TestASessionNotRememberedEndsWithTheBrowser(t *testing.T) {
	team := newInstance(t)
	team.claim()

	signIn := func(remember bool) (*instance, *http.Cookie) {
		c := team.anonymous()
		resp := c.do(http.MethodPost, "/api/session", map[string]any{
			"username": "owner", "password": ownerPassword, "remember": remember,
		})
		defer func() { _ = resp.Body.Close() }()
		return c, sessionCookie(t, resp)
	}
	short, shortCookie := signIn(false)
	long, longCookie := signIn(true)
	if shortCookie.MaxAge != 0 || !shortCookie.Expires.IsZero() {
		t.Errorf("a session not remembered outlives the browser: %v", shortCookie)
	}
	if longCookie.MaxAge != int((30 * 24 * time.Hour).Seconds()) {
		t.Errorf("a remembered session lasts %d seconds", longCookie.MaxAge)
	}

	// Used, and then left: using it must not turn the day into a month.
	team.tick.advance(time.Hour)
	if got := status(t, short.do(http.MethodGet, "/api/me", nil)); got != http.StatusOK {
		t.Fatalf("an hour later: %d", got)
	}
	team.tick.advance(25 * time.Hour)
	if got := status(t, short.do(http.MethodGet, "/api/me", nil)); got != http.StatusUnauthorized {
		t.Errorf("a session not remembered still works after a day unused: %d", got)
	}
	if got := status(t, long.do(http.MethodGet, "/api/me", nil)); got != http.StatusOK {
		t.Errorf("a remembered session ended after a day: %d", got)
	}
}

// Changing the password opens a new session: it stays the kind the old one was.
func TestANewPasswordKeepsTheKindOfSession(t *testing.T) {
	team := newInstance(t)
	team.claim()
	c := team.anonymous()
	_ = status(t, c.do(http.MethodPost, "/api/session", map[string]any{"username": "owner", "password": ownerPassword}))
	resp := c.do(http.MethodPost, "/api/me/password", map[string]string{"current": ownerPassword, "new": "another long passphrase"})
	defer func() { _ = resp.Body.Close() }()
	if cookie := sessionCookie(t, resp); cookie.MaxAge != 0 {
		t.Errorf("changing the password made a session not remembered into %d seconds", cookie.MaxAge)
	}
}

// An instance nobody has claimed is claimed once, even by two at the same time
// with two different names.
func TestTwoAtOnceCannotBothClaimTheInstance(t *testing.T) {
	team := newInstance(t)
	names := []string{"first", "second", "third", "fourth"}
	got := make([]int, len(names))
	var wg sync.WaitGroup
	for n, name := range names {
		c := team.anonymous()
		wg.Add(1)
		go func() {
			defer wg.Done()
			resp := c.do(http.MethodPost, "/api/setup", map[string]string{"username": name, "password": ownerPassword})
			got[n] = resp.StatusCode
			_ = resp.Body.Close()
		}()
	}
	wg.Wait()
	created := 0
	for _, code := range got {
		if code == http.StatusCreated {
			created++
		}
	}
	if created != 1 {
		t.Errorf("%d administrators were made (%v)", created, got)
	}
}

// The entrance offers a passkey only when there is one to offer.
func TestTheStatusSaysWhetherAnyPasskeyExists(t *testing.T) {
	team := newInstance(t)
	team.claim()
	said := func() any { return decode(t, team.anonymous().do(http.MethodGet, "/api/status", nil))["passkeys"] }
	if said() != false {
		t.Errorf("with no passkey the status says %v", said())
	}
	if _, err := team.db().Exec(`INSERT INTO passkey (user_id, credential_id, public_key, alg, name, created_at, sign_count)
		SELECT id, 'x', 'y', -7, 'laptop', 1, 0 FROM app_user LIMIT 1`); err != nil {
		t.Fatal(err)
	}
	if said() != true {
		t.Errorf("with a passkey the status says %v", said())
	}
}
