package outbox

import "testing"

func TestAStoredErrorKeepsOnlyTheHostOfAnAddress(t *testing.T) {
	for in, want := range map[string]string{
		`Post "https://ntfy.example/secret-topic": dial tcp: timeout`: `Post "https://ntfy.example/…": dial tcp: timeout`,
		`Post "https://hooks.example:8443/a/b?token=abc": EOF`:        `Post "https://hooks.example:8443/…": EOF`,
		`Get "http://user:pw@forge.lan/api": refused`:                 `Get "http://forge.lan/…": refused`,
		`Get "https://forge.lan": refused`:                            `Get "https://forge.lan": refused`,
		`the forge answered 500`:                                      `the forge answered 500`,
	} {
		if got := Redact(in); got != want {
			t.Errorf("Redact(%q) = %q, want %q", in, got, want)
		}
	}
}
