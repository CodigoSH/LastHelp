package middleware

import (
	"net/http"
	"strconv"
)

// AccountHeader is the account the page sending a write was drawn for.
const AccountHeader = "X-Account"

// SameAccount refuses a write from a page drawn for another account than the
// one the browser is signed in to now. The cookie is shared by every tab, so
// signing in again in one leaves the others showing somebody else and saving as
// the new one.
func SameAccount(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		drawn := r.Header.Get(AccountHeader)
		if drawn != "" && r.Method != http.MethodGet && r.Method != http.MethodHead {
			if actor, ok := ActorFrom(r); ok && strconv.FormatInt(actor.UserID, 10) != drawn {
				Refuse(w, http.StatusConflict, "error.other_account")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
