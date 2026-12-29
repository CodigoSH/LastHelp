package main

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// A restore waiting for the next start belongs to the server that will serve it.
// Another copy of the program run beside the one that is running, to ask it
// something or by mistake, must leave the database where it is.
func TestOnlyTheStartThatServesAppliesARestore(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "lasthelp")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("building: %v\n%s", err, out)
	}
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = busy.Close() }()

	for _, args := range [][]string{nil, {"--version"}, {"--help"}, {"backup"}} {
		dir := t.TempDir()
		waiting := filepath.Join(dir, "lasthelp.db.restore-2026-01-02-030405")
		if err := os.WriteFile(waiting, []byte("the copy"), 0o600); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(bin, args...)
		cmd.Env = []string{"LASTHELP_DB_FILE=" + filepath.Join(dir, "lasthelp.db"), "LASTHELP_ADDR=" + busy.Addr().String()}
		kill := time.AfterFunc(20*time.Second, func() { _ = cmd.Process.Kill() })
		out, err := cmd.CombinedOutput()
		kill.Stop()
		if err == nil {
			t.Errorf("%q succeeded:\n%s", args, out)
		}
		if _, err := os.Stat(waiting); err != nil {
			t.Errorf("%q applied the waiting restore:\n%s", args, out)
		}
	}
}
