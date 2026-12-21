package item

import (
	"testing"
	"time"
)

// Each change of status keeps the day it happened, and the day it was reported
// does not move: the whole point of the history is that the two are different.
func TestEveryChangeOfStatusKeepsItsOwnDay(t *testing.T) {
	s := store(t)
	day := 24 * time.Hour
	it, _ := report(t, s, Bug, "Crash on save", "It closes.")

	confirmed, working, done := epoch.Add(2*day), epoch.Add(5*day), epoch.Add(9*day)
	for _, step := range []struct {
		status Status
		at     time.Time
	}{{StatusConfirmed, confirmed}, {StatusInProgress, working}, {StatusClosed, done}} {
		if err := s.SetStatus(it.ID, step.status, step.at); err != nil {
			t.Fatal(err)
		}
	}

	history, err := s.History(it.ID)
	if err != nil {
		t.Fatal(err)
	}
	want := []StatusChange{
		{StatusNew, StatusConfirmed, confirmed},
		{StatusConfirmed, StatusInProgress, working},
		{StatusInProgress, StatusClosed, done},
	}
	if len(history) != len(want) {
		t.Fatalf("history has %d changes, want %d: %+v", len(history), len(want), history)
	}
	for i, w := range want {
		g := history[i]
		if g.From != w.From || g.To != w.To || !g.At.Equal(w.At) {
			t.Errorf("change %d is %s→%s at %v, want %s→%s at %v", i, g.From, g.To, g.At, w.From, w.To, w.At)
		}
	}

	got, err := s.ByPublicID(it.PublicID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.CreatedAt.Equal(epoch) {
		t.Errorf("the day it was reported moved to %v", got.CreatedAt)
	}
	if !got.StatusChangedAt.Equal(done) {
		t.Errorf("the status last changed at %v, want %v", got.StatusChangedAt, done)
	}
}

// Choosing the status it already has is not a change: no row, and the day of
// the last real change stays.
func TestTheSameStatusAgainIsNotAChange(t *testing.T) {
	s := store(t)
	day := 24 * time.Hour
	it, _ := report(t, s, Bug, "Crash on save", "It closes.")
	if err := s.SetStatus(it.ID, StatusConfirmed, epoch.Add(day)); err != nil {
		t.Fatal(err)
	}
	if err := s.SetStatus(it.ID, StatusConfirmed, epoch.Add(4*day)); err != nil {
		t.Fatal(err)
	}
	history, err := s.History(it.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history) != 1 {
		t.Errorf("history has %d changes after choosing the same status twice, want 1", len(history))
	}
	got, err := s.ByPublicID(it.PublicID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.StatusChangedAt.Equal(epoch.Add(day)) {
		t.Errorf("the status changed at %v, want the day of the one real change", got.StatusChangedAt)
	}
}

// A refused status leaves no trace in the history.
func TestARefusedStatusIsNotKept(t *testing.T) {
	s := store(t)
	bug, _ := report(t, s, Bug, "Crash on save", "It closes.")
	if err := s.SetStatus(bug.ID, StatusPlanned, epoch.Add(time.Hour)); err == nil {
		t.Fatal("a bug was planned")
	}
	history, err := s.History(bug.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(history) != 0 {
		t.Errorf("a refused change left %d rows", len(history))
	}
}

// The team's list is "what changed last first": a report moved yesterday comes
// before one reported this morning that nobody has touched, while the order by
// the day of the report keeps them the other way round.
func TestTheListByActivityFollowsTheLastChange(t *testing.T) {
	s := store(t)
	day := 24 * time.Hour
	old, _, err := s.Create(New{RepoID: 1, Kind: Bug, Title: "old"}, Published, epoch)
	if err != nil {
		t.Fatal(err)
	}
	fresh, _, err := s.Create(New{RepoID: 1, Kind: Bug, Title: "fresh"}, Published, epoch.Add(10*day))
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SetStatus(old.ID, StatusConfirmed, epoch.Add(20*day)); err != nil {
		t.Fatal(err)
	}

	first := func(f Filter) string {
		f.RepoID = 1
		list, err := s.List(f)
		if err != nil || len(list) != 2 {
			t.Fatalf("listing: %v, %d rows", err, len(list))
		}
		return list[0].Title
	}
	if got := first(Filter{SortByActivity: true}); got != "old" {
		t.Errorf("by activity the first is %q, want the one moved last", got)
	}
	if got := first(Filter{}); got != fresh.Title {
		t.Errorf("by the day reported the first is %q, want the newest report", got)
	}
	// "old" was reported first but moved on day 20, and "fresh" has sat untouched since day 10.
	if got := first(Filter{SortOldest: true}); got != fresh.Title {
		t.Errorf("oldest first is %q, want what has been left the longest", got)
	}
}

// A row written without the column (zero) has not changed since it was
// reported, and reads as such.
func TestARowWithoutTheDayReadsAsTheDayReported(t *testing.T) {
	s := store(t)
	it, _ := report(t, s, Bug, "Crash on save", "It closes.")
	if _, err := s.DB.Exec(`UPDATE item SET status_changed_at = 0 WHERE id = ?`, it.ID); err != nil {
		t.Fatal(err)
	}
	got, err := s.ByPublicID(it.PublicID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.StatusChangedAt.Equal(got.CreatedAt) {
		t.Errorf("a row without the day reads %v, want the day reported %v", got.StatusChangedAt, got.CreatedAt)
	}
}
