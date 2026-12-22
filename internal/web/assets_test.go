package web

import (
	"bytes"
	"compress/gzip"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"
)

// asked sends one request as a browser that has been here, or has not, would.
func asked(t *testing.T, i *instance, url string, headers map[string]string) (*http.Response, []byte) {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, i.server.URL+url, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Named by hand, so the transport leaves the answer as it was sent.
	req.Header.Set("Accept-Encoding", "identity")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return resp, body
}

// Every file the page asks for travelled whole on every visit: close to a
// megabyte, uncompressed, with nothing telling the browser it could keep it.
func TestThePagesFilesTravelCompressedAndAreKept(t *testing.T) {
	i := newInstance(t)
	_, page := asked(t, i, "/", nil)
	named := regexp.MustCompile(`"(/[^"]+\?v=[0-9a-f]+)"`).FindAllSubmatch(page, -1)
	if len(named) < 2 {
		t.Fatalf("the page names %d stamped files, want the script and the sheet", len(named))
	}
	urls := []string{}
	for _, m := range named {
		urls = append(urls, string(m[1]))
	}
	_, stamp, _ := strings.Cut(urls[0], "?")
	urls = append(urls, "/locales/en.json?"+stamp)

	for _, url := range urls {
		_, plain := asked(t, i, url, nil)
		resp, sent := asked(t, i, url, map[string]string{"Accept-Encoding": "gzip, br"})
		if got := resp.Header.Get("Content-Encoding"); got != "gzip" {
			t.Errorf("%s travels as %q, want gzip", url, got)
			continue
		}
		if len(sent)*2 > len(plain) {
			t.Errorf("%s: %d bytes sent of %d", url, len(sent), len(plain))
		}
		zip, err := gzip.NewReader(bytes.NewReader(sent))
		if err != nil {
			t.Fatal(err)
		}
		if opened, err := io.ReadAll(zip); err != nil || !bytes.Equal(opened, plain) {
			t.Errorf("%s does not open to the file itself (%v)", url, err)
		}
		if got := resp.Header.Get("Cache-Control"); !strings.Contains(got, "immutable") {
			t.Errorf("%s says %q, want it kept", url, got)
		}
		if got := resp.Header.Get("Vary"); !strings.Contains(got, "Accept-Encoding") {
			t.Errorf("%s: Vary is %q", url, got)
		}
		// Somebody new is handed their cookie in this very answer, so only their
		// own browser may keep it: a cache on the way would give it to others.
		if got := resp.Header.Get("Cache-Control"); !strings.Contains(got, "private") || strings.Contains(got, "public") {
			t.Errorf("%s: Cache-Control is %q, which lets a shared cache keep a visitor's cookie", url, got)
		}
	}
}

// Kept for a year is only true of the name this build gave the file.
func TestOnlyThisBuildsNameIsKeptForAYear(t *testing.T) {
	i := newInstance(t)
	for _, url := range []string{"/main.js", "/main.js?v=0123456789abcdef", "/sw.js", "/logo.svg", "/"} {
		resp, _ := asked(t, i, url, nil)
		if got := resp.Header.Get("Cache-Control"); resp.StatusCode != http.StatusOK || got != "no-cache" {
			t.Errorf("%s: %d, %q, want 200 and no-cache", url, resp.StatusCode, got)
		}
	}
	_, page := asked(t, i, "/", nil)
	stamp := regexp.MustCompile(`\?v=[0-9a-f]+`).Find(page)
	resp, _ := asked(t, i, "/nothing.js"+string(stamp), nil)
	if got := resp.Header.Get("Cache-Control"); resp.StatusCode != http.StatusNotFound || strings.Contains(got, "max-age") {
		t.Errorf("a file that is not there: %d, %q", resp.StatusCode, got)
	}
}

// Without a stamp the browser asks each time, and is told in a few bytes.
func TestAnUnchangedFileIsNotSentAgain(t *testing.T) {
	i := newInstance(t)
	for _, coding := range []string{"identity", "gzip"} {
		first, _ := asked(t, i, "/logo.svg", map[string]string{"Accept-Encoding": coding})
		again, body := asked(t, i, "/logo.svg", map[string]string{"Accept-Encoding": coding, "If-None-Match": first.Header.Get("ETag")})
		if again.StatusCode != http.StatusNotModified || len(body) != 0 {
			t.Errorf("%s: %d with %d bytes, want 304 and none", coding, again.StatusCode, len(body))
		}
	}
}

func TestAnAssetIsSentInAFormTheReaderAsked(t *testing.T) {
	text := strings.Repeat("a line of the sheet\n", 200)
	files := fstest.MapFS{
		"main.js":   {Data: []byte(text)},
		"tiny.css":  {Data: []byte("a{}")},
		"photo.png": {Data: []byte(text)},
	}
	served := newAssetServer(files, `<script src="/main.js?v=abc123"></script>`)
	if served.stamp != "abc123" {
		t.Fatalf("the stamp read from the page is %q", served.stamp)
	}
	get := func(name string, headers map[string]string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, "/"+name, nil)
		for k, v := range headers {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		if !served.serve(w, r, name) {
			t.Fatalf("%s was not found", name)
		}
		return w
	}

	for accept, want := range map[string]string{
		"":                 "",
		"br":               "",
		"gzip":             "gzip",
		"br, GZIP;q=0.5":   "gzip",
		"gzip;q=0, br":     "",
		"gzip;q=0.000":     "",
		"x-gzip-other":     "",
		"deflate, gzip, *": "gzip",
	} {
		if got := get("main.js", map[string]string{"Accept-Encoding": accept}).Header().Get("Content-Encoding"); got != want {
			t.Errorf("Accept-Encoding %q is answered with %q, want %q", accept, got, want)
		}
	}
	for _, name := range []string{"tiny.css", "photo.png"} {
		if got := get(name, map[string]string{"Accept-Encoding": "gzip"}).Header().Get("Content-Encoding"); got != "" {
			t.Errorf("%s was compressed, which saves nothing", name)
		}
	}
	part := get("main.js", map[string]string{"Accept-Encoding": "gzip", "Range": "bytes=2-5"})
	if part.Code != http.StatusPartialContent || part.Body.String() != text[2:6] || part.Header().Get("Content-Encoding") != "" {
		t.Errorf("a range: %d %q %q", part.Code, part.Body.String(), part.Header().Get("Content-Encoding"))
	}
	plain, zipped := get("main.js", nil).Header().Get("ETag"), get("main.js", map[string]string{"Accept-Encoding": "gzip"}).Header().Get("ETag")
	if plain == "" || plain == zipped {
		t.Errorf("the two forms share the tag %q", plain)
	}
}

// Taking the file server's place must not change what kind each file says it is.
func TestEveryFileKeepsItsKind(t *testing.T) {
	i := newInstance(t)
	dist, err := fs.Sub(content, "dist")
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{
		"main.js": "text/javascript", "styles/theme.css": "text/css", "locales/en.json": "application/json",
		"logo.svg": "image/svg+xml", "manifest.webmanifest": "application/manifest+json", "icon-192.png": "image/png",
	} {
		resp, body := asked(t, i, "/"+name, nil)
		if got := resp.Header.Get("Content-Type"); !strings.HasPrefix(got, want) {
			t.Errorf("%s says it is %q, want %s", name, got, want)
		}
		if raw, _ := fs.ReadFile(dist, name); !bytes.Equal(raw, body) {
			t.Errorf("%s did not arrive whole", name)
		}
	}
}
