package middleware

import (
	"bufio"
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const stallWindow = 200 * time.Millisecond

func stallServer(t *testing.T, h http.HandlerFunc) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(Stalls(StallLimits{Window: stallWindow, MinRate: 1000})(h))
	t.Cleanup(s.Close)
	return s
}

// send writes a request head announcing length bytes, then whatever body does,
// and returns the status line the server answered with.
func send(t *testing.T, s *httptest.Server, length string, body func(net.Conn)) string {
	t.Helper()
	conn, err := net.Dial("tcp", s.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	_, _ = io.WriteString(conn, "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: "+length+"\r\n\r\n")
	go body(conn)
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	line, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil {
		t.Fatalf("the server was still waiting: %v", err)
	}
	return strings.TrimSpace(line)
}

func reads(w http.ResponseWriter, r *http.Request) {
	if _, err := io.ReadAll(r.Body); err != nil {
		http.Error(w, "stalled", http.StatusRequestTimeout)
	}
}

func TestABodyThatStopsArrivingIsCut(t *testing.T) {
	got := send(t, stallServer(t, reads), "1000", func(c net.Conn) { _, _ = io.WriteString(c, "ten bytes.") })
	if !strings.Contains(got, "408") {
		t.Fatalf("answered %q", got)
	}
}

func TestABodyNobodyReadsIsCutToo(t *testing.T) {
	ignores := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) }
	got := send(t, stallServer(t, ignores), "1000", func(net.Conn) {})
	if !strings.Contains(got, "403") {
		t.Fatalf("answered %q", got)
	}
}

func TestATrickleUnderTheMinimumRateIsCut(t *testing.T) {
	got := send(t, stallServer(t, reads), "1000", func(c net.Conn) {
		for range 100 {
			if _, err := io.WriteString(c, "x"); err != nil {
				return
			}
			time.Sleep(stallWindow / 4)
		}
	})
	if !strings.Contains(got, "408") {
		t.Fatalf("answered %q", got)
	}
}

func TestASteadyBodyMayTakeLongerThanTheWindow(t *testing.T) {
	got := send(t, stallServer(t, reads), "4000", func(c net.Conn) {
		for range 8 {
			_, _ = c.Write(bytes.Repeat([]byte("x"), 500))
			time.Sleep(stallWindow / 2)
		}
	})
	if !strings.Contains(got, "200") {
		t.Fatalf("answered %q", got)
	}
}

// A handler that works for longer than the window keeps its request: the limit
// is on the other end making no progress, not on the server taking its time.
func TestASlowHandlerIsNotCancelled(t *testing.T) {
	for name, body := range map[string]string{"without a body": "", "after reading one": "hello"} {
		t.Run(name, func(t *testing.T) {
			s := stallServer(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = io.ReadAll(r.Body)
				_, _ = r.Body.Read(make([]byte, 1)) // reading past the end changes nothing
				_, _ = io.WriteString(w, "one,")
				w.(http.Flusher).Flush()
				select {
				case <-time.After(3 * stallWindow):
					_, _ = io.WriteString(w, "two")
				case <-r.Context().Done():
				}
			})
			var sent io.Reader
			if body != "" {
				sent = strings.NewReader(body)
			}
			res, err := http.Post(s.URL, "text/plain", sent)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = res.Body.Close() }()
			got, err := io.ReadAll(res.Body)
			if err != nil || string(got) != "one,two" {
				t.Fatalf("got %q, %v", got, err)
			}
		})
	}
}

func TestAnAnswerNobodyReadsIsCut(t *testing.T) {
	gave := make(chan error, 1)
	s := stallServer(t, func(w http.ResponseWriter, _ *http.Request) {
		_, err := w.Write(make([]byte, 64<<20))
		gave <- err
	})
	conn, err := net.Dial("tcp", s.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	_, _ = io.WriteString(conn, "GET / HTTP/1.1\r\nHost: x\r\n\r\n")
	select {
	case err := <-gave:
		if err == nil {
			t.Fatal("64 MB went to a caller that reads nothing")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("still writing to a caller that reads nothing")
	}
}
