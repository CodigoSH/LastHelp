package web

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/account"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// PasswordHeader carries the password of whoever is signed in, percent-encoded,
// on the writes that ask for it again.
const PasswordHeader = "X-Password"

// confirmed runs h only for somebody who types their password again: a session
// left open, or taken, must not be enough to keep or take an account.
func (s *Server) confirmed(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		actor, ok := middleware.ActorFrom(r)
		if !ok {
			writeError(w, http.StatusUnauthorized, "error.unauthorized")
			return
		}
		plain, err := url.PathUnescape(r.Header.Get(PasswordHeader))
		if err != nil || plain == "" {
			writeError(w, http.StatusForbidden, "error.password_required")
			return
		}
		user, err := s.accounts().ByID(actor.UserID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		// The same rule as signing in, counted apart from it.
		name := strings.ToLower(user.Username)
		left, free := s.confirm.Begin(name)
		if !free {
			w.Header().Set("Retry-After", strconv.Itoa(int(left.Seconds())+1))
			writeError(w, http.StatusTooManyRequests, "error.too_many")
			return
		}
		defer s.confirm.Release(name)
		switch err := s.accounts().CheckPassword(actor.UserID, plain); {
		case errors.Is(err, account.ErrNotFound):
			s.confirm.Fail(name)
			writeError(w, http.StatusForbidden, "error.password_wrong")
			return
		case err != nil:
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		s.confirm.Succeed(name)
		h(w, r)
	}
}

// administering is confirmed for what only the administrator does: somebody
// else is refused as before, without being asked for anything.
func (s *Server) administering(h http.HandlerFunc) http.HandlerFunc {
	asked := s.confirmed(h)
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
			return
		}
		asked(w, r)
	}
}
