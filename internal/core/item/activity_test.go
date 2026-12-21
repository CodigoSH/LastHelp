package item

import (
	"testing"
	"time"
)

// A year of the front page counts what came in when it came in and what was
// resolved when it was resolved: what the team turned down is not resolved,
// and what waits to be read is not counted at all.
func TestAYearCountsWhatCameInAndWhatWasDone(t *testing.T) {
	s := store(t)
	month := 31 * 24 * time.Hour // epoch is 14 November 2023
	done, _ := report(t, s, Idea, "Dark mode", "")
	declined, _ := report(t, s, Idea, "A pony", "")
	report(t, s, Bug, "Still waiting to be read", "")
	for _, it := range []Item{done, declined} {
		if err := s.setModeration(it.ID, Published, epoch); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.SetStatus(done.ID, StatusDone, epoch.Add(month)); err != nil {
		t.Fatal(err)
	}
	if err := s.SetStatus(declined.ID, StatusDeclined, epoch.Add(month)); err != nil {
		t.Fatal(err)
	}

	got, err := s.ByMonth([]int64{1}, epoch.Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if got["2023-11"] != (Month{Received: 2}) || got["2023-12"] != (Month{Resolved: 1}) || len(got) != 2 {
		t.Errorf("the year reads %+v", got)
	}
	if none, err := s.ByMonth(nil, epoch); err != nil || len(none) != 0 {
		t.Errorf("no boards answered %v, %v", none, err)
	}

	all, err := s.Happened([]int64{1}, epoch.Add(-time.Hour), epoch.Add(2*month), true, true, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 3 || !all[2].Done || all[2].Title != "Dark mode" {
		t.Errorf("what happened reads %+v", all)
	}
	only, _ := s.Happened([]int64{1}, epoch.Add(-time.Hour), epoch.Add(2*month), false, true, 10)
	if len(only) != 1 {
		t.Errorf("only what was done reads %+v", only)
	}
	// The end of the stretch is not in it, or the first of a month would be in two of them.
	if edge, _ := s.Happened([]int64{1}, epoch.Add(-time.Hour), epoch, true, true, 10); len(edge) != 0 {
		t.Errorf("the end of the stretch was counted: %+v", edge)
	}
	if at, err := s.Oldest([]int64{1}); err != nil || at != epoch.Unix() {
		t.Errorf("the first report is at %d, %v", at, err)
	}
}
