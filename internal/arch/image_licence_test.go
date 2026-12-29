package arch

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Whoever pulls the image gets the program without the repository around it,
// so the licence and the notices travel inside it.
func TestTheImageCarriesTheLicence(t *testing.T) {
	root := repoRoot(t)
	raw, err := os.ReadFile(filepath.Join(root, "Dockerfile"))
	if err != nil {
		t.Fatal(err)
	}
	stage := string(raw)[strings.Index(string(raw), "# ---- runtime"):]
	if !strings.Contains(stage, "\nCOPY LICENSE NOTICE /usr/share/doc/lasthelp/\n") {
		t.Error("the runtime image does not copy LICENSE and NOTICE")
	}
	ignored, err := os.ReadFile(filepath.Join(root, ".dockerignore"))
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(ignored), "\n") {
		if line == "LICENSE" || line == "NOTICE" {
			t.Errorf("%s is left out of the build context", line)
		}
	}
}
