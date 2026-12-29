package web

import (
	"encoding/json"
	"log/slog"
	"net/http"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/channel"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/settings"
)

// The channels for the whole installation.
//
// They are the administrator's and nobody else's: they carry credentials for
// services that reach every board that chooses them. A project does not inherit
// them; it puts "the server's" on its own list, which is what keeps a board that
// wants its own room from being talked over.

func (s *Server) handleGetServerChannels(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"channels": channelViews(s.channelList(channel.Server), true),
		// Whether the administrators are told through them about a newer version.
		"updates": s.updateNoticeOn(),
	})
}

// handleSetUpdateNotice turns the notice about newer versions on or off.
func (s *Server) handleSetUpdateNotice(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit)
	var in struct {
		Updates *bool `json:"updates"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Updates == nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	was := s.updateNoticeOn()
	value := ""
	if *in.Updates {
		value = "on"
	}
	if err := s.settings().Set(settings.UpdateNotice, value); err != nil {
		slog.Error("storing whether to tell the administrators about new versions", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	if *in.Updates && !was {
		s.notifyUpdateSoon()
	}
	writeJSON(w, http.StatusOK, map[string]any{"updates": s.updateNoticeOn()})
}
