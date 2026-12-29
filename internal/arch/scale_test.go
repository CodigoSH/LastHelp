package arch

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

type scaleRule struct{ selector, body string }

func panelRules(t *testing.T) []scaleRule {
	t.Helper()
	source, err := os.ReadFile(filepath.Join(repoRoot(t), "web/styles/theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	css := regexp.MustCompile(`(?s)/\*.*?\*/`).ReplaceAllString(string(source), "")
	var rules []scaleRule
	for _, m := range regexp.MustCompile(`([^{};]+)\{([^{}]*)\}`).FindAllStringSubmatch(css, -1) {
		rules = append(rules, scaleRule{strings.Join(strings.Fields(m[1]), " "), m[2]})
	}
	if len(rules) < 1000 {
		t.Fatalf("only %d rules were found; this test is reading the wrong thing", len(rules))
	}
	return rules
}

// The front page has themes of its own, with their own corners and letters.
var frontPage = regexp.MustCompile(`\.lp\b|\.lp-|\.lpe-canvas`)

// Drawn things rather than boxes: strips, switches and what a pseudo-element draws.
var drawn = regexp.MustCompile(`bar-track|bar-fill|track|switch|::before|::after|scrollbar|\.tick\b|type=checkbox|\.fb-grab`)

// The panel has four corners: a detail, a tag, a control or card, and a window.
// Anything round stays round.
func TestTheCornersAreThoseOfTheScale(t *testing.T) {
	radius := regexp.MustCompile(`border(?:-[a-z]+)*-radius:\s*([^;]+)`)
	allowed := regexp.MustCompile(`^(var\(--radius(-detail|-tag|-window)?\)|var\(--sel-radius, var\(--radius\)\)|0|50%|100%|inherit|\s|!important|calc\(var\(--radius\) - 1px\))+$`)
	for _, r := range panelRules(t) {
		if frontPage.MatchString(r.selector) || drawn.MatchString(r.selector) {
			continue
		}
		for _, m := range radius.FindAllStringSubmatch(r.body, -1) {
			if !allowed.MatchString(strings.TrimSpace(m[1])) {
				t.Errorf("%s has a corner of its own: %s", r.selector, m[1])
			}
		}
	}
}

// Buttons, tabs and titles are words, not capitals. Small labels keep them.
func TestNothingToPressAndNoTitleShouts(t *testing.T) {
	named := regexp.MustCompile(`\.button\b|\.tab\b|-btn\b|-title\b|\.rm-month h3`)
	// The name on a card's edge is a label. A form dialog's one action runs
	// across it as a band, and is lettered as one.
	label := regexp.MustCompile(`section-legend|\.card-head h3|\.card-top h3|\.modal-foot \.button\[type="submit"\]`)
	for _, r := range panelRules(t) {
		if frontPage.MatchString(r.selector) || label.MatchString(r.selector) || !strings.Contains(r.body, "text-transform: uppercase") {
			continue
		}
		if strings.Contains(r.body, "cursor: pointer") || named.MatchString(r.selector) {
			t.Errorf("%s is set in capitals", r.selector)
		}
	}
}

// Delete buttons are quiet until pointed at: solid red belongs to the window
// that asks before doing it.
func TestSolidRedIsOnlyWhereItIsConfirmed(t *testing.T) {
	for _, r := range panelRules(t) {
		if strings.Contains(r.selector, ".button.danger") && strings.Contains(r.body, "background: #b91c1c") &&
			!strings.HasPrefix(r.selector, "dialog ") {
			t.Errorf("%s paints a delete button red before it is confirmed", r.selector)
		}
	}
}

// A message about a failure is an error: it stays longer and is announced.
func TestAFailureIsSaidAsOne(t *testing.T) {
	files, err := filepath.Glob(filepath.Join(repoRoot(t), "web/src/*.ts"))
	if err != nil || len(files) == 0 {
		t.Fatal("no sources to read", err)
	}
	quiet := regexp.MustCompile(`\btoast\(i18n\.t\("error\.`)
	for _, file := range files {
		source, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if quiet.Match(source) {
			t.Errorf("%s says a failure as if it had worked: use toastError", filepath.Base(file))
		}
	}
}

// "Nothing here" inside a card or a list is said one way, wherever it is.
func TestNothingHereLooksTheSameEverywhere(t *testing.T) {
	names := []string{".ov-empty", ".rm-empty", ".bd-empty", ".rev-nothing"}
	found := 0
	for _, r := range panelRules(t) {
		named := 0
		for _, name := range names {
			if strings.Contains(r.selector, name) && !strings.Contains(r.selector, "[hidden]") {
				named++
			}
		}
		if named == 0 {
			continue
		}
		found++
		if named != len(names) {
			t.Errorf("%s draws an empty line its own way", r.selector)
		}
	}
	if found != 1 {
		t.Errorf("the empty line is drawn %d times, want once", found)
	}
}
