package web

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/channel"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/notify"
)

func addChannel(t *testing.T, i *instance, list string, body map[string]any) int {
	t.Helper()
	return status(t, i.do(http.MethodPost, list+"/channels", body))
}

// TestAListHoldsTenAndOneOfWhatPointsNowhere: ten channels and no more; several of a kind that has an
// address, one of the team's browsers and one of the server's.
func TestAListHoldsTenAndOneOfWhatPointsNowhere(t *testing.T) {
	admin, _, collaborator := teamSetup(t)
	ntfy := func(n int) map[string]any {
		return map[string]any{"kind": "ntfy", "url": "https://ntfy.example/" + strconv.Itoa(n)}
	}
	for _, kind := range []string{"push", "server"} {
		if got := addChannel(t, admin, atlasList, map[string]any{"kind": kind}); got != http.StatusCreated {
			t.Fatalf("adding %s: %d", kind, got)
		}
		if got := addChannel(t, admin, atlasList, map[string]any{"kind": kind}); got != http.StatusConflict {
			t.Errorf("a second %s was taken: %d", kind, got)
		}
	}
	for n := 0; n < 8; n++ {
		if got := addChannel(t, admin, atlasList, ntfy(n)); got != http.StatusCreated {
			t.Fatalf("adding the channel %d: %d", n+3, got)
		}
	}
	if got := addChannel(t, admin, atlasList, ntfy(9)); got != http.StatusConflict {
		t.Errorf("an eleventh channel was taken: %d", got)
	}
	// An empty choice is not a channel.
	if got := addChannel(t, admin, serverList, map[string]any{"kind": ""}); got != http.StatusBadRequest {
		t.Errorf("a channel of no kind was taken: %d", got)
	}

	all := channelsOn(t, admin, atlasList)
	first := atlasList + "/channels/" + strconv.FormatInt(all[0].ID, 10)
	if got := status(t, collaborator.do(http.MethodDelete, first, nil)); got != http.StatusForbidden {
		t.Errorf("a collaborator removed a channel: %d", got)
	}
	// Another list's address does not reach it, even for who runs both.
	other := "/api/orgs/other/repos/elsewhere/channels/" + strconv.FormatInt(all[0].ID, 10)
	if got := status(t, admin.do(http.MethodDelete, other, nil)); got != http.StatusNotFound {
		t.Errorf("a channel was removed through another project: %d", got)
	}
	if got := status(t, admin.do(http.MethodPut, "/api/notifications/channels/"+strconv.FormatInt(all[2].ID, 10), ntfy(1))); got != http.StatusNotFound {
		t.Errorf("a project's channel was changed through the server's list: %d", got)
	}
	if got := status(t, admin.do(http.MethodDelete, first, nil)); got != http.StatusOK {
		t.Errorf("removing a channel: %d", got)
	}
	if left := len(channelsOn(t, admin, atlasList)); left != 9 {
		t.Errorf("%d channels are left, want 9", left)
	}
}

// TestAChannelThatFailsIsTriedAloneAndSaysWhy: each channel gets its own message, so a failing one is tried
// again without repeating the others, and its row keeps the reason and never the address's secret.
func TestAChannelThatFailsIsTriedAloneAndSaysWhy(t *testing.T) {
	admin, srv := newPushInstance(t)
	admin.claim()
	admin.createOrg("acme")
	admin.createRepo("acme", "atlas")
	good := newReceiver(t, http.StatusOK)
	bad := newReceiver(t, http.StatusUnauthorized)
	also := newReceiver(t, http.StatusOK)

	// The project's own two and, through "the server's", a third.
	if got := addChannel(t, admin, serverList, map[string]any{"kind": "ntfy", "url": also.srv.URL}); got != http.StatusCreated {
		t.Fatalf("adding the server's: %d", got)
	}
	for _, body := range []map[string]any{
		{"kind": "ntfy", "url": bad.srv.URL, "token": "tk_private"},
		{"kind": "ntfy", "url": good.srv.URL},
		{"kind": "server"},
	} {
		if got := addChannel(t, admin, atlasList, body); got != http.StatusCreated {
			t.Fatalf("adding %v: %d", body["kind"], got)
		}
	}

	admin.anonymous().submit("acme", "atlas", "bug", "crash on import")
	work := func() {
		t.Helper()
		for range 3 {
			if _, err := srv.bridge().Run(context.Background(), srv.now(), 20); err != nil {
				t.Fatal(err)
			}
		}
	}
	work()

	for name, r := range map[string]*receiver{"the good one": good, "the server's": also, "the failing one": bad} {
		if hits, _ := r.seen(); hits != 1 {
			t.Errorf("%s was reached %d times, want 1", name, hits)
		}
	}
	var waiting int
	if err := admin.db().QueryRow(`SELECT count(*) FROM outbox`).Scan(&waiting); err != nil {
		t.Fatal(err)
	}
	if waiting != 1 {
		t.Errorf("%d messages are waiting to be tried again, want only the failed one", waiting)
	}
	rows := channelsOn(t, admin, atlasList)
	if rows[0].Error != "error.channel_denied" || rows[0].LastAt == 0 {
		t.Errorf("the failing channel's row says %+v", rows[0])
	}
	if rows[1].Error != "" || rows[1].LastAt == 0 {
		t.Errorf("the good channel's row says %+v", rows[1])
	}
	if strings.Contains(rows[0].Error, "tk_private") {
		t.Errorf("the reason carries the token")
	}

	// Changing where it points forgets what happened at the old address.
	path := atlasList + "/channels/" + strconv.FormatInt(rows[0].ID, 10)
	if got := status(t, admin.do(http.MethodPut, path, map[string]any{"kind": "ntfy", "url": good.srv.URL, "clear_token": true})); got != http.StatusOK {
		t.Fatalf("changing it: %d", got)
	}
	if after := channelsOn(t, admin, atlasList)[0]; after.Error != "" || after.LastAt != 0 {
		t.Errorf("the new address kept the old one's news: %+v", after)
	}
}

// TestAListThatCannotBeReadIsNotAnEmptyOne: whoever delivers is told, so the message stays queued.
func TestAListThatCannotBeReadIsNotAnEmptyOne(t *testing.T) {
	admin, srv := newPushInstance(t)
	admin.claim()
	if err := admin.db().Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := srv.channelsOf(1); err == nil {
		t.Error("an unreadable list was read as no channels")
	}
}

// TestAFailedSendSaysNoAddress: the path of a channel's address is half its secret, and the error of a
// send is written to the log.
func TestAFailedSendSaysNoAddress(t *testing.T) {
	admin, srv := newPushInstance(t)
	admin.claim()
	gone := newReceiver(t, http.StatusOK)
	address := gone.srv.URL
	gone.srv.Close()
	err := srv.sendTo(context.Background(), channel.Channel{ID: 1, Config: notify.Config{Kind: notify.Webhook, URL: address + "/hooks/s3cret"}}, notify.Message{Title: "x"})
	if err == nil {
		t.Fatal("a closed server took the message")
	}
	if strings.Contains(err.Error(), "s3cret") {
		t.Errorf("the error carries the address: %v", err)
	}
}
