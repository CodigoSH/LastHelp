package arch

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

func sheet(t *testing.T) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(repoRoot(t), "web", "styles", "theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	return regexp.MustCompile(`(?s)/\*.*?\*/`).ReplaceAllString(string(raw), "")
}

// --ring is a shadow, not a colour: an outline written with it is not valid and
// the browser draws nothing, so whoever uses the keyboard loses their place.
func TestNoOutlineIsDrawnWithTheShadowOfTheRing(t *testing.T) {
	if found := regexp.MustCompile(`outline[a-z-]*:[^;{}]*var\(--ring\)`).FindString(sheet(t)); found != "" {
		t.Errorf("%q draws nothing", found)
	}
}

// --accent-alt is one fixed orange: as the colour of words it cannot be read on
// the dark background and it ignores the accent the operator chose.
func TestWordsAreNotWrittenInTheFixedAccent(t *testing.T) {
	for _, found := range regexp.MustCompile(`(?m)[^{}\n]*\{[^{}]*?[;{\s]color: var\(--accent-alt\)`).FindAllString(sheet(t), -1) {
		t.Errorf("%q: use --accent-text", found)
	}
}
