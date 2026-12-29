// Package channel keeps the places a team is told at: a list for the whole
// server and one for each project, each entry with how its last message went.
package channel

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/notify"
)

// Max is how many channels one list may hold.
const Max = 10

// Server is the owner of the list that belongs to the whole installation.
const Server int64 = 0

var (
	// ErrFull says the list already holds Max channels.
	ErrFull = errors.New("the list of channels is full")
	// ErrDuplicate says the list already has the one of its kind that it may have.
	ErrDuplicate = errors.New("that channel is already on the list")
	// ErrNotFound says there is no such channel on that list.
	ErrNotFound = errors.New("no such channel")
)

// Channel is one entry of a list.
type Channel struct {
	ID     int64
	Repo   int64
	Config notify.Config
	// LastAt is when a message last went to it, or zero; LastError is why that
	// one did not arrive, as a translation key, or empty when it did.
	LastAt    int64
	LastError string
}

// Store reads and writes the lists.
type Store struct {
	DB database.Execer
}

// List returns one list, in the order its entries were added.
func (s Store) List(repo int64) ([]Channel, error) {
	rows, err := s.DB.Query(`SELECT id, COALESCE(repo_id, 0), config, last_at, last_error FROM channel
		WHERE COALESCE(repo_id, 0) = ? ORDER BY id`, repo)
	if err != nil {
		return nil, fmt.Errorf("reading the channels: %w", err)
	}
	defer func() { _ = rows.Close() }()
	out := []Channel{}
	for rows.Next() {
		var c Channel
		var config string
		if err := rows.Scan(&c.ID, &c.Repo, &config, &c.LastAt, &c.LastError); err != nil {
			return nil, fmt.Errorf("reading the channels: %w", err)
		}
		c.Config = notify.Parse(config)
		out = append(out, c)
	}
	return out, rows.Err()
}

// Get returns one channel of one list.
func (s Store) Get(repo, id int64) (Channel, error) {
	all, err := s.List(repo)
	if err != nil {
		return Channel{}, err
	}
	for _, c := range all {
		if c.ID == id {
			return c, nil
		}
	}
	return Channel{}, ErrNotFound
}

// Add puts a channel at the end of a list and returns its id.
func (s Store) Add(repo int64, cfg notify.Config) (int64, error) {
	all, err := s.List(repo)
	if err != nil {
		return 0, err
	}
	if len(all) >= Max {
		return 0, ErrFull
	}
	if repeated(all, 0, cfg.Kind) {
		return 0, ErrDuplicate
	}
	encoded, err := json.Marshal(cfg)
	if err != nil {
		return 0, err
	}
	var owner sql.NullInt64
	if repo != Server {
		owner = sql.NullInt64{Int64: repo, Valid: true}
	}
	res, err := s.DB.Exec(`INSERT INTO channel (repo_id, config) VALUES (?, ?)`, owner, string(encoded))
	if err != nil {
		return 0, fmt.Errorf("adding a channel: %w", err)
	}
	return res.LastInsertId()
}

// Update changes where a channel points. What was known about its last message
// was about the old one, and goes.
func (s Store) Update(repo, id int64, cfg notify.Config) error {
	all, err := s.List(repo)
	if err != nil {
		return err
	}
	if repeated(all, id, cfg.Kind) {
		return ErrDuplicate
	}
	encoded, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	return one(s.DB.Exec(`UPDATE channel SET config = ?, last_at = 0, last_error = ''
		WHERE id = ? AND COALESCE(repo_id, 0) = ?`, string(encoded), id, repo))
}

// Delete takes a channel off its list.
func (s Store) Delete(repo, id int64) error {
	return one(s.DB.Exec(`DELETE FROM channel WHERE id = ? AND COALESCE(repo_id, 0) = ?`, id, repo))
}

// Sent notes how the last message to a channel went: failure is a translation
// key, or empty when it arrived.
func (s Store) Sent(id int64, failure string, at time.Time) error {
	_, err := s.DB.Exec(`UPDATE channel SET last_at = ?, last_error = ? WHERE id = ?`, at.Unix(), failure, id)
	return err
}

// repeated says whether a list already has a channel of a kind that points
// nowhere of its own: a second one would be the same message twice.
func repeated(all []Channel, except int64, kind notify.Kind) bool {
	if kind != notify.Push && kind != notify.Server {
		return false
	}
	for _, c := range all {
		if c.ID != except && c.Config.Kind == kind {
			return true
		}
	}
	return false
}

func one(result sql.Result, err error) error {
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return errors.Join(err, ErrNotFound)
	}
	return nil
}
