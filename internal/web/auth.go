package web

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/account"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/session"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// Bodies are bounded per handler, sized to what each one expects. The global
// cap is the backstop for a handler that forgets; these are the real limits.
const credentialsBodyLimit = 4 << 10 // 4 KiB

// minPasswordLength is a floor, not a policy. No composition rules: they push
// people towards "Password1!" and away from the long passphrase that is
// actually strong, and argon2id does not care what characters are in it.
const minPasswordLength = 10

// minUsernameLength keeps a stray keystroke from becoming an account nobody
// can guess the name of again.
const minUsernameLength = 2

type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
	// Remember keeps the session after the browser is closed.
	Remember bool `json:"remember"`
}

// handleStatus tells the page whether this instance has been claimed yet. It is
// public because the setup screen has to be reachable before anybody exists.
func (s *Server) handleStatus(w http.ResponseWriter, _ *http.Request) {
	count, err := s.accounts().Count()
	if err != nil {
		slog.Error("counting accounts", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	passkeys, err := s.passkeys().Any()
	if err != nil {
		slog.Error("looking for passkeys", "error", err)
	}
	writeJSON(w, http.StatusOK, map[string]any{"needs_setup": count == 0, "passkeys": passkeys})
}

// handleSetup claims an unclaimed instance, creating the administrator.
//
// The count refuses early; what decides is the insert, which only happens while
// there is no account at all.
func (s *Server) handleSetup(w http.ResponseWriter, r *http.Request) {
	count, err := s.accounts().Count()
	if err != nil {
		slog.Error("counting accounts", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	if count > 0 {
		// Deliberately not "already set up, sign in here": an unauthenticated
		// caller learns nothing about an instance that is not theirs.
		writeError(w, http.StatusForbidden, "error.already_set_up")
		return
	}

	in, ok := readCredentials(w, r)
	if !ok {
		return
	}

	user, err := s.accounts().CreateFirst(in.Username, in.Password, s.now())
	if err != nil {
		if errors.Is(err, account.ErrClaimed) {
			writeError(w, http.StatusForbidden, "error.already_set_up")
			return
		}
		if errors.Is(err, account.ErrNameTaken) {
			// The field is a username and has been since the rename. This said
			// "email_taken", a key nothing translated and nobody could see was
			// stale, because it only appears on a collision during the very
			// first setup.
			writeError(w, http.StatusConflict, "error.username_taken")
			return
		}
		if errors.Is(err, account.ErrBadUsername) {
			writeError(w, http.StatusBadRequest, "error.username_chars")
			return
		}
		slog.Error("creating the first account", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	slog.Info("instance claimed", "user", user.ID)
	if !s.startSession(w, r, user.ID, true) {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": user.ID, "username": user.Username})
}

// handleSignIn exchanges a username and password for a session.
func (s *Server) handleSignIn(w http.ResponseWriter, r *http.Request) {
	in, ok := readCredentials(w, r)
	if !ok {
		return
	}

	// Checked before the password is, and refusing the right one too: a lock that
	// opens for the correct guess only tells the guesser when to stop.
	name := strings.ToLower(strings.TrimSpace(in.Username))
	here := name + "|" + s.bucketOf(r)
	left, free := s.signIn.Begin(here)
	if free {
		defer s.signIn.Release(here)
		if left, free = s.signInName.Begin(name); free {
			defer s.signInName.Release(name)
		}
	}
	if !free {
		w.Header().Set("Retry-After", strconv.Itoa(int(left.Seconds())+1))
		writeError(w, http.StatusTooManyRequests, "error.too_many")
		return
	}

	user, err := s.accounts().Authenticate(in.Username, in.Password)
	if err != nil {
		if errors.Is(err, account.ErrNotFound) {
			// Counted for a name with no account as for one with, so the lock does
			// not say which names exist.
			s.signIn.Fail(here)
			s.signInName.Fail(name)
			// One answer for a wrong password and an address with no account.
			writeError(w, http.StatusUnauthorized, "error.bad_credentials")
			return
		}
		slog.Error("authenticating", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	s.signIn.Succeed(here)

	// An account with a second step gets a challenge and no session: the
	// password alone buys a few minutes and a few tries at a code.
	switch on, err := s.twoStep().Enabled(user.ID); {
	case err != nil:
		slog.Error("reading the second step", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	case on:
		challenge, err := s.twoStep().NewChallenge(user.ID, s.now())
		if err != nil {
			slog.Error("starting the second step", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"two_step": true, "challenge": challenge})
		return
	}

	if !s.startSession(w, r, user.ID, in.Remember) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": user.ID, "username": user.Username})
}

// handleSignOut ends the session, in the database and not only in the browser.
// A token the browser forgot is still a token somebody could have kept.
func (s *Server) handleSignOut(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(middleware.SessionCookie); err == nil {
		if err := s.sessions().Delete(cookie.Value); err != nil {
			slog.Error("deleting the session", "error", err)
		}
	}
	http.SetCookie(w, &http.Cookie{
		Name:     middleware.SessionCookie,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   s.isSecure(r),
		SameSite: http.SameSiteLaxMode,
	})
	// Behind a proxy that signs people in, signing out here alone would be
	// undone by the next request: the page goes on to the proxy's own sign-out.
	if s.cfg.AuthProxy.LogoutURL != "" && middleware.FromAuthProxy(s.cfg.AuthProxy, r) {
		writeJSON(w, http.StatusOK, map[string]string{"logout_url": s.cfg.AuthProxy.LogoutURL})
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// pendingFor counts what is waiting for this account, and only on the boards it
// may actually act on.
//
// Asked board by board through Can, never by looking at a role: an
// administrator sees everything because Can says so, and a collaborator sees
// their own boards for the same reason. Counting globally and showing the
// number to everybody would be wrong twice — it sends somebody to a queue that
// turns out to be empty for them, and it tells them how much is happening in
// places they cannot open.
//
// A failure here is a zero, not a 500: this is a number beside a menu item, and
// the panel has to draw even when it cannot be computed.
func (s *Server) pendingFor(actor authz.Actor) map[string]int {
	out := map[string]int{"reports": 0, "messages": 0}

	boards, err := s.items().PendingByBoard()
	if err != nil {
		slog.Error("counting what is waiting", "error", err)
		return out
	}
	for _, b := range boards {
		if !actor.Can(authz.Triage, authz.Repository(b.RepoID, b.OrgID)) {
			continue
		}
		out["reports"] += b.Reports
		out["messages"] += b.Messages
	}
	return out
}

// handleMe describes whoever is signed in, so the panel can draw itself.
//
// It reports memberships rather than a verdict on each button: the page uses
// them to decide what to show, and the server decides again on every request
// that matters. What the page draws is a convenience, never the check.
func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	actor, ok := middleware.ActorFrom(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "error.unauthorized")
		return
	}

	memberships := make([]map[string]any, 0, len(actor.Memberships))
	for _, m := range actor.Memberships {
		// The place, by the name the screens use. Without this the panel knows
		// somebody may triage repository 4 and has no way to turn that into a
		// link — so the one screen a collaborator needs cannot be drawn.
		entry := map[string]any{"scope": string(m.Scope.Kind), "role": string(m.Role)}
		switch m.Scope.Kind {
		case authz.ScopeOrganization:
			if o, err := s.orgs().OrganizationByID(m.Scope.ID); err == nil {
				entry["organization"] = o.Slug
				entry["name"] = o.Name
			}
		case authz.ScopeRepository:
			if repo, err := s.orgs().RepositoryByID(m.Scope.ID); err == nil {
				entry["repository"] = repo.Slug
				entry["name"] = repo.Name
				if o, err := s.orgs().OrganizationByID(m.Scope.OrgID); err == nil {
					entry["organization"] = o.Slug
				}
			}
		}
		memberships = append(memberships, entry)
	}
	// The wire format deliberately does not repeat the role vocabulary. If a
	// role is ever renamed, a key spelled out here would quietly become stale —
	// which is the same reason the architecture rule refuses to see role names
	// outside authz, and it fired on this exact line.
	// The address, so the panel can say which account is acting. An
	// administration that does not name the account it is acting as is one
	// where a shared browser becomes somebody else's mistake.
	body := map[string]any{
		"id":          actor.UserID,
		"admin":       actor.IsAdministrator,
		"memberships": memberships,
		"pending":     s.pendingFor(actor),
	}
	if user, err := s.accounts().ByID(actor.UserID); err == nil {
		body["username"] = user.Username
		body["avatar"] = user.Avatar
	}
	// The language this account reads in, which follows the person rather than
	// the browser: chosen once, and there on the next machine they sign in on.
	// Empty means they have not chosen, and the browser still decides.
	if code, err := s.accounts().Language(actor.UserID); err == nil {
		body["language"] = code
	}
	writeJSON(w, http.StatusOK, body)
}

// startSession signs the browser in. remember keeps it signed in after the
// browser is closed. False means it has already answered with why it could not,
// and the caller must write nothing more.
func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID int64, remember bool) bool {
	ttl := session.BrowserTTL
	if remember {
		ttl = session.DefaultTTL
	}
	token, err := s.sessions().Create(userID, s.now(), ttl, s.deviceOf(r))
	if err != nil {
		slog.Error("creating the session", "error", err)
		writeStorageError(w, err)
		return false
	}
	cookie := &http.Cookie{
		Name:     middleware.SessionCookie,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   s.isSecure(r),
		SameSite: http.SameSiteLaxMode,
	}
	if remember {
		cookie.MaxAge = int(ttl.Seconds())
	}
	http.SetCookie(w, cookie)
	return true
}

func readCredentials(w http.ResponseWriter, r *http.Request) (credentials, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, credentialsBodyLimit)

	var in credentials
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return credentials{}, false
	}
	// A username, not an address: nothing is ever sent to it, and asking
	// somebody setting up their own server for an email they will never receive
	// anything at is asking for information to store and not use.
	if len(strings.TrimSpace(in.Username)) < minUsernameLength {
		writeError(w, http.StatusBadRequest, "error.username_required")
		return credentials{}, false
	}
	if len(in.Password) < minPasswordLength {
		writeError(w, http.StatusBadRequest, "error.password_too_short")
		return credentials{}, false
	}
	return in, true
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// writeError sends a translation key, not a sentence.
//
// The server does not know what language the reader has chosen, and a message
// composed here would be the one string on the screen that stayed English.
// tooLarge says whether a decode failed because the body ran past its bound.
//
// It matters because the answer is different. A request that is malformed is
// "the request was not understood"; a request cut off at the reader is "that
// image is too large", and the check that would have said so never runs —
// MaxBytesReader stops the body before the field it is about is ever decoded.
func tooLarge(err error) bool {
	var limit *http.MaxBytesError
	return errors.As(err, &limit)
}

func writeError(w http.ResponseWriter, status int, key string) {
	// Every 5xx leaves a line, and the line says where.
	//
	// Forty-six of the seventy-five places that answer "error.internal" logged
	// nothing at all, so an operator whose server failed had one sentence on
	// screen — "something went wrong here" — and an empty log to send with the
	// report. Diagnosing it meant guessing which of forty-six it was.
	//
	// runtime.Caller rather than a new argument: the alternative was changing
	// the signature at seventy-five call sites to pass something every one of
	// them already knows by being where it is.
	if status >= http.StatusInternalServerError {
		where := "unknown"
		if _, file, line, ok := runtime.Caller(1); ok {
			where = filepath.Base(file) + ":" + strconv.Itoa(line)
		}
		slog.Error("the request failed", "status", status, "key", key, "at", where)
	}
	writeJSON(w, status, map[string]string{"error": key})
}
