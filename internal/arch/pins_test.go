package arch

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// A version written in two places drifts, and nothing notices until the day it
// matters: the artefact that was tested and the artefact that was published
// stop being built by the same toolchain, and no test can see it because both
// of them pass.
//
// It had already happened here. The three workflow steps said `bun-version:
// latest` while the Dockerfile said `oven/bun:1-alpine`, so a release was
// built with whichever Bun existed that morning.
//
// What this refuses: a version of Go, Bun or staticcheck that disagrees with
// the others, and a pin that floats — `latest`, a bare major, or a series
// without its patch.
//
// package.json is read too, since 28-sep-2026: it said `"bun-types":
// "latest"` and `"typescript": "^5.9.3"` for months, two floating pins in the
// one file this test did not open. The types are held to the Bun that builds,
// because types that describe another runtime check code against an API the
// build does not have.

type pin struct {
	file    string
	what    string
	pattern *regexp.Regexp
}

var pins = []pin{
	{"go.mod", "go", regexp.MustCompile(`(?m)^go (\S+)`)},
	// The platform flag is how the build stages cross-compile instead of
	// emulating: optional here so the pin is read either way.
	{"Dockerfile", "go", regexp.MustCompile(`FROM (?:--platform=\S+ )?golang:(\S+?)-alpine`)},
	{".forgejo/workflows/ci.yml", "go", regexp.MustCompile(`go-version: '?"?([^'"\s]+)`)},
	{".forgejo/workflows/release.yml", "go", regexp.MustCompile(`go-version: '?"?([^'"\s]+)`)},

	{"Dockerfile", "bun", regexp.MustCompile(`FROM (?:--platform=\S+ )?oven/bun:(\S+?)-alpine`)},
	{".forgejo/workflows/ci.yml", "bun", regexp.MustCompile(`bun-version: '?"?([^'"\s]+)`)},
	{".forgejo/workflows/release.yml", "bun", regexp.MustCompile(`bun-version: '?"?([^'"\s]+)`)},
	{"package.json", "bun", regexp.MustCompile(`"bun-types":\s*"([^"]+)"`)},

	{"package.json", "typescript", regexp.MustCompile(`"typescript":\s*"([^"]+)"`)},

	{".forgejo/workflows/ci.yml", "staticcheck", regexp.MustCompile(`staticcheck@(\S+)`)},
	{"scripts/release.sh", "staticcheck", regexp.MustCompile(`STATICCHECK_VERSION="(\S+?)"`)},

	// Of all the pins here this is the one that most wants to float, and the
	// one where floating hurts most: a new advisory database turns the build
	// red on a morning nobody touched the code.
	{".forgejo/workflows/ci.yml", "govulncheck", regexp.MustCompile(`govulncheck@(\S+)`)},
	{"scripts/release.sh", "govulncheck", regexp.MustCompile(`GOVULNCHECK_VERSION="(\S+?)"`)},
}

// exactVersion is what a pin has to look like: three numbers, optionally with
// a leading v. `1.26`, `latest` and `1` are all refused — they name a moving
// target, which is the whole point.
//
// A pseudo-version (a commit on the module proxy) is exact too: it names one
// immutable tree. It has to carry a timestamp and a twelve-digit hash, so a
// branch name still does not pass.
var exactVersion = regexp.MustCompile(`^v?\d+\.\d+\.\d+$|^v\d+\.\d+\.\d+-(?:0\.)?[a-z0-9.]*\d{14}-[0-9a-f]{12}$`)

func TestEveryToolVersionIsPinnedAndAgrees(t *testing.T) {
	root := repoRoot(t)

	found := map[string]map[string][]string{}
	for _, p := range pins {
		body, err := os.ReadFile(filepath.Join(root, p.file))
		if err != nil {
			t.Fatalf("%s: %v — this test is reading the wrong tree", p.file, err)
		}
		matches := p.pattern.FindAllStringSubmatch(string(body), -1)
		if len(matches) == 0 {
			t.Fatalf("no %s version found in %s. Either the pin was removed or "+
				"this test is looking for a spelling that no longer exists — "+
				"a pin nobody checks is the thing this exists to prevent.", p.what, p.file)
		}
		for _, m := range matches {
			version := m[1]
			if !exactVersion.MatchString(version) {
				t.Errorf("%s pins %s at %q, which moves. Name the exact version.",
					p.file, p.what, version)
			}
			if found[p.what] == nil {
				found[p.what] = map[string][]string{}
			}
			found[p.what][version] = append(found[p.what][version], p.file)
		}
	}

	if len(found) != 5 {
		t.Fatalf("read %d tools, want 5 (go, bun, typescript, staticcheck, govulncheck)", len(found))
	}

	for what, versions := range found {
		if len(versions) == 1 {
			continue
		}
		var said []string
		for v, files := range versions {
			said = append(said, v+" in "+strings.Join(files, ", "))
		}
		t.Errorf("%s is pinned at %d different versions: %s",
			what, len(versions), strings.Join(said, "; "))
	}
}

// TestTheReleaseRunsTheVulnerabilityScanBeforeTagging: the scan that turns the
// repository red after a release has to be able to stop the release first. It is
// a guard on an absence, so it strips comments (the prose above explains why the
// step is there) and reads the entry itself.
func TestTheReleaseRunsTheVulnerabilityScanBeforeTagging(t *testing.T) {
	body, err := os.ReadFile(filepath.Join(repoRoot(t), "scripts/release.sh"))
	if err != nil {
		t.Fatal(err)
	}
	var code []string
	for _, line := range strings.Split(string(body), "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "#") {
			code = append(code, line)
		}
	}
	script := strings.Join(code, "\n")
	entry := regexp.MustCompile(`(?m)^\s*"govulncheck\|go run golang\.org/x/vuln/cmd/govulncheck@\\\$GOVULNCHECK_VERSION \./\.\.\."\s*$`)
	if !entry.MatchString(script) {
		t.Fatal("the preflight in scripts/release.sh has no govulncheck entry: a release " +
			"could be tagged with a reachable advisory and turn CI red in public")
	}
	if strings.Index(script, "govulncheck|") > strings.Index(script, "# --- 2. Calculate") &&
		strings.Contains(script, "# --- 2. Calculate") {
		t.Fatal("the scan is listed after the version is computed: it has to run in the preflight")
	}
}

// The images a release is built from and carries are pinned by digest: a tag
// is moved by whoever publishes it, so the same tag can be another image
// tomorrow.
func TestTheBaseImagesArePinnedByDigest(t *testing.T) {
	body, err := os.ReadFile(filepath.Join(repoRoot(t), "Dockerfile"))
	if err != nil {
		t.Fatal(err)
	}
	// A FROM that names an earlier stage has no tag, so it is not an image.
	images := regexp.MustCompile(`(?m)^FROM (?:--platform=\S+ )?\S+:\S+`).FindAllString(string(body), -1)
	if len(images) < 4 {
		t.Fatalf("found %d images in the Dockerfile, expected the frontend, the builder and Alpine twice", len(images))
	}
	pinned := regexp.MustCompile(`:[0-9][^@\s]*@sha256:[0-9a-f]{64}$`)
	for _, image := range images {
		if !pinned.MatchString(image) {
			t.Errorf("not pinned by tag and digest: %s", image)
		}
	}
}

// A job with no limit can hold the runner's only slot for hours.
func TestEveryJobHasATimeLimit(t *testing.T) {
	files, err := filepath.Glob(filepath.Join(repoRoot(t), ".forgejo", "workflows", "*.yml"))
	if err != nil || len(files) < 4 {
		t.Fatalf("found %d workflows: %v", len(files), err)
	}
	for _, file := range files {
		body, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		jobs := strings.Count(string(body), "\n    runs-on:")
		limits := strings.Count(string(body), "\n    timeout-minutes:")
		if jobs == 0 || limits != jobs {
			t.Errorf("%s: %d jobs and %d time limits", filepath.Base(file), jobs, limits)
		}
	}
}
