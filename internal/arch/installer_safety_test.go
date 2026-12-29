package arch

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/database"
)

func installerText(t *testing.T) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(repoRoot(t), "install.sh"))
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

// shellFunction is one function of install.sh, from its opening line to the
// closing brace at the start of a line, so it can be run on its own.
func shellFunction(t *testing.T, name string) string {
	t.Helper()
	script := installerText(t)
	start := strings.Index(script, "\n"+name+"() {")
	if start < 0 {
		t.Fatalf("install.sh has no function %s", name)
	}
	end := strings.Index(script[start:], "\n}\n")
	if end < 0 {
		t.Fatalf("the function %s does not close", name)
	}
	return script[start : start+end+3]
}

// The installer is piped into sh as it downloads. A connection that drops half
// way must leave a script that does nothing, not one that stops the service and
// then ends: every cut after the work begins has to be a syntax error.
func TestACutDownloadOfTheInstallerRunsNothing(t *testing.T) {
	lines := strings.SplitAfter(installerText(t), "\n")
	start := -1
	for i, line := range lines {
		if strings.HasPrefix(line, "main() {") {
			start = i
		}
	}
	if start < 0 {
		t.Fatal("install.sh does not keep its work inside main()")
	}
	whole := strings.Join(lines, "")
	if !strings.HasSuffix(whole, "\n{ main \"$@\"; }\n") {
		t.Fatal("install.sh must end with { main \"$@\"; } so that a cut last line runs nothing")
	}
	path := filepath.Join(t.TempDir(), "cut.sh")
	try := func(script string) {
		if err := os.WriteFile(path, []byte(script), 0o600); err != nil {
			t.Fatal(err)
		}
		if exec.Command("sh", "-n", path).Run() == nil {
			// Parses: then it must be a prefix that only defines things.
			if strings.Contains(script, "\n{ main") {
				t.Fatalf("a cut script still runs:\n…%s", script[max(0, len(script)-200):])
			}
			body := script[strings.Index(script, "\nmain() {"):]
			if strings.TrimSpace(body) != "" && !strings.HasSuffix(strings.TrimSpace(body), "}") {
				t.Fatalf("a cut script parses:\n…%s", script[max(0, len(script)-200):])
			}
		}
	}
	// The last element is what follows the final newline: nothing.
	for i := start + 1; i < len(lines)-1; i++ {
		try(strings.Join(lines[:i], ""))
	}
	for cut := 1; cut < len(`{ main "$@"; }`); cut++ {
		try(whole[:len(whole)-1-cut])
	}
}

func TestTheInstallerDoesNotStopOnAMachineWithoutTERM(t *testing.T) {
	banner := strings.Replace(shellFunction(t, "banner"), "[ -t 1 ] || return 0", ":", 1)
	cmd := exec.Command("sh", "-c", "set -eu; BLUE=; OFF=;"+banner+"banner")
	cmd.Env = []string{"PATH=" + os.Getenv("PATH")}
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("the banner ends the installer: %v\n%s", err, out)
	}
}

// A service that was killed leaves its latest writes in the journal beside the
// database, so the copy made before an update takes the journal too.
func TestTheCopyBeforeAnUpdateTakesTheJournal(t *testing.T) {
	dir := t.TempDir()
	db := filepath.Join(dir, "lasthelp.db")
	target := db + ".before-v2.0.0"
	write := func(path, text string) {
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	run := func() {
		out, err := exec.Command("sh", "-c", `set -eu; as_service() { "$@"; };`+"\n"+shellFunction(t, "copy_database")+
			`copy_database "$1" "$2"`, "sh", db, target).CombinedOutput()
		if err != nil {
			t.Fatalf("%v\n%s", err, out)
		}
	}

	write(db, "database")
	write(db+"-wal", "journal")
	run()
	if got, _ := os.ReadFile(target + "-wal"); string(got) != "journal" {
		t.Errorf("the journal of the copy holds %q", got)
	}

	// Copied again, with a database that closed cleanly: the journal of the
	// earlier copy must not stay beside the new one.
	if err := os.Remove(db + "-wal"); err != nil {
		t.Fatal(err)
	}
	run()
	if _, err := os.Stat(target + "-wal"); !os.IsNotExist(err) {
		t.Error("an old journal stayed beside the new copy")
	}
}

func TestTheInstallerKnowsAnEarlierVersion(t *testing.T) {
	older := shellFunction(t, "older_than")
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{"v1.4.8", "v1.5.0", true},
		{"v1.5.0", "v1.4.8", false},
		{"v1.4.8", "v1.5.0-Beta.05", true},
		{"v1.5.0-Beta.04", "v1.5.0-Beta.05", true},
		{"v1.5.0-Beta.10", "v1.5.0-Beta.09", false},
		{"v1.5.0-Beta.09", "v1.5.0", true},
		{"v1.5.0", "v1.5.0-Beta.09", false},
		{"v2.0.0", "v2.0.0", false},
		{"v1.10.0", "v1.9.0", false},
	} {
		got := exec.Command("sh", "-c", "set -eu;"+older+`older_than "$1" "$2"`, "sh", c.a, c.b).Run() == nil
		if got != c.want {
			t.Errorf("older_than %s %s = %v", c.a, c.b, got)
		}
	}
}

// An older program does not open a newer database, so the installer reads the
// number from the file before it puts one there.
func TestTheInstallerReadsTheSchemaOfADatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lasthelp.db")
	db, err := database.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(db); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command("sh", "-c", "set -eu;"+shellFunction(t, "schema_of")+`schema_of "$1"`, "sh", path).Output()
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(string(out)); got != strconv.Itoa(database.LatestSchema()) {
		t.Errorf("schema_of said %q, the database is at %d", got, database.LatestSchema())
	}
}

// The service owns its program and its data. Whoever got to run code as the
// service could leave anything under those names, a link to a system file among
// them, so root never runs, copies or gives away what is there.
func TestRootDoesNotActOnWhatTheServiceCanWrite(t *testing.T) {
	script := installerText(t)
	for _, line := range strings.Split(script, "\n") {
		code := strings.TrimSpace(line)
		if strings.HasPrefix(code, "#") {
			continue
		}
		if strings.Contains(code, `"$PREFIX/bin/$NAME" version`) && !strings.Contains(code, `as_service "$PREFIX/bin/$NAME" version`) {
			t.Errorf("root runs the service's program: %s", code)
		}
		if strings.HasPrefix(code, "chown") || strings.Contains(code, "|| chown") {
			if strings.Contains(code, "$BACKUP") || strings.Contains(code, "$DATA") {
				t.Errorf("root hands over a file in the service's folder: %s", code)
			}
		}
	}

	dir := t.TempDir()
	db := filepath.Join(dir, "db")
	if err := os.WriteFile(db, []byte("database"), 0o600); err != nil {
		t.Fatal(err)
	}
	log := filepath.Join(dir, "log")
	out, err := exec.Command("sh", "-c", `set -eu; LOG=$3; as_service() { echo "$1" >> "$LOG"; "$@"; }`+"\n"+
		shellFunction(t, "copy_database")+`copy_database "$1" "$2"`,
		"sh", db, filepath.Join(dir, "copy"), log).CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	called, _ := os.ReadFile(log)
	if !strings.Contains(string(called), "rm\n") || !strings.Contains(string(called), "cp\n") {
		t.Errorf("the copy is not made with the service's rights: %q", called)
	}
	if !strings.Contains(shellFunction(t, "as_service"), `runuser -u "$USER_NAME" --`) {
		t.Error("as_service does not drop to the service user")
	}
}
