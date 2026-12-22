package web

// What whoever reported may do with their own report while it waits for review.
// They have no account: the token in their follow link is the whole proof.

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/item"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/org"
)

// reporterTarget is the report a request names, for whoever holds its follow
// token and only while it is still theirs to change. Somebody without the token
// is answered as if there were nothing there.
func (s *Server) reporterTarget(w http.ResponseWriter, r *http.Request) (item.Item, bool) {
	it, ok := s.lookupItem(w, r)
	if !ok {
		return item.Item{}, false
	}
	token := r.Header.Get(FollowTokenHeader)
	if _, err := s.items().CheckFollowToken(it.PublicID, token); token == "" || err != nil {
		writeError(w, http.StatusNotFound, "error.not_found")
		return item.Item{}, false
	}
	if !it.Editable() {
		writeError(w, http.StatusConflict, "error.report_locked")
		return item.Item{}, false
	}
	return it, true
}

type reportChange struct {
	Title  string            `json:"title"`
	Body   string            `json:"body"`
	Fields map[string]string `json:"fields"`
}

// handleEditReport rewrites a report on its reporter's say-so. The new text
// goes through what a new one goes through; the kind and the address stay.
func (s *Server) handleEditReport(w http.ResponseWriter, r *http.Request) {
	it, ok := s.reporterTarget(w, r)
	if !ok {
		return
	}
	repo, err := s.orgs().RepositoryByID(it.RepoID)
	if err != nil {
		writeError(w, http.StatusNotFound, "error.not_found")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, reportBodyLimit)
	var in reportChange
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}

	fields, answers, ok := s.collectAnswers(w, repo, it.Kind, in.Fields, true)
	if !ok {
		return
	}
	asked, err := s.askedKeys(repo, it.Kind)
	if err != nil {
		slog.Error("reading a project's questions", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	fields = keepUnasked(fields, it.Fields, asked)

	verdict, err := s.guard().InspectEdit(it.ID, strings.TrimSpace(in.Title), strings.TrimSpace(in.Body),
		strings.Join(answers, " "), s.stoplist(), s.now())
	if err != nil {
		slog.Error("inspecting a changed report", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	if !verdict.OK {
		s.refused(repo.ID, verdict.Layer)
		s.refusedWord(verdict.Word)
		writeError(w, http.StatusBadRequest, verdict.Reason)
		return
	}

	// The report and its answers change together or not at all.
	tx, err := s.db.Begin()
	if err != nil {
		slog.Error("changing a report", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	defer func() { _ = tx.Rollback() }()

	err = item.Store{DB: tx}.ReporterEdit(it.ID, in.Title, in.Body, fields)
	if err == nil {
		err = tx.Commit()
	}
	switch {
	case errors.Is(err, item.ErrLocked):
		writeError(w, http.StatusConflict, "error.report_locked")
	case err != nil:
		slog.Warn("changing a report", "error", err)
		writeError(w, http.StatusBadRequest, "error.invalid_report")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// askedKeys are the questions a report of this kind is put today.
func (s *Server) askedKeys(repo org.Repository, kind item.Kind) (map[string]bool, error) {
	asked := map[string]bool{}
	for _, spec := range item.FieldsFor(kind, item.Asks{Version: repo.AsksVersion, Steps: repo.AsksSteps}) {
		asked[spec.Key] = true
	}
	own, err := s.forms().List(repo.ID)
	if err != nil {
		return nil, err
	}
	for _, q := range own {
		if q.Asks(string(kind)) {
			asked[q.Key] = true
		}
	}
	return asked, nil
}

// keepUnasked carries over the answers to questions the project has stopped
// asking: the form no longer shows them, so their reporter could not have meant
// to remove them.
func keepUnasked(next, before []item.Field, asked map[string]bool) []item.Field {
	for _, f := range before {
		if !asked[f.Key] {
			next = append(next, f)
		}
	}
	return next
}

// handleDeleteReport takes a report back, with its pictures and its messages.
func (s *Server) handleDeleteReport(w http.ResponseWriter, r *http.Request) {
	it, ok := s.reporterTarget(w, r)
	if !ok {
		return
	}
	switch err := s.items().ReporterDelete(it.ID); {
	case errors.Is(err, item.ErrLocked):
		writeError(w, http.StatusConflict, "error.report_locked")
	case err != nil:
		slog.Error("deleting a report", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// reporterComment is the message a request names, for whoever holds the follow
// token of its report, and only while it is theirs to change: written by them,
// not turned down, on a report the team has not closed. Anybody else is told
// there is nothing there.
func (s *Server) reporterComment(w http.ResponseWriter, r *http.Request) (item.Comment, item.Item, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, "error.not_found")
		return item.Comment{}, item.Item{}, false
	}
	c, err := s.items().CommentByID(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "error.not_found")
		return item.Comment{}, item.Item{}, false
	}
	it, err := s.items().ByID(c.ItemID)
	if err != nil || !s.mayViewItem(r, it) {
		writeError(w, http.StatusNotFound, "error.not_found")
		return item.Comment{}, item.Item{}, false
	}
	token := r.Header.Get(FollowTokenHeader)
	if _, err := s.items().CheckFollowToken(it.PublicID, token); token == "" || err != nil || c.Author != item.AuthorReporter {
		writeError(w, http.StatusNotFound, "error.not_found")
		return item.Comment{}, item.Item{}, false
	}
	if !it.MayChangeComments() || (c.Moderation != item.Pending && c.Moderation != item.Published) {
		writeError(w, http.StatusConflict, "error.comment_locked")
		return item.Comment{}, item.Item{}, false
	}
	return c, it, true
}

// handleEditOwnComment rewrites a message on its author's say-so. It goes back
// to the team, who are told it is waiting again.
func (s *Server) handleEditOwnComment(w http.ResponseWriter, r *http.Request) {
	c, it, ok := s.reporterComment(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, reportBodyLimit)
	var in struct {
		Body string `json:"body"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	if !s.commentAccepted(w, it.RepoID, in.Body) {
		return
	}
	switch err := s.items().ReporterEditComment(c.ID, in.Body); {
	case errors.Is(err, item.ErrLocked):
		writeError(w, http.StatusConflict, "error.comment_locked")
	case err != nil:
		writeError(w, http.StatusBadRequest, "error.invalid_comment")
	default:
		if err := s.bridge().RequestCommentAnnouncement(it.ID, s.now()); err != nil {
			slog.Error("queueing a notification", "error", err)
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

// handleDeleteOwnComment takes a message back, with its pictures.
func (s *Server) handleDeleteOwnComment(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.reporterComment(w, r)
	if !ok {
		return
	}
	switch err := s.items().ReporterDeleteComment(c.ID); {
	case errors.Is(err, item.ErrLocked):
		writeError(w, http.StatusConflict, "error.comment_locked")
	case err != nil:
		slog.Error("deleting a comment", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}
