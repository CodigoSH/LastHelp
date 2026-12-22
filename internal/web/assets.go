package web

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"io/fs"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Shorter than this, the frame around the compressed bytes costs what it saves.
const worthCompressing = 1024

// What the pages ask for each file by: the digest web/build.ts writes into the
// index over everything the build produced.
var stampInShell = regexp.MustCompile(`/main\.js\?v=([0-9a-f]+)"`)

// asset is one embedded file, ready to be sent: as it is, compressed when that
// makes it smaller, and the digest a browser asks about it with.
type asset struct {
	raw    []byte
	zipped []byte
	digest string
}

// assetServer sends the embedded frontend.
//
// The files cannot change while the process runs, so each one is compressed
// once, the first time somebody asks for it, and kept.
type assetServer struct {
	files fs.FS
	stamp string
	ready sync.Map // name -> *asset
}

func newAssetServer(files fs.FS, shell string) *assetServer {
	a := &assetServer{files: files}
	if m := stampInShell.FindStringSubmatch(shell); m != nil {
		a.stamp = m[1]
	}
	return a
}

// load returns the named file, and false when the frontend has no such file.
func (a *assetServer) load(name string) (*asset, bool) {
	if known, ok := a.ready.Load(name); ok {
		return known.(*asset), true
	}
	raw, err := fs.ReadFile(a.files, name)
	if err != nil {
		return nil, false
	}
	sum := sha256.Sum256(raw)
	made := &asset{raw: raw, digest: hex.EncodeToString(sum[:8])}
	if compressible(name) && len(raw) >= worthCompressing {
		var out bytes.Buffer
		// Neither can fail: the level is a constant and the buffer takes every byte.
		zip, _ := gzip.NewWriterLevel(&out, gzip.BestCompression)
		_, _ = zip.Write(raw)
		if zip.Close() == nil && out.Len() < len(raw) {
			made.zipped = out.Bytes()
		}
	}
	// Two first requests at once do the work twice and keep one of them.
	kept, _ := a.ready.LoadOrStore(name, made)
	return kept.(*asset), true
}

// serve writes the named file and reports whether there was one to write.
func (a *assetServer) serve(w http.ResponseWriter, r *http.Request, name string) bool {
	file, ok := a.load(name)
	if !ok {
		return false
	}

	h := w.Header()
	// Kept for a year only under the stamp of this very build. A page left open
	// across an update still asks with the previous stamp, and answering that
	// with a year would keep these bytes under the name of others. Everything
	// else is asked about each time, and answered with nothing when unchanged.
	//
	// Private, because an answer to somebody new carries the cookie made for
	// them, and a cache shared on the way would hand it to everybody after.
	if a.stamp != "" && r.URL.Query().Get("v") == a.stamp {
		h.Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", "no-cache")
	}

	body, tag := file.raw, file.digest
	if file.zipped != nil {
		h.Set("Vary", "Accept-Encoding")
		// A range counts bytes of the file, not of its compressed form.
		if r.Header.Get("Range") == "" && acceptsGzip(r.Header.Values("Accept-Encoding")) {
			body, tag = file.zipped, file.digest+"-gz"
			h.Set("Content-Encoding", "gzip")
		}
	}
	h.Set("ETag", `"`+tag+`"`)
	http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(body))
	return true
}

// compressible says whether a file is text. The images are compressed already.
func compressible(name string) bool {
	switch path.Ext(name) {
	case ".js", ".css", ".json", ".svg", ".txt", ".webmanifest", ".html":
		return true
	}
	return false
}

// acceptsGzip reads Accept-Encoding, where "gzip;q=0" is a refusal.
func acceptsGzip(headers []string) bool {
	for _, one := range strings.Split(strings.Join(headers, ","), ",") {
		coding, params, _ := strings.Cut(one, ";")
		if !strings.EqualFold(strings.TrimSpace(coding), "gzip") {
			continue
		}
		q, given := strings.CutPrefix(strings.ToLower(strings.TrimSpace(params)), "q=")
		if !given {
			return true
		}
		weight, err := strconv.ParseFloat(q, 64)
		return err == nil && weight > 0
	}
	return false
}
