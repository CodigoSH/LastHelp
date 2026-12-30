package web

import (
	"testing"

	"git.codigosh.com/CodigoSH/LastHelp/internal/core/landing"
)

// TestAListOfTheFrontPageOrdersAsItsPageDoes: the page a list opens onto orders by what moved last, so
// the module does too unless its operator asked for votes.
func TestAListOfTheFrontPageOrdersAsItsPageDoes(t *testing.T) {
	for _, show := range []string{landing.ShowLatest, landing.ShowPlanned} {
		if ask := listAsked(landing.Module{Kind: landing.Reports, Show: show}); !ask.SortByActivity || ask.SortByVote {
			t.Errorf("%s does not order by what moved last: %+v", show, ask)
		}
	}
}
