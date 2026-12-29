package web

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAnAnswerWrittenOnTheSpotIsCompressed(t *testing.T) {
	long := strings.Repeat(`{"title":"a report"},`, 200)
	for _, tc := range []struct {
		name, accept, kind, body string
		status                   int
		zipped                   bool
	}{
		{"a list", "gzip", "application/json; charset=utf-8", long, 200, true},
		{"a short answer", "gzip", "application/json", `{"ok":true}`, 200, false},
		{"a browser that does not take it", "gzip;q=0", "application/json", long, 200, false},
		{"a picture", "gzip", "image/webp", long, 200, false},
		{"an event stream", "gzip", "text/event-stream", long, 200, false},
		{"a refusal", "gzip", "application/json", long, 429, false},
		{"no body", "gzip", "", "", 204, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := compressResponses(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", tc.kind)
				w.WriteHeader(tc.status)
				if tc.body != "" {
					_, _ = io.WriteString(w, tc.body)
				}
			}))
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.Header.Set("Accept-Encoding", tc.accept)
			res := httptest.NewRecorder()
			h.ServeHTTP(res, req)

			if res.Code != tc.status {
				t.Fatalf("status = %d, want %d", res.Code, tc.status)
			}
			got := res.Body.String()
			if zipped := res.Header().Get("Content-Encoding") == "gzip"; zipped != tc.zipped {
				t.Fatalf("compressed = %v, want %v", zipped, tc.zipped)
			}
			if tc.zipped {
				if len(got) >= len(tc.body) {
					t.Errorf("compressed to %d bytes from %d", len(got), len(tc.body))
				}
				r, err := gzip.NewReader(res.Body)
				if err != nil {
					t.Fatal(err)
				}
				plain, err := io.ReadAll(r)
				if err != nil {
					t.Fatal(err)
				}
				got = string(plain)
			}
			if got != tc.body {
				t.Errorf("the body changed on the way: %d bytes, want %d", len(got), len(tc.body))
			}
		})
	}
}

func TestAStreamLeavesAsItIsWritten(t *testing.T) {
	res := httptest.NewRecorder()
	h := compressResponses(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: one\n\n")
		w.(http.Flusher).Flush()
		if !res.Flushed || res.Body.String() != "data: one\n\n" {
			t.Errorf("the first event was held back: flushed=%v body=%q", res.Flushed, res.Body)
		}
	}))
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	h.ServeHTTP(res, req)
}
