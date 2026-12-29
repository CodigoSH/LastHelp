package middleware

import (
	"io"
	"net/http"
	"time"
)

// StallLimits is how long a connection may make no headway.
type StallLimits struct {
	// Window is the longest one read of a body, or one write of an answer, may
	// wait for the other end.
	Window time.Duration
	// MinRate is the bytes a second a body has to average once its first
	// window is spent, so that one byte now and then does not hold a
	// connection for good.
	MinRate int64
}

// DefaultStallLimits lets any real connection through, a slow phone included.
var DefaultStallLimits = StallLimits{Window: 30 * time.Second, MinRate: 4 << 10}

// writeChunk is the most written under one deadline, so a large answer is not
// held to the time of a small one.
const writeChunk = 32 << 10

// Stalls cuts a request whose body stops arriving or whose answer stops being
// read. It limits the time without progress, never the time a request takes: a
// large backup, a streamed update or a slow forge call run as long as they need.
func Stalls(limits StallLimits) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			rc := http.NewResponseController(w)
			// Without a body the server is already listening for the caller
			// going away, and a read deadline would read as exactly that.
			var body *stallBody
			if r.Body != nil && r.Body != http.NoBody {
				body = &stallBody{ReadCloser: r.Body, rc: rc, limits: limits, started: time.Now()}
				// Also for a body no handler reads: the server drains it
				// before it can take the next request.
				body.arm()
				r.Body = body
			}
			sw := &stallWriter{ResponseWriter: w, rc: rc, window: limits.Window, body: body}
			next.ServeHTTP(sw, r)
			// What is still buffered is sent after this returns.
			sw.arm()
		})
	}
}

type stallBody struct {
	io.ReadCloser
	rc       *http.ResponseController
	limits   StallLimits
	started  time.Time
	read     int64
	done     bool
	deadline time.Time
}

func (b *stallBody) arm() {
	deadline := time.Now().Add(b.limits.Window)
	paid := b.started.Add(b.limits.Window + time.Duration(b.read/b.limits.MinRate)*time.Second)
	if paid.Before(deadline) {
		deadline = paid
	}
	b.deadline = deadline
	_ = b.rc.SetReadDeadline(deadline) // a test recorder has no connection
}

func (b *stallBody) Read(p []byte) (int, error) {
	// Once the body is over the server clears the deadline itself; setting
	// one again would cancel the request when it expired.
	if !b.done {
		b.arm()
	}
	n, err := b.ReadCloser.Read(p)
	b.read += int64(n)
	if err != nil {
		b.done = true
	}
	return n, err
}

type stallWriter struct {
	http.ResponseWriter
	rc     *http.ResponseController
	window time.Duration
	body   *stallBody
}

func (w *stallWriter) arm() {
	from := time.Now()
	// The server drains an unread body before the first byte of the answer, so
	// the wait for that body is not time the answer was given.
	if w.body != nil && !w.body.done && w.body.deadline.After(from) {
		from = w.body.deadline
	}
	_ = w.rc.SetWriteDeadline(from.Add(w.window))
}

func (w *stallWriter) Write(p []byte) (int, error) {
	written := 0
	for {
		chunk := p[written:]
		if len(chunk) > writeChunk {
			chunk = chunk[:writeChunk]
		}
		w.arm()
		n, err := w.ResponseWriter.Write(chunk)
		written += n
		if err != nil || written >= len(p) {
			return written, err
		}
	}
}

func (w *stallWriter) WriteHeader(status int) {
	w.arm()
	w.ResponseWriter.WriteHeader(status)
}

func (w *stallWriter) Flush() {
	w.arm()
	_ = w.rc.Flush()
}

// Unwrap lets http.ResponseController reach the connection underneath.
func (w *stallWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }
