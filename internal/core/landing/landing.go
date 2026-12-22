// Package landing is what the public front page is made of.
//
// A front page here is a website, not a dashboard. It was a dashboard's grid
// for a while — twelve columns of square cells, each module placed at a cell
// and sized in them — and that is the right tool for a private board somebody
// arranges for themselves and the wrong one for a page a stranger reads top to
// bottom on whatever screen they have: heights tied to widths cut the words
// off, a phone got the modules in whatever order they happened to stack, and
// nothing stopped two boxes ending three pixels apart.
//
// So a page is a stack of bands. Each band chooses its columns from a handful
// of layouts, each column holds modules one under another, and every module is
// as tall as what it says. There are no coordinates to get wrong, a phone reads
// the columns in order, and the choices an operator makes are the ones a
// website needs — what goes where, and in which band — rather than the ones a
// page-building product would offer.
//
// This package owns what a page may be and refuses anything else. The page
// arrives over HTTP from an administrator and is drawn on the one screen
// strangers see, so it is understood entirely or refused entirely.
package landing

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// Kind is what a module shows.
type Kind string

const (
	// Heading opens a page: a title, a line under it, the installation's mark,
	// and — on the default page — the search that stops a report being
	// written twice. Its words are plain, because a heading is one sentence
	// and markup in it would only be a way to make it something else.
	Heading Kind = "heading"

	// Text is whatever the operator wants to say, written where it is seen.
	// It carries markup through the policy in Clean, and a tone: plain, a
	// note, or a notice somebody should not miss.
	Text Kind = "text"

	// Search finds a report that already exists before somebody writes a new
	// one. The same search the heading can carry, as a module of its own for
	// operators who want it somewhere else.
	Search Kind = "search"

	// Boards is where to report: the boards, as cards or as a list, grouped
	// by organisation when there is more than one.
	Boards Kind = "boards"

	// Reports is a list of reports, and which list is its Show: the most
	// voted ideas, what was put right lately, the newest, or what is planned.
	// One module with a question rather than four that differ in one query.
	Reports Kind = "reports"

	// Roadmap is what is planned, in progress and done, in the three columns
	// a board's own roadmap uses.
	Roadmap Kind = "roadmap"

	// Statistics is how much came in and where it got to. It draws nothing
	// until there is something to count: three zeroes tell the first visitor
	// that nothing happens here.
	Statistics Kind = "statistics"

	// Links is a short list of places — a board's report form, its roadmap,
	// or an address outside — each drawn as a button or as a link.
	Links Kind = "links"

	// Picture is one image, with the words for somebody who cannot see it.
	Picture Kind = "image"

	// Calendar is a month, with what came in and what was done on each of its days.
	Calendar Kind = "calendar"
)

// usesData is the modules drawn from the database, whose content travels with
// the page. A page of headings, words, links and pictures reads neither the
// board table nor the item table when a stranger opens it.
func (k Kind) usesData() bool {
	switch k {
	case Boards, Reports, Roadmap, Statistics, Calendar:
		return true
	}
	return false
}

// takesScope is the modules that can be narrowed to an organisation or a board.
func (k Kind) takesScope() bool { return k.usesData() }

// lists is the modules that are a list with a page of its own behind it.
func (k Kind) lists() bool { return k == Boards || k == Reports }

// takesRows is the modules that can be told how many rows to show: a list, each column of a roadmap, and the list a
// ring of figures opens.
func (k Kind) takesRows() bool { return k.lists() || k == Roadmap || k == Statistics }

// named is the modules that draw a header with their name. A heading is its own
// name, a paragraph and a picture have none, and a search box is a field.
func (k Kind) named() bool {
	switch k {
	case Boards, Reports, Roadmap, Statistics, Links, Calendar:
		return true
	}
	return false
}

// Columns is how a band is divided, as the relative widths of its columns.
type Columns string

// The layouts a band may take. Six, because those are the arrangements a web
// page actually uses; a seventh would be a choice nobody can tell apart from
// one of these.
const (
	One        Columns = "1"
	Halves     Columns = "1-1"
	Thirds     Columns = "1-1-1"
	WideNarrow Columns = "2-1"
	NarrowWide Columns = "1-2"
	Quarters   Columns = "1-1-1-1"

	// Mosaic is one list of modules laid out as tiles on twelve columns: each says how many it takes (Span) and
	// whether it is two rows tall (Tall), and they pack together in reading order.
	Mosaic Columns = "mosaic"

	// Tabs is one list of modules of which one is seen at a time, chosen by its name.
	Tabs Columns = "tabs"
)

// count is how many columns a layout has, and zero for a layout that is not
// one of them.
func (c Columns) count() int {
	switch c {
	case One, Mosaic, Tabs:
		return 1
	case Halves, WideNarrow, NarrowWide:
		return 2
	case Thirds:
		return 3
	case Quarters:
		return 4
	}
	return 0
}

// The rest of a band's choices, each a short closed list. The empty value is
// the ordinary one, so a band nobody has touched says nothing about any of them.
const (
	BackgroundSoft   = "soft"
	BackgroundAccent = "accent"
	// BackgroundSheet is the plain sheet a card is made of, and BackgroundSolid the accent itself, dark enough to
	// carry white words.
	BackgroundSheet = "sheet"
	BackgroundSolid = "solid"

	// A band is as wide as the page unless it says otherwise: narrower, wider, or from edge to edge.
	WidthNarrow = "narrow"
	WidthWide   = "wide"
	WidthFull   = "full"

	SpacingCompact = "compact"
	SpacingAiry    = "airy"
	// SpacingScreen is a band as tall as the window, with what it holds in the middle of it.
	SpacingScreen = "screen"
)

// A module's frame. Card is the empty value: a box with a border, which is
// what a module looks like until somebody chooses otherwise.
const (
	StyleSoft  = "soft"
	StylePlain = "plain"
	// StyleSolid is a box of the accent itself, for the one module of a page that asks for something.
	StyleSolid = "solid"
)

// A text module's tone.
const (
	ToneNote   = "note"
	ToneNotice = "notice"
)

// What a reports module shows. The empty value is the most voted ideas.
const (
	ShowMostVoted    = "most_voted"
	ShowRecentlyDone = "recently_done"
	ShowLatest       = "latest"
	ShowPlanned      = "planned"
)

// What a list of reports shows in a row and how it is asked for. Each is the operator's choice on top of Show: the
// empty value is what the list does by itself.
const (
	// Type narrows a list to one kind of report.
	TypeBug  = "bug"
	TypeIdea = "idea"

	// Sort is the order: the newest change first, or the most voted.
	SortNew   = "new"
	SortVotes = "votes"

	// Lead is what starts a row: the votes, the mark of the kind, or nothing.
	LeadVotes = "votes"
	LeadKind  = "kind"
	LeadNone  = "none"

	// Date is whether a row says the day it got where it is.
	DateShow = "show"
	DateHide = "hide"

	// DensityCompact is a list with its rows closer together.
	DensityCompact = "compact"
)

// Icons is the marks a named module may draw before its name, by the name the editor offers them under.
var Icons = []string{"idea", "check", "queue", "bug", "repository", "open", "link", "overview"}

// DisplayList draws a boards module as rows rather than cards.
const DisplayList = "list"

// AlignStart puts a heading against the start edge rather than in the middle.
const AlignStart = "start"

// How big a heading draws the installation's mark. Empty is the middle size,
// the one the About screen draws.
const (
	LogoSmall = "small"
	LogoLarge = "large"
)

// Where a link goes.
const (
	// ToForm is a board's report form. Its Scope is "org/board".
	ToForm = "form"
	// ToBoard is a board's public page.
	ToBoard = "board"
	// ToRoadmap is a board's roadmap.
	ToRoadmap = "roadmap"
	// ToURL is an address outside this installation.
	ToURL = "url"
	// ToBug and ToIdea are where something is reported from, whichever projects there are: the form of the only
	// project, or the list of them on this page to choose one from. A theme can offer them without knowing any.
	ToBug  = "bug"
	ToIdea = "idea"
	// ToSection is a place on this page: its Scope is the id of a band or a module, and with no label of its own the
	// link is called what that place is called.
	ToSection = "section"
)

// Link is one place a links module, or the page's footer, points at.
type Link struct {
	Label  string `json:"label"`
	To     string `json:"to"`
	Scope  string `json:"scope,omitempty"`
	URL    string `json:"url,omitempty"`
	Button bool   `json:"button,omitempty"`

	// Icon and About are the mark and the line under the label, drawn where links are cards or a menu.
	Icon  string `json:"icon,omitempty"`
	About string `json:"about,omitempty"`
}

// Module is one block of a column.
//
// One shape for every kind, with the fields each kind reads. The alternative —
// a type per kind behind an interface — makes the JSON the browser sends
// ambiguous to decode and every change twice the work, and the validation below
// already says which fields belong to which kind.
type Module struct {
	ID   string `json:"id"`
	Kind Kind   `json:"kind"`

	// Name is the header a named module draws, and empty means the name of
	// what it shows. HideName draws no header at all.
	Name     string `json:"name,omitempty"`
	HideName bool   `json:"hide_name,omitempty"`

	// Style is the frame: card (empty), soft or plain.
	Style string `json:"style,omitempty"`

	// Body and Tone are a text module's.
	Body string `json:"body,omitempty"`
	Tone string `json:"tone,omitempty"`

	// Title, Subtitle, HideLogo, LogoSize, Align and WithSearch are a heading's. An
	// empty title and subtitle are the installation's name and tagline, so
	// the default page says who it belongs to without storing it twice.
	Title      string `json:"title,omitempty"`
	Subtitle   string `json:"subtitle,omitempty"`
	HideLogo   bool   `json:"hide_logo,omitempty"`
	LogoSize   string `json:"logo_size,omitempty"`
	Align      string `json:"align,omitempty"`
	WithSearch bool   `json:"with_search,omitempty"`

	// Scope narrows a data module to an organisation ("org") or a board
	// ("org/board"), and empty is everything. Rows is how many a list shows,
	// and zero is its own default. Show is which reports; Display is how the
	// boards are drawn.
	Scope   string `json:"scope,omitempty"`
	Rows    int    `json:"rows,omitempty"`
	Show    string `json:"show,omitempty"`
	Display string `json:"display,omitempty"`

	// Type, Sort, Lead, HideProject, ShowStatus and Date are a list of reports'; Rows on a list of boards is how many of each organisation.
	// Type narrows it to bugs or ideas; Sort picks the order; Lead is what starts a row;
	// HideProject leaves out the project under a title, ShowStatus adds the state, Date
	// says or hides the day, and HideMore leaves out the link to the whole list.
	Type        string `json:"type,omitempty"`
	Sort        string `json:"sort,omitempty"`
	Lead        string `json:"lead,omitempty"`
	HideProject bool   `json:"hide_project,omitempty"`
	ShowStatus  bool   `json:"show_status,omitempty"`
	Date        string `json:"date,omitempty"`
	HideMore    bool   `json:"hide_more,omitempty"`

	// OpenOnly keeps a list of reports to what is still to be done, which is what a page that asks for votes wants:
	// what is finished no longer takes them.
	OpenOnly bool `json:"open_only,omitempty"`

	// About is the line under a named module's name, in the designs that draw one.
	About string `json:"about,omitempty"`

	// Events is what a calendar marks: everything (empty), only what came in, or only what was done.
	Events string `json:"events,omitempty"`

	// Icon is the mark before a named module's name, and Density how close a list's rows are.
	// Both empty is what the module draws by itself.
	Icon string `json:"icon,omitempty"`
	// Variant is the design the module is drawn in; empty is its usual one.
	Variant string `json:"variant,omitempty"`

	// How the module's box and words are dressed, for every kind. Each is a closed choice or, for the colours, six hex
	// digits; empty is whatever the page's theme gives. Border is its width, BorderStyle its line, BorderColor and
	// Fill (the background) and Ink (the words) are colours, TextSize and TextWeight are the words', Corners round the
	// box, Shadow lifts it and Padding is the room inside it.
	Border      string `json:"border,omitempty"`
	BorderStyle string `json:"border_style,omitempty"`
	BorderColor string `json:"border_color,omitempty"`
	Fill        string `json:"fill,omitempty"`
	Ink         string `json:"ink,omitempty"`
	TextSize    string `json:"text_size,omitempty"`
	TextWeight  string `json:"text_weight,omitempty"`
	Corners     string `json:"corners,omitempty"`
	Shadow      string `json:"shadow,omitempty"`
	Padding     string `json:"padding,omitempty"`
	Density     string `json:"density,omitempty"`

	// Span and Tall are the module's place in a mosaic: how many of its twelve columns, and whether it takes two
	// rows. They are kept when the band changes layout, so changing it back brings the mosaic back.
	Span int  `json:"span,omitempty"`
	Tall bool `json:"tall,omitempty"`

	// Skip leaves out the first few of a list of reports, for a list beside another that already shows them.
	Skip int `json:"skip,omitempty"`

	// Figure is which one number a statistics module shows; empty is the usual three.
	Figure string `json:"figure,omitempty"`

	// Height is the least the module measures, in pixels, when the operator set it by hand: the same as a band's.
	// The editor gives it to every module of a row, and the page draws a row as tall as the tallest asked for.
	Height int `json:"height,omitempty"`

	// Links is a links module's, and the buttons under a heading.
	Links []Link `json:"links,omitempty"`

	// Image, Alt and Caption are an image module's. Image is the address of a
	// picture this installation stores, as its upload answered.
	Image   string `json:"image,omitempty"`
	Alt     string `json:"alt,omitempty"`
	Caption string `json:"caption,omitempty"`
}

// Band is one horizontal stretch of the page.
type Band struct {
	ID string `json:"id"`

	// Columns is the layout, and Cells holds one list of modules per column,
	// in order, top to bottom.
	Columns Columns    `json:"columns"`
	Cells   [][]Module `json:"cells"`

	// Split is how many twelfths each column takes, when the operator moved the line between two of them to a place no
	// layout has. Empty is the layout's own.
	Split []int `json:"split,omitempty"`

	// Name is drawn as a pill on the band, and empty draws none — except on
	// the bands of the default page, whose names come from the visitor's
	// language. HideName is how one of those loses its pill: an empty name
	// there already means "the default one".
	Name     string `json:"name,omitempty"`
	HideName bool   `json:"hide_name,omitempty"`

	// About is a line under the band's name. Empty is the one its id has in the visitor's language, or none.
	About string `json:"about,omitempty"`

	// Seal draws the installation's mark where the two columns of a band meet.
	Seal bool `json:"seal,omitempty"`

	Background string `json:"background,omitempty"`
	Width      string `json:"width,omitempty"`
	Spacing    string `json:"spacing,omitempty"`

	// Height is the least the band measures from edge to edge, in pixels, when the operator set it by hand. A least
	// and not a height, so what is in it is never cut; zero is as tall as its content and its spacing make it.
	Height int `json:"height,omitempty"`

	// Overlap pulls the band up over the edge of the one before it.
	Overlap bool `json:"overlap,omitempty"`
}

// Settings is what belongs to the page rather than to a band: how it reads
// when somebody shares its address, and the links in its footer.
type Settings struct {
	Title       string `json:"title,omitempty"`
	Description string `json:"description,omitempty"`
	ShareImage  string `json:"share_image,omitempty"`

	// Look names the ready-made front the page started from, and nothing depends on it: the choices below are what
	// dress the page, and each is the operator's to change. Empty is a page nobody started from a theme.
	Look string `json:"look,omitempty"`
	// Frame is the shape of the page: bands one under another (empty), or the first band held still at one side while
	// the rest scrolls past it, as a menu ("sidebar") or as half of the window ("split"). Side is which side: the
	// start (empty) or the end.
	Frame string `json:"frame,omitempty"`
	Side  string `json:"side,omitempty"`

	// Radius is how round corners are, Cards how a card is drawn, Density how much air sits between things, Width how
	// wide the page is measured, Titles how a section's name is set, Backdrop what the page lies on, and Accent a
	// colour of the page's own (six hex digits), over the installation's. Empty is each one's default.
	Radius   string `json:"radius,omitempty"`
	Cards    string `json:"cards,omitempty"`
	Density  string `json:"density,omitempty"`
	Width    string `json:"width,omitempty"`
	Titles   string `json:"titles,omitempty"`
	Backdrop string `json:"backdrop,omitempty"`
	// Font is the face the whole page is set in: the system sans, a serif, or the monospace.
	Font   string `json:"font,omitempty"`
	Accent string `json:"accent,omitempty"`

	// The foot of the page: its links, one line of the operator's words, and
	// whether it carries the installation's name and mark and the credit.
	// Everything in it is the operator's to change — the default shows the
	// name and the credit, and a zero value keeps that default.
	Footer           []Link `json:"footer,omitempty"`
	FooterText       string `json:"footer_text,omitempty"`
	FooterHideBrand  bool   `json:"footer_hide_brand,omitempty"`
	FooterHideCredit bool   `json:"footer_hide_credit,omitempty"`
}

// Page is the whole front page.
type Page struct {
	Bands    []Band   `json:"bands"`
	Settings Settings `json:"settings"`
}

// Looks are the ready-made fronts a page can say it started from.
var Looks = []string{"doors", "orbit", "path", "podium", "chat", "pulse", "deck", "bubbles", "chapters", "notes", "calendar", "ring"}

// The choices that dress a page. Each list is what the editor offers, in order, besides the default (empty).
var (
	Radii     = []string{"sharp", "round"}
	CardKinds = []string{"outline", "raised", "flat", "line", "marked"}
	Densities = []string{"compact", "airy"}
	Widths    = []string{"narrow", "wide"}
	Titles    = []string{"headline", "rule", "centered", "caps", "plain"}
	Backdrops = []string{"plain", "gradient", "mesh", "dots", "grid", "paper"}
	Fonts     = []string{"sans", "serif", "mono"}
	Frames    = []string{"sidebar", "split"}
	Sides     = []string{"end"}
)

// What a module's box and words can be dressed with, besides the theme's own (empty).
var (
	Borders     = []string{"none", "thin", "medium", "thick"}
	BorderLines = []string{"dashed", "dotted"}
	TextSizes   = []string{"small", "large", "xlarge"}
	TextWeights = []string{"medium", "bold"}
	Corners     = []string{"sharp", "round"}
	Shadows     = []string{"none", "soft", "strong"}
	Paddings    = []string{"none", "compact", "roomy"}
)

var accentColour = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// Variants are the designs a module of each kind can be drawn in, besides its usual one (empty).
var Variants = map[Kind][]string{
	Heading:    {"display", "composer", "banner", "split", "masthead"},
	Boards:     {"covers", "orbit", "chapters", "tiles", "chips", "filter", "progress"},
	Reports:    {"door", "podium", "chat", "deck", "bubbles", "notes", "ranked", "cards", "timeline", "table", "featured", "headlines", "axis", "months"},
	Roadmap:    {"path", "board"},
	Statistics: {"ring", "pulse", "tiles", "inline", "progress"},
	Links:      {"cards", "menu", "callout"},
}

// Spans are the widths a tile of a mosaic can have, in twelfths. Figures are the numbers a statistics module can
// show alone.
var (
	Spans   = []int{3, 4, 5, 6, 7, 8, 9, 12}
	Figures = []string{"received", "open", "done", "votes", "projects"}
	Events  = []string{"received", "done"}
)

const (
	maxBands    = 12
	maxModules  = 24
	maxLinks    = 8
	maxTextBody = 4_000

	// The bounds on one-line words are in runes, not bytes: they are about
	// what fits on the screen, and a byte count would cut a Japanese title at
	// a third of the length of an English one.
	maxLabel    = 80
	maxTitle    = 120
	maxSubtitle = 240
	maxAlt      = 200
	maxDesc     = 200
	maxURL      = 500

	// maxRows is the most a list will show, the same bound the server uses
	// when it reads them.
	maxRows = 20

	// minHeight and maxHeight are how short and how tall a band or a module can be set, in pixels: from a line of words to about
	// two windows. The editor holds the same two.
	minHeight = 40
	maxHeight = 2000

	// A band's width is counted in twelfths, and minSplit is the least a column takes. The editor holds the same two.
	twelfths = 12
	minSplit = 3
)

// ErrUnknownKind means a module nothing here can draw.
var ErrUnknownKind = errors.New("unknown module")

// Default is the front page of an installation that never composes one.
//
// It is not stored. An installation that has not touched its page gets this,
// read fresh every time, so a better default in a later release reaches every
// operator who never changed theirs.
//
// Its words are not here either. The heading is the installation's own name and
// tagline, and the band names and the three points are looked up by their ids
// in the catalogue the browser holds, in the visitor's language. A sentence in
// English stored in this function would be every page's language decided once.
//
// There are two reasons to come: something is broken, or something is missing. Each has a door of its own, with what
// others have already said behind it; then the projects to report on, and the search for whoever wants to look first.
// It is the same page the theme "doors" makes, and testdata/default.json holds the two to each other.
func Default() Page {
	return Page{
		Bands: []Band{
			{
				ID: "top", Columns: One, Spacing: SpacingAiry,
				Cells: [][]Module{{{ID: "heading-doors", Kind: Heading, Variant: "display", HideLogo: true, Style: StylePlain}}},
			},
			{
				ID: "doors", Columns: Halves, Spacing: SpacingCompact, Seal: true,
				Cells: [][]Module{
					{{ID: "door-bug", Kind: Reports, Variant: "door", Type: TypeBug, Show: ShowLatest, Rows: 3, HideMore: true}},
					{{ID: "door-idea", Kind: Reports, Variant: "door", Type: TypeIdea, Show: ShowLatest, Rows: 3, HideMore: true}},
				},
			},
			{
				ID: "where", Columns: One,
				Cells: [][]Module{{{ID: "where-list", Kind: Boards, Variant: "covers", HideName: true, Style: StylePlain, Rows: 6}}},
			},
			{
				ID: "find", Columns: One, Spacing: SpacingAiry,
				Cells: [][]Module{{{ID: "search", Kind: Search, Style: StylePlain}}},
			},
		},
		Settings: Settings{Look: "doors", Cards: "raised", Titles: "headline", Backdrop: "mesh", Radius: "round"},
	}
}

// Modules is every module on the page, in reading order: band by band, column
// by column, top to bottom.
func (p Page) Modules() []Module {
	var out []Module
	for _, b := range p.Bands {
		for _, cell := range b.Cells {
			out = append(out, cell...)
		}
	}
	return out
}

// NeedsData says whether drawing this page means reading the database. It
// lives here because it is a fact about what the modules are, and it cannot be
// tested from the response: the response is the same whether the query ran or
// not.
func (p Page) NeedsData() bool {
	for _, m := range p.Modules() {
		if m.UsesData() {
			return true
		}
	}
	return false
}

// UsesData says whether this module is filled from the database. Of the headings, only the one somebody starts a
// report from: it asks which project the report is for.
func (m Module) UsesData() bool {
	return m.Kind.usesData() || (m.Kind == Heading && m.Variant == "composer")
}

// ShowsOne says whether a module was pointed at a single board, which decides
// how it draws: one board is that board, a set of them is a list. It follows
// what was asked for, not what came back, so a list does not turn into a card
// the day an installation happens to have one board.
func (m Module) ShowsOne() bool {
	_, _, deeper := strings.Cut(m.Scope, "/")
	return deeper
}

// Parse reads a stored page.
//
// Empty is the default page, which is every installation's until its operator
// changes something. A page stored in the grid format this replaced is the
// default page too: that format lived only in pre-release builds, and refusing
// to start over it, or converting it, would be work for installations that do
// not exist.
func Parse(stored string) (Page, error) {
	if strings.TrimSpace(stored) == "" {
		return Default(), nil
	}
	var page Page
	if err := json.Unmarshal([]byte(stored), &page); err != nil {
		return Page{}, fmt.Errorf("reading the page: %w", err)
	}
	if len(page.Bands) == 0 {
		return Default(), nil
	}
	page.cleanWords()
	// A theme that is no longer offered: what it dressed the page with is all in the page, so only its name goes.
	if !slices.Contains(Looks, page.Settings.Look) {
		page.Settings.Look = ""
	}
	if err := page.validate(); err != nil {
		return Page{}, err
	}
	return page, nil
}

// Submitted reads a page an administrator has just composed. It cleans the
// markup and validates exactly as Parse does, so there is one way in.
func Submitted(r io.Reader) (Page, error) {
	var page Page
	if err := json.NewDecoder(r).Decode(&page); err != nil {
		return Page{}, fmt.Errorf("reading the page: %w", err)
	}
	page.cleanWords()
	if err := page.validate(); err != nil {
		return Page{}, err
	}
	return page, nil
}

// Encode is the other direction, and validates for the same reason: the only
// way a bad page reaches the database is through here.
func (p Page) Encode() (string, error) {
	if err := p.validate(); err != nil {
		return "", err
	}
	out, err := json.Marshal(p)
	if err != nil {
		return "", fmt.Errorf("writing the page: %w", err)
	}
	return string(out), nil
}

// cleanWords runs the markup policy over every text module, on the way in and
// on the way out of the database: neither what a browser sent nor what an
// earlier version stored is a reason to put unchecked markup on a public page.
func (p *Page) cleanWords() {
	for bi := range p.Bands {
		for ci := range p.Bands[bi].Cells {
			for mi := range p.Bands[bi].Cells[ci] {
				m := &p.Bands[bi].Cells[ci][mi]
				if m.Kind != Text || m.Body == "" {
					continue
				}
				cleaned, err := Clean(m.Body)
				if err != nil {
					// Markup that cannot be parsed keeps nothing: the
					// alternative is putting whatever it was on the page.
					m.Body = ""
					continue
				}
				m.Body = cleaned
			}
		}
	}
}

func (p Page) validate() error {
	if len(p.Bands) == 0 {
		return errors.New("a page needs at least one band")
	}
	if len(p.Bands) > maxBands {
		return fmt.Errorf("a page may have at most %d bands", maxBands)
	}

	seen := map[string]bool{}
	claim := func(id, what string) error {
		if strings.TrimSpace(id) == "" {
			return fmt.Errorf("a %s has no id", what)
		}
		if len(id) > 64 {
			return fmt.Errorf("the %s id %q is too long", what, id)
		}
		// One id space for bands and modules: the editor finds either by id,
		// and two things answering to one name is a page where moving one
		// moves the other.
		if seen[id] {
			return fmt.Errorf("two things share the id %q", id)
		}
		seen[id] = true
		return nil
	}

	modules := 0
	for _, b := range p.Bands {
		if err := claim(b.ID, "band"); err != nil {
			return err
		}
		if err := b.validate(); err != nil {
			return err
		}
		for _, cell := range b.Cells {
			for _, m := range cell {
				modules++
				if err := claim(m.ID, "module"); err != nil {
					return err
				}
				if err := m.validate(); err != nil {
					return err
				}
			}
		}
	}
	if modules > maxModules {
		return fmt.Errorf("a page may have at most %d modules", maxModules)
	}
	return p.Settings.validate()
}

func (b Band) validate() error {
	n := b.Columns.count()
	if n == 0 {
		return fmt.Errorf("band %q has the layout %q, which is not one of the eight", b.ID, b.Columns)
	}
	// A cell for every column and no more. A column with nothing in it is
	// allowed — it is where the editor offers to add one — but a module in a
	// column the layout does not have is a module nobody would ever see.
	if len(b.Cells) != n {
		return fmt.Errorf("band %q has %d columns and %d cells", b.ID, n, len(b.Cells))
	}
	if err := b.validateSplit(); err != nil {
		return err
	}
	if !oneOf(b.Background, "", BackgroundSoft, BackgroundAccent, BackgroundSheet, BackgroundSolid) {
		return fmt.Errorf("band %q has the background %q", b.ID, b.Background)
	}
	if !oneOf(b.Width, "", WidthNarrow, WidthWide, WidthFull) {
		return fmt.Errorf("band %q has the width %q", b.ID, b.Width)
	}
	if !oneOf(b.Spacing, "", SpacingCompact, SpacingAiry, SpacingScreen) {
		return fmt.Errorf("band %q has the spacing %q", b.ID, b.Spacing)
	}
	if b.Height != 0 && (b.Height < minHeight || b.Height > maxHeight) {
		return fmt.Errorf("band %q is %d pixels tall", b.ID, b.Height)
	}
	if runes(b.Name) > maxLabel || runes(b.About) > maxDesc {
		return fmt.Errorf("band %q has a name or a line that is too long", b.ID)
	}
	return nil
}

// validateSplit holds a split to one part for each column, none too narrow to read, and the twelve between them.
func (b Band) validateSplit() error {
	if len(b.Split) == 0 {
		return nil
	}
	if b.Columns.count() < 2 || len(b.Split) != b.Columns.count() {
		return fmt.Errorf("band %q splits %d columns in %d", b.ID, b.Columns.count(), len(b.Split))
	}
	sum := 0
	for _, w := range b.Split {
		if w < minSplit || w > twelfths {
			return fmt.Errorf("band %q has a column of %d twelfths", b.ID, w)
		}
		sum += w
	}
	if sum != twelfths {
		return fmt.Errorf("band %q splits its width in %d twelfths", b.ID, sum)
	}
	return nil
}

func (m Module) validate() error {
	switch m.Kind {
	case Heading, Text, Search, Boards, Reports, Roadmap, Statistics, Links, Picture, Calendar:
	default:
		return fmt.Errorf("%w: %q", ErrUnknownKind, m.Kind)
	}

	if !oneOf(m.Style, "", StyleSoft, StylePlain, StyleSolid) {
		return fmt.Errorf("module %q has the style %q", m.ID, m.Style)
	}
	if m.Height != 0 && (m.Height < minHeight || m.Height > maxHeight) {
		return fmt.Errorf("module %q is %d pixels tall", m.ID, m.Height)
	}
	if (m.Name != "" || m.HideName || m.About != "") && !m.Kind.named() {
		return fmt.Errorf("module %q is given a name it does not draw", m.ID)
	}
	if runes(m.Name) > maxLabel || runes(m.About) > maxDesc {
		return fmt.Errorf("module %q has a name or a line that is too long", m.ID)
	}

	// Each field belongs to the kinds that read it. A field on a kind that
	// ignores it is somebody expecting a page they are not going to get.
	if (m.Body != "" || m.Tone != "") && m.Kind != Text {
		return fmt.Errorf("module %q carries words it has nowhere to put", m.ID)
	}
	if len(m.Body) > maxTextBody {
		return fmt.Errorf("module %q is longer than %d characters", m.ID, maxTextBody)
	}
	if !oneOf(m.Tone, "", ToneNote, ToneNotice) {
		return fmt.Errorf("module %q has the tone %q", m.ID, m.Tone)
	}

	heading := m.Title != "" || m.Subtitle != "" || m.HideLogo || m.LogoSize != "" || m.Align != "" || m.WithSearch
	if heading && m.Kind != Heading {
		return fmt.Errorf("module %q carries a heading's settings and is not a heading", m.ID)
	}
	if runes(m.Title) > maxTitle || runes(m.Subtitle) > maxSubtitle {
		return fmt.Errorf("module %q has a title or a subtitle that is too long", m.ID)
	}
	if !oneOf(m.Align, "", AlignStart) {
		return fmt.Errorf("module %q is aligned %q", m.ID, m.Align)
	}
	if !oneOf(m.LogoSize, "", LogoSmall, LogoLarge) {
		return fmt.Errorf("module %q draws its logo at the size %q", m.ID, m.LogoSize)
	}

	if err := m.validateScope(); err != nil {
		return err
	}
	if m.Rows < 0 || m.Rows > maxRows {
		return fmt.Errorf("module %q asks for %d rows", m.ID, m.Rows)
	}
	if m.Rows != 0 && !m.Kind.takesRows() {
		return fmt.Errorf("module %q asks for rows and does not list anything", m.ID)
	}
	if m.Skip < 0 || m.Skip > maxRows || (m.Skip != 0 && m.Kind != Reports) {
		return fmt.Errorf("module %q leaves out the first %d", m.ID, m.Skip)
	}
	if m.Span != 0 && !slices.Contains(Spans, m.Span) {
		return fmt.Errorf("module %q takes %d columns", m.ID, m.Span)
	}
	if m.Figure != "" && (m.Kind != Statistics || !slices.Contains(Figures, m.Figure)) {
		return fmt.Errorf("module %q shows the figure %q", m.ID, m.Figure)
	}
	if m.Show != "" && m.Kind != Reports {
		return fmt.Errorf("module %q chooses which reports and does not show reports", m.ID)
	}
	if !oneOf(m.Show, "", ShowMostVoted, ShowRecentlyDone, ShowLatest, ShowPlanned) {
		return fmt.Errorf("module %q shows %q", m.ID, m.Show)
	}
	reportsOnly := m.Type != "" || m.Sort != "" || m.Lead != "" || m.HideProject || m.ShowStatus || m.Date != "" || m.OpenOnly
	if reportsOnly && m.Kind != Reports {
		return fmt.Errorf("module %q sets what a list of reports shows and is not one", m.ID)
	}
	if m.HideMore && !m.Kind.lists() {
		return fmt.Errorf("module %q leaves out the link to a whole list and has none", m.ID)
	}
	if !oneOf(m.Type, "", TypeBug, TypeIdea) || !oneOf(m.Sort, "", SortNew, SortVotes) ||
		!oneOf(m.Lead, "", LeadVotes, LeadKind, LeadNone) || !oneOf(m.Date, "", DateShow, DateHide) {
		return fmt.Errorf("module %q asks for a list of reports that does not exist", m.ID)
	}
	if m.Events != "" && (m.Kind != Calendar || !slices.Contains(Events, m.Events)) {
		return fmt.Errorf("module %q marks %q", m.ID, m.Events)
	}
	if m.Icon != "" && (!m.Kind.named() || !slices.Contains(Icons, m.Icon)) {
		return fmt.Errorf("module %q has the icon %q", m.ID, m.Icon)
	}
	for what, choice := range map[string]struct {
		value   string
		allowed []string
	}{
		"border": {m.Border, Borders}, "border style": {m.BorderStyle, BorderLines}, "text size": {m.TextSize, TextSizes},
		"text weight": {m.TextWeight, TextWeights}, "corners": {m.Corners, Corners}, "shadow": {m.Shadow, Shadows},
		"padding": {m.Padding, Paddings},
	} {
		if choice.value != "" && !slices.Contains(choice.allowed, choice.value) {
			return fmt.Errorf("module %q has the %s %q", m.ID, what, choice.value)
		}
	}
	for what, colour := range map[string]string{"border colour": m.BorderColor, "background": m.Fill, "text colour": m.Ink} {
		if colour != "" && !accentColour.MatchString(colour) {
			return fmt.Errorf("module %q has the %s %q, which is not a colour", m.ID, what, colour)
		}
	}
	if m.Variant != "" && !slices.Contains(Variants[m.Kind], m.Variant) {
		return fmt.Errorf("module %q has the variant %q, which its kind does not have", m.ID, m.Variant)
	}
	if !oneOf(m.Density, "", DensityCompact) || (m.Density != "" && !m.Kind.lists()) {
		return fmt.Errorf("module %q has the density %q", m.ID, m.Density)
	}
	if m.Display != "" && m.Kind != Boards {
		return fmt.Errorf("module %q chooses a display and is not a list of boards", m.ID)
	}
	if !oneOf(m.Display, "", DisplayList) {
		return fmt.Errorf("module %q is displayed as %q", m.ID, m.Display)
	}

	if len(m.Links) > 0 && m.Kind != Links && m.Kind != Heading {
		return fmt.Errorf("module %q carries links and is neither a links module nor a heading", m.ID)
	}
	if err := validateLinks(m.ID, m.Links); err != nil {
		return err
	}

	picture := m.Image != "" || m.Alt != "" || m.Caption != ""
	if picture && m.Kind != Picture {
		return fmt.Errorf("module %q carries a picture and is not an image", m.ID)
	}
	if m.Kind == Picture {
		// A picture needs its words. The module can be placed empty — that
		// is where the editor asks for one — but a picture without a
		// description is a hole in the page for whoever cannot see it.
		if m.Image != "" && strings.TrimSpace(m.Alt) == "" {
			return fmt.Errorf("image %q has no description", m.ID)
		}
		if m.Image != "" && !imageName.MatchString(m.Image) {
			return fmt.Errorf("image %q names %q, which is not a stored picture", m.ID, m.Image)
		}
	}
	if runes(m.Alt) > maxAlt || runes(m.Caption) > maxAlt {
		return fmt.Errorf("module %q has a description or a caption that is too long", m.ID)
	}
	return nil
}

// validateScope checks what a data module was pointed at. The shape only:
// whether that board still exists is not decided here, because it can be
// deleted long after the page was composed, and the page has to survive it.
func (m Module) validateScope() error {
	if m.Scope == "" {
		return nil
	}
	if !m.Kind.takesScope() {
		return fmt.Errorf("module %q names a place and is not a module that shows one", m.ID)
	}
	if !isScope(m.Scope, false) {
		return fmt.Errorf("module %q names %q, which is not an organisation or a board", m.ID, m.Scope)
	}
	return nil
}

// footerOwner is what the foot's links are called in an error. No module can have it: ids are not empty words.
const footerOwner = "the footer"

func validateLinks(owner string, links []Link) error {
	if len(links) > maxLinks {
		return fmt.Errorf("%q has more than %d links", owner, maxLinks)
	}
	for i, l := range links {
		// A place of this page, and where to report, have a name of their own in the visitor's language.
		// The foot is under every page of the site, where there is no such place to go to.
		named := l.To == ToSection || l.To == ToBug || l.To == ToIdea
		if named && owner == footerOwner {
			return fmt.Errorf("link %d of the footer goes to a place only the front page has", i+1)
		}
		if runes(l.About) > maxLabel || (l.Icon != "" && !slices.Contains(Icons, l.Icon)) {
			return fmt.Errorf("link %d of %q has an icon or a line it cannot have", i+1, owner)
		}
		if (!named && strings.TrimSpace(l.Label) == "") || runes(l.Label) > maxLabel {
			return fmt.Errorf("link %d of %q needs a label of at most %d characters", i+1, owner, maxLabel)
		}
		switch l.To {
		case ToForm, ToBoard, ToRoadmap:
			// A form, a board and a roadmap are one board each: an
			// organisation is not a place any of them can open.
			if !isScope(l.Scope, true) || l.URL != "" {
				return fmt.Errorf("link %d of %q must name one board", i+1, owner)
			}
		case ToBug, ToIdea:
			if l.Scope != "" || l.URL != "" {
				return fmt.Errorf("link %d of %q names a place and goes to whichever there is", i+1, owner)
			}
		case ToSection:
			// Whether that section is still there is not decided here: it can be removed after the link was made.
			if strings.TrimSpace(l.Scope) == "" || len(l.Scope) > 64 || l.URL != "" {
				return fmt.Errorf("link %d of %q must name a section of the page", i+1, owner)
			}
		case ToURL:
			if l.Scope != "" || !isWebAddress(l.URL) {
				return fmt.Errorf("link %d of %q needs an http or https address", i+1, owner)
			}
		default:
			return fmt.Errorf("link %d of %q goes to %q", i+1, owner, l.To)
		}
	}
	return nil
}

func (s Settings) validate() error {
	for name, choice := range map[string]struct {
		value   string
		allowed []string
	}{
		"look": {s.Look, Looks}, "frame": {s.Frame, Frames}, "side": {s.Side, Sides},
		"radius": {s.Radius, Radii}, "cards": {s.Cards, CardKinds}, "density": {s.Density, Densities},
		"width": {s.Width, Widths}, "titles": {s.Titles, Titles}, "backdrop": {s.Backdrop, Backdrops}, "font": {s.Font, Fonts},
	} {
		if choice.value != "" && !slices.Contains(choice.allowed, choice.value) {
			return fmt.Errorf("the page has the %s %q", name, choice.value)
		}
	}
	if s.Accent != "" && !accentColour.MatchString(s.Accent) {
		return fmt.Errorf("the page accent %q is not a colour", s.Accent)
	}
	if runes(s.Title) > maxTitle {
		return fmt.Errorf("the page title is longer than %d characters", maxTitle)
	}
	if runes(s.Description) > maxDesc {
		return fmt.Errorf("the page description is longer than %d characters", maxDesc)
	}
	if s.ShareImage != "" && !imageName.MatchString(s.ShareImage) {
		return fmt.Errorf("the share image %q is not a stored picture", s.ShareImage)
	}
	if runes(s.FooterText) > maxSubtitle {
		return fmt.Errorf("the footer text is longer than %d characters", maxSubtitle)
	}
	return validateLinks(footerOwner, s.Footer)
}

// isWebAddress accepts an absolute http or https address and nothing else.
// Anything that reaches an href on a public page is refused unless it is
// exactly this: javascript:, data: and friends are how a link becomes a script.
func isWebAddress(v string) bool {
	if v == "" || len(v) > maxURL {
		return false
	}
	u, err := url.Parse(v)
	if err != nil {
		return false
	}
	return (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

// isScope is "org" or "org/board", and "org/board" alone when a board is needed.
func isScope(v string, boardOnly bool) bool {
	org, board, deeper := strings.Cut(v, "/")
	if boardOnly && !deeper {
		return false
	}
	return isSlug(org) && (!deeper || isSlug(board))
}

// isSlug is the shape of the slugs the rest of the product hands out.
func isSlug(v string) bool {
	if v == "" || len(v) > 64 {
		return false
	}
	for _, r := range v {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '-', r == '_':
		default:
			return false
		}
	}
	return true
}

// imageName is the address a stored picture is served at — what an upload
// answers with, and what a page keeps. Built from the one constant the server
// serves under, so the two cannot drift: a copy of that path here is a picture
// that uploads and then disappears the first time the page is read back.
var imageName = regexp.MustCompile(`^` + regexp.QuoteMeta(ImagePrefix) + `[0-9a-f]{32}\.(webp|jpg|png)$`)

func oneOf(v string, allowed ...string) bool {
	for _, a := range allowed {
		if v == a {
			return true
		}
	}
	return false
}

func runes(v string) int { return len([]rune(v)) }
