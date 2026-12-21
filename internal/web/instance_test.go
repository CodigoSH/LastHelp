package web

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"strings"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/account"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/landing"
)

// frontPage is the page as whoever is asking sees it.
func frontPage(t *testing.T, who *instance, query string) map[string]any {
	t.Helper()
	return decode(t, who.do(http.MethodGet, "/api/landing"+query, nil))
}

func bandIDs(body map[string]any) []string {
	var ids []string
	bands, _ := body["bands"].([]any)
	for _, b := range bands {
		m, _ := b.(map[string]any)
		ids = append(ids, m["id"].(string))
	}
	return ids
}

// words is a one-band page with one paragraph.
func words(body string) map[string]any {
	return map[string]any{"bands": []map[string]any{{
		"id": "b", "columns": "1",
		"cells": [][]map[string]any{{{"id": "t", "kind": "text", "body": body}}},
	}}}
}

// TestComposingTheFrontPage.
//
// The front page is the one screen a stranger sees, so the halves are checked
// together: that anybody may read it, that what the administrator saves is
// what a visitor is shown from then on, and that only an administrator may
// change it.
func TestComposingTheFrontPage(t *testing.T) {
	i := newInstance(t)
	i.claim()
	visitor := i.anonymous()

	// Before anybody composes anything, it is the default page, band by band.
	if got := strings.Join(bandIDs(frontPage(t, visitor, "")), " "); got != "top where activity how" {
		t.Fatalf("an untouched installation offered %q", got)
	}

	// Saved, it is what everybody sees — bands and the foot of the page alike.
	// There is no second copy to publish: the editor edits the page itself,
	// and leaving it changes nothing.
	page := words("<p>We read everything.</p>")
	page["settings"] = map[string]any{"footer_text": "Made in Lisbon", "footer_hide_credit": true}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("the administrator could not save the page: %d", got)
	}
	shown := frontPage(t, visitor, "")
	if got := strings.Join(bandIDs(shown), " "); got != "b" {
		t.Errorf("a visitor was not shown the saved page: %q", got)
	}
	foot, _ := shown["settings"].(map[string]any)
	if foot["footer_text"] != "Made in Lisbon" || foot["footer_hide_credit"] != true {
		t.Errorf("a visitor was not shown the saved foot of the page: %v", foot)
	}

	// A page nothing can draw is refused, and the page is left as it was.
	bad := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1",
		"cells": [][]map[string]any{{{"id": "x", "kind": "iframe"}}}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", bad)); got != http.StatusBadRequest {
		t.Errorf("a module nothing can draw was accepted: %d", got)
	}
	if got := strings.Join(bandIDs(frontPage(t, visitor, "")), " "); got != "b" {
		t.Errorf("a refused page changed the page: %q", got)
	}

	// A stranger cannot touch any of it; this one is stopped at the door.
	for _, call := range [][2]string{
		{http.MethodPut, "/api/landing"}, {http.MethodPost, "/api/landing/restore"},
	} {
		got := status(t, visitor.do(call[0], call[1], words("<p>x</p>")))
		if got != http.StatusUnauthorized && got != http.StatusForbidden {
			t.Errorf("a stranger reached %s %s: %d", call[0], call[1], got)
		}
	}

	// And neither can somebody who IS signed in and is not an administrator:
	// the front page belongs to whoever runs the server.
	accounts := account.Store{DB: i.db()}
	helper, err := accounts.Create("helper", "a good long passphrase", false, i.now())
	if err != nil {
		t.Fatal(err)
	}
	var boardID int64
	i.createOrg("codigosh")
	i.createRepo("codigosh", "lastboard")
	if err := i.db().QueryRow(`SELECT id FROM repository WHERE slug = 'lastboard'`).Scan(&boardID); err != nil {
		t.Fatal(err)
	}
	if err := accounts.Grant(helper.ID, authz.Repository(boardID, 0), authz.RoleCollaborator, i.now()); err != nil {
		t.Fatal(err)
	}
	helperClient := i.anonymous()
	_ = status(t, helperClient.do(http.MethodPost, "/api/session", map[string]string{
		"username": "helper", "password": "a good long passphrase",
	}))
	for _, call := range [][2]string{
		{http.MethodPut, "/api/landing"}, {http.MethodPost, "/api/landing/restore"},
	} {
		if got := status(t, helperClient.do(call[0], call[1], words("<p>x</p>"))); got != http.StatusForbidden {
			t.Errorf("a collaborator reached %s %s: %d", call[0], call[1], got)
		}
	}
	if got := strings.Join(bandIDs(frontPage(t, visitor, "")), " "); got != "b" {
		t.Errorf("a refused caller changed the page: %q", got)
	}
}

// TestRestoringTheDefaultStoresNoPage.
//
// The default page is read fresh, never stored, so a better one in a later
// release reaches everybody who never changed theirs. An operator who restores
// it is one of them again — and so is one who arranges their page back into
// exactly the default by hand.
func TestRestoringTheDefaultStoresNoPage(t *testing.T) {
	i := newInstance(t)
	i.claim()
	storedPage := func() string {
		var stored string
		if err := i.db().QueryRow(`SELECT value FROM settings WHERE key = 'landing_layout'`).Scan(&stored); err != nil {
			t.Fatal(err)
		}
		return stored
	}

	_ = status(t, i.do(http.MethodPut, "/api/landing", words("<p>Mine.</p>")))
	if storedPage() == "" {
		t.Fatal("a page of the operator's own was not stored")
	}
	if got := status(t, i.do(http.MethodPost, "/api/landing/restore", nil)); got != http.StatusOK {
		t.Fatalf("restoring the default: %d", got)
	}
	if stored := storedPage(); stored != "" {
		t.Errorf("the default page was stored as a page: %.60s", stored)
	}
	if got := strings.Join(bandIDs(frontPage(t, i.anonymous(), "")), " "); got != "top where activity how" {
		t.Errorf("after restoring, a visitor sees %q", got)
	}

	_ = status(t, i.do(http.MethodPut, "/api/landing", words("<p>Mine again.</p>")))
	_ = status(t, i.do(http.MethodPost, "/api/landing/restore", nil))
	def := frontPage(t, i, "")
	if got := status(t, i.do(http.MethodPut, "/api/landing", map[string]any{"bands": def["bands"], "settings": def["settings"]})); got != http.StatusOK {
		t.Fatalf("saving the default by hand: %d", got)
	}
	if stored := storedPage(); stored != "" {
		t.Errorf("the default, saved by hand, was stored as a page: %.60s", stored)
	}
}

// TestAReportsModuleShowsWhatItIsAskedFor.
//
// Proved here rather than in the browser pass: that journey reaches the front
// page with one published idea and no published bug, so a list looks identical
// whether it filters or not.
func TestAReportsModuleShowsWhatItIsAskedFor(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")

	idea, _ := i.submit("acme", "atlas", "idea", "dark mode for the dashboard")
	planned, _ := i.submit("acme", "atlas", "idea", "export to csv")
	bug, _ := i.submit("acme", "atlas", "bug", "the sidebar forgets its width")
	for _, id := range []string{idea, planned, bug} {
		if got := status(t, i.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
			t.Fatalf("publishing %s: %d", id, got)
		}
	}
	if got := status(t, i.do(http.MethodPost, "/api/items/"+planned+"/status", map[string]string{"status": "planned"})); got != http.StatusOK {
		t.Fatalf("planning: %d", got)
	}
	if got := status(t, i.do(http.MethodPost, "/api/items/"+bug+"/status", map[string]string{"status": "closed"})); got != http.StatusOK {
		t.Fatalf("closing: %d", got)
	}

	list := func(id, show string) map[string]any {
		return map[string]any{"id": id, "kind": "reports", "show": show}
	}
	composed := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1-1-1-1",
		"cells": [][]map[string]any{
			{list("voted", "most_voted")}, {list("done", "recently_done")},
			{list("latest", "latest")}, {list("planned", "planned")},
		}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", composed)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}

	content, _ := frontPage(t, i.anonymous(), "")["content"].(map[string]any)
	titles := func(id string) string {
		rows, _ := content[id].([]any)
		var out []string
		for _, r := range rows {
			m, _ := r.(map[string]any)
			out = append(out, m["title"].(string))
		}
		return strings.Join(out, ", ")
	}
	if got := titles("voted"); strings.Contains(got, "sidebar") || got == "" {
		t.Errorf("most voted carried %q: ideas only", got)
	}
	if got := titles("done"); got != "the sidebar forgets its width" {
		t.Errorf("recently resolved carried %q", got)
	}
	if got := titles("planned"); got != "export to csv" {
		t.Errorf("planned carried %q", got)
	}
	if got := titles("latest"); strings.Count(got, ",") != 2 {
		t.Errorf("latest carried %q, want all three", got)
	}
}

// TestAStrangerIsHandedThePageAndNothingElse.
//
// The board list travels with the page for whoever is going to compose it, and
// for nobody else: it is the picker in the editor, not something a visitor has
// any use for.
func TestAStrangerIsHandedThePageAndNothingElse(t *testing.T) {
	i := newInstance(t)
	i.claim()
	body := frontPage(t, i.anonymous(), "")
	if _, carried := body["boards"]; carried {
		t.Errorf("a stranger was handed the board list: %v", body["boards"])
	}
	if _, carried := body["share_ready"]; carried {
		t.Errorf("a stranger was handed the editor's settings")
	}
}

// TestAPictureThePageUsesIsKept.
//
// A picture the page shows may not be swept; one nothing uses any more is.
func TestAPictureThePageUsesIsKept(t *testing.T) {
	i := newInstance(t)
	i.claim()
	// A real one-pixel WebP: the store reads the header now, so a file that
	// only begins like one is refused, as it should be.
	webp, _ := base64.StdEncoding.DecodeString("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")
	name, err := landing.StoreImage(i.db(), webp, i.now())
	if err != nil {
		t.Fatal(err)
	}
	withPicture := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1",
		"cells": [][]map[string]any{{{"id": "p", "kind": "image", "image": name, "alt": "The dashboard"}}}}}}
	stored := func() int {
		var n int
		_ = i.db().QueryRow(`SELECT count(*) FROM landing_image`).Scan(&n)
		return n
	}

	if got := status(t, i.do(http.MethodPut, "/api/landing", withPicture)); got != http.StatusOK {
		t.Fatalf("saving a page with a picture %q: %d", name, got)
	}
	if stored() != 1 {
		t.Fatal("a picture the page shows was swept")
	}
	_ = status(t, i.do(http.MethodPut, "/api/landing", words("<p>No picture.</p>")))
	if stored() != 0 {
		t.Error("a picture no page uses was kept")
	}
}

// TestAPictureFromSafariReachesTheFrontPage.
//
// Safari asked for WebP hands back a PNG without saying so, and the browser
// then sends a JPEG. When the front page took WebP only, every picture an
// operator on a Mac or an iPhone added was refused. This walks that path from
// the upload to the page that shows it.
func TestAPictureFromSafariReachesTheFrontPage(t *testing.T) {
	i := newInstance(t)
	i.claim()

	var photo bytes.Buffer
	if err := jpeg.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 32, 24)), nil); err != nil {
		t.Fatal(err)
	}
	resp := i.doBytes(http.MethodPost, "/api/landing/images", photo.Bytes())
	body := decode(t, resp)
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("a JPEG was refused: %d %v", resp.StatusCode, body)
	}
	name, _ := body["url"].(string)
	if !strings.HasSuffix(name, ".jpg") {
		t.Errorf("a JPEG was named %q; the name is what the page links to", name)
	}

	served := i.anonymous().do(http.MethodGet, name, nil)
	_ = served.Body.Close()
	if served.StatusCode != http.StatusOK || served.Header.Get("Content-Type") != "image/jpeg" {
		t.Errorf("serving it answered %d %q", served.StatusCode, served.Header.Get("Content-Type"))
	}

	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1",
		"cells": [][]map[string]any{{{"id": "p", "kind": "image", "image": name, "alt": "A screen"}}}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Errorf("a page showing the JPEG was refused: %d", got)
	}

	fake := i.doBytes(http.MethodPost, "/api/landing/images", []byte("RIFF\x00\x00\x00\x00WEBPVP8 junk"))
	_ = fake.Body.Close()
	if fake.StatusCode != http.StatusBadRequest {
		t.Errorf("a file that only begins like a WebP was taken: %d", fake.StatusCode)
	}
}

// TestTheFrontPageSearchFindsWhatIsPublished.
//
// A visitor finds a report before writing it again — and only a published one:
// the front page must never be where something unreviewed appears.
func TestTheFrontPageSearchFindsWhatIsPublished(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	shown, _ := i.submit("acme", "atlas", "idea", "dark mode for the dashboard")
	_, _ = i.submit("acme", "atlas", "idea", "dark mode for the editor, still waiting")
	if got := status(t, i.do(http.MethodPost, "/api/items/"+shown+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
		t.Fatalf("publishing: %d", got)
	}

	body := decode(t, i.anonymous().do(http.MethodGet, "/api/search?q=dar", nil))
	items, _ := body["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("the search found %d reports, want the one published: %v", len(items), items)
	}
	if hit, _ := items[0].(map[string]any); hit["public_id"] != shown || hit["board"] != "atlas" {
		t.Errorf("the search found %v", hit)
	}
	if boards, _ := body["boards"].([]any); len(boards) != 1 {
		t.Errorf("the search did not say where a new report goes: %v", body["boards"])
	}

	// One character asks nothing — and "d" would match: the last word is read
	// as the start of one, so this answers only because of the minimum.
	short := decode(t, i.anonymous().do(http.MethodGet, "/api/search?q=d", nil))
	if items, _ := short["items"].([]any); len(items) != 0 {
		t.Errorf("one character searched: %v", items)
	}
}

// TestThePageHeadCarriesThePageSettings.
//
// A link preview is built by a program that never runs the page's script, so
// the title and description have to be in the HTML the server sends — and the
// operator's words go into attributes, so a quote must not end one.
func TestThePageHeadCarriesThePageSettings(t *testing.T) {
	i := newInstance(t)
	i.claim()

	shell := func() string {
		t.Helper()
		resp := i.anonymous().do(http.MethodGet, "/", nil)
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return string(body)
	}

	// Nothing chosen: the installation's own name.
	if got := shell(); !strings.Contains(got, "<title>LastHelp</title>") || strings.Contains(got, `name="description"`) {
		t.Fatalf("an untouched installation's head:\n%s", got)
	}

	page := frontPage(t, i, "")
	page["settings"] = map[string]any{"title": `Acme "support"`, "description": "Bugs & ideas <here>"}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}
	got := shell()
	for _, want := range []string{
		"<title>Acme &#34;support&#34;</title>",
		`<meta property="og:title" content="Acme &#34;support&#34;" />`,
		`<meta name="description" content="Bugs &amp; ideas &lt;here&gt;" />`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the head lacks %s:\n%s", want, got)
		}
	}
	if strings.Contains(got, "og:image") {
		t.Errorf("a picture was announced with no picture and no public address")
	}
}

// TestTheAppCanBeInstalled: the manifest and the icons it names are served,
// publicly and with their proper types — a phone asks for them before anybody
// has signed in.
func TestTheAppCanBeInstalled(t *testing.T) {
	i := newInstance(t).anonymous()
	for path, want := range map[string]string{
		"/manifest.webmanifest":  "application/manifest+json",
		"/icon-192.png":          "image/png",
		"/icon-512.png":          "image/png",
		"/icon-maskable-512.png": "image/png",
		"/apple-touch-icon.png":  "image/png",
	} {
		resp := i.do(http.MethodGet, path, nil)
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != want {
			t.Errorf("%s: %d %q, want 200 %q", path, resp.StatusCode, resp.Header.Get("Content-Type"), want)
		}
	}
	resp := i.do(http.MethodGet, "/", nil)
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !strings.Contains(string(body), `<link rel="manifest" href="/manifest.webmanifest" />`) {
		t.Error("the page does not name its manifest, so no browser offers to install it")
	}
}

// TestAListOfTheFrontPageOpensWhole.
//
// "More" on a list opens the whole of it: searched, narrowed to a project and read a page at a time. It is named by
// its module, so it can only show what the operator pointed the module at and what this visitor may read.
func TestAListOfTheFrontPageOpensWhole(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	i.createRepo("acme", "orbit")

	publish := func(org, repo, kind, title string) string {
		id, _ := i.submit(org, repo, kind, title)
		if got := status(t, i.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
			t.Fatalf("publishing %s: %d", title, got)
		}
		return id
	}
	for n := 0; n < 7; n++ {
		publish("acme", "atlas", "idea", "atlas idea number "+strings.Repeat("x", n+1))
	}
	publish("acme", "orbit", "idea", "orbit dark mode")
	crash := publish("acme", "orbit", "bug", "orbit crash")
	if got := status(t, i.do(http.MethodPost, "/api/items/"+crash+"/status", map[string]string{"status": "closed"})); got != http.StatusOK {
		t.Fatalf("closing: %d", got)
	}

	list := func(id, show, scope string) map[string]any {
		return map[string]any{"id": id, "kind": "reports", "show": show, "scope": scope}
	}
	composed := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1-1-1",
		"cells": [][]map[string]any{{list("voted", "most_voted", "")}, {list("atlas-only", "latest", "acme/atlas")}, {list("resolved", "recently_done", "")}}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", composed)); got != http.StatusOK {
		t.Fatalf("saving the page: %d", got)
	}

	ask := func(id, query string) map[string]any {
		return decode(t, i.anonymous().do(http.MethodGet, "/api/landing/lists/"+id+query, nil))
	}
	count := func(body map[string]any) int { rows, _ := body["items"].([]any); return len(rows) }

	// The whole of it, not the five the module shows, and the total says how many there are.
	whole := ask("voted", "")
	if got := count(whole); got != 8 {
		t.Errorf("the whole list carried %d rows, want the 8 ideas", got)
	}
	if whole["total"].(float64) != 8 {
		t.Errorf("total = %v, want 8", whole["total"])
	}
	// A page at a time.
	if got := count(ask("voted", "?limit=3")); got != 3 {
		t.Errorf("limit=3 carried %d", got)
	}
	if got := count(ask("voted", "?limit=3&offset=6")); got != 2 {
		t.Errorf("the last page carried %d, want the 2 left", got)
	}
	// A project narrows it; the search finds by the beginning of a word.
	if got := count(ask("voted", "?board=acme/orbit")); got != 1 {
		t.Errorf("narrowed to orbit: %d rows, want 1", got)
	}
	if got := count(ask("voted", "?q=dar")); got != 1 {
		t.Errorf("a search for dar: %d rows, want 1", got)
	}
	// A list of ideas does not turn into bugs because the address says so.
	if got := count(ask("voted", "?kind=bug")); got != 8 {
		t.Errorf("kind=bug changed an ideas list: %d rows", got)
	}
	// Where the module was pointed is where the list stays, whatever project the address names.
	scoped := ask("atlas-only", "?board=acme/orbit")
	if got := count(scoped); got != 0 {
		t.Errorf("a list scoped to atlas gave %d rows of another project", got)
	}
	if got := len(scoped["projects"].([]any)); got != 1 {
		t.Errorf("a list scoped to atlas offered %d projects", got)
	}
	// What is not a list of reports on the page is not found.
	for _, id := range []string{"nothing", ""} {
		if got := status(t, i.anonymous().do(http.MethodGet, "/api/landing/lists/"+id, nil)); got != http.StatusNotFound {
			t.Errorf("list %q answered %d, want 404", id, got)
		}
	}

	// By project: a column each with its own total and first rows, and none for a project with nothing to show.
	grouped := ask("voted", "?groups=1&limit=3")
	cols, _ := grouped["groups"].([]any)
	if len(cols) != 2 {
		t.Fatalf("grouped by project: %d columns, want atlas and orbit", len(cols))
	}
	first := cols[0].(map[string]any)
	// The biggest column leads, which is atlas with 7 against orbit's 1.
	if first["slug"] != "atlas" || first["total"].(float64) != 7 || len(first["items"].([]any)) != 3 {
		t.Errorf("atlas column = %v, want 7 in all and 3 rows", first)
	}
	if grouped["total"].(float64) != 8 {
		t.Errorf("the columns add up to %v, want 8", grouped["total"])
	}
	if got := len(ask("voted", "?groups=1&q=dar")["groups"].([]any)); got != 1 {
		t.Errorf("a search left %d columns, want only the one with an answer", got)
	}
	// A state narrows within the list; the order is the list's own until one is asked for.
	if got := count(ask("voted", "?status=planned")); got != 0 {
		t.Errorf("status=planned gave %d rows, none is planned", got)
	}
	if got := ask("resolved", "?status=closed")["total"]; got != float64(1) {
		t.Errorf("status=closed on the resolved list gave %v rows, want the 1 closed", got)
	}
	if got := ask("resolved", "?status=new")["total"]; got != float64(0) {
		t.Errorf("a state the list cannot hold gave %v rows, want none", got)
	}
	if got := ask("voted", "")["sort"]; got != "votes" {
		t.Errorf("a list of the most voted is ordered by %v", got)
	}
	if got := ask("atlas-only", "")["sort"]; got != "new" {
		t.Errorf("a list of the latest is ordered by %v", got)
	}
	if got := ask("voted", "?sort=new")["sort"]; got != "new" {
		t.Errorf("sort=new answered %v", got)
	}
}

// TestAListOfTheFrontPageDoesWhatItsOperatorChose.
//
// The rows asked for are the rows delivered, up to what the editor offers (they were capped at eight while the editor
// allowed twenty), and a list that was never given a number shows five.
func TestAListOfTheFrontPageDoesWhatItsOperatorChose(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	for n := 0; n < 14; n++ {
		id, _ := i.submit("acme", "atlas", "idea", "idea number "+strings.Repeat("x", n+1))
		if got := status(t, i.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
			t.Fatalf("publishing: %d", got)
		}
	}
	bug, _ := i.submit("acme", "atlas", "bug", "the one bug")
	_ = status(t, i.do(http.MethodPost, "/api/items/"+bug+"/moderation", map[string]string{"state": "published"}))

	m := func(id string, extra map[string]any) map[string]any {
		out := map[string]any{"id": id, "kind": "reports", "show": "latest"}
		for k, v := range extra {
			out[k] = v
		}
		return out
	}
	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1-1-1-1",
		"cells": [][]map[string]any{
			{m("twelve", map[string]any{"rows": 12})},
			{m("unsaid", nil)},
			{m("bugs", map[string]any{"type": "bug", "rows": 5})},
			{m("voted", map[string]any{"sort": "votes", "rows": 3})},
		}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving: %d", got)
	}
	content, _ := frontPage(t, i.anonymous(), "")["content"].(map[string]any)
	n := func(id string) int { rows, _ := content[id].([]any); return len(rows) }
	if got := n("twelve"); got != 12 {
		t.Errorf("rows=12 delivered %d", got)
	}
	if got := n("unsaid"); got != 5 {
		t.Errorf("a list never given a number delivered %d, want 5", got)
	}
	if got := n("bugs"); got != 1 {
		t.Errorf("type=bug delivered %d, want the one bug", got)
	}
	if got := n("voted"); got != 3 {
		t.Errorf("rows=3 delivered %d", got)
	}
}

// TestAListOfProjectsShowsTheFirstOfEachOrganisationAndOpensOntoAllOfThem.
//
// An organisation with dozens of projects must not fill the front page: the module keeps the first few of each and
// says how many each has, and the page it opens onto holds every one, found by name.
func TestAListOfProjectsShowsTheFirstOfEachOrganisationAndOpensOntoAllOfThem(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createOrg("beta")
	for n := 0; n < 9; n++ {
		i.createRepo("acme", "acme-"+strings.Repeat("a", n+1))
	}
	i.createRepo("beta", "solo")
	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "1",
		"cells": [][]map[string]any{{{"id": "where", "kind": "boards", "rows": 4}}}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving: %d", got)
	}
	rows, _ := frontPage(t, i.anonymous(), "")["content"].(map[string]any)["where"].([]any)
	perOrg := map[string]int{}
	for _, r := range rows {
		row := r.(map[string]any)
		perOrg[row["org"].(string)]++
		if org := row["org"].(string); org == "acme" && row["org_total"] != float64(9) {
			t.Errorf("acme says it has %v projects, want 9", row["org_total"])
		}
	}
	if perOrg["acme"] != 4 || perOrg["beta"] != 1 {
		t.Errorf("projects kept per organisation: %v, want 4 of acme and the 1 of beta", perOrg)
	}

	all := decode(t, i.anonymous().do(http.MethodGet, "/api/landing/lists/where", nil))
	if all["kind"] != "boards" || len(all["projects"].([]any)) != 10 {
		t.Errorf("the page behind More holds %v, want all 10 projects", all["projects"])
	}
	found := decode(t, i.anonymous().do(http.MethodGet, "/api/landing/lists/where?q=SOLO", nil))
	if got := len(found["projects"].([]any)); got != 1 {
		t.Errorf("searching a name found %d, want 1", got)
	}
}

// TestThePageAnswersForOneProjectWhenItIsChosen: the lists narrow, the list of projects does not, and a project that is
// not there changes nothing. With it, what the newer modules are drawn from: how far along each project is, the first
// rows left out, and the opening of a report told in full.
func TestThePageAnswersForOneProjectWhenItIsChosen(t *testing.T) {
	i := newInstance(t)
	i.claim()
	i.createOrg("acme")
	i.createRepo("acme", "atlas")
	i.createRepo("acme", "orbit")
	for n, board := range []string{"atlas", "atlas", "atlas", "orbit"} {
		id, _ := i.submit("acme", board, "idea", "idea "+strings.Repeat("x", n+1))
		if got := status(t, i.do(http.MethodPost, "/api/items/"+id+"/moderation", map[string]string{"state": "published"})); got != http.StatusOK {
			t.Fatalf("publishing: %d", got)
		}
		if n == 0 {
			if got := status(t, i.do(http.MethodPost, "/api/items/"+id+"/status", map[string]string{"status": "planned"})); got != http.StatusOK {
				t.Fatalf("planning: %d", got)
			}
		}
	}
	page := map[string]any{"bands": []map[string]any{{"id": "b", "columns": "mosaic", "cells": [][]map[string]any{{
		{"id": "all", "kind": "boards", "variant": "filter"},
		{"id": "latest", "kind": "reports", "show": "latest", "variant": "featured"},
		{"id": "rest", "kind": "reports", "show": "latest", "skip": 1},
		{"id": "road", "kind": "roadmap", "variant": "board"},
		{"id": "count", "kind": "statistics", "variant": "progress"},
	}}}}}
	if got := status(t, i.do(http.MethodPut, "/api/landing", page)); got != http.StatusOK {
		t.Fatalf("saving: %d", got)
	}
	read := func(query string) (map[string]any, func(string) []any) {
		body := frontPage(t, i.anonymous(), query)
		content, _ := body["content"].(map[string]any)
		return body, func(id string) []any { rows, _ := content[id].([]any); return rows }
	}

	body, rows := read("")
	if len(rows("latest")) != 4 || len(rows("rest")) != 3 {
		t.Errorf("latest %d and the rest %d, want 4 and 3", len(rows("latest")), len(rows("rest")))
	}
	if _, ok := rows("latest")[0].(map[string]any)["excerpt"].(string); !ok {
		t.Error("a report told in full has no opening")
	}
	if _, ok := rows("rest")[0].(map[string]any)["excerpt"]; ok {
		t.Error("an ordinary list carries what each report says")
	}
	content := body["content"].(map[string]any)
	standing := content["count"].(map[string]any)["standing"].(map[string]any)
	if standing["new"] != float64(3) || standing["planned"] != float64(1) {
		t.Errorf("standing = %v, want 3 new and 1 planned", standing)
	}
	if open := content["road"].(map[string]any)["open"].([]any); len(open) != 3 {
		t.Errorf("the board opens with %d reports, want the 3 nobody has planned", len(open))
	}

	body, rows = read("?project=acme/orbit")
	if len(rows("latest")) != 1 || len(rows("all")) != 2 || body["project"] != "acme/orbit" {
		t.Errorf("one project: %d reports, %d projects, chosen %v", len(rows("latest")), len(rows("all")), body["project"])
	}
	for _, query := range []string{"?project=acme/gone", "?project=acme"} {
		if body, rows = read(query); len(rows("latest")) != 4 || body["project"] != nil {
			t.Errorf("%s narrowed the page to %d reports", query, len(rows("latest")))
		}
	}
}

func TestTheOpeningOfAReportIsOneParagraphCutAtAWord(t *testing.T) {
	if got := opening("  one\n\ntwo   three "); got != "one two three" {
		t.Errorf("opening = %q", got)
	}
	long := opening(strings.Repeat("palabra ", 100))
	if n := len([]rune(long)); n > excerptRunes+1 || !strings.HasSuffix(long, "palabra…") {
		t.Errorf("a long one is %d runes and ends %q", n, long[len(long)-12:])
	}
	if got := []rune(opening(strings.Repeat("字", 900))); len(got) != excerptRunes+1 {
		t.Errorf("a text without spaces is cut at %d runes", len(got))
	}
}
