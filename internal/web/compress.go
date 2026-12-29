package web

import (
	"compress/gzip"
	"io"
	"net/http"
	"strings"
	"sync"
)

var zippers = sync.Pool{New: func() any {
	// It cannot fail: the level is a constant.
	z, _ := gzip.NewWriterLevel(io.Discard, gzip.BestSpeed)
	return z
}}

// compressResponses gzips what is written on the spot: the lists and pages a
// browser asks for. The embedded files arrive here already compressed, and are
// left alone, as is anything that is not text or is too short to be worth it.
//
// The decision is taken on the first write, so the status is held back until
// then. An answer written in several small pieces goes out as it is.
func compressResponses(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodHead || !acceptsGzip(r.Header.Values("Accept-Encoding")) {
			next.ServeHTTP(w, r)
			return
		}
		z := &zippedWriter{ResponseWriter: w}
		next.ServeHTTP(z, r)
		// Not deferred: after a panic there is nothing of this answer to finish,
		// and whoever recovers writes on the writer underneath.
		z.finish()
	})
}

type zippedWriter struct {
	http.ResponseWriter
	status  int
	started bool
	zip     *gzip.Writer
}

func (z *zippedWriter) WriteHeader(status int) {
	// An interim reply is not the answer.
	if status < http.StatusOK {
		z.ResponseWriter.WriteHeader(status)
		return
	}
	if !z.started && z.status == 0 {
		z.status = status
	}
}

func (z *zippedWriter) Write(p []byte) (int, error) {
	if !z.started {
		z.start(p)
	}
	if z.zip != nil {
		return z.zip.Write(p)
	}
	return z.ResponseWriter.Write(p)
}

// start sends the status, having decided what the body will be. first is the
// beginning of it, or nil when there is none.
func (z *zippedWriter) start(first []byte) {
	z.started = true
	if z.status == 0 {
		z.status = http.StatusOK
	}
	h := z.Header()
	if h.Get("Content-Type") == "" && len(first) > 0 {
		h.Set("Content-Type", http.DetectContentType(first))
	}
	if z.status == http.StatusOK && h.Get("Content-Encoding") == "" && writtenText(h.Get("Content-Type")) {
		h.Set("Vary", "Accept-Encoding")
		if len(first) >= worthCompressing {
			h.Set("Content-Encoding", "gzip")
			h.Del("Content-Length")
			z.zip = zippers.Get().(*gzip.Writer)
			z.zip.Reset(z.ResponseWriter)
		}
	}
	z.ResponseWriter.WriteHeader(z.status)
}

func (z *zippedWriter) finish() {
	if !z.started && z.status != 0 {
		z.start(nil)
	}
	if z.zip == nil {
		return
	}
	// A visitor who left is the only way this fails, and there is nobody to tell.
	_ = z.zip.Close()
	z.zip.Reset(io.Discard)
	zippers.Put(z.zip)
	z.zip = nil
}

// Flush sends what has been written so far, for the answers that report as they
// go.
func (z *zippedWriter) Flush() {
	if !z.started {
		z.start(nil)
	}
	if z.zip != nil {
		_ = z.zip.Flush()
	}
	_ = http.NewResponseController(z.ResponseWriter).Flush()
}

// Unwrap lets a response controller reach the connection's own deadlines.
func (z *zippedWriter) Unwrap() http.ResponseWriter { return z.ResponseWriter }

// writtenText says whether a kind of answer is text worth compressing. Event
// streams are not: each event has to leave as it happens.
func writtenText(contentType string) bool {
	kind, _, _ := strings.Cut(contentType, ";")
	switch strings.TrimSpace(kind) {
	case "application/json", "application/atom+xml", "application/xml", "text/html", "text/plain":
		return true
	}
	return false
}
