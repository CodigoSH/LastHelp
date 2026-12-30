package web

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
)

// maxBackupSize bounds an upload that is written to disk before it is read: 512
// MiB of database and room for what protecting it adds.
const maxBackupSize = 513 << 20

// handleRestore replaces this installation's database with an uploaded one.
//
// The order matters more than anything else here, and it is the order of the
// updater for the same reason: nothing is replaced until the replacement has
// been proved.
//
//  1. The upload is written beside the database, never over it.
//  2. It is opened as a database and asked what it is. A file that is not
//     SQLite, or is SQLite but is not this application's, stops here.
//  3. Its schema version is checked against this binary's. Newer means it came
//     from a later version and this one would write into a shape it does not
//     understand; older is fine, because the migrations run on start.
//  4. The current database is kept, not deleted, under a name with the time in
//     it — so a restore of the wrong file is survivable.
//
// Nothing is swapped here: the database is open. The upload is left waiting and
// database.ApplyRestore puts it in place when the server next starts, which the
// panel says plainly rather than pretending the swap was live.
func (s *Server) handleRestore(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}

	if !s.copies.TryLock() {
		writeError(w, http.StatusConflict, "error.copy_busy")
		return
	}
	defer s.copies.Unlock()

	r.Body = http.MaxBytesReader(w, r.Body, maxBackupSize)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeUploadError(w, err)
		return
	}
	// The server removes these itself only from the request it made, and this
	// one is a copy the wrappers made of it.
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	upload, _, err := r.FormFile("backup")
	if err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	defer func() { _ = upload.Close() }()

	dir := filepath.Dir(s.cfg.DBFile)
	candidate := filepath.Join(dir, fmt.Sprintf(".restore-%d.db", s.now().UnixNano()))
	out, err := os.OpenFile(candidate, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	written := false
	defer func() {
		_ = out.Close()
		if !written {
			_ = os.Remove(candidate)
		}
	}()

	if _, err := io.Copy(out, upload); err != nil {
		writeUploadError(w, err)
		return
	}
	if err := out.Close(); err != nil {
		writeStorageError(w, err)
		return
	}

	protected, err := startsSealed(candidate)
	if err != nil {
		writeStorageError(w, err)
		return
	}
	if protected {
		if r.FormValue("password") == "" {
			writeError(w, http.StatusBadRequest, "error.backup_password_required")
			return
		}
		opened := candidate + ".opened"
		err := unsealFile(opened, candidate, r.FormValue("password"))
		if errors.Is(err, errSealed) {
			writeError(w, http.StatusBadRequest, "error.backup_password_wrong")
			return
		}
		if err != nil {
			writeStorageError(w, err)
			return
		}
		if err := os.Rename(opened, candidate); err != nil {
			_ = os.Remove(opened)
			writeStorageError(w, err)
			return
		}
	}

	if err := looksLikeOurDatabase(candidate); err != nil {
		writeError(w, http.StatusBadRequest, "error.not_a_backup")
		return
	}

	kept, err := database.StageRestore(s.cfg.DBFile, candidate, s.now())
	if err != nil {
		slog.Error("could not stage the restore", "error", err)
		writeStorageError(w, err)
		return
	}
	written = true

	writeJSON(w, http.StatusOK, map[string]any{"restored": true, "kept": kept})
}

// startsSealed says whether the file is a protected backup.
func startsSealed(path string) (bool, error) {
	file, err := os.Open(path)
	if err != nil {
		return false, err
	}
	defer func() { _ = file.Close() }()
	start := make([]byte, len(sealMagic))
	if _, err := io.ReadFull(file, start); err != nil {
		// Shorter than the mark, so not marked: the database check refuses it.
		return false, nil
	}
	return isSealed(start), nil
}

// unsealFile opens a protected backup into dst, leaving nothing there if it
// cannot.
func unsealFile(dst, src, passphrase string) (err error) {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer func() {
		if closing := out.Close(); err == nil {
			err = closing
		}
		if err != nil {
			_ = os.Remove(dst)
		}
	}()
	return unseal(out, in, passphrase)
}

// looksLikeOurDatabase opens the file and asks it what it is.
//
// Checking the header bytes would only prove it is SQLite. What matters is
// whether it is *this* application's database and whether this binary can read
// its shape, and both questions are answered by opening it.
func looksLikeOurDatabase(path string) error {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()

	var version int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&version); err != nil {
		return fmt.Errorf("not a database this can read: %w", err)
	}
	if version > database.LatestSchema() {
		return fmt.Errorf("the backup is from a newer version (schema %d, this understands %d)",
			version, database.LatestSchema())
	}

	// Every page, not only the ones asked about here: a copy damaged further on
	// would be found at the next start, with the database it replaces gone.
	var sound string
	if err := db.QueryRow(`PRAGMA quick_check(1)`).Scan(&sound); err != nil {
		return fmt.Errorf("not a database this can read: %w", err)
	}
	if sound != "ok" {
		return fmt.Errorf("the backup is damaged: %s", sound)
	}

	var n int
	if err := db.QueryRow(`SELECT count(*) FROM app_user`).Scan(&n); err != nil {
		return fmt.Errorf("not a LastHelp backup: %w", err)
	}
	return nil
}
