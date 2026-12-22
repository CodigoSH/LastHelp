package web

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/item"
	"git.codigosh.com/CodigoSH/LastHelp/internal/web/middleware"
)

// What the team keeps to itself about a report: its notes, and who is
// responsible for it.
//
// All of it travels inside the "team" part of a report, which only whoever may
// triage the board is sent. Nothing here goes beside the report's own fields,
// where the public page would be one forgotten condition away from it.

// describeTeamOnly adds the notes and who is responsible to what the team reads.
func (s *Server) describeTeamOnly(body map[string]any, it item.Item, actor authz.Actor) error {
	notes, err := s.items().Notes(it.ID)
	if err != nil {
		return err
	}
	// A picture is sent once for each author rather than with each note, and by
	// its address when a public reply already gives it one.
	pictures := map[string]string{}
	written := make([]map[string]any, 0, len(notes))
	for _, n := range notes {
		written = append(written, map[string]any{
			"id": n.ID, "author": n.AuthorID, "name": n.AuthorRef, "body": n.Body, "created_at": n.CreatedAt.Unix(),
			"can_change": mayChangeNote(actor, n),
		})
		if n.Avatar == "" {
			continue
		}
		key := strconv.FormatInt(n.AuthorID, 10)
		if n.PublicAvatar {
			pictures[key] = "/avatars/" + key
		} else {
			pictures[key] = n.Avatar
		}
	}
	body["notes"], body["pictures"] = written, pictures

	team, err := s.accounts().TeamOf(it.RepoID)
	if err != nil {
		return err
	}
	people := make([]map[string]any, 0, len(team))
	for _, m := range team {
		people = append(people, map[string]any{"id": m.ID, "name": m.Username, "me": m.ID == actor.UserID})
	}
	body["people"], body["assignee"] = people, it.AssigneeID
	return nil
}

// mayChangeNote says who edits and deletes a note: whoever wrote it, and the
// administrator. Not the rest of the team, whose own words it is not.
func mayChangeNote(actor authz.Actor, n item.Note) bool {
	return (n.AuthorID != 0 && n.AuthorID == actor.UserID) || actor.Can(authz.ManageServer, authz.Scope{})
}

// handleAddNote keeps a note. Nobody is told: not the reporter, and not the
// board's channel, which other people may read.
func (s *Server) handleAddNote(w http.ResponseWriter, r *http.Request) {
	it, _, ok := s.triageTarget(w, r)
	if !ok {
		return
	}
	actor, _ := middleware.ActorFrom(r)
	body, ok := readNote(w, r)
	if !ok {
		return
	}
	name, err := s.username(actor.UserID)
	if err != nil {
		slog.Error("reading the username a note is signed with", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	id, err := s.items().AddNote(it.ID, actor.UserID, name, body, s.now())
	if err != nil {
		writeNoteError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (s *Server) handleEditNote(w http.ResponseWriter, r *http.Request) {
	id, ok := s.noteTarget(w, r)
	if !ok {
		return
	}
	body, ok := readNote(w, r)
	if !ok {
		return
	}
	if err := s.items().EditNote(id, body); err != nil {
		writeNoteError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleDeleteNote(w http.ResponseWriter, r *http.Request) {
	id, ok := s.noteTarget(w, r)
	if !ok {
		return
	}
	if err := s.items().DeleteNote(id); err != nil {
		writeNoteError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// noteTarget reads the {id} of a note and checks both halves of who may change
// it: that they work on the board it is on today, and that it is theirs. To
// anybody who does not work on the board, a note that exists and one that does
// not answer the same.
func (s *Server) noteTarget(w http.ResponseWriter, r *http.Request) (int64, bool) {
	missing := func() (int64, bool) {
		writeError(w, http.StatusNotFound, "error.not_found")
		return 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return missing()
	}
	note, err := s.items().NoteByID(id)
	if errors.Is(err, item.ErrNotFound) {
		return missing()
	}
	if err != nil {
		writeNoteError(w, err)
		return 0, false
	}
	it, err := s.items().ByID(note.ItemID)
	if err != nil || !s.mayTriageItem(r, it) {
		return missing()
	}
	if actor, ok := middleware.ActorFrom(r); !ok || !mayChangeNote(actor, note) {
		writeError(w, http.StatusForbidden, "error.forbidden")
		return 0, false
	}
	return id, true
}

func readNote(w http.ResponseWriter, r *http.Request) (string, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, reportBodyLimit)
	var in struct {
		Body string `json:"body"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return "", false
	}
	return in.Body, true
}

func writeNoteError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, item.ErrNotFound):
		writeError(w, http.StatusNotFound, "error.not_found")
	case errors.Is(err, item.ErrBadNote):
		writeError(w, http.StatusBadRequest, "error.bad_request")
	default:
		slog.Error("keeping a note", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
	}
}

// handleAssign gives a report to somebody who works on its board, or to nobody.
func (s *Server) handleAssign(w http.ResponseWriter, r *http.Request) {
	it, _, ok := s.triageTarget(w, r)
	if !ok {
		return
	}
	actor, _ := middleware.ActorFrom(r)

	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit)
	// The account, or 0 for nobody. Naming neither is a mistake and not a way of
	// saying nobody.
	var in struct {
		User *int64 `json:"user"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.User == nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	who := *in.User

	if who != 0 {
		team, err := s.accounts().TeamOf(it.RepoID)
		if err != nil {
			slog.Error("listing who works on a board", "error", err)
			writeError(w, http.StatusInternalServerError, "error.internal")
			return
		}
		works := false
		for _, m := range team {
			works = works || m.ID == who
		}
		if !works {
			writeError(w, http.StatusBadRequest, "error.cannot_assign")
			return
		}
	}

	changed, err := s.items().Assign(it.ID, who)
	if err != nil {
		slog.Error("assigning a report", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	// Whoever takes a report themselves knows it already.
	if changed && who != 0 && who != actor.UserID {
		if err := s.bridge().RequestTellAssignee(it.ID, who, s.now()); err != nil {
			slog.Error("queueing the notice of an assignment", "error", err)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
