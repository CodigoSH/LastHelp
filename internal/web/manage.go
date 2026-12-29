package web

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/account"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/org"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// organizationChange is a rename, and the icon when it is sent: an edit that
// does not mention it — a page from before icons existed — leaves it alone.
type organizationChange struct {
	Name string  `json:"name"`
	Icon *string `json:"icon"`
	// Private likewise: absent leaves the choice as it was.
	Private *bool `json:"private"`
}

// handleRenameOrganization changes the name, never the address.
func (s *Server) handleRenameOrganization(w http.ResponseWriter, r *http.Request) {
	o, ok := s.lookupOrganization(w, r)
	if !ok {
		return
	}
	if !s.may(w, r, authz.ManageOrganization, authz.Organization(o.ID)) {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit+maxIconBytes)
	var in organizationChange
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.Name) == "" {
		if tooLarge(err) {
			writeError(w, http.StatusBadRequest, "error.image_too_big")
			return
		}
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	var icon string
	if in.Icon != nil {
		var ok bool
		if icon, ok = iconFrom(*in.Icon); !ok {
			writeError(w, http.StatusBadRequest, "error.image_too_big")
			return
		}
	}
	if err := s.orgs().RenameOrganization(o.ID, in.Name); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	if in.Icon != nil {
		if err := s.orgs().SetOrganizationIcon(o.ID, icon); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.Private != nil {
		if err := s.orgs().SetOrganizationPrivate(o.ID, *in.Private); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"name": strings.TrimSpace(in.Name)})
}

// handleDeleteOrganization removes it and everything under it.
//
// The administrator's, not the owner's. An owner runs an organisation; ending
// one — with every report anybody ever wrote in it — is a decision about the
// server, and the person who can do it is the person who can make another.
func (s *Server) handleDeleteOrganization(w http.ResponseWriter, r *http.Request) {
	o, ok := s.lookupOrganization(w, r)
	if !ok {
		return
	}
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	if err := s.orgs().DeleteOrganization(o.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type repositoryChange struct {
	Name         string `json:"name"`
	ForgeRepo    string `json:"forge_repo"`
	AcceptsBugs  bool   `json:"accepts_bugs"`
	AcceptsIdeas bool   `json:"accepts_ideas"`
	// Icon is changed only when it is sent: an edit from a page that predates
	// icons does not mention it, and must not wipe the one somebody chose.
	// An empty string goes back to the initials.
	Icon *string `json:"icon"`
	// AcceptsImages likewise: absent leaves it as it was.
	AcceptsImages *bool `json:"accepts_images"`
	// AsksVersion and AsksSteps likewise, each on its own: one that is not sent
	// keeps what the project had.
	AsksVersion *bool `json:"asks_version"`
	AsksSteps   *bool `json:"asks_steps"`
	// Private likewise.
	Private *bool `json:"private"`
	// Votes and RoadmapPublic likewise, each on its own.
	Votes         *bool `json:"votes"`
	RoadmapPublic *bool `json:"roadmap_public"`
}

func (s *Server) handleUpdateRepository(w http.ResponseWriter, r *http.Request) {
	repo, _, ok := s.lookupRepository(w, r)
	if !ok {
		return
	}
	if !s.may(w, r, authz.ManageOrganization, authz.Organization(repo.OrgID)) {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit+maxIconBytes)
	var in repositoryChange
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || strings.TrimSpace(in.Name) == "" {
		if tooLarge(err) {
			writeError(w, http.StatusBadRequest, "error.image_too_big")
			return
		}
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	var icon string
	if in.Icon != nil {
		var ok bool
		if icon, ok = iconFrom(*in.Icon); !ok {
			writeError(w, http.StatusBadRequest, "error.image_too_big")
			return
		}
	}

	switch err := s.orgs().UpdateRepository(repo.ID, in.Name, in.ForgeRepo, in.AcceptsBugs, in.AcceptsIdeas); {
	case errors.Is(err, org.ErrNothingAccepted):
		writeError(w, http.StatusBadRequest, "error.accepts_nothing")
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	if in.Icon != nil {
		if err := s.orgs().SetRepositoryIcon(repo.ID, icon); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.AcceptsImages != nil {
		if err := s.orgs().SetAcceptsImages(repo.ID, *in.AcceptsImages); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.AsksVersion != nil || in.AsksSteps != nil {
		version, steps := repo.AsksVersion, repo.AsksSteps
		if in.AsksVersion != nil {
			version = *in.AsksVersion
		}
		if in.AsksSteps != nil {
			steps = *in.AsksSteps
		}
		if err := s.orgs().SetFormFields(repo.ID, version, steps); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.Private != nil {
		if err := s.orgs().SetRepositoryPrivate(repo.ID, *in.Private); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.Votes != nil || in.RoadmapPublic != nil {
		votes, roadmap := repo.Votes, repo.RoadmapPublic
		if in.Votes != nil {
			votes = *in.Votes
		}
		if in.RoadmapPublic != nil {
			roadmap = *in.RoadmapPublic
		}
		if err := s.orgs().SetPublicParts(repo.ID, votes, roadmap); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// handleDeleteRepository removes a repository and its reports.
//
// Whoever runs the organisation: the owners, and the administrator. The
// organisation itself stays the administrator's to end — see above.
func (s *Server) handleDeleteRepository(w http.ResponseWriter, r *http.Request) {
	repo, _, ok := s.lookupRepository(w, r)
	if !ok {
		return
	}
	if !s.may(w, r, authz.ManageOrganization, authz.Organization(repo.OrgID)) {
		return
	}
	if err := s.orgs().DeleteRepository(repo.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- people -----------------------------------------------------------------

type personChange struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Disabled *bool  `json:"disabled"`
	Admin    *bool  `json:"admin"`
}

// handleUpdatePerson changes somebody else's account.
//
// Setting a password here does not ask for the old one, because the person
// doing it is not the person who knows it — that is what an administrator
// resetting a forgotten password is. Changing your own still asks, on the other
// endpoint, and for the other reason.
func (s *Server) handleUpdatePerson(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	userID, ok := pathID(w, r)
	if !ok {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, credentialsBodyLimit)
	var in personChange
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}

	if in.Password != "" && len(in.Password) < minPasswordLength {
		writeError(w, http.StatusBadRequest, "error.password_too_short")
		return
	}
	var hash string
	if in.Password != "" {
		var err error
		if hash, err = account.HashPassword(in.Password); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}

	// All of it or none of it: a refusal half way must not leave the half done.
	tx, err := s.db.Begin()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	defer func() { _ = tx.Rollback() }()
	accounts := account.Store{DB: tx}
	if in.Username != "" {
		if _, ok := rename(w, accounts, userID, in.Username); !ok {
			return
		}
	}
	if hash != "" {
		if err := accounts.StorePasswordHash(userID, hash); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if in.Disabled != nil {
		if err := accounts.SetDisabled(userID, *in.Disabled); err != nil {
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	disabling := in.Disabled != nil && *in.Disabled
	if hash != "" || disabling {
		// An administrator changing their own password keeps the session they
		// are doing it from.
		keep := ""
		actor, ok := middleware.ActorFrom(r)
		own := ok && actor.UserID == userID
		if own && !disabling {
			keep = middleware.SessionFrom(r)
		}
		if hash != "" && !own {
			if err := DropDevices(tx, userID); err != nil {
				slog.Error("removing the person's passkeys and devices", "error", err)
				writeError(w, http.StatusInternalServerError, "error.internal")
				return
			}
		}
		if _, err := endSignIns(tx, userID, keep); err != nil {
			slog.Error("closing the person's sessions", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// handleDeletePerson removes an account.
//
// Not the last administrator, and not yourself. Both are the same mistake seen
// from two sides: an installation with nobody who can administer it cannot be
// fixed from inside, and there is no sign-up to make another.
func (s *Server) handleDeletePerson(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	actor, ok := middleware.ActorFrom(r)
	if !ok {
		writeError(w, http.StatusUnauthorized, "error.unauthorized")
		return
	}
	userID, ok := pathID(w, r)
	if !ok {
		return
	}
	if userID == actor.UserID {
		writeError(w, http.StatusBadRequest, "error.cannot_delete_self")
		return
	}

	people, err := s.accounts().List()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	administrators, target := 0, account.User{}
	for _, p := range people {
		if p.IsAdministrator {
			administrators++
		}
		if p.ID == userID {
			target = p
		}
	}
	if target.ID == 0 {
		writeError(w, http.StatusNotFound, "error.not_found")
		return
	}
	if target.IsAdministrator && administrators <= 1 {
		writeError(w, http.StatusBadRequest, "error.last_administrator")
		return
	}

	if err := s.accounts().Delete(userID); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// pathID reads the {id} every one of these carries.
func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return 0, false
	}
	return id, true
}
