package arch

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// TestBothWaysIntoDarkCarryTheSamePalette.
//
// Dark is switched on from two places: the system preference
// (`prefers-color-scheme`) and an explicit choice (`data-theme="dark"`). For a
// while each one carried its own copy of the values, and the copies drifted —
// a change went into one of them and the interface did not move, because the
// screenshots emulate the system preference and were reading the other.
//
// Nothing complains about that. The page renders, both themes look plausible,
// and the difference only shows to whoever happens to have set the opposite
// one. So the values live once in --dark-*, and this checks that both
// selectors point at exactly the same set: same names, no extras, no omissions.
func TestBothWaysIntoDarkCarryTheSamePalette(t *testing.T) {
	source, err := os.ReadFile(filepath.Join(repoRoot(t), "web/styles/theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	css := string(source)

	media := block(t, css, "@media (prefers-color-scheme: dark) {")
	explicit := block(t, css, ":root[data-theme=\"dark\"] {")

	if len(media) == 0 {
		t.Fatal("the prefers-color-scheme block sets no tokens; this test is reading the wrong thing")
	}

	if strings.Join(media, ",") != strings.Join(explicit, ",") {
		t.Errorf("\nthe two ways into dark do not set the same tokens.\n\n"+
			"  prefers-color-scheme: %v\n  data-theme=\"dark\":    %v\n\n"+
			"Whichever one is short is the one somebody will be looking at when a\n"+
			"change appears to do nothing.", media, explicit)
	}

	// And neither side may hold a value of its own: both defer to --dark-*, or
	// there are two copies again and this test is only watching the names.
	//
	// Checked inside each block rather than across the file. The first version
	// searched the whole stylesheet, so a literal put back in one block passed
	// as long as the other still deferred — which is exactly the mutation it
	// exists to catch, and it survived it.
	for _, where := range []string{"@media (prefers-color-scheme: dark) {", ":root[data-theme=\"dark\"] {"} {
		for _, name := range tokensIn(t, css, where) {
			if !strings.Contains(text(t, css, where), "--"+name+": var(--dark-"+name+")") {
				t.Errorf("in %s, --%s is given a literal value instead of var(--dark-%s):\n"+
					"that is the second copy coming back.", where, name, name)
			}
		}
	}
}

// tokensIn is block, named for what it returns.
func tokensIn(t *testing.T, css, opener string) []string { return block(t, css, opener) }

// text returns the source of the first block opened by `opener`.
func text(t *testing.T, css, opener string) string {
	t.Helper()
	at := strings.Index(css, opener)
	if at < 0 {
		t.Fatalf("theme.css no longer contains %q", opener)
	}
	rest := css[at:]
	if end := strings.Index(rest, "\n}\n\n"); end > 0 {
		rest = rest[:end]
	}
	return rest
}

// block returns the token names set inside the first block opened by `opener`.
func block(t *testing.T, css, opener string) []string {
	t.Helper()
	at := strings.Index(css, opener)
	if at < 0 {
		t.Fatalf("theme.css no longer contains %q", opener)
	}
	rest := css[at:]
	// Far enough to cover the block and no further: the next top-level rule.
	if end := strings.Index(rest, "\n}\n\n"); end > 0 {
		rest = rest[:end]
	}
	found := regexp.MustCompile(`--([a-z0-9-]+):`).FindAllStringSubmatch(rest, -1)
	var names []string
	for _, m := range found {
		if strings.HasPrefix(m[1], "dark-") {
			continue
		}
		names = append(names, m[1])
	}
	sort.Strings(names)
	return names
}

// TestNothingInThePanelIsTheColourOfWhatItSitsOn.
//
// The panel is laid on a ground, and the menu and the cards are the sheet, one step
// above it. The panel used to be laid on the sheet itself with the cards a 4% veil
// over it, so the whole window was the lightest grey in the palette and a card was
// an outline: next to a product whose settings float over a darker page it read as
// washed out, and the colours were the same ones.
//
// A guard on a value, so it reads the rule rather than the prose around it: the
// `.admin` block has to take the ground, the menu and the three cards the sheet,
// and no veil may come back on them.
func TestNothingInThePanelIsTheColourOfWhatItSitsOn(t *testing.T) {
	source, err := os.ReadFile(filepath.Join(repoRoot(t), "web/styles/theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	css := string(source)

	ruleBody := func(selector string) string {
		t.Helper()
		at := strings.Index(css, "\n"+selector+" {")
		if at < 0 {
			t.Fatalf("theme.css has no %s rule: this test is reading the wrong stylesheet", selector)
		}
		rest := css[at+1:]
		return rest[:strings.Index(rest, "\n}")]
	}

	for selector, want := range map[string]string{
		".admin":                  "background: var(--ground);",
		".side":                   "background: var(--sheet);",
		".admin-main .bento-card": "background: var(--sheet);",
		".settings-item":          "background: var(--sheet);",
		".ov-card":                "background: var(--sheet);",
		".ov-kpi":                 "background: var(--sheet);",
	} {
		if !strings.Contains(ruleBody(selector), want) {
			t.Errorf("%s no longer says %q: a panel surface has to be a step above its ground, "+
				"not a veil over it", selector, want)
		}
	}

	for _, scope := range []string{":root {", "@media (prefers-color-scheme: dark) {", ":root[data-theme=\"dark\"] {"} {
		if !strings.Contains(text(t, css, scope), "--ground:") {
			t.Errorf("%s does not set --ground", scope)
		}
	}
}

// TestAStatusHasOneColour. The same report wore one colour on the front page and
// another on its board, because each family of classes that draws a status had a
// table of its own. The hue of a status is set in one rule for all of them, and
// no other rule may paint a status class with a colour of its own.
func TestAStatusHasOneColour(t *testing.T) {
	source, err := os.ReadFile(filepath.Join(repoRoot(t), "web/styles/theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	family := regexp.MustCompile(`^(?:\.[\w-]+)?\.(?:status|hue|k|st|rm)-(new|confirmed|planned|in_progress|done|closed|declined)(?: \.rm-dot)?$`)
	from := map[string]map[int]bool{}
	for _, rule := range parseRules(string(source)) {
		for _, selector := range strings.Split(rule.selector, ", ") {
			m := family.FindStringSubmatch(selector)
			if m == nil {
				continue
			}
			for _, property := range rule.properties {
				switch property {
				case "--hue":
					if from[m[1]] == nil {
						from[m[1]] = map[int]bool{}
					}
					from[m[1]][rule.line] = true
				case "color", "background-color":
					t.Errorf("line %d gives %s a %s of its own; it comes from the hue of the status", rule.line, selector, property)
				}
			}
			if body := ruleBody(string(source), rule.line); strings.Contains(body, "--k: var(--hue-") ||
				strings.Contains(body, "fill: var(--hue-") || strings.Contains(body, "background: var(--hue-") {
				t.Errorf("line %d names a hue for %s; it comes from the hue of the status", rule.line, selector)
			}
		}
	}
	for _, status := range []string{"new", "confirmed", "planned", "in_progress", "done", "closed", "declined"} {
		if len(from[status]) != 1 {
			t.Errorf("the hue of %q is set in %d rules, want one", status, len(from[status]))
		}
	}
}

// ruleBody is the rule whose braces open at a line, up to where they close.
func ruleBody(css string, line int) string {
	lines := strings.SplitAfter(css, "\n")
	rest := strings.Join(lines[line-1:], "")
	body, _, _ := strings.Cut(rest, "}")
	return body
}

// TestNothingToPressIsInMonospace: that face is for labels in capitals, for
// figures and for what is copied as it is written, an address or a code. What is
// read as words, and first of all what is pressed, wears the page's own.
//
// A button in capitals is a label, so it is let through.
func TestNothingToPressIsInMonospace(t *testing.T) {
	source, err := os.ReadFile(filepath.Join(repoRoot(t), "web/styles/theme.css"))
	if err != nil {
		t.Fatal(err)
	}
	css := regexp.MustCompile(`(?s)/\*.*?\*/`).ReplaceAllString(string(source), "")
	pressed := 0
	for _, rule := range regexp.MustCompile(`([^{}]+)\{([^{}]*)\}`).FindAllStringSubmatch(css, -1) {
		if !strings.Contains(rule[2], "cursor: pointer") {
			continue
		}
		pressed++
		if strings.Contains(rule[2], "--font-mono") && !strings.Contains(rule[2], "text-transform: uppercase") {
			t.Errorf("%s is pressed and is set in monospace", strings.TrimSpace(rule[1]))
		}
	}
	if pressed < 20 {
		t.Fatalf("only %d rules to press were found; this test is reading the wrong thing", pressed)
	}
}
