package web

import (
	"encoding/json"
	"io"
	"net/http"
	"testing"
)

// fillTheDisk makes every new row in a table fail the way SQLite does when
// there is no room left.
func (i *instance) fillTheDisk(table string) {
	i.t.Helper()
	if _, err := i.db().Exec(`CREATE TRIGGER full_` + table + ` BEFORE INSERT ON ` + table +
		` BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END`); err != nil {
		i.t.Fatal(err)
	}
}

// onlyAnswer reads a response that has to be one JSON object and nothing after.
func onlyAnswer(t *testing.T, res *http.Response) map[string]any {
	t.Helper()
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("not one answer: %q", raw)
	}
	return out
}

func TestSigningInWithTheDiskFullAnswersOnceAndSaysSo(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	admin.fillTheDisk("session")

	res := admin.anonymous().do(http.MethodPost, "/api/session",
		map[string]string{"username": "owner", "password": ownerPassword})
	body := onlyAnswer(t, res)
	if res.StatusCode != http.StatusInsufficientStorage || body["error"] != "error.disk_full" {
		t.Errorf("answered %d %v", res.StatusCode, body)
	}
}

func TestCreatingAnOrganizationWithTheDiskFullSaysSo(t *testing.T) {
	admin := newInstance(t)
	admin.claim()
	admin.fillTheDisk("organization")

	res := admin.do(http.MethodPost, "/api/organizations", map[string]string{"slug": "acme", "name": "Acme"})
	body := onlyAnswer(t, res)
	if res.StatusCode != http.StatusInsufficientStorage || body["error"] != "error.disk_full" {
		t.Errorf("answered %d %v", res.StatusCode, body)
	}
}
