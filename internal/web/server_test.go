package web

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/session"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/config"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/password"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// instance is a whole server on a real socket with its own database, which is
// the only way to check the things that only exist at this level: cookies,
// headers, and whether a route is actually behind the door.
type instance struct {
	t        *testing.T
	server   *httptest.Server
	client   *http.Client
	dbHandle *sql.DB
	clock    func() time.Time
	tick     *testClock
	// password is what this browser's person would type when asked again.
	password string
}

// testClock is the one source of time in these tests. Real sleeps would make
// the suite slower than everything else in the repository put together.
type testClock struct {
	mu sync.Mutex
	at time.Time
}

func (c *testClock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.at
}

func (c *testClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.at = c.at.Add(d)
}

func newInstance(t *testing.T) *instance {
	t.Helper()
	return newInstanceWith(t, nil)
}

// newInstanceWith is newInstance with the configuration changed first, for the
// tests of a setting that is off by default.
func newInstanceWith(t *testing.T, change func(*config.Config)) *instance {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "test.db")
	db, err := database.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	// A key file per test, in the same temporary directory as the database,
	// which is exactly where it lives in a real installation.
	// DBFile as well as the key file: the About screen stats it to report how
	// large the database has grown, and a harness that leaves it empty is a
	// harness where that screen is tested against a path that does not exist.
	cfg := config.Config{
		DBFile:  dbPath,
		KeyFile: filepath.Join(filepath.Dir(dbPath), "test.key"),
	}
	if change != nil {
		change(&cfg)
	}
	srv, err := New(cfg, db)
	if err != nil {
		t.Fatal(err)
	}

	// A clock the test moves. The form token refuses a submission that arrives
	// faster than a person types, so a test that submits instantly has to be
	// able to say that three seconds passed rather than sleep for them.
	clock := &testClock{at: time.Unix(1_700_000_000, 0)}
	srv.Clock = clock.now

	httpSrv := httptest.NewServer(srv)
	t.Cleanup(httpSrv.Close)

	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &instance{
		t:        t,
		server:   httpSrv,
		client:   &http.Client{Jar: jar},
		dbHandle: db,
		clock:    srv.now,
		tick:     clock,
	}
}

// db and now let a test set up state the API has no route for yet — granting
// somebody a role, for instance — without reaching for a second database
// connection with its own view of the file.
func (i *instance) db() *sql.DB    { return i.dbHandle }
func (i *instance) now() time.Time { return i.clock() }

// do sends a request the way the page would: same-origin, with the CSRF token
// echoed back from the cookie.
func (i *instance) do(method, path string, body any) *http.Response {
	i.t.Helper()

	var payload []byte
	if body != nil {
		var err error
		payload, err = json.Marshal(body)
		if err != nil {
			i.t.Fatal(err)
		}
	}

	req, err := http.NewRequest(method, i.server.URL+path, bytes.NewReader(payload))
	if err != nil {
		i.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	if token := i.csrf(); token != "" {
		req.Header.Set(middleware.CSRFHeader, token)
	}
	if i.password != "" {
		req.Header.Set(PasswordHeader, url.PathEscape(i.password))
	}

	resp, err := i.client.Do(req)
	if err != nil {
		i.t.Fatal(err)
	}
	return resp
}

// doBytes sends a body as it is, the way the page sends a picture.
func (i *instance) doBytes(method, path string, body []byte) *http.Response {
	i.t.Helper()
	req, err := http.NewRequest(method, i.server.URL+path, bytes.NewReader(body))
	if err != nil {
		i.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	if token := i.csrf(); token != "" {
		req.Header.Set(middleware.CSRFHeader, token)
	}
	resp, err := i.client.Do(req)
	if err != nil {
		i.t.Fatal(err)
	}
	return resp
}

func (i *instance) csrf() string {
	u, _ := http.NewRequest(http.MethodGet, i.server.URL, nil)
	for _, c := range i.client.Jar.Cookies(u.URL) {
		if c.Name == middleware.CSRFCookie {
			return c.Value
		}
	}
	// The first request has no cookie yet; a GET is what mints one.
	resp, err := i.client.Get(i.server.URL + "/api/status")
	if err != nil {
		i.t.Fatal(err)
	}
	_ = resp.Body.Close()
	for _, c := range i.client.Jar.Cookies(u.URL) {
		if c.Name == middleware.CSRFCookie {
			return c.Value
		}
	}
	return ""
}

// ownerPassword is the passphrase of the administrator every test makes.
const ownerPassword = "a good long passphrase"

// ownerHash is that passphrase hashed, once for the whole run. Hashing is Argon2id, which is most
// of what these tests cost — 84 % of their CPU, measured — and a hundred of them need an
// administrator to exist and be signed in, not the route that makes one.
var ownerHash = sync.OnceValues(func() (string, error) { return password.Hash(ownerPassword) })

// claim makes the first administrator, "owner", and signs this client in as them: the account and
// the session /api/setup makes, written straight into the database with a hash made once.
//
// The route has tests of its own (claimThroughTheRoute, and the ones about its refusals), and the
// hash is the one a real sign-in checks, so every test that signs in afterwards still proves it.
func (i *instance) claim() {
	i.t.Helper()
	i.password = ownerPassword
	hash, err := ownerHash()
	if err != nil {
		i.t.Fatal(err)
	}
	res, err := i.db().Exec(`INSERT INTO app_user (username, password_hash, is_administrator, created_at)
		VALUES (?, ?, 1, ?)`, "owner", hash, i.now().Unix())
	if err != nil {
		i.t.Fatal(err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		i.t.Fatal(err)
	}
	token, err := session.Store{DB: i.db()}.Create(id, i.now(), session.DefaultTTL, session.Device{})
	if err != nil {
		i.t.Fatal(err)
	}
	u, err := url.Parse(i.server.URL)
	if err != nil {
		i.t.Fatal(err)
	}
	i.client.Jar.SetCookies(u, []*http.Cookie{{Name: middleware.SessionCookie, Value: token, Path: "/"}})
}

// claimThroughTheRoute is claim as a visitor does it: the setup route, with its hashing.
func (i *instance) claimThroughTheRoute() {
	i.t.Helper()
	i.password = ownerPassword
	resp := i.do(http.MethodPost, "/api/setup", map[string]string{
		"username": "owner", "password": ownerPassword,
	})
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusCreated {
		i.t.Fatalf("setup returned %d", resp.StatusCode)
	}
}

// What the setup route makes is an administrator who is signed in, and the account's password is the
// one they typed.
func TestSetupMakesTheAdministratorAndSignsThemIn(t *testing.T) {
	i := newInstance(t)
	i.claimThroughTheRoute()

	me := decode(t, i.do(http.MethodGet, "/api/me", nil))
	if me["username"] != "owner" {
		t.Errorf("after setup the account is %v, want owner", me["username"])
	}
	if got := status(t, i.anonymous().do(http.MethodPost, "/api/session", map[string]string{
		"username": "owner", "password": ownerPassword,
	})); got != http.StatusOK {
		t.Errorf("the password typed at setup does not sign in: %d", got)
	}
}

func decode(t *testing.T, resp *http.Response) map[string]any {
	t.Helper()
	defer func() { _ = resp.Body.Close() }()
	var out map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatalf("decoding the response: %v", err)
	}
	return out
}

func TestAFreshInstanceAsksToBeSetUp(t *testing.T) {
	i := newInstance(t)

	resp, err := i.client.Get(i.server.URL + "/api/status")
	if err != nil {
		t.Fatal(err)
	}
	if got := decode(t, resp)["needs_setup"]; got != true {
		t.Errorf("needs_setup is %v on a fresh instance", got)
	}

	i.claim()

	resp, err = i.client.Get(i.server.URL + "/api/status")
	if err != nil {
		t.Fatal(err)
	}
	if got := decode(t, resp)["needs_setup"]; got != false {
		t.Errorf("needs_setup is %v after setup", got)
	}
}

// TestSetupCanOnlyHappenOnce.
//
// Without this, anybody who finds the instance before its owner does becomes
// its administrator.
func TestSetupCanOnlyHappenOnce(t *testing.T) {
	i := newInstance(t)
	i.claim()

	resp := i.do(http.MethodPost, "/api/setup", map[string]string{
		"username": "someone", "password": "another long passphrase",
	})
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a second setup returned %d, want 403", resp.StatusCode)
	}
}

// TestThePrivateRoutesAreActuallyPrivate.
//
// Being wrapped in RequireActor is the only thing that protects a route, and
// this is that claim checked from outside rather than read in the routing table.
func TestThePrivateRoutesAreActuallyPrivate(t *testing.T) {
	i := newInstance(t)
	i.claim()

	// A client with no cookies at all.
	stranger := &http.Client{}
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "/api/me"},
		{http.MethodDelete, "/api/session"},
	} {
		req, err := http.NewRequest(route.method, i.server.URL+route.path, nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		resp, err := stranger.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()

		// 401 for the GET; the DELETE is refused earlier, by CSRF, which is
		// also a refusal. What must never happen is 2xx.
		if resp.StatusCode < 400 {
			t.Errorf("%s %s answered %d to somebody with no session",
				route.method, route.path, resp.StatusCode)
		}
	}
}

func TestSigningInAndOut(t *testing.T) {
	i := newInstance(t)
	i.claim()

	// Setup already signed us in.
	resp := i.do(http.MethodGet, "/api/me", nil)
	me := decode(t, resp)
	if me["admin"] != true {
		t.Fatalf("the first account is not an administrator: %v", me)
	}

	resp = i.do(http.MethodDelete, "/api/session", nil)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("signing out returned %d", resp.StatusCode)
	}

	resp = i.do(http.MethodGet, "/api/me", nil)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("still signed in after signing out: %d", resp.StatusCode)
	}

	resp = i.do(http.MethodPost, "/api/session", map[string]string{
		"username": "owner", "password": "a good long passphrase",
	})
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("signing back in returned %d", resp.StatusCode)
	}
}

func TestAWrongPasswordAndAnUnknownAddressAnswerTheSame(t *testing.T) {
	i := newInstance(t)
	i.claim()

	wrong := i.do(http.MethodPost, "/api/session", map[string]string{
		"username": "owner", "password": "not the passphrase",
	})
	unknown := i.do(http.MethodPost, "/api/session", map[string]string{
		"username": "nobody", "password": "not the passphrase",
	})

	wrongBody := decode(t, wrong)
	unknownBody := decode(t, unknown)
	if wrong.StatusCode != unknown.StatusCode || wrongBody["error"] != unknownBody["error"] {
		t.Errorf("the two answers differ: %d/%v vs %d/%v — that difference tells somebody which addresses have accounts",
			wrong.StatusCode, wrongBody, unknown.StatusCode, unknownBody)
	}
}

// TestAWriteWithoutTheCSRFTokenIsRefused.
//
// The cookie rides along on any request the browser makes. The header does not:
// only a page on this origin can read the token and echo it back.
func TestAWriteWithoutTheCSRFTokenIsRefused(t *testing.T) {
	i := newInstance(t)
	i.claim()

	req, err := http.NewRequest(http.MethodDelete, i.server.URL+"/api/session", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Sec-Fetch-Site", "same-origin") // the header is what is missing
	resp, err := i.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a write with the session cookie but no CSRF token returned %d, want 403", resp.StatusCode)
	}
}

// TestAWriteFromAnotherSiteIsRefusedBeforeAnythingElse.
//
// Sec-Fetch-Site is written by the browser and a page cannot forge it, so a
// cross-site write is refused before any token is even looked at.
func TestAWriteFromAnotherSiteIsRefusedBeforeAnythingElse(t *testing.T) {
	i := newInstance(t)
	i.claim()

	req, err := http.NewRequest(http.MethodDelete, i.server.URL+"/api/session", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.Header.Set(middleware.CSRFHeader, i.csrf()) // even with a valid token
	resp, err := i.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a cross-site write returned %d, want 403", resp.StatusCode)
	}
}

func TestTheSessionCookieIsNotReadableByScripts(t *testing.T) {
	i := newInstance(t)
	i.claim()

	resp := i.do(http.MethodPost, "/api/session", map[string]string{
		"username": "owner", "password": "a good long passphrase",
	})
	defer func() { _ = resp.Body.Close() }()

	for _, c := range resp.Cookies() {
		if c.Name != middleware.SessionCookie {
			continue
		}
		if !c.HttpOnly {
			t.Error("the session cookie is not HttpOnly: any injected script can read it")
		}
		if c.SameSite != http.SameSiteLaxMode && c.SameSite != http.SameSiteStrictMode {
			t.Errorf("the session cookie has SameSite %v: it would ride along on cross-site requests", c.SameSite)
		}
		return
	}
	t.Fatal("no session cookie was set")
}

// TestAShortPasswordIsRefused keeps the floor from quietly disappearing.
func TestAShortPasswordIsRefused(t *testing.T) {
	i := newInstance(t)
	resp := i.do(http.MethodPost, "/api/setup", map[string]string{
		"username": "owner", "password": "short",
	})
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("a five-character password was accepted with %d", resp.StatusCode)
	}
}

// TestAnUnknownAPIPathIs404AndNotTheApplicationShell.
//
// The static handler falls through to index.html so the frontend can route
// client-side. If that fall-through covered /api/ too, every unknown API path
// would answer 200 with the shell — which is how this house once served the
// application to people with no session at all.
func TestAnUnknownAPIPathIs404AndNotTheApplicationShell(t *testing.T) {
	i := newInstance(t)

	resp, err := i.client.Get(i.server.URL + "/api/does-not-exist")
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("an unknown API path returned %d, want 404", resp.StatusCode)
	}
}

func TestTheHealthCheckStaysPublic(t *testing.T) {
	i := newInstance(t)
	resp, err := i.client.Get(i.server.URL + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the health check answered %d; a container would decide the server is dead", resp.StatusCode)
	}
}
