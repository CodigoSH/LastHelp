package web

import (
	"log/slog"
	"runtime/debug"
)

// guarded runs a piece of work that no request is waiting for, and keeps a
// panic in it from taking the whole server down. Only requests are covered by
// the recovering wrapper; a goroutine that panics ends the process.
func guarded(task string, work func()) {
	defer func() {
		if rec := recover(); rec != nil {
			slog.Error("panic in a background task", "task", task, "error", rec, "stack", string(debug.Stack()))
		}
	}()
	work()
}
