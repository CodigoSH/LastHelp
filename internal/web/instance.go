package web

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/item"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/landing"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/org"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/settings"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// instanceSettings is what an operator can change about the installation
// itself, as opposed to about one organisation.
type instanceSettings struct {
	Name string `json:"name"`
	// Logo is a data URL. Bounded because it is written into every page.
	Logo   string `json:"logo"`
	Accent string `json:"accent"`
}

// maxLogoBytes keeps the logo to something that belongs inline. Anything larger
// is a file, and a file is a thing to serve, cache and back up separately.
const maxLogoBytes = 96 << 10

// accentPattern is a hex colour and nothing else: this value goes into a style
// attribute, so anything that is not exactly six hex digits is refused rather
// than escaped and hoped about.
var accentPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// maxInstanceNameLength is a heading, not a paragraph. Bounded here rather than
// only in the browser, where a bound is a suggestion.
const maxInstanceNameLength = 60

// instanceView is what a page asks for on arrival: how the installation looks,
// and the foot it ends with.
type instanceView struct {
	instanceSettings
	Foot landing.Settings `json:"foot"`
}

// foot is the front page's footer as this visitor may follow it, without the
// rest of the page's settings.
func (s *Server) foot(r *http.Request) (landing.Settings, error) {
	stored, err := s.settings().Get(settings.LandingLayout)
	if err != nil {
		return landing.Settings{}, err
	}
	page, err := landing.Parse(stored)
	if err != nil {
		slog.Error("the stored front page could not be read", "error", err)
		page = landing.Default()
	}
	seen := s.withoutUnreadableRoadmapLinks(r, landing.Page{Settings: page.Settings}).Settings
	return landing.Settings{
		Footer:           seen.Footer,
		FooterText:       seen.FooterText,
		FooterHideBrand:  seen.FooterHideBrand,
		FooterHideCredit: seen.FooterHideCredit,
	}, nil
}

// handleGetInstance answers what this installation calls itself.
//
// Readable by anybody, because the name, the mark, the colour and the foot are
// on every public page anyway — a visitor who could not read them would be shown
// a page wearing somebody else's branding. Only changing them is the
// administrator's.
func (s *Server) handleGetInstance(w http.ResponseWriter, r *http.Request) {
	store := s.settings()
	name, err := store.Get(settings.InstanceName)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	logo, err := store.Get(settings.InstanceLogo)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	accent, err := store.Get(settings.InstanceAccent)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	foot, err := s.foot(r)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, instanceView{instanceSettings{Name: name, Logo: logo, Accent: accent}, foot})
}

// handleSetInstance changes it.
func (s *Server) handleSetInstance(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}

	// Large enough for the logo it is allowed to carry, plus the rest of the
	// object. It was panelBodyLimit — 16 KiB — while a logo may be 96, so the
	// body was cut off mid-JSON and the decode failed: finishing the wizard
	// with any logo over about 12 KB answered "the request was not understood",
	// which is true and useless. Two bounds on the same value, in two files,
	// disagreeing.
	r.Body = http.MaxBytesReader(w, r.Body, maxLogoBytes+(8<<10))
	var in instanceSettings
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		// A body that ran past the bound is an oversized logo, not a malformed
		// request: the only thing in here that can be large is the image.
		if tooLarge(err) {
			writeError(w, http.StatusBadRequest, "error.image_too_big")
			return
		}
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}

	name := strings.TrimSpace(in.Name)
	if len([]rune(name)) > maxInstanceNameLength {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	logo := strings.TrimSpace(in.Logo)
	if logo != "" && (!strings.HasPrefix(logo, "data:image/") || len(logo) > maxLogoBytes) {
		writeError(w, http.StatusBadRequest, "error.image_too_big")
		return
	}
	accent := strings.TrimSpace(in.Accent)
	if accent != "" && !accentPattern.MatchString(accent) {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}

	store := s.settings()
	for key, value := range map[string]string{
		settings.InstanceName:   name,
		settings.InstanceLogo:   logo,
		settings.InstanceAccent: accent,
	} {
		if err := store.Set(key, value); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	writeJSON(w, http.StatusOK, instanceSettings{Name: name, Logo: logo, Accent: accent})
}

// handleGetLanding answers what the front page is made of.
//
// Open, like the name and the mark: this is the page itself. Whoever may
// compose it is also given the board list the editor's pickers need.
func (s *Server) handleGetLanding(w http.ResponseWriter, r *http.Request) {
	composer := false
	if actor, ok := middleware.ActorFrom(r); ok {
		composer = actor.Can(authz.ManageServer, authz.Scope{})
	}

	stored, err := s.settings().Get(settings.LandingLayout)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	page, err := landing.Parse(stored)
	if err != nil {
		// Something unreadable is in the settings row. The front page is not
		// the place to find that out, so it falls back to the default and says
		// so where somebody will see it.
		slog.Error("the stored front page could not be read", "error", err)
		page = landing.Default()
	}

	page = s.withoutUnreadableRoadmapLinks(r, page)

	body := map[string]any{"bands": page.Bands, "settings": page.Settings}
	boards, needed := s.boardsForLanding(r, page, composer)
	if needed {
		shown := boards
		// One project chosen on the page itself: every list answers for it, and the list of projects stays whole, or
		// there would be no way to choose another. A project that is not there is no choice at all.
		if only := r.URL.Query().Get("project"); only != "" {
			if one := inScope(boards, only); len(one) == 1 && strings.Contains(only, "/") {
				shown = one
				body["project"] = only
			}
		}
		body["content"] = landingContentFrom(page, boards, shown, s.landingFillers(s.voterOf(r)))
		body["tallies"] = s.talliesFor(page, shown)
	}
	if composer {
		body["boards"] = s.describeBoards(boards)
		// A share picture is announced only at an absolute address, so the
		// editor says so when none is configured rather than letting the
		// operator choose one nobody will ever see.
		body["share_ready"] = s.cfg.PublicURL != ""
	}
	writeJSON(w, http.StatusOK, body)
}

// withoutUnreadableRoadmapLinks takes out of the page the links to a roadmap
// this visitor would be told is not there: a team that keeps its roadmap to
// itself answers everybody else "not found", and a link on the front page that
// ends in that is worse than no link. The team, who can read it, keeps them.
//
// The page is the operator's, and the link stays in it: it comes back the day
// the roadmap is made public again.
func (s *Server) withoutUnreadableRoadmapLinks(r *http.Request, page landing.Page) landing.Page {
	isRoadmap := func(l landing.Link) bool { return l.To == landing.ToRoadmap }
	has := false
	for _, m := range page.Modules() {
		has = has || slices.ContainsFunc(m.Links, isRoadmap)
	}
	has = has || slices.ContainsFunc(page.Settings.Footer, isRoadmap)
	if !has {
		return page
	}

	boards, err := s.orgs().ListBoards()
	if err != nil {
		slog.Error("listing boards for the front page's links", "error", err)
		return page
	}
	actor, signed := middleware.ActorFrom(r)
	hidden := map[string]bool{}
	for _, b := range boards {
		if !b.RoadmapPublic && !(signed && actor.Can(authz.Triage, authz.Repository(b.ID, b.OrgID))) {
			hidden[b.OrgSlug+"/"+b.Slug] = true
		}
	}
	if len(hidden) == 0 {
		return page
	}
	keep := func(links []landing.Link) []landing.Link {
		return slices.DeleteFunc(slices.Clone(links), func(l landing.Link) bool {
			return isRoadmap(l) && hidden[l.Scope]
		})
	}

	bands := slices.Clone(page.Bands)
	for i, band := range bands {
		cells := make([][]landing.Module, len(band.Cells))
		for j, cell := range band.Cells {
			cells[j] = slices.Clone(cell)
			for k := range cells[j] {
				if cells[j][k].Links != nil {
					cells[j][k].Links = keep(cells[j][k].Links)
				}
			}
		}
		bands[i].Cells = cells
	}
	page.Bands = bands
	page.Settings.Footer = keep(page.Settings.Footer)
	return page
}

// boardsForLanding reads the boards only when somebody on this request needs
// them: a page of words and pictures shown to a stranger touches neither the
// board table nor the item table.
func (s *Server) boardsForLanding(r *http.Request, page landing.Page, composer bool) ([]org.Board, bool) {
	if !page.NeedsData() && !composer {
		return nil, false
	}
	boards, err := s.orgs().ListBoards()
	if err != nil {
		slog.Error("listing boards for the front page", "error", err)
		return nil, false
	}
	return s.visibleBoards(r, boards), page.NeedsData()
}

// landingContentFrom is what the data modules of a page have to show, keyed by
// module id: two modules of one kind side by side — most voted for this board,
// most voted for that one — are the point. Nothing in here fails the request; a
// front page that errors because one module could not be filled is a front page
// that goes down when a board is deleted.
//
// all is every project this visitor may see and boards the ones the page was narrowed to; the list of projects is
// drawn from the first and everything else from the second.
func landingContentFrom(page landing.Page, all, boards []org.Board, fill landingFillers) map[string]any {
	content := map[string]any{}
	for _, m := range page.Modules() {
		if !m.UsesData() {
			continue
		}
		switch m.Kind {
		case landing.Heading:
			content[m.ID] = fill.boards(all, m)
		case landing.Boards:
			content[m.ID] = fill.boards(inScope(all, m.Scope), m)
		case landing.Reports:
			rows := m.Rows
			if rows == 0 {
				rows = reportsShownByDefault
			}
			found := fill.reports(inScope(boards, m.Scope), m)
			content[m.ID] = cut(found[min(m.Skip, len(found)):], rows)
		case landing.Roadmap:
			content[m.ID] = fill.coming(inScope(boards, m.Scope), m)
		case landing.Statistics:
			content[m.ID] = fill.counted(inScope(boards, m.Scope), m)
		case landing.Calendar:
			content[m.ID] = fill.month(inScope(boards, m.Scope), m)
		}
	}
	return content
}

// landingFillers is what fills each kind of module, so the page above can be tested without a database.
type landingFillers struct {
	boards  func([]org.Board, landing.Module) []map[string]any
	reports func([]org.Board, landing.Module) []map[string]any
	coming  func([]org.Board, landing.Module) map[string]any
	counted func([]org.Board, landing.Module) map[string]any
	month   func([]org.Board, landing.Module) map[string]any
}

// landingFillers is them reading the database, for one visitor: whether they have already voted for something is
// theirs.
func (s *Server) landingFillers(voter string) landingFillers {
	return landingFillers{
		boards: s.projectsFor,
		reports: func(boards []org.Board, m landing.Module) []map[string]any {
			return s.reportsFor(boards, m, voter)
		},
		coming:  s.comingIn,
		counted: s.countedIn,
		month: func(boards []org.Board, m landing.Module) map[string]any {
			return s.monthIn(boards, m, s.now().UTC())
		},
	}
}

// cutPerOrg keeps the first few projects of each organisation, and says on each how many the organisation has, so the
// page can tell "these are all of them" from "there are more". Zero keeps everything.
func cutPerOrg(rows []map[string]any, each int) []map[string]any {
	total := map[any]int{}
	for _, r := range rows {
		total[r["org"]]++
	}
	kept := map[any]int{}
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		o := r["org"]
		if each > 0 && kept[o] >= each {
			continue
		}
		kept[o]++
		r["org_total"] = total[o]
		out = append(out, r)
	}
	return out
}

// cut is how many of them the operator asked for, and all of them when they
// never said. Done here so a module that shows three does not carry eight
// across the wire to throw five away.
func cut(rows []map[string]any, howMany int) []map[string]any {
	if howMany <= 0 || howMany >= len(rows) {
		return rows
	}
	return rows[:howMany]
}

// inScope narrows the boards to what a module was pointed at. A scope naming a
// board that no longer exists comes back empty rather than as everything: the
// operator asked for one board, and the whole installation silently taking its
// place is a page answering a question nobody asked.
func inScope(boards []org.Board, scope string) []org.Board {
	if scope == "" {
		return boards
	}
	orgSlug, boardSlug, deeper := strings.Cut(scope, "/")
	out := make([]org.Board, 0, 1)
	for _, b := range boards {
		if b.OrgSlug != orgSlug {
			continue
		}
		if !deeper || b.Slug == boardSlug {
			out = append(out, b)
		}
	}
	return out
}

func (s *Server) describeBoards(boards []org.Board) []map[string]any {
	ids := make([]int64, 0, len(boards))
	for _, b := range boards {
		ids = append(ids, b.ID)
	}
	total, err := s.items().TotalByKind(ids)
	if err != nil {
		// The cards are still worth drawing: they say what a board takes, and
		// the numbers are the part that is missing.
		slog.Error("counting reports for the front page", "error", err)
	}

	standing, err := s.items().Standings(ids)
	if err != nil {
		slog.Error("counting reports by state for the front page", "error", err)
	}

	out := make([]map[string]any, 0, len(boards))
	for _, b := range boards {
		out = append(out, map[string]any{
			"org":           b.OrgSlug,
			"org_name":      b.OrgName,
			"slug":          b.Slug,
			"name":          b.Name,
			"accepts_bugs":  b.AcceptsBugs,
			"accepts_ideas": b.AcceptsIdeas,
			"icon":          b.Icon,
			// Everything published, open or answered: the board's two tabs added
			// together. Only the kinds the board takes are drawn, so a missing one
			// is not a zero.
			"total_bugs":  total[b.ID][item.Bug],
			"total_ideas": total[b.ID][item.Idea],
			"standing":    standingOf(standing[b.ID]),
		})
	}
	return out
}

// standingOf is how far along a set of reports is, as the page reads it.
func standingOf(s item.Standing) map[string]int {
	return map[string]int{"new": s.New, "planned": s.Planned, "in_progress": s.InProgress, "done": s.Done}
}

// reportsOnTheFrontPage is how many reports one module carries at most: what an operator can ask a list for (the
// bound the page model holds them to), and few enough that the one page strangers load stays cheap.
const reportsOnTheFrontPage = 20

// reportsShownByDefault is how many a list shows when its operator never said.
const reportsShownByDefault = 5

// reportsFor answers a reports module, by which list it shows.
//
//   - most voted: ideas only, because only an idea can be voted for;
//   - recently resolved: both vocabularies that mean finished — an idea done, a
//     bug closed — and neither that means refused, newest first;
//   - latest: what was reported or changed state last;
//   - planned: what the team has said it will do.
//
// Published only in every case, the default the item store keeps: the front
// page must never be where something unreviewed appears.
func (s *Server) reportsFor(boards []org.Board, m landing.Module, voter string) []map[string]any {
	ask := listAsked(m)
	// Skipping some means reading them as well: twenty after the first three are twenty-three.
	ask.Limit = m.Skip + reportsOnTheFrontPage
	rows := rowsWanted{}
	switch m.Variant {
	case "featured", "chat":
		rows.excerpt = true
	case "deck":
		rows.excerpt, rows.votes, rows.voter = true, true, voter
	case "podium":
		rows.votes, rows.voter = true, voter
	}
	return s.reportRows(boards, ask, rows)
}

// listAsked is what each list of the front page asks the item store for. One place, so the module on the
// page and the page it opens onto can never disagree about what the list is. The operator's own choices of
// type and order sit on top of what the list is by itself.
func listAsked(m landing.Module) item.Filter {
	var ask item.Filter
	switch m.Show {
	case landing.ShowRecentlyDone:
		ask = item.Filter{
			Statuses:     []item.Status{item.StatusDone, item.StatusClosed},
			SortByClosed: true,
		}
	case landing.ShowLatest:
		// By what moved last, as the page the list opens onto orders it.
		ask = item.Filter{SortByActivity: true}
	case landing.ShowPlanned:
		ask = item.Filter{Statuses: []item.Status{item.StatusPlanned}, SortByActivity: true}
	default:
		ask = item.Filter{Kind: item.Idea, SortByVote: true}
	}
	if m.Type != "" {
		ask.Kind = item.Kind(m.Type)
	}
	if m.OpenOnly && len(ask.Statuses) == 0 {
		ask.Statuses = []item.Status{item.StatusNew, item.StatusConfirmed, item.StatusPlanned, item.StatusInProgress}
	}
	switch m.Sort {
	case landing.SortVotes:
		ask.SortByVote, ask.SortByClosed, ask.SortByActivity = true, false, false
	case landing.SortNew:
		ask.SortByVote, ask.SortByClosed, ask.SortByActivity = false, false, true
	}
	return ask
}

// listPage is how many rows the page of one list reads at a time, and the most it will hand over.
const (
	listPageDefault = 20
	listPageMax     = 50
)

// handleLandingList is one list of the front page, whole: the rows the module shows five of, searched,
// narrowed to a project and read a page at a time.
//
// The list is named by its module and not by a filter in the address, so the page can only ever show what the
// operator pointed the module at, and what this visitor may see: the projects the module was scoped to,
// minus the ones kept private. A module that is not a list of reports, or that is no longer on the page,
// is not found.
func (s *Server) handleLandingList(w http.ResponseWriter, r *http.Request) {
	module, boards, ok := s.landingModule(w, r, landing.Reports, landing.Boards)
	if !ok {
		return
	}
	projects := s.describeBoards(boards)

	if module.Kind == landing.Boards {
		rows := s.describeBoards(boards)
		orgs := map[string]bool{}
		for _, b := range boards {
			orgs[b.OrgSlug] = true
		}
		if words := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q"))); words != "" && len([]rune(words)) <= 100 {
			kept := rows[:0:0]
			for _, p := range rows {
				if strings.Contains(strings.ToLower(p["name"].(string)+" "+p["slug"].(string)), words) {
					kept = append(kept, p)
				}
			}
			rows = kept
		}
		writeJSON(w, http.StatusOK, map[string]any{"kind": "boards", "display": module.Display, "name": module.Name, "total": len(boards), "orgs": len(orgs), "projects": rows})
		return
	}

	q := r.URL.Query()
	// A project of the visitor's choosing narrows within the module's own: it can never widen it.
	if pick := q.Get("board"); pick != "" {
		boards = inScope(boards, pick)
	}

	ask := listAsked(module)
	if words := strings.TrimSpace(q.Get("q")); len([]rune(words)) >= 2 && len([]rune(words)) <= 100 {
		ask.Search = words
		ask.AsTyped = true
	}
	if kind := item.Kind(q.Get("kind")); ask.Kind == "" && (kind == item.Bug || kind == item.Idea) {
		ask.Kind = kind
	}
	// A state narrows within what the list already is: a list of what was resolved cannot be asked for what is new.
	if st := item.Status(q.Get("status")); st != "" {
		switch {
		case len(ask.Statuses) == 0:
			ask.Status = st
		case slices.Contains(ask.Statuses, st):
			ask.Statuses = []item.Status{st}
		default:
			// Nothing in this list is in that state: no rows, not all of them with a label that says otherwise.
			boards = nil
		}
	}
	// The order is the list's own until the visitor picks one.
	order := "new"
	if module.Sort == landing.SortVotes || (module.Sort == "" && (module.Show == "" || module.Show == landing.ShowMostVoted)) {
		order = "votes"
	}
	switch q.Get("sort") {
	case "votes":
		order = "votes"
	case "new":
		order = "new"
	}
	ask.SortByVote, ask.SortByClosed, ask.SortByActivity = order == "votes", false, order == "new"
	ask.Limit = min(max(intParam(q.Get("limit"), listPageDefault), 1), listPageMax)
	ask.Offset = max(intParam(q.Get("offset"), 0), 0)

	body := map[string]any{"show": module.Show, "type": module.Type, "name": module.Name, "sort": order, "projects": projects, "total": 0}

	// By project: a column each, with how many it holds and its first rows. The columns that hold nothing are
	// left out, so a search shows where the answers are and not a row of empty boxes.
	if q.Get("groups") != "" {
		groups := []map[string]any{}
		all := 0
		for _, b := range boards {
			one := ask
			one.RepoIDs = []int64{b.ID}
			total, err := s.items().Tally(one)
			if err != nil {
				slog.Error("counting a list of the front page", "error", err)
				writeError(w, http.StatusInternalServerError, "error.internal")
				return
			}
			if total == 0 {
				continue
			}
			all += total
			groups = append(groups, map[string]any{
				"org": b.OrgSlug, "slug": b.Slug, "name": b.Name, "icon": b.Icon,
				"total": total, "items": s.reportsIn([]org.Board{b}, one),
			})
		}
		// The project with the most to say first: the columns pack down the page, and a list read from the top
		// should start where most of it is. Ties keep the order the projects have.
		slices.SortStableFunc(groups, func(x, y map[string]any) int { return y["total"].(int) - x["total"].(int) })
		body["groups"], body["total"] = groups, all
		writeJSON(w, http.StatusOK, body)
		return
	}

	body["items"] = []map[string]any{}
	if len(boards) > 0 {
		ask.RepoIDs = make([]int64, 0, len(boards))
		for _, b := range boards {
			ask.RepoIDs = append(ask.RepoIDs, b.ID)
		}
		total, err := s.items().Tally(ask)
		if err != nil {
			slog.Error("counting a list of the front page", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		body["items"] = s.reportsIn(boards, ask)
		body["total"] = total
	}
	writeJSON(w, http.StatusOK, body)
}

// comingIn is the roadmap: what is planned, in progress, and done, in the
// columns a board's own roadmap uses.
//
// Drawn as a whole board it opens with a fourth, what is still open, which a roadmap by itself leaves out.
func (s *Server) comingIn(boards []org.Board, m landing.Module) map[string]any {
	out := map[string]any{}
	for _, column := range item.Columns {
		out[string(column)] = []map[string]any{}
	}
	if len(boards) == 0 {
		return out
	}

	ids := make([]int64, 0, len(boards))
	byID := make(map[int64]org.Board, len(boards))
	for _, b := range boards {
		// A board whose team keeps its roadmap to itself is left out of the
		// front page's roadmap as well.
		if !b.RoadmapPublic {
			continue
		}
		ids = append(ids, b.ID)
		byID[b.ID] = b
	}
	if len(ids) == 0 {
		return out
	}

	each := m.Rows
	if each == 0 {
		each = roadmapOnTheFrontPage
	}
	columns, err := s.items().RoadmapAcross(ids, each)
	if err != nil {
		slog.Error("reading the roadmap for the front page", "error", err)
		return out
	}
	for column, items := range columns {
		talk := s.commentCounts(items)
		rows := make([]map[string]any, 0, len(items))
		for _, it := range items {
			rows = append(rows, map[string]any{
				"public_id": it.PublicID,
				"title":     it.Title,
				"kind":      string(it.Kind),
				"votes":     it.VoteCount,
				"board":     byID[it.RepoID].Name,

				"comment_count": talk[it.ID],
			})
		}
		out[string(column)] = rows
	}
	if m.Variant == "board" || m.Variant == "path" {
		open := make([]org.Board, 0, len(ids))
		for _, b := range boards {
			if b.RoadmapPublic {
				open = append(open, b)
			}
		}
		out["open"] = s.reportsIn(open, item.Filter{
			Statuses: []item.Status{item.StatusNew}, SortByVote: true, Limit: each,
		})
	}
	return out
}

// roadmapOnTheFrontPage is how many of each column one module carries when its operator never said.
const roadmapOnTheFrontPage = 4

// countedIn is how much came in and where it got to, and nothing at all when
// nothing has been published: three zeroes tell the first person who ever looks
// that nothing happens here, which is both untrue and the worst thing this page
// could say.
func (s *Server) countedIn(boards []org.Board, m landing.Module) map[string]any {
	ids := make([]int64, 0, len(boards))
	for _, b := range boards {
		ids = append(ids, b.ID)
	}
	counts, err := s.items().Count(ids)
	if err != nil {
		slog.Error("counting reports for the front page", "error", err)
		return nil
	}
	if counts.Received == 0 {
		return nil
	}
	standings, err := s.items().Standings(ids)
	if err != nil {
		slog.Error("counting reports by state for the front page", "error", err)
	}
	var all item.Standing
	for _, at := range standings {
		all.New += at.New
		all.Planned += at.Planned
		all.InProgress += at.InProgress
		all.Done += at.Done
		all.Votes += at.Votes
	}
	out := map[string]any{
		"received": counts.Received,
		"open":     counts.Open,
		"done":     counts.Done,
		"votes":    all.Votes,
		"projects": len(boards),
		"standing": standingOf(all),
	}
	switch m.Variant {
	case "pulse":
		out["months"] = s.yearOf(ids)
		out["month"] = s.thisMonth(boards)
	case "ring":
		out["lists"] = s.listsByState(boards, m)
		out["by_project"] = byProject(boards, standings)
	}
	return out
}

// reportsIn lists published reports on these boards, with the filter already
// asked.
func (s *Server) reportsIn(boards []org.Board, ask item.Filter) []map[string]any {
	return s.reportRows(boards, ask, rowsWanted{})
}

// excerptRunes is how much of what somebody wrote opens a report the page tells in full.
const excerptRunes = 280

// opening is the start of a report as one paragraph of plain text, cut at a word.
func opening(body string) string {
	words := strings.Fields(body)
	out := ""
	for _, w := range words {
		if len([]rune(out))+len([]rune(w)) >= excerptRunes {
			if out == "" {
				return string([]rune(w)[:min(len([]rune(w)), excerptRunes)]) + "…"
			}
			return out + "…"
		}
		if out != "" {
			out += " "
		}
		out += w
	}
	return out
}

// rowsWanted is what a design needs of each report besides what every list shows.
type rowsWanted struct {
	// excerpt is how the report starts, when the page tells it in full.
	excerpt bool
	// votes is whether it takes one, and whether this voter has given theirs.
	votes bool
	voter string
}

// reportRows is reportsIn, with what the design asks for besides. A list that cannot be read is an empty one: the
// rest of the page is still worth showing.
func (s *Server) reportRows(boards []org.Board, ask item.Filter, want rowsWanted) []map[string]any {
	rows, err := s.readReportRows(boards, ask, want)
	if err != nil {
		slog.Error("listing reports for the front page", "error", err)
		return []map[string]any{}
	}
	return rows
}

// readReportRows is the same for whoever has to say that it failed.
func (s *Server) readReportRows(boards []org.Board, ask item.Filter, want rowsWanted) ([]map[string]any, error) {
	if len(boards) == 0 {
		return []map[string]any{}, nil
	}
	byID := make(map[int64]org.Board, len(boards))
	ask.RepoIDs = make([]int64, 0, len(boards))
	for _, b := range boards {
		ask.RepoIDs = append(ask.RepoIDs, b.ID)
		byID[b.ID] = b
	}
	if ask.Limit == 0 {
		ask.Limit = reportsOnTheFrontPage
	}

	items, err := s.items().List(ask)
	if err != nil {
		return nil, err
	}

	voted := map[int64]bool{}
	if want.votes && want.voter != "" {
		ids := make([]int64, 0, len(items))
		for _, it := range items {
			ids = append(ids, it.ID)
		}
		if voted, err = s.items().VotedAmong(ids, want.voter); err != nil {
			slog.Error("reading a visitor's votes for the front page", "error", err)
		}
	}

	talk := s.commentCounts(items)
	out := make([]map[string]any, 0, len(items))
	for _, it := range items {
		row := map[string]any{
			"public_id": it.PublicID,
			"title":     it.Title,
			"kind":      string(it.Kind),
			"status":    string(it.Status),
			"votes":     it.VoteCount,
			"board":     byID[it.RepoID].Name,

			"comment_count": talk[it.ID],
		}
		if !it.ClosedAt.IsZero() {
			row["closed_at"] = it.ClosedAt.Unix()
		}
		// The day it got where it is: the one the board shows beside a state.
		changed := it.StatusChangedAt
		if changed.Before(it.CreatedAt) {
			changed = it.CreatedAt
		}
		row["changed_at"] = changed.Unix()
		if want.excerpt {
			row["excerpt"] = opening(it.Body)
		}
		if want.votes {
			row["votable"] = it.Kind == item.Idea && !it.Status.Closes() && byID[it.RepoID].Votes
			row["voted"] = voted[it.ID]
		}
		out = append(out, row)
	}
	return out, nil
}

// handleSearch is the search on the front page: reports that already exist,
// across every board, so a visitor finds theirs before writing it again.
//
// Published only — the item store's own default — and a handful at most: this
// is a list somebody reads while typing, not the board. Two characters before
// anything is asked, because one matches half the titles on any board and says
// nothing. The boards come back as well, so the last line can always be the
// way to write a new report.
func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if runes := []rune(q); len(runes) < 2 || len(runes) > 100 {
		writeJSON(w, http.StatusOK, map[string]any{"items": []any{}, "boards": []any{}})
		return
	}
	boards, err := s.orgs().ListBoards()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	boards = s.visibleBoards(r, boards)
	hits := []map[string]any{}
	if len(boards) > 0 {
		byID := make(map[int64]org.Board, len(boards))
		ids := make([]int64, 0, len(boards))
		for _, b := range boards {
			ids = append(ids, b.ID)
			byID[b.ID] = b
		}
		items, err := s.items().List(item.Filter{RepoIDs: ids, Search: q, AsTyped: true, SortByVote: true, Limit: searchHits})
		if err != nil {
			slog.Error("searching the front page", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		for _, it := range items {
			hits = append(hits, map[string]any{
				"public_id": it.PublicID,
				"title":     it.Title,
				"kind":      string(it.Kind),
				"status":    string(it.Status),
				"votes":     it.VoteCount,
				"board":     byID[it.RepoID].Name,
			})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": hits, "boards": s.describeBoards(boards)})
}

// searchHits is how many reports one search answers with.
const searchHits = 6

// handleSaveLanding stores the front page, and it is what visitors see from
// then on — edited in place, each change kept as
// it is made, with no second copy to publish or forget about.
//
// Validated by the domain, which refuses a page it cannot draw entirely rather
// than keeping the parts it recognised: saving half of what somebody composed
// and showing them the rest missing is how an editor teaches people not to
// trust it.
//
// A page that is exactly the default is stored as no page at all: the default
// is read fresh rather than stored, so an operator who restored it gets the
// better one a later release brings, like everybody who never changed it.
func (s *Server) handleSaveLanding(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit)
	page, err := landing.Submitted(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_layout")
		return
	}
	encoded, err := page.Encode()
	if err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_layout")
		return
	}
	if isDefaultPage(page) {
		encoded = ""
	}
	if err := s.settings().Set(settings.LandingLayout, encoded); err != nil {
		slog.Error("storing the front page", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	s.sweepLandingImages()
	writeJSON(w, http.StatusOK, map[string]any{"bands": page.Bands, "settings": page.Settings})
}

// handleRestoreLandingDefault puts the default page back in front of visitors.
func (s *Server) handleRestoreLandingDefault(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	if err := s.settings().Set(settings.LandingLayout, ""); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	s.sweepLandingImages()
	page := landing.Default()
	writeJSON(w, http.StatusOK, map[string]any{"bands": page.Bands, "settings": page.Settings})
}

// isDefaultPage says whether a page is the default one, compared as it would
// be stored.
func isDefaultPage(page landing.Page) bool {
	a, errA := page.Encode()
	b, errB := landing.Default().Encode()
	return errA == nil && errB == nil && a == b
}

// sweepLandingImages forgets the pictures the front page no longer refers to.
// After the page is stored, never before: a sweep that ran first and then
// failed to store would delete pictures the page still shows. Not
// worth failing the request over — what is left behind is bytes nobody sees.
func (s *Server) sweepLandingImages() {
	stored, err := s.settings().Get(settings.LandingLayout)
	if err != nil {
		slog.Warn("reading the front page to sweep its pictures", "error", err)
		return
	}
	page, err := landing.Parse(stored)
	if err != nil {
		// A page that cannot be read cannot say which pictures it uses, so
		// nothing is swept rather than everything.
		slog.Warn("reading the front page to sweep its pictures", "error", err)
		return
	}
	if err := landing.ForgetUnusedImages(s.db, page); err != nil {
		slog.Warn("clearing unused front page pictures", "error", err)
	}
}

// handleAddLandingImage takes one picture for the front page.
//
// WebP only, and the browser is what makes it one: it scales and re-encodes
// before sending, so the operator picks whatever came off their phone and what
// arrives is a fraction of it. Checking the bytes rather than the declared type
// is the part that matters here — a caller writes its own headers.
func (s *Server) handleAddLandingImage(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, landing.MaxImageBytes))
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "error.image_too_large")
		return
	}

	at, err := landing.StoreImage(s.db, body, time.Now())
	if errors.Is(err, landing.ErrNotAPicture) {
		writeError(w, http.StatusBadRequest, "error.not_an_image")
		return
	}
	if err != nil {
		slog.Error("storing a front page picture", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]string{"url": at})
}

// handleGetLandingImage serves one.
//
// Public, because the front page is: a picture on it that needed a session
// would draw as a broken box for every visitor. The name is thirty-two random
// hex characters and carries no meaning, so knowing one tells nobody anything
// they could not already see on the page.
func (s *Server) handleGetLandingImage(w http.ResponseWriter, r *http.Request) {
	img, err := landing.ReadImage(s.db, r.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		slog.Error("reading a front page picture", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	w.Header().Set("Content-Type", img.ContentType)
	// The name is derived from nothing and never reused, so the bytes behind it
	// cannot change. A year, immutable, is the honest cache for that — and it
	// is most of why putting a picture on the front page is cheap.
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	_, _ = w.Write(img.Bytes)
}
