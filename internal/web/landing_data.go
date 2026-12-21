package web

import (
	"log/slog"
	"net/http"
	"slices"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/item"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/landing"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/org"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/settings"
)

// What the designs of the front page that draw more than a list are filled with: the projects told one by one, a year
// month by month, what is in each state, and a month day by day.

// landingModule finds the module of the front page a request names, of one of these kinds, and the projects it may
// show this visitor: the ones it was scoped to, minus the private ones. Anything else is not found.
func (s *Server) landingModule(w http.ResponseWriter, r *http.Request, kinds ...landing.Kind) (landing.Module, []org.Board, bool) {
	stored, err := s.settings().Get(settings.LandingLayout)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return landing.Module{}, nil, false
	}
	page, err := landing.Parse(stored)
	if err != nil {
		slog.Error("the stored front page could not be read", "error", err)
		page = landing.Default()
	}
	all := page.Modules()
	at := slices.IndexFunc(all, func(m landing.Module) bool {
		return m.ID == r.PathValue("id") && slices.Contains(kinds, m.Kind)
	})
	if at < 0 {
		writeError(w, http.StatusNotFound, "error.not_found")
		return landing.Module{}, nil, false
	}
	boards, err := s.orgs().ListBoards()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return landing.Module{}, nil, false
	}
	return all[at], inScope(s.visibleBoards(r, boards), all[at].Scope), true
}

// The most projects the designs that draw each one large will show, when the operator never said.
const (
	projectsAround = 8
	projectsTold   = 3
	ideasOfProject = 3
)

// projectsFor is a list of projects as its design shows it. Most show the first few of each organisation; the ones
// that draw each project large show the ones with the most to say, whichever organisation they belong to.
func (s *Server) projectsFor(boards []org.Board, m landing.Module) []map[string]any {
	rows := s.describeBoards(boards)
	most := 0
	switch m.Variant {
	case "orbit":
		most = projectsAround
	case "chapters":
		most = projectsTold
	case "composer":
		// The projects a report can be started on, all of them, by name.
		return rows
	default:
		return cutPerOrg(rows, m.Rows)
	}
	if m.Rows > 0 && (m.Variant != "orbit" || m.Rows < most) {
		most = m.Rows
	}
	total := func(r map[string]any) int { return r["total_bugs"].(int) + r["total_ideas"].(int) }
	slices.SortStableFunc(rows, func(a, b map[string]any) int { return total(b) - total(a) })
	for _, r := range rows {
		r["org_total"] = len(rows)
	}
	rows = cut(rows, most)
	if m.Variant != "chapters" {
		return rows
	}
	for _, r := range rows {
		one := inScope(boards, r["org"].(string)+"/"+r["slug"].(string))
		r["top"] = s.reportsIn(one, item.Filter{
			Kind: item.Idea, SortByVote: true, Limit: ideasOfProject,
			Statuses: []item.Status{item.StatusNew, item.StatusConfirmed, item.StatusPlanned, item.StatusInProgress},
		})
	}
	return rows
}

// yearOf is the twelve months that end in this one, each with what came in and what was resolved. A month in which
// nothing happened is there with its zeroes: a line with months missing would be a line that lies.
func (s *Server) yearOf(ids []int64) []map[string]any {
	now := s.now().UTC()
	first := time.Date(now.Year(), now.Month()-11, 1, 0, 0, 0, 0, time.UTC)
	found, err := s.items().ByMonth(ids, first)
	if err != nil {
		slog.Error("counting reports by month for the front page", "error", err)
		return nil
	}
	out := make([]map[string]any, 0, 12)
	for i := range 12 {
		month := first.AddDate(0, i, 0)
		at := found[month.Format("2006-01")]
		// The middle of the month, which is the same month wherever the visitor is.
		out = append(out, map[string]any{"at": month.AddDate(0, 0, 14).Unix(), "received": at.Received, "resolved": at.Resolved})
	}
	return out
}

// listsByState is what is in each state, by the names the page's ring uses for them.
func (s *Server) listsByState(boards []org.Board, m landing.Module) map[string]any {
	limit := m.Rows
	if limit == 0 {
		limit = reportsShownByDefault
	}
	out := map[string]any{}
	for name, statuses := range map[string][]item.Status{
		"new":         {item.StatusNew},
		"planned":     {item.StatusPlanned, item.StatusConfirmed},
		"in_progress": {item.StatusInProgress},
		"done":        {item.StatusDone, item.StatusClosed},
	} {
		out[name] = s.reportsIn(boards, item.Filter{
			Statuses: statuses, SortByVote: name != "done", SortByClosed: name == "done", Limit: limit,
		})
	}
	return out
}

// monthOnTheFrontPage is the most things one month of a calendar carries. A day shows a few and says how many more,
// so past this the numbers would stop being true only on an installation that takes hundreds a month.
const monthOnTheFrontPage = 400

// monthIn is one month: everything that came in and everything that was done, each with its moment. Which day that is
// belongs to the visitor's clock, so the month is read with a day to spare on each side and the page puts each thing
// where it goes.
func (s *Server) monthIn(boards []org.Board, m landing.Module, when time.Time) map[string]any {
	ids := make([]int64, 0, len(boards))
	names := make(map[int64]string, len(boards))
	for _, b := range boards {
		ids = append(ids, b.ID)
		names[b.ID] = b.Name
	}
	first := time.Date(when.Year(), when.Month(), 1, 0, 0, 0, 0, time.UTC)
	out := map[string]any{"month": first.Format("2006-01"), "events": []map[string]any{}}

	found, err := s.items().Happened(ids, first.AddDate(0, 0, -1), first.AddDate(0, 1, 1), m.Events != "done", m.Events != "received", monthOnTheFrontPage)
	if err != nil {
		slog.Error("reading a month for the front page", "error", err)
		return out
	}
	events := make([]map[string]any, 0, len(found))
	for _, h := range found {
		events = append(events, map[string]any{
			"public_id": h.PublicID, "title": h.Title, "kind": string(h.Kind), "done": h.Done, "at": h.At, "board": names[h.RepoID],
		})
	}
	out["events"] = events
	oldest, err := s.items().Oldest(ids)
	if err != nil {
		slog.Error("finding the first report for the front page", "error", err)
	}
	if oldest > 0 {
		out["first"] = time.Unix(oldest, 0).UTC().Format("2006-01")
	}
	return out
}

// handleLandingMonth is another month of a calendar of the front page.
func (s *Server) handleLandingMonth(w http.ResponseWriter, r *http.Request) {
	when, err := time.Parse("2006-01", r.PathValue("month"))
	if err != nil {
		writeError(w, http.StatusNotFound, "error.not_found")
		return
	}
	module, boards, ok := s.landingModule(w, r, landing.Calendar)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, s.monthIn(boards, module, when))
}
