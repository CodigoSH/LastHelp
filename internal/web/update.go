package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/authz"
	"git.codigosh.com/CodigoSH/LastHelp/internal/core/settings"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/handoff"
	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/updater"
	"git.codigosh.com/CodigoSH/LastHelp/internal/version"
)

// ReleaseAPI and ReleaseDownloads are the one outbound address that is not the
// operator's choice, which is why SECURITY.md names it: the update path talks to
// our forge and to nothing else, with no intermediary.
const (
	ReleaseAPI       = "https://git.codigosh.com/api/v1/repos/CodigoSH/LastHelp"
	ReleaseDownloads = "https://git.codigosh.com/CodigoSH/LastHelp/releases/download"
)

func (s *Server) updater() updater.Updater {
	return updater.Updater{
		Out:          s.out,
		APIBase:      s.releaseAPI,
		DownloadBase: ReleaseDownloads,
		Keys:         version.ReleaseKeys,
		Current:      version.Current,
		SchemaVersion: func() (int, error) {
			return database.SchemaVersion(s.db)
		},
		// The copy taken before anything is replaced is a snapshot through the
		// connection, as the downloadable backup is, and not the file.
		Snapshot: func(target string) error {
			return database.Snapshot(s.db, target)
		},
		Now: s.now,
	}
}

// inContainer says whether replacing the binary would achieve anything.
//
// Inside a container it would not: the image is what comes back on the next
// restart, so an in-place update lasts exactly until something restarts the
// container and then silently reverts. Telling somebody to pull a new image is
// the honest answer; letting them press a button that appears to work and
// quietly undoes itself is not.
//
// A variable so a test can say which it is: the answer is a fact about the
// machine the tests run on, and a CI job that runs inside a container reaches
// the other branch of the status handler than a laptop does.
var inContainer = func() bool { return inContainerUnder("/") }

// inContainerUnder is inContainer against a root that a test can build.
//
// Each engine leaves its own mark: Docker writes /.dockerenv and Podman
// /run/.containerenv. The cgroup of the first process used to name the engine
// too, and under cgroup v2 — the default on every current distribution — it
// reads "0::/" and names nothing, which is how an image run by Podman offered
// an update the next restart would have undone.
func inContainerUnder(root string) bool {
	for _, mark := range []string{".dockerenv", "run/.containerenv"} {
		if _, err := os.Stat(filepath.Join(root, mark)); err == nil {
			return true
		}
	}
	if cgroup, err := os.ReadFile(filepath.Join(root, "proc/1/cgroup")); err == nil {
		text := string(cgroup)
		return strings.Contains(text, "docker") || strings.Contains(text, "containerd") ||
			strings.Contains(text, "kubepods")
	}
	return false
}

// replaceable says whether this process can put a new binary where its own
// is: whether it may write in that directory, asked by writing there.
//
// An installation made from a container image cannot — the image's binary
// belongs to root and the process runs as somebody else — wherever the image
// runs: Docker, Podman, an OCI image in Proxmox or anything else. Asking the
// directory rather than guessing the runtime is what covers all of them,
// including the ones nobody has named yet, and it is what the update itself
// would find out halfway through. The installer gives the binary to the user
// the service runs as, so an installation made with it always can.
//
// A variable so a test can say which it is.
var replaceable = func() bool {
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	return writableDir(filepath.Dir(exe))
}

// writableDir says whether a file can be made, and removed, in dir.
func writableDir(dir string) bool {
	f, err := os.CreateTemp(dir, ".lasthelp-update-check-")
	if err != nil {
		return false
	}
	name := f.Name()
	_ = f.Close()
	return os.Remove(name) == nil
}

// handleUpdateStatus says what is running and what could be.
func (s *Server) handleUpdateStatus(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}

	body := map[string]any{
		"current":   version.Current,
		"commit":    version.Commit,
		"container": inContainer(),
		// False when the binary cannot be replaced from here: the panel then
		// says there is a newer version and that the image is what to update,
		// rather than offering a button that fails halfway.
		"replaceable": inContainer() || replaceable(),
		"can_verify":  len(version.ReleaseKeys) > 0,
		"offline":     s.cfg.Offline,
	}

	// An update already under way is waited for by whoever looks, and nothing
	// else is asked while it runs.
	if s.updating.Load() {
		body["updating"] = true
		writeJSON(w, http.StatusOK, body)
		return
	}

	// Which channel this installation follows, so the panel can show it rather
	// than keeping a copy of the answer and drifting from it.
	body["beta"] = s.wantsBeta(r)

	// Every reason it could not check, said plainly rather than as an empty
	// answer that looks like "you are up to date".
	// In a container it still looks: the panel says a newer
	// image exists even though pulling it is done elsewhere. No keys are needed
	// to say that, only to install.
	switch {
	case s.cfg.Offline:
		body["reason"] = "error.update_offline"
	case len(version.ReleaseKeys) == 0 && !inContainer():
		body["reason"] = "error.update_unverifiable"
	default:
		ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
		defer cancel()

		release, err := s.updater().Latest(ctx, s.wantsBeta(r))
		switch {
		case errors.Is(err, updater.ErrNoRelease):
			// Reached, and there is nothing on this channel — which is what
			// every installation saw while only betas existed. Saying it could
			// not be reached sends somebody to check a firewall that is fine.
			body["reason"] = "error.update_none"
		case err != nil:
			slog.Warn("checking for updates", "error", err)
			body["reason"] = "error.update_unreachable"
		default:
			body["latest"] = release.Tag
			available := s.updater().Available(release)
			body["available"] = available
			if available {
				body["notes"] = release.Notes
			}
		}
	}

	writeJSON(w, http.StatusOK, body)
}

// handleUpdatePerform installs a release and restarts.
//
// Server-level: replacing the binary is not something an organisation's owner
// does to the machine somebody else is also using.
func (s *Server) handleUpdatePerform(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}
	if inContainer() {
		writeError(w, http.StatusBadRequest, "error.update_container")
		return
	}
	if !replaceable() {
		writeError(w, http.StatusBadRequest, "error.update_not_replaceable")
		return
	}

	// One at a time: two would write the same candidate beside the binary.
	if !s.updating.CompareAndSwap(false, true) {
		writeError(w, http.StatusConflict, "error.update_running")
		return
	}
	defer s.updating.Store(false)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	release, err := s.updater().Latest(ctx, s.wantsBeta(r))
	if err != nil {
		writeError(w, http.StatusBadGateway, "error.update_unreachable")
		return
	}
	if !s.updater().Available(release) {
		writeError(w, http.StatusBadRequest, "error.update_none")
		return
	}

	if strings.Contains(r.Header.Get("Accept"), "text/event-stream") {
		s.performStreaming(ctx, w, release)
		return
	}

	steps := make([]string, 0, 8)
	err = s.updater().Apply(ctx, release, s.cfg.DBFile, func(step updater.Step, detail string) {
		slog.Info("update", "step", string(step), "detail", detail)
		steps = append(steps, string(step))
	})
	if err != nil {
		slog.Error("the update was refused", "error", err, "release", release.Tag)
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"error": keyForUpdateError(err),
			"steps": steps,
		})
		return
	}

	slog.Info("updated; restarting", "release", release.Tag)

	// Answered before restarting, or the person who pressed the button gets a
	// severed connection and no way to tell success from failure.
	writeJSON(w, http.StatusOK, map[string]any{"installed": release.Tag, "steps": steps})
	if flusher, ok := w.(http.Flusher); ok {
		flusher.Flush()
	}

	go restart()
}

// UpdateSteps are the steps the panel's update dialog shows, in the order they
// run. Two of them are what make it safe: the new binary is made to run
// before it replaces anything, and the database is copied.
var UpdateSteps = []string{"signature", "download", "checksum", "prove", "backup", "install", "restart"}

// timelineStep says which step of the dialog an updater step belongs to. The
// checksum list is fetched to have something to verify the signature over, so
// the two are one step for the person watching.
func timelineStep(step updater.Step) string {
	switch step {
	case updater.StepChecksums, updater.StepSignature:
		return "signature"
	case updater.StepDownload:
		return "download"
	case updater.StepVerify:
		return "checksum"
	case updater.StepProve:
		return "prove"
	case updater.StepBackup:
		return "backup"
	default:
		return "install"
	}
}

// performStreaming installs a release and reports each step as it happens,
// one server-sent event per change, so the
// dialog's timeline moves while the work is done rather than after.
//
// The stream ends in one of two ways. A step fails, and its event carries the
// reason; or the install is done, "restart" is announced as running, and the
// process replaces itself — the page then waits for the new version to answer.
func (s *Server) performStreaming(ctx context.Context, w http.ResponseWriter, release updater.Release) {
	installed := streamUpdate(w, func(progress func(updater.Step, string)) error {
		err := s.updater().Apply(ctx, release, s.cfg.DBFile, progress)
		if err != nil {
			slog.Error("the update was refused", "error", err, "release", release.Tag)
		}
		return err
	})
	if !installed {
		return
	}
	slog.Info("updated; restarting", "release", release.Tag)
	go restart()
}

// streamUpdate runs apply and turns its progress into the dialog's events,
// and says whether the release was installed. Apart from the updater so the
// events can be checked without a release server.
func streamUpdate(w http.ResponseWriter, apply func(progress func(updater.Step, string)) error) bool {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	// A reverse proxy that buffers would hold every event until the end, and
	// the timeline would jump from empty to finished.
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher, _ := w.(http.Flusher)

	send := func(step, status, errKey string) {
		event := map[string]string{"step": step, "status": status}
		if errKey != "" {
			event["error"] = errKey
		}
		payload, _ := json.Marshal(event)
		_, _ = fmt.Fprintf(w, "data: %s\n\n", payload)
		if flusher != nil {
			flusher.Flush()
		}
	}

	current := ""
	err := apply(func(step updater.Step, detail string) {
		slog.Info("update", "step", string(step), "detail", detail)
		next := timelineStep(step)
		if next == current {
			return
		}
		if current != "" {
			send(current, "ok", "")
		}
		send(next, "running", "")
		current = next
	})
	if err != nil {
		if current == "" {
			current = UpdateSteps[0]
		}
		send(current, "error", keyForUpdateError(err))
		return false
	}
	send(current, "ok", "")
	send("restart", "running", "")
	return true
}

// restart replaces this process with the binary now on disk.
//
// Re-executing ourselves with our own path and our own arguments — nothing here
// comes from a request. If exec fails there is nothing sensible left to do but
// exit and let whatever supervises this start it again, which is what a systemd
// unit with Restart=on-failure is for.
//
// Which is why it exits NON-ZERO. This said os.Exit(0) while the comment above
// it said what it says now, and the two disagreed in the worst possible place:
// `Restart=on-failure` does not restart a unit that exited successfully. The
// operator pressed update, was told it worked, and the service stopped and
// stayed stopped — on the one path that runs when an update has already gone
// wrong.
func restart() {
	time.Sleep(500 * time.Millisecond)

	path, err := executablePath()
	if err != nil {
		slog.Error("could not find our own binary to restart", "error", err)
		exitProcess(1)
		return
	}
	// The server stops accepting, answers what is in flight and hands its
	// listening socket to the new process, so the port never closes and a proxy
	// in front never sees a server that failed. The socket stays open until the
	// exec has happened: closing it earlier would close the port the new process
	// is about to take.
	env, socket := handoff.Begin(os.Environ())
	err = execSelf(path, os.Args, env)
	runtime.KeepAlive(socket)
	if err != nil {
		slog.Error("could not restart; exiting for the supervisor", "error", err)
		exitProcess(1)
		return
	}
}

// Variables so a test can watch what this decides. Calling the real ones in a
// test either replaces the test binary or ends the run, and the thing worth
// asserting is the exit code: it is what decides whether the service comes
// back.
var (
	executablePath = os.Executable
	execSelf       = syscall.Exec
	exitProcess    = os.Exit
)

func keyForUpdateError(err error) string {
	switch {
	case errors.Is(err, syscall.ENOSPC):
		return "error.update_disk_full"
	case errors.Is(err, updater.ErrDownload):
		return "error.update_download"
	case errors.Is(err, updater.ErrNoKeys):
		return "error.update_unverifiable"
	case errors.Is(err, updater.ErrUnsigned), errors.Is(err, updater.ErrBadSignature):
		return "error.update_bad_signature"
	case errors.Is(err, updater.ErrBadChecksum):
		return "error.update_bad_checksum"
	case errors.Is(err, updater.ErrWontRun):
		return "error.update_wont_run"
	case errors.Is(err, updater.ErrOlderThanDatabase):
		return "error.update_too_old"
	default:
		return "error.update_failed"
	}
}

// wantsBeta answers which channel this installation follows.
//
// The query parameter still wins, so a check can be made against the other
// channel without changing what the server follows — which is what "show me
// what a beta would be" needs.
//
// With no channel chosen, an installation follows the one it came from: a
// pre-release follows the betas. It used to follow the stable channel, and
// while only betas are published that channel answers "nothing here" — so a
// beta installation was told it was up to date with the next beta out.
func (s *Server) wantsBeta(r *http.Request) bool {
	if value := r.URL.Query().Get("beta"); value != "" {
		return value == "true"
	}
	return s.betaChannel()
}

// followsBeta is the channel an installation follows: the one chosen, or with
// none chosen, the one its own version came from.
func followsBeta(channel, current string) bool {
	if channel == "" {
		return updater.Prerelease(current)
	}
	return channel == "beta"
}

type channelChange struct {
	Beta bool `json:"beta"`
}

// handleSetChannel remembers which channel to follow.
func (s *Server) handleSetChannel(w http.ResponseWriter, r *http.Request) {
	if !s.may(w, r, authz.ManageServer, authz.Scope{}) {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, panelBodyLimit)
	var in channelChange
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "error.bad_request")
		return
	}
	channel := "stable"
	if in.Beta {
		channel = "beta"
	}
	if err := s.settings().Set(settings.UpdateChannel, channel); err != nil {
		writeError(w, http.StatusInternalServerError, "error.internal")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"beta": in.Beta})
}
