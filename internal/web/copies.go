package web

import (
	"errors"
	"net/http"
	"strings"
	"syscall"
)

// diskFull says whether an error is the disk running out, whether the system
// said it or SQLite did, which words it its own way.
func diskFull(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || (err != nil && strings.Contains(err.Error(), "database or disk is full"))
}

// writeUploadError answers an upload that could not be read: what was sent is
// wrong, unless the disk it was being kept on filled up.
func writeUploadError(w http.ResponseWriter, err error) {
	if diskFull(err) {
		writeCopyError(w, err)
		return
	}
	writeError(w, http.StatusBadRequest, "error.bad_request")
}

// writeCopyError answers a copy or a restore that could not be written. A full
// disk is the one reason the administrator can do something about, so it is
// named.
func writeCopyError(w http.ResponseWriter, err error) {
	if diskFull(err) {
		writeError(w, http.StatusInsufficientStorage, "error.disk_full")
		return
	}
	writeError(w, http.StatusInternalServerError, "error.internal")
}
