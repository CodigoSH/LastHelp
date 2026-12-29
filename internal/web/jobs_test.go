package web

import (
	"errors"
	"fmt"
	"net/http"
	"testing"
)

func TestAFailedDeliveryCanBeSeenRetriedAndForgotten(t *testing.T) {
	admin, srv := newPushInstance(t)
	admin.claim()
	queue := srv.outbox()
	for range 2 {
		if err := queue.Enqueue("announce", map[string]any{"item_id": 999}, srv.now()); err != nil {
			t.Fatal(err)
		}
	}
	due, err := queue.Due(srv.now(), 10)
	if err != nil || len(due) != 2 {
		t.Fatalf("queued %d, %v", len(due), err)
	}
	cause := errors.New(`Post "https://ntfy.example/secret-topic": refused`)
	if err := queue.Abandon(due[0].ID, cause, srv.now()); err != nil {
		t.Fatal(err)
	}

	listed := func() []any {
		return decode(t, admin.do(http.MethodGet, "/api/jobs/failed", nil))["jobs"].([]any)
	}
	jobs := listed()
	if len(jobs) != 1 {
		t.Fatalf("listed %d failed jobs", len(jobs))
	}
	if said := jobs[0].(map[string]any)["error"]; said != `Post "https://ntfy.example/…": refused` {
		t.Errorf("the error reads %q", said)
	}

	// Only what was given up on: the other one is still the worker's.
	waiting := fmt.Sprintf("/api/jobs/%d", due[1].ID)
	if got := statusOf(admin, http.MethodDelete, waiting, nil); got != http.StatusNotFound {
		t.Errorf("forgetting a job still waiting answered %d", got)
	}

	failed := fmt.Sprintf("/api/jobs/%d", due[0].ID)
	if got := statusOf(admin, http.MethodPost, failed+"/retry", nil); got != http.StatusOK {
		t.Fatalf("retry answered %d", got)
	}
	again, err := queue.Due(srv.now(), 10)
	if err != nil || len(again) != 2 || len(listed()) != 0 {
		t.Fatalf("after a retry: due %d, listed %d, %v", len(again), len(listed()), err)
	}

	if err := queue.Abandon(due[0].ID, cause, srv.now()); err != nil {
		t.Fatal(err)
	}
	if got := statusOf(admin, http.MethodDelete, failed, nil); got != http.StatusOK || len(listed()) != 0 {
		t.Errorf("forgetting it answered %d and left %d", got, len(listed()))
	}
}
