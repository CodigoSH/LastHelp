package web

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"unicode/utf8"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
)

// contents counts what a copy carries, for the page that offers one. Omitted if
// the database will not say: a zero would read as "there is nothing to save".
func (s *Server) contents() (map[string]int, bool) {
	var accounts, projects, reports, images int
	err := s.db.QueryRow(`SELECT (SELECT count(*) FROM app_user), (SELECT count(*) FROM repository),
		(SELECT count(*) FROM item), (SELECT count(*) FROM item_image) + (SELECT count(*) FROM landing_image)`).
		Scan(&accounts, &projects, &reports, &images)
	if err != nil {
		slog.Warn("could not count what a copy carries", "error", err)
		return nil, false
	}
	return map[string]int{"accounts": accounts, "projects": projects, "reports": reports, "images": images}, true
}

// handleBackup hands over a copy of the database.
//
// VACUUM INTO rather than reading the file: a SQLite file copied while the
// server is writing is a file that restores into a database missing whatever
// was in flight. VACUUM INTO takes a consistent snapshot and writes it whole,
// which is the difference between a backup and a file that looks like one.
//
// The copy is made beside the database rather than in a temporary directory,
// because those are often on a different filesystem and a backup that fails at
// three in the morning for lack of space in /tmp is a backup nobody has.
func (s *Server) handleBackup(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}

	// The password the copy is to be protected with. None, and the copy is the
	// database as it is.
	var in struct {
		Password string `json:"password"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, "error.bad_request")
			return
		}
	}
	if in.Password != "" && utf8.RuneCountInString(in.Password) < minPasswordLength {
		writeError(w, http.StatusBadRequest, "error.password_too_short")
		return
	}

	if !s.copies.TryLock() {
		writeError(w, http.StatusConflict, "error.copy_busy")
		return
	}
	// Held while the copy is written, not while it is sent: a slow line would
	// keep everybody else waiting for bytes that are already on the disk.
	written := sync.OnceFunc(s.copies.Unlock)
	defer written()

	snapshot := filepath.Join(filepath.Dir(s.cfg.DBFile), fmt.Sprintf(".backup-%d.db", s.now().UnixNano()))
	defer func() { _ = os.Remove(snapshot) }()

	if _, err := s.db.Exec(`VACUUM INTO ?`, snapshot); err != nil {
		slog.Error("could not copy the database", "error", err)
		writeStorageError(w, err)
		return
	}
	written()
	if err := os.Chmod(snapshot, 0o600); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	file, err := os.Open(snapshot)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}

	name := fmt.Sprintf("lasthelp-%s.db", s.now().UTC().Format("2006-01-02-1504"))
	size := info.Size()
	if in.Password != "" {
		size = sealedSize(size)
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	w.Header().Set("Content-Length", fmt.Sprintf("%d", size))
	if in.Password == "" {
		_, err = io.Copy(w, file)
	} else {
		err = seal(w, file, in.Password)
	}
	if err != nil {
		slog.Warn("the copy was not sent whole", "error", err)
	}
}
