package web

import "testing"

func TestAPanicInABackgroundTaskStops(t *testing.T) {
	ran := 0
	guarded("first", func() { panic("boom") })
	guarded("second", func() { ran++ })
	if ran != 1 {
		t.Fatalf("the work after a panic ran %d times", ran)
	}
}
