package web

import (
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/item"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/landing"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/org"
)

// The panel that opens over the front page: a whole list, by state, searched and read a page at a time, without
// leaving the page that shows the first few of it.

// frontStates is the four places a report can be on the front page, and the statuses each one gathers. A confirmed
// problem and a planned idea are both coming, as on the roadmap.
var frontStates = map[string][]item.Status{
	"new":         {item.StatusNew},
	"planned":     {item.StatusPlanned, item.StatusConfirmed},
	"in_progress": {item.StatusInProgress},
	"done":        {item.StatusDone, item.StatusClosed},
}

// stateDeclined is the fifth, which only a list that holds what was turned down has.
const stateDeclined = "declined"

// underWay is every status of the four: what the road, the ring and the year count.
func underWay() []item.Status {
	var out []item.Status
	for _, statuses := range frontStates {
		out = append(out, statuses...)
	}
	return out
}

// statusesOf is what a state asks for, and nothing for a name that is not one.
func statusesOf(state string) []item.Status {
	if state == stateDeclined {
		return []item.Status{item.StatusDeclined}
	}
	return frontStates[state]
}

// tallyByState folds a count by status into the states the page names.
func tallyByState(by map[item.Status]int) map[string]int {
	out := map[string]int{"new": 0, "planned": 0, "in_progress": 0, "done": 0, stateDeclined: by[item.StatusDeclined]}
	for name, statuses := range frontStates {
		for _, st := range statuses {
			out[name] += by[st]
		}
	}
	return out
}

// onTheRoadmap leaves out the projects whose team keeps its roadmap to itself.
func onTheRoadmap(boards []org.Board) []org.Board {
	return slices.DeleteFunc(slices.Clone(boards), func(b org.Board) bool { return !b.RoadmapPublic })
}

// talliesFor is how many each list of the page holds in each state, which is the number its bubbles carry: the page
// itself only has the first few rows. Counted with the question the list asks, so the two cannot disagree.
func (s *Server) talliesFor(page landing.Page, boards []org.Board) map[string]any {
	out := map[string]any{}
	for _, m := range page.Modules() {
		within := inScope(boards, m.Scope)
		var ask item.Filter
		switch m.Kind {
		case landing.Reports:
			ask = listAsked(m)
		case landing.Roadmap:
			ask.Statuses = underWay()
			within = onTheRoadmap(within)
		default:
			continue
		}
		by, err := s.spreadOf(within, ask)
		if err != nil {
			// The rows are still worth drawing; the numbers are the part that is missing.
			slog.Error("counting a list of the front page by state", "error", err)
			continue
		}
		out[m.ID] = by
	}
	return out
}

func (s *Server) spreadOf(boards []org.Board, ask item.Filter) (map[string]int, error) {
	if len(boards) == 0 {
		return tallyByState(nil), nil
	}
	ask.RepoIDs = idsOf(boards)
	by, err := s.items().Spread(ask)
	return tallyByState(by), err
}

func idsOf(boards []org.Board) []int64 {
	ids := make([]int64, 0, len(boards))
	for _, b := range boards {
		ids = append(ids, b.ID)
	}
	return ids
}

// sheetAsked is what the panel of a module holds before anybody narrows it, and the order it starts in.
//
// A list of reports holds what the list is, except the one of what was resolved: its panel opens on that state and
// lets the visitor go on to the others. The road, the ring and the year hold the four states, as they count them.
func sheetAsked(m landing.Module) (item.Filter, string) {
	switch m.Kind {
	case landing.Reports:
		ask := listAsked(m)
		if m.Show == landing.ShowRecentlyDone {
			ask.Statuses = nil
		}
		if ask.SortByVote {
			return ask, landing.SortVotes
		}
		return ask, landing.SortNew
	case landing.Roadmap, landing.Statistics:
		return item.Filter{Statuses: underWay()}, landing.SortVotes
	}
	return item.Filter{}, landing.SortVotes
}

// handleLandingSheet is one page of that panel.
//
// Named by its module, like the list it continues, so it can only show what the operator pointed the module at and
// what this visitor may see. A project, a state, two moments and some words narrow it; none of them can widen it.
func (s *Server) handleLandingSheet(w http.ResponseWriter, r *http.Request) {
	module, boards, ok := s.landingModule(w, r, landing.Reports, landing.Roadmap, landing.Statistics, landing.Calendar, landing.Boards)
	if !ok {
		return
	}
	if module.Kind == landing.Roadmap {
		boards = onTheRoadmap(boards)
	}
	q := r.URL.Query()
	if pick := q.Get("board"); pick != "" {
		boards = inScope(boards, pick)
	}
	ask, order := sheetAsked(module)

	if q.Has("from") || q.Has("to") {
		from, errFrom := strconv.ParseInt(q.Get("from"), 10, 64)
		to, errTo := strconv.ParseInt(q.Get("to"), 10, 64)
		if errFrom != nil || errTo != nil || to <= from {
			writeError(w, http.StatusBadRequest, "error.bad_request")
			return
		}
		what := q.Get("what")
		ask.During = item.Span{
			From: from, To: to,
			Received: what != "resolved" && module.Events != "done",
			Resolved: what != "received" && module.Events != "received",
		}
		// Whatever came in counts, also what was turned down afterwards: the year and the month count it too.
		ask.Statuses = nil
		if !ask.During.Received && !ask.During.Resolved {
			boards = nil
		}
	}

	switch q.Get("sort") {
	case landing.SortVotes, landing.SortNew:
		order = q.Get("sort")
	}
	ask.SortByVote, ask.SortByClosed, ask.SortByActivity = order == landing.SortVotes, false, order == landing.SortNew

	states, err := s.spreadOf(boards, ask)
	if err != nil {
		slog.Error("counting a panel of the front page by state", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	if state := q.Get("state"); state != "" {
		wanted := statusesOf(state)
		if len(ask.Statuses) > 0 {
			wanted = slices.DeleteFunc(slices.Clone(wanted), func(st item.Status) bool { return !slices.Contains(ask.Statuses, st) })
		}
		// A state this list has nothing to do with holds nothing, rather than everything under the wrong name.
		if len(wanted) == 0 {
			boards = nil
		}
		ask.Statuses = wanted
	}
	if words := strings.TrimSpace(q.Get("q")); len([]rune(words)) >= 2 && len([]rune(words)) <= 100 {
		ask.Search, ask.AsTyped = words, true
	}
	ask.Limit = min(max(intParam(q.Get("limit"), listPageDefault), 1), listPageMax)
	ask.Offset = max(intParam(q.Get("offset"), 0), 0)

	total := 0
	if len(boards) > 0 {
		ask.RepoIDs = idsOf(boards)
		if total, err = s.items().Tally(ask); err != nil {
			slog.Error("counting a panel of the front page", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	rows, err := s.readReportRows(boards, ask, rowsWanted{
		votes: true, voter: s.voterOf(r), excerpt: module.Variant == "chat" || module.Variant == "deck",
	})
	if err != nil {
		slog.Error("reading a panel of the front page", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"states": states, "total": total, "sort": order, "items": rows})
}

// rowsOfAMonth is how many of each the year shows of the month chosen.
const rowsOfAMonth = 3

// thisMonth is the first of what came in and of what was resolved this month, cut in UTC as the year is.
func (s *Server) thisMonth(boards []org.Board) map[string]any {
	now := s.now().UTC()
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	span := item.Span{From: first.Unix(), To: first.AddDate(0, 1, 0).Unix()}
	received, resolved := span, span
	received.Received, resolved.Resolved = true, true
	read := func(during item.Span) []map[string]any {
		return s.reportsIn(boards, item.Filter{During: during, SortByVote: true, Limit: rowsOfAMonth})
	}
	return map[string]any{"received": read(received), "resolved": read(resolved)}
}

// byProject is how much of each state every project has, for the ring to say where it comes from.
func byProject(boards []org.Board, standings map[int64]item.Standing) []map[string]any {
	out := make([]map[string]any, 0, len(boards))
	for _, b := range boards {
		if at := standings[b.ID]; at.New+at.Planned+at.InProgress+at.Done > 0 {
			out = append(out, map[string]any{"name": b.Name, "standing": standingOf(at)})
		}
	}
	return out
}
