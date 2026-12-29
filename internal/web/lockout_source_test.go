package web

import (
	"net/http"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/config"
)

// signInFrom tries a password from one address, as a proxy would report it.
func signInFrom(t *testing.T, team *instance, address, password string) int {
	t.Helper()
	c := team.anonymous()
	c.client.Transport = forwardedFrom(address)
	return status(t, c.do(http.MethodPost, "/api/session", map[string]string{"username": "owner", "password": password}))
}

type forwardedFrom string

func (f forwardedFrom) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("X-Forwarded-For", string(f))
	return http.DefaultTransport.RoundTrip(r)
}

// The name of an administrator is public: it signs the team's replies. Guessing
// at it from one place must lock that place and nobody else.
func TestGuessesFromOneAddressDoNotLockTheOwnerOut(t *testing.T) {
	team := newInstanceWith(t, func(c *config.Config) { c.TrustProxy = true })
	team.claim()
	for range 5 {
		signInFrom(t, team, "203.0.113.9", "not the passphrase")
	}
	if got := signInFrom(t, team, "203.0.113.9", "a good long passphrase"); got != http.StatusTooManyRequests {
		t.Errorf("the address that guessed answered %d, want 429", got)
	}
	if got := signInFrom(t, team, "198.51.100.4", "a good long passphrase"); got != http.StatusOK {
		t.Errorf("the owner, from somewhere else, answered %d", got)
	}
}

// And guesses spread over many addresses are still stopped.
func TestGuessesFromManyAddressesStillLockTheName(t *testing.T) {
	team := newInstanceWith(t, func(c *config.Config) { c.TrustProxy = true })
	team.claim()
	for i := range 50 {
		signInFrom(t, team, "203.0."+itoa(int64(i))+".9", "not the passphrase")
	}
	if got := signInFrom(t, team, "198.51.100.4", "a good long passphrase"); got != http.StatusTooManyRequests {
		t.Errorf("after fifty guesses from fifty addresses the name answered %d, want 429", got)
	}
}

// Somebody signed in confirms their password however many strangers are
// guessing at their name: the answer to an incident cannot be one of the things
// an attacker can switch off.
func TestAStrangersGuessesDoNotStopASignedInConfirmation(t *testing.T) {
	team := newInstance(t)
	team.claim()
	for range 5 {
		_ = status(t, team.anonymous().do(http.MethodPost, "/api/session", map[string]string{"username": "owner", "password": "not the passphrase"}))
	}
	team.password = "a good long passphrase"
	if got := status(t, team.do(http.MethodPost, "/api/backup", nil)); got != http.StatusOK {
		t.Errorf("the signed-in owner's backup answered %d", got)
	}
}
