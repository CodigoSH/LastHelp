package web

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/outbox"
)

// failedJob is one delivery the server gave up on, as the administrator reads
// it: what it was, about which report, and what the other side answered.
type failedJob struct {
	ID       int64  `json:"id"`
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	PublicID string `json:"public_id"`
	Error    string `json:"error"`
}

func (s *Server) handleFailedJobs(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	jobs, err := s.outbox().Abandoned()
	if err != nil {
		slog.Error("reading abandoned jobs", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	out := []failedJob{}
	for _, job := range jobs {
		one := failedJob{ID: job.ID, Kind: job.Kind, Error: strings.TrimPrefix(job.LastErr, "gave up: ")}
		var about struct {
			ItemID int64 `json:"item_id"`
		}
		// A job about a report that is gone is still listed, without a name.
		if json.Unmarshal([]byte(job.Payload), &about) == nil {
			if it, err := s.items().ByID(about.ItemID); err == nil {
				one.Title, one.PublicID = it.Title, it.PublicID
			}
		}
		out = append(out, one)
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": out})
}

func (s *Server) handleRetryJob(w http.ResponseWriter, r *http.Request) {
	s.onFailedJob(w, r, func(id int64) error { return s.outbox().Revive(id, s.now()) })
}

func (s *Server) handleDiscardJob(w http.ResponseWriter, r *http.Request) {
	s.onFailedJob(w, r, s.outbox().Discard)
}

func (s *Server) onFailedJob(w http.ResponseWriter, r *http.Request, act func(int64) error) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err == nil {
		err = act(id)
	} else {
		err = outbox.ErrNoSuchJob
	}
	switch {
	case errors.Is(err, outbox.ErrNoSuchJob):
		writeError(w, http.StatusNotFound, "error.not_found")
	case err != nil:
		slog.Error("changing a failed job", "job", id, "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
	default:
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}
}
