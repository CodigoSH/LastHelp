package updater

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/outbound"
)

// forge is a stand-in for our own release server: it serves a release, its
// checksums, the signature, and a binary — all in memory, no network.
type forge struct {
	server *httptest.Server

	tag       string
	binary    []byte
	sums      []byte
	signature []byte
	omitSig   bool
}

func newForge(t *testing.T, key ed25519.PrivateKey, tag string, binary []byte) *forge {
	t.Helper()

	name := fmt.Sprintf("lasthelp-%s-%s", runtime.GOOS, runtime.GOARCH)
	sum := sha256.Sum256(binary)
	sums := []byte(hex.EncodeToString(sum[:]) + "  " + name + "\n")

	f := &forge{
		tag: tag, binary: binary, sums: sums,
		signature: ed25519.Sign(key, sums),
	}

	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The asset paths first, and deliberately: they live under
		// /releases/download/, so a Contains("/releases") arm placed above them
		// answers a download with a JSON release list. Which is what the first
		// version of this did, and every test then failed on a bad signature
		// while nothing was wrong with the signing.
		switch {
		case strings.HasSuffix(r.URL.Path, "SHA256SUMS.sig"):
			if f.omitSig {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			_, _ = w.Write([]byte(base64.StdEncoding.EncodeToString(f.signature) + "\n"))
		case strings.HasSuffix(r.URL.Path, "SHA256SUMS"):
			_, _ = w.Write(f.sums)
		case strings.HasSuffix(r.URL.Path, name):
			_, _ = w.Write(f.binary)
		case strings.HasSuffix(r.URL.Path, "/releases/latest"):
			fmt.Fprintf(w, `{"tag_name":%q,"body":"notes","draft":false,"prerelease":false}`, f.tag)
		case strings.Contains(r.URL.Path, "/releases"):
			fmt.Fprintf(w, `[{"tag_name":%q,"body":"notes","draft":false,"prerelease":true}]`, f.tag)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(f.server.Close)
	return f
}

// candidateBinary writes a small shell script that answers `version` the way the
// real binary does. It is enough to exercise "prove it runs", which is the
// point — the test is about the updater, not about Go compilation.
func candidateBinary(schema int) []byte {
	return []byte("#!/bin/sh\n" +
		`if [ "$1" = "version" ]; then echo '{"version":"v9.9.9","commit":"abc","schema":` +
		fmt.Sprint(schema) + `}'; exit 0; fi` + "\nexit 1\n")
}

func updaterFor(t *testing.T, f *forge, keys []string, schema int) (Updater, string) {
	t.Helper()

	// A stand-in for the running binary, in its own directory: Apply writes the
	// candidate beside it and renames over it.
	dir := t.TempDir()
	running := filepath.Join(dir, "lasthelp")
	if err := os.WriteFile(running, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}

	return Updater{
		Out:           outbound.New(false, 10*time.Second),
		APIBase:       f.server.URL + "/api/v1/repos/CodigoSH/LastHelp",
		DownloadBase:  f.server.URL + "/releases/download",
		Keys:          keys,
		Current:       "v1.0.0",
		SchemaVersion: func() (int, error) { return schema, nil },
		// The real one is database.Snapshot, tested where the database is.
		Snapshot: func(target string) error { return os.WriteFile(target, []byte("a copy"), 0o600) },
		Now:      time.Now,
	}, running
}

// applyIn runs Apply with os.Executable pointing at our stand-in, which is what
// makes this testable at all: the real one replaces the test binary.
func applyIn(t *testing.T, u Updater, running string, release Release, dbPath string) error {
	t.Helper()
	original := executable
	executable = func() (string, error) { return running, nil }
	t.Cleanup(func() { executable = original })
	return u.Apply(context.Background(), release, dbPath, nil)
}

func keyPair(t *testing.T) (ed25519.PrivateKey, string) {
	t.Helper()
	public, private, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	return private, base64.StdEncoding.EncodeToString(public)
}

func TestAGoodUpdateIsInstalled(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)

	release, err := u.Latest(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	if release.Tag != "v1.1.0" || !u.Available(release) {
		t.Fatalf("latest came back %+v, available=%v", release, u.Available(release))
	}

	if err := applyIn(t, u, running, release, ""); err != nil {
		t.Fatalf("a good update was refused: %v", err)
	}

	installed, err := os.ReadFile(running)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(installed), `"schema":5`) {
		t.Error("the binary was not replaced")
	}
	if _, err := os.Stat(running + ".candidate"); !os.IsNotExist(err) {
		t.Error("the candidate file was left behind")
	}
}

// The binary an update replaces is kept beside the new one, so going back is a
// rename; and a refused update leaves the one from the update before it alone.
func TestTheReplacedBinaryIsKeptAsOld(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	before, err := os.ReadFile(running)
	if err != nil {
		t.Fatal(err)
	}

	release, err := u.Latest(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	if err := applyIn(t, u, running, release, ""); err != nil {
		t.Fatal(err)
	}

	kept, err := os.ReadFile(running + ".old")
	if err != nil {
		t.Fatalf("the replaced binary was not kept: %v", err)
	}
	if string(kept) != string(before) {
		t.Error(".old is not the binary that was replaced")
	}
	now, _ := os.ReadFile(running)
	if string(now) == string(before) {
		t.Error("the binary was not replaced")
	}
}

func TestARefusedUpdateLeavesThePreviousBinaryAlone(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(1))
	u, running := updaterFor(t, f, []string{public}, 9) // older than the database
	old := running + ".old"
	if err := os.WriteFile(old, []byte("earlier"), 0o755); err != nil {
		t.Fatal(err)
	}

	release, err := u.Latest(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	if err := applyIn(t, u, running, release, ""); err == nil {
		t.Fatal("it was not refused")
	}
	if got, _ := os.ReadFile(old); string(got) != "earlier" {
		t.Errorf(".old was touched by an update that never replaced anything: %q", got)
	}
}

// TestABinaryLargerThanAForgeReplyIsInstalled.
//
// Real release binaries are 13 MB, and the gate bounds forge replies at 8 MiB:
// every update failed its checksum because the download arrived cut off. The
// stand-in binaries elsewhere are a few bytes, which is why no test saw it.
func TestABinaryLargerThanAForgeReplyIsInstalled(t *testing.T) {
	// The script exits before the shell reaches the padding.
	big := append(candidateBinary(5), []byte("#"+strings.Repeat("x", outbound.MaxResponseBytes+(1<<20))+"\n")...)
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", big)
	u, running := updaterFor(t, f, []string{public}, 2)

	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); err != nil {
		t.Fatalf("a binary past the forge bound was refused: %v", err)
	}
	if info, err := os.Stat(running); err != nil || info.Size() != int64(len(big)) {
		t.Errorf("the installed binary is not the one published: %v, %v", info, err)
	}
}

// TestAnUnsignedReleaseIsRefused.
//
// Never a fallback to checksum-only: a host that could tamper with the binary
// could also delete the signature, and falling back turns that into a way to
// strip the check rather than a failure.
func TestAnUnsignedReleaseIsRefused(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	f.omitSig = true

	u, running := updaterFor(t, f, []string{public}, 2)
	err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, "")
	if !errors.Is(err, ErrUnsigned) {
		t.Fatalf("got %v, want ErrUnsigned", err)
	}
	assertNotReplaced(t, running)
}

func TestSomebodyElsesSignatureIsRefused(t *testing.T) {
	private, _ := keyPair(t)
	_, otherPublic := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))

	u, running := updaterFor(t, f, []string{otherPublic}, 2)
	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); !errors.Is(err, ErrBadSignature) {
		t.Fatalf("got %v, want ErrBadSignature", err)
	}
	assertNotReplaced(t, running)
}

// TestATamperedBinaryIsRefused.
//
// The checksums are signed; the binary is not. This is the step that connects
// the two, and without it the signature protects a list nothing is checked
// against.
func TestATamperedBinaryIsRefused(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	// The server hands out something other than what was signed.
	f.binary = append(f.binary, []byte("\n# and a little extra\n")...)

	u, running := updaterFor(t, f, []string{public}, 2)
	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); !errors.Is(err, ErrBadChecksum) {
		t.Fatalf("got %v, want ErrBadChecksum", err)
	}
	assertNotReplaced(t, running)
}

// TestABuildWithNoKeysWillNotUpdate.
//
// No key does not mean accept anything.
func TestABuildWithNoKeysWillNotUpdate(t *testing.T) {
	private, _ := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))

	u, running := updaterFor(t, f, nil, 2)
	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); !errors.Is(err, ErrNoKeys) {
		t.Fatalf("got %v, want ErrNoKeys", err)
	}
	assertNotReplaced(t, running)
}

// TestABinaryThatDoesNotRunIsRefusedBeforeTheSwap.
//
// The wrong architecture, a truncated download, a library this machine does not
// have — every way a download can be intact and useless. Finding out after the
// swap means finding out by being down.
func TestABinaryThatDoesNotRunIsRefusedBeforeTheSwap(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", []byte("this is not a program"))

	u, running := updaterFor(t, f, []string{public}, 2)
	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); !errors.Is(err, ErrWontRun) {
		t.Fatalf("got %v, want ErrWontRun", err)
	}
	assertNotReplaced(t, running)
}

// TestABinaryOlderThanTheDatabaseIsRefused.
//
// With a beta channel somebody will eventually install an older binary over a
// newer database. The failure without this guard is not a crash: it is an old
// binary writing rows that ignore columns it does not know about.
func TestABinaryOlderThanTheDatabaseIsRefused(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(1))

	u, running := updaterFor(t, f, []string{public}, 4) // database is at 4
	err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, "")
	if !errors.Is(err, ErrOlderThanDatabase) {
		t.Fatalf("got %v, want ErrOlderThanDatabase", err)
	}
	if !strings.Contains(err.Error(), "schema 1") || !strings.Contains(err.Error(), "at 4") {
		t.Errorf("the message does not say which is which: %v", err)
	}
	assertNotReplaced(t, running)
}

// TestTheDatabaseIsBackedUpBeforeAnythingIsReplaced.
//
// The moment somebody wants a backup is after it is too late to take one. The
// copy is taken by whoever owns the connection (it is not a copy of the file:
// see backup), written under another name, and only named like a backup once it
// is whole.
func TestTheDatabaseIsBackedUpBeforeAnythingIsReplaced(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)

	db := filepath.Join(filepath.Dir(running), "lasthelp.db")
	if err := os.WriteFile(db, []byte("the database as it was"), 0o600); err != nil {
		t.Fatal(err)
	}
	var asked string
	u.Snapshot = func(target string) error {
		asked = target
		return os.WriteFile(target, []byte("a consistent copy"), 0o644)
	}

	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, db); err != nil {
		t.Fatal(err)
	}

	saved, err := os.ReadFile(db + ".before-v1.1.0")
	if err != nil {
		t.Fatalf("no backup was taken: %v", err)
	}
	if string(saved) != "a consistent copy" {
		t.Errorf("the backup holds %q", saved)
	}
	if asked != db+".before-v1.1.0.partial" {
		t.Errorf("the copy was taken to %q, not under a name that is not a backup's yet", asked)
	}
	if _, err := os.Stat(asked); !os.IsNotExist(err) {
		t.Error("the unfinished name was left behind")
	}
	info, err := os.Stat(db + ".before-v1.1.0")
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("the copy is %v: a copy of the whole database is for whoever runs the server only", info.Mode().Perm())
	}
}

// A copy that could not be taken stops the update before anything is replaced:
// an update nobody can undo is not worth it.
func TestACopyThatFailsStopsTheUpdate(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	db := filepath.Join(filepath.Dir(running), "lasthelp.db")
	u.Snapshot = func(target string) error {
		_ = os.WriteFile(target, []byte("half of it"), 0o600)
		return errors.New("the disk is full")
	}

	err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, db)
	if err == nil || !strings.Contains(err.Error(), "the disk is full") {
		t.Fatalf("got %v, want the copy's failure", err)
	}
	assertNotReplaced(t, running)
	for _, left := range []string{db + ".before-v1.1.0", db + ".before-v1.1.0.partial"} {
		if _, err := os.Stat(left); !os.IsNotExist(err) {
			t.Errorf("%s was left behind", filepath.Base(left))
		}
	}
}

// No way to take a copy is not "no copy needed". The file of a running database
// is not a copy, so the updater does not fall back to it.
func TestWithoutAWayToCopyTheDatabaseNothingIsReplaced(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	u.Snapshot = nil
	db := filepath.Join(filepath.Dir(running), "lasthelp.db")

	err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, db)
	if !errors.Is(err, ErrNoBackup) {
		t.Fatalf("got %v, want ErrNoBackup", err)
	}
	assertNotReplaced(t, running)
}

// An update with no database to protect asks for no copy.
func TestAnUpdateWithNoDatabaseTakesNoCopy(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	u.Snapshot = func(string) error { t.Error("a copy was asked for with no database"); return nil }

	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); err != nil {
		t.Fatal(err)
	}
}

// An upgrade every few weeks would leave a whole copy of the database for ever.
// The three newest stay; only files named like ours are ever looked at.
func TestOnlyTheThreeNewestCopiesAreKept(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	dir := filepath.Dir(running)
	db := filepath.Join(dir, "lasthelp.db")

	now := time.Now()
	old := map[string]time.Duration{
		"lasthelp.db.before-v0.9.0": -50 * 24 * time.Hour,
		"lasthelp.db.before-v1.0.0": -40 * 24 * time.Hour,
		"lasthelp.db.before-v1.0.1": -30 * 24 * time.Hour,
		"lasthelp.db.before-v1.0.2": -20 * 24 * time.Hour,
		// The journal the installer copies with a database: not a copy of its
		// own, and it goes or stays with the one it belongs to.
		"lasthelp.db.before-v1.0.0-wal": -1 * time.Hour,
		"lasthelp.db.before-v1.0.2-wal": -20 * 24 * time.Hour,
		// Left by the installer beside a release this update is copying again.
		"lasthelp.db.before-v1.1.0-wal": -60 * 24 * time.Hour,
	}
	for name, age := range old {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, now.Add(age), now.Add(age)); err != nil {
			t.Fatal(err)
		}
	}
	// What is not a copy of ours is never touched, however it is named.
	for _, name := range []string{"lasthelp.db", "lasthelp.db-wal", "lasthelp.db.notes", "other.db.before-v1.0.0"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, db); err != nil {
		t.Fatal(err)
	}

	for _, gone := range []string{"lasthelp.db.before-v0.9.0", "lasthelp.db.before-v1.0.0",
		"lasthelp.db.before-v1.0.0-wal", "lasthelp.db.before-v1.1.0-wal"} {
		if _, err := os.Stat(filepath.Join(dir, gone)); !os.IsNotExist(err) {
			t.Errorf("%s was kept", gone)
		}
	}
	for _, kept := range []string{"lasthelp.db.before-v1.0.1", "lasthelp.db.before-v1.0.2", "lasthelp.db.before-v1.0.2-wal",
		"lasthelp.db.before-v1.1.0",
		"lasthelp.db", "lasthelp.db-wal", "lasthelp.db.notes", "other.db.before-v1.0.0"} {
		if _, err := os.Stat(filepath.Join(dir, kept)); err != nil {
			t.Errorf("%s was removed: %v", kept, err)
		}
	}
}

// A copy of the same release from an attempt that failed afterwards, and the
// unfinished name an attempt that crashed left, do not get in the way of the next.
func TestAnEarlierAttemptsLeftoversDoNotGetInTheWay(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	db := filepath.Join(filepath.Dir(running), "lasthelp.db")

	if err := os.WriteFile(db+".before-v1.1.0", []byte("from the attempt before"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(db+".before-v1.1.0.partial", []byte("a crash left this"), 0o600); err != nil {
		t.Fatal(err)
	}
	u.Snapshot = func(target string) error {
		if _, err := os.Stat(target); err == nil {
			return errors.New("the name for the copy was not free")
		}
		return os.WriteFile(target, []byte("this attempt's copy"), 0o600)
	}

	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, db); err != nil {
		t.Fatal(err)
	}
	saved, err := os.ReadFile(db + ".before-v1.1.0")
	if err != nil || string(saved) != "this attempt's copy" {
		t.Errorf("the copy holds %q (%v)", saved, err)
	}
}

// TestVersionsCompareAsNumbers.
//
// Comparing tags as strings makes v1.10.0 older than v1.9.0 — a bug that only
// turns up at the tenth release, by which point nobody is looking at this.
func TestVersionsCompareAsNumbers(t *testing.T) {
	cases := []struct {
		candidate, current string
		want               bool
	}{
		{"v1.1.0", "v1.0.0", true},
		{"v1.10.0", "v1.9.0", true}, // the one string comparison gets wrong
		{"v1.9.0", "v1.10.0", false},
		{"v2.0.0", "v1.99.99", true},
		{"v1.0.0", "v1.0.0", false},
		{"v1.0.0", "v1.0.1", false},
		{"v1.0.0", "v1.0.0-Beta.01", true},  // a release beats its own beta
		{"v1.0.0-Beta.02", "v1.0.0", false}, // and nothing beats a release
		{"v1.2.0-Beta.01", "v1.1.0", true},
		// Between betas of one version: the case that kept every beta where
		// it was installed.
		{"v1.0.0-Beta.04", "1.0.0-Beta.03", true},
		{"v1.0.0-Beta.03", "v1.0.0-Beta.04", false},
		{"v1.0.0-Beta.04", "v1.0.0-Beta.04", false},
		{"v1.0.0-Beta.10", "v1.0.0-Beta.9", true}, // numbers, not strings
		{"v1.0.0-RC.1", "v1.0.0-Beta.12", true},
		{"v1.0.0-beta.2", "v1.0.0-Beta.1", true},   // case is not a channel
		{"v1.0.0-Beta.1.1", "v1.0.0-Beta.1", true}, // longer after shorter
		// A build past a tag, as `git describe` names it: the tag and some work,
		// so the tag is not an update to it and the next one still is.
		{"v1.0.0", "v1.0.0-7-g0725c10", false},
		{"v1.0.0", "v1.0.0-7-g0725c10-dirty", false},
		{"v1.0.1", "v1.0.0-7-g0725c10-dirty", true},
		{"v1.0.0", "v1.0.0-Beta.12-3-gabc1234", true}, // past a beta, the release is ahead
		{"v1.0.0-Beta.12", "v1.0.0-Beta.12-3-gabc1234", false},
		{"v1.0.0-Beta.13", "v1.0.0-Beta.12-3-gabc1234", true},
	}

	for _, c := range cases {
		if got := newer(c.candidate, c.current); got != c.want {
			t.Errorf("newer(%q, %q) = %v, want %v", c.candidate, c.current, got, c.want)
		}
	}
}

// TestADraftReleaseIsSkipped.
//
// A draft is a release mid-publication: some files attached and some not.
// Installing one is installing half.
func TestADraftReleaseIsSkipped(t *testing.T) {
	private, _ := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	f.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"tag_name":"v2.0.0","draft":true},{"tag_name":"v1.1.0","draft":false}]`))
	})

	u, _ := updaterFor(t, f, nil, 2)
	release, err := u.Latest(context.Background(), true)
	if err != nil {
		t.Fatal(err)
	}
	if release.Tag != "v1.1.0" {
		t.Errorf("picked %q; a draft is half a release", release.Tag)
	}
}

// TestTheOfflineSwitchStopsUpdatesToo.
func TestTheOfflineSwitchStopsUpdatesToo(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	u, running := updaterFor(t, f, []string{public}, 2)
	u.Out = outbound.New(true, time.Second)

	if _, err := u.Latest(context.Background(), false); !errors.Is(err, outbound.ErrOffline) {
		t.Errorf("checking for updates got out while offline: %v", err)
	}
	if err := applyIn(t, u, running, Release{Tag: "v1.1.0"}, ""); err == nil {
		t.Error("an update was installed while offline")
	}
	assertNotReplaced(t, running)
}

func assertNotReplaced(t *testing.T, running string) {
	t.Helper()
	content, err := os.ReadFile(running)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(content), "version") {
		t.Error("the binary was replaced despite the refusal")
	}
	if _, err := os.Stat(running + ".candidate"); !os.IsNotExist(err) {
		t.Error("a candidate binary was left next to the running one")
	}
}

// TestNothingPublishedIsNotTheSameAsUnreachable.
//
// A forge with no stable release answers 404 on /releases/latest. That was
// reported as a transport failure, and the panel turned it into "could not
// reach the release server" — the one sentence that sends an operator to go
// looking at a firewall that is working.
//
// It was not a corner case. Every installation of this product was in exactly
// that state: three betas published and no stable, so the default channel had
// nothing to find and said the server was unreachable.
func TestNothingPublishedIsNotTheSameAsUnreachable(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	f.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"errors":["no release found"]}`, http.StatusNotFound)
	})

	u, _ := updaterFor(t, f, []string{public}, 2)
	_, err := u.Latest(context.Background(), false)
	if !errors.Is(err, ErrNoRelease) {
		t.Errorf("a 404 came back as %v, want ErrNoRelease.\n\n"+
			"The two are different answers: nothing is published, versus nothing\n"+
			"is reachable. Only one of them is the operator's problem.", err)
	}
}

// TestAServerThatIsActuallyBrokenStillSaysSo is the other half. Making 404 mean
// "nothing published" must not turn every failure into that: a forge answering
// 500, or refusing the connection, is unreachable and has to keep saying so.
func TestAServerThatIsActuallyBrokenStillSaysSo(t *testing.T) {
	private, public := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	f.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	})

	u, _ := updaterFor(t, f, []string{public}, 2)
	_, err := u.Latest(context.Background(), false)
	if err == nil {
		t.Fatal("a 500 was treated as a successful check")
	}
	if errors.Is(err, ErrNoRelease) {
		t.Error("a 500 was reported as 'nothing published', which hides a broken server")
	}
}

// The list is ordered by when things were published: a fix for an older line
// published last is not the newest version there is.
func TestTheBetaChannelTakesTheHighestVersion(t *testing.T) {
	private, _ := keyPair(t)
	f := newForge(t, private, "v1.1.0", candidateBinary(5))
	f.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`[{"tag_name":"v1.4.9"},{"tag_name":"v1.5.0-Beta.05","body":"five"},{"tag_name":"v3.0.0","draft":true},{"tag_name":"v1.5.0-Beta.04"}]`))
	})

	u, _ := updaterFor(t, f, nil, 2)
	release, err := u.Latest(context.Background(), true)
	if err != nil {
		t.Fatal(err)
	}
	if release.Tag != "v1.5.0-Beta.05" || release.Notes != "five" {
		t.Errorf("picked %q (%q), want the highest published version", release.Tag, release.Notes)
	}
}
