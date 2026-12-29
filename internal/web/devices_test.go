package web

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/notify"
)

// A password reset by somebody else is how an account is taken back, so it
// takes the other ways into it too: a passkey signs in without the password,
// and a push device goes on being told what arrives.
func TestAnAdministratorsResetRemovesPasskeysAndPushDevices(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	id, _ := admin.person()
	for _, q := range []string{
		`INSERT INTO passkey (user_id, credential_id, public_key, alg, created_at) VALUES (?, 'cred', x'00', -7, 1)`,
		`INSERT INTO push_subscription (user_id, endpoint, p256dh, auth, created_at) VALUES (?, 'https://push.example/1', 'k', 'a', 1)`,
	} {
		if _, err := admin.db().Exec(q, id); err != nil {
			t.Fatal(err)
		}
	}
	left := func() (n int) {
		if err := admin.db().QueryRow(`SELECT (SELECT count(*) FROM passkey WHERE user_id = ?1) + (SELECT count(*) FROM push_subscription WHERE user_id = ?1)`, id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	person := fmt.Sprintf("/api/people/%d", id)
	if got := statusOf(admin, http.MethodPatch, person, map[string]any{"disabled": false}); got != http.StatusOK || left() != 2 {
		t.Fatalf("a change with no password answered %d and left %d", got, left())
	}
	if got := statusOf(admin, http.MethodPatch, person, map[string]any{"password": "another long passphrase"}); got != http.StatusOK {
		t.Fatalf("the reset answered %d", got)
	}
	if n := left(); n != 0 {
		t.Errorf("%d passkeys and devices outlived the reset", n)
	}
}

func TestGivingARoleFromTheOrganisationAsksForThePassword(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	admin.createOrg("acme")
	admin.person()
	admin.password = ""
	res := admin.do(http.MethodPost, "/api/orgs/acme/team", map[string]any{"username": "sam", "role": "owner"})
	if key := decode(t, res)["error"]; key != "error.password_required" {
		t.Errorf("it answered %d %v", res.StatusCode, key)
	}
}

// A saved token was typed for one service. Pointing the channel somewhere else
// must not send it there.
func TestASavedTokenDoesNotFollowTheChannelElsewhere(t *testing.T) {
	saved := notifyChannel{Kind: "webhook", URL: "https://a.example/hook"}
	previous, _ := notifyChannel{Kind: "webhook", URL: "https://a.example/hook", Token: "secret"}.build(notify.Config{}, true)

	if cfg, failure := saved.build(previous, true); failure != "" || cfg.Token != "secret" {
		t.Errorf("the same address: %q %q", cfg.Token, failure)
	}
	same := notifyChannel{Kind: "webhook", URL: "https://a.example/other"}
	if cfg, failure := same.build(previous, true); failure != "" || cfg.Token != "secret" {
		t.Errorf("another path on the same server: %q %q", cfg.Token, failure)
	}
	for _, url := range []string{"https://b.example/hook", "http://a.example/hook", "https://a.example:8443/hook"} {
		cfg, failure := notifyChannel{Kind: "webhook", URL: url}.build(previous, true)
		if failure != "error.channel_token_again" || cfg.Token != "" {
			t.Errorf("%s: %q %q", url, cfg.Token, failure)
		}
		if _, failure := (notifyChannel{Kind: "webhook", URL: url, ClearToken: true}).build(previous, true); failure != "" {
			t.Errorf("%s without the token: %q", url, failure)
		}
	}
}

// A copy that is damaged past its first pages is refused now, not at the next
// start, when the server it replaced is gone.
func TestADamagedCopyIsRefused(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	if _, err := admin.db().Exec(`CREATE TABLE ballast (b BLOB); INSERT INTO ballast VALUES (zeroblob(1048576))`); err != nil {
		t.Fatal(err)
	}
	res := admin.do(http.MethodPost, "/api/backup", nil)
	copied, err := io.ReadAll(res.Body)
	_ = res.Body.Close()
	if err != nil || res.StatusCode != http.StatusOK {
		t.Fatalf("the copy answered %d, %v", res.StatusCode, err)
	}
	copy(copied[len(copied)/2:], bytes.Repeat([]byte{0xAA}, 128<<10))
	if status, key := sendRestore(t, admin, copied); key != "error.not_a_backup" {
		t.Errorf("a damaged copy answered %d %v", status, key)
	}
}
