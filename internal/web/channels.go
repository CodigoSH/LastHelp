package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/channel"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/outbox"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/notify"
)

func (s *Server) channels() channel.Store { return channel.Store{DB: s.db} }

// channelList reads one list. A list that cannot be read is an empty one: a
// report must be accepted whatever state the notifications are in.
func (s *Server) channelList(repo int64) []channel.Channel {
	all, err := s.channels().List(repo)
	if err != nil {
		slog.Error("reading the notification channels", "error", err)
		return nil
	}
	return all
}

// targets is where a message about a project really goes: its own channels,
// with "the server's" opened into the server's list. Push is kept once however
// many times it is reached. A list that cannot be read is an error here: a
// message told to nobody would leave the queue as delivered.
func (s *Server) targets(repo int64) ([]channel.Channel, error) {
	out := []channel.Channel{}
	pushed := false
	add := func(c channel.Channel) {
		if !c.Config.Active() || c.Config.Kind == notify.Server {
			return
		}
		if c.Config.Kind == notify.Push {
			if pushed {
				return
			}
			pushed = true
		}
		out = append(out, c)
	}
	own, err := s.channels().List(repo)
	if err != nil {
		return nil, fmt.Errorf("reading the notification channels: %w", err)
	}
	for _, c := range own {
		if c.Config.Kind != notify.Server {
			add(c)
			continue
		}
		server, err := s.channels().List(channel.Server)
		if err != nil {
			return nil, fmt.Errorf("reading the notification channels: %w", err)
		}
		for _, shared := range server {
			add(shared)
		}
	}
	return out, nil
}

// addressless is an error whose words keep only the host of every address in
// it: the rest of a channel's address can be the secret itself, and errors end
// up in the log. What it wraps is still there for errors.Is and errors.As.
type addressless struct{ err error }

func (e addressless) Error() string { return outbox.Redact(e.err.Error()) }
func (e addressless) Unwrap() error { return e.err }

// sendTo sends a message down one saved channel and notes how it went.
func (s *Server) sendTo(ctx context.Context, c channel.Channel, msg notify.Message) error {
	err := s.notifier().Send(ctx, c.Config, msg)
	failure := ""
	if err != nil {
		// The reason class only, never the error's text: it carries the address.
		failure = channelFailure(err, c.Config.Kind)
		err = addressless{err}
	}
	if noted := s.channels().Sent(c.ID, failure, s.now()); noted != nil {
		slog.Error("noting how a notification went", "error", noted)
	}
	return err
}

// channelView is a channel as its list and its form show it: where it points
// and whether a token is saved, and never the token.
type channelView struct {
	ID       int64  `json:"id"`
	Kind     string `json:"kind"`
	URL      string `json:"url,omitempty"`
	To       string `json:"to,omitempty"`
	HasToken bool   `json:"has_token,omitempty"`
	LastAt   int64  `json:"last_at,omitempty"`
	Error    string `json:"error,omitempty"`
}

// channelViews describes a list. Without details it says only which kinds are
// on it, which is all somebody who cannot change it is told.
func channelViews(all []channel.Channel, details bool) []channelView {
	out := []channelView{}
	for _, c := range all {
		v := channelView{ID: c.ID, Kind: string(c.Config.Kind)}
		if details {
			v.URL, v.To, v.HasToken = c.Config.URL, c.Config.To, c.Config.Token != ""
			v.LastAt, v.Error = c.LastAt, c.LastError
		}
		out = append(out, v)
	}
	return out
}

// channelScope is which list a request is about, and whether it may be
// changed: the server's, by the administrator; a project's, by whoever runs its
// organisation, since a channel carries a credential.
func (s *Server) channelScope(w http.ResponseWriter, r *http.Request) (repo int64, name string, ok bool) {
	if r.PathValue("org") == "" {
		return channel.Server, "this server", s.may(w, r, authz.ManageServer, authz.Scope{})
	}
	found, organisation, ok := s.lookupRepository(w, r)
	if !ok || !s.may(w, r, authz.ManageOrganization, authz.Organization(organisation.ID)) {
		return 0, "", false
	}
	return found.ID, found.Name, true
}

// channelRequest reads the list, the channel named in the address if there is
// one, and the form.
func (s *Server) channelRequest(w http.ResponseWriter, r *http.Request) (repo int64, name string, in notifyChannel, ok bool) {
	repo, name, ok = s.channelScope(w, r)
	if !ok {
		return 0, "", in, false
	}
	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit)
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return 0, "", in, false
	}
	if raw := r.PathValue("id"); raw != "" {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			writeError(w, http.StatusNotFound, "error.not_found")
			return 0, "", in, false
		}
		in.ID = id
	}
	return repo, name, in, true
}

// built is the channel the form describes, given the stored one it replaces.
func (s *Server) built(w http.ResponseWriter, repo int64, in notifyChannel) (cfg, previous notify.Config, ok bool) {
	if in.ID != 0 {
		stored, err := s.channels().Get(repo, in.ID)
		if err != nil {
			writeChannelError(w, err)
			return cfg, previous, false
		}
		previous = stored.Config
	}
	cfg, failure := in.build(previous, repo != channel.Server)
	if failure != "" {
		writeError(w, http.StatusBadRequest, failure)
		return cfg, previous, false
	}
	return cfg, previous, true
}

func writeChannelError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, channel.ErrNotFound):
		writeError(w, http.StatusNotFound, "error.not_found")
	case errors.Is(err, channel.ErrFull):
		writeError(w, http.StatusConflict, "error.channel_limit")
	case errors.Is(err, channel.ErrDuplicate):
		writeError(w, http.StatusConflict, "error.channel_duplicate")
	default:
		slog.Error("storing a notification channel", "error", err)
		writeError(w, http.StatusInternalServerError, "error.internal")
	}
}

// handleSaveChannel adds a channel to a list, or changes the one in the address.
// The token is not echoed back: an endpoint that returns what it stored is a
// way to read a credential.
func (s *Server) handleSaveChannel(w http.ResponseWriter, r *http.Request) {
	repo, _, in, ok := s.channelRequest(w, r)
	if !ok {
		return
	}
	// The address names the channel; a new one has none, whatever the body says.
	if r.PathValue("id") == "" {
		in.ID = 0
	}
	cfg, _, ok := s.built(w, repo, in)
	if !ok {
		return
	}
	id, status := in.ID, http.StatusOK
	var err error
	if id == 0 {
		id, err = s.channels().Add(repo, cfg)
		status = http.StatusCreated
	} else {
		err = s.channels().Update(repo, id, cfg)
	}
	if err != nil {
		writeChannelError(w, err)
		return
	}
	// A channel that was just chosen may be the first one that can take a notice already waiting.
	if repo == channel.Server && s.updateNoticeOn() {
		s.notifyUpdateSoon()
	}
	writeJSON(w, status, map[string]any{"id": id, "kind": string(cfg.Kind)})
}

func (s *Server) handleDeleteChannel(w http.ResponseWriter, r *http.Request) {
	repo, _, ok := s.channelScope(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		err = channel.ErrNotFound
	} else {
		err = s.channels().Delete(repo, id)
	}
	if err != nil {
		writeChannelError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// handleTestChannel sends one message down the channel as the form has it,
// before anything is saved, so a mistake shows up now and not at the first
// report. A token left empty is the stored one, which the form cannot show.
func (s *Server) handleTestChannel(w http.ResponseWriter, r *http.Request) {
	repo, name, in, ok := s.channelRequest(w, r)
	if !ok {
		return
	}
	cfg, previous, ok := s.built(w, repo, in)
	if !ok {
		return
	}
	// What is tried exactly as saved counts as that channel's last message.
	saved := int64(0)
	if in.ID != 0 && cfg == previous {
		saved = in.ID
	}
	through := []channel.Channel{{ID: saved, Config: cfg}}
	if cfg.Kind == notify.Server {
		through = s.channelList(channel.Server)
		if len(through) == 0 {
			writeError(w, http.StatusUnprocessableEntity, "error.channel_server_unset")
			return
		}
	}
	s.finishChannelTest(w, r, through, name)
}
