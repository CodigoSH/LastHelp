package middleware

import (
	"fmt"
	"testing"
	"time"
)

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time { return c.t }

func newTestLockout(c *fakeClock, maxKeys int) *Lockout {
	return NewLockout(5, time.Minute, 5*time.Minute, maxKeys, c.now)
}

func TestFiveFailuresInAMinuteLockTheName(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)

	for i := 0; i < 4; i++ {
		l.Fail("ana")
		if _, locked := l.Locked("ana"); locked {
			t.Fatalf("locked after %d failures", i+1)
		}
	}
	l.Fail("ana")
	left, locked := l.Locked("ana")
	if !locked || left != 5*time.Minute {
		t.Fatalf("after five failures: locked=%v for %v, want locked for 5m", locked, left)
	}
	if _, other := l.Locked("luis"); other {
		t.Error("somebody else's name was locked")
	}

	c.t = c.t.Add(5*time.Minute + time.Second)
	if _, still := l.Locked("ana"); still {
		t.Error("still locked after the time was up")
	}
}

func TestSlowFailuresDoNotAddUp(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)

	// A typo every 70 seconds, for ever: never five inside one minute.
	for i := 0; i < 20; i++ {
		l.Fail("ana")
		c.t = c.t.Add(70 * time.Second)
	}
	if _, locked := l.Locked("ana"); locked {
		t.Error("a typo now and then locked the account")
	}
}

func TestASuccessForgetsTheFailures(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)

	for i := 0; i < 4; i++ {
		l.Fail("ana")
	}
	l.Succeed("ana")
	l.Fail("ana")
	if _, locked := l.Locked("ana"); locked {
		t.Error("four failures, a sign-in and one more locked the account")
	}
}

func TestTheLockoutHoldsABoundedNumberOfNames(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 100)

	for i := 0; i < 5_000; i++ {
		l.Fail(fmt.Sprintf("name-%d", i))
		c.t = c.t.Add(time.Millisecond)
	}
	l.mu.Lock()
	n := len(l.entries)
	l.mu.Unlock()
	if n > 100 {
		t.Errorf("it holds %d names, the ceiling is 100", n)
	}
}

// Checking a password takes a while, so the attempt is counted when it starts:
// forty sent at once must not all be checked before the first one has failed.
func TestAttemptsInFlightCountTowardsTheLock(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)

	for i := range 5 {
		if _, ok := l.Begin("ana"); !ok {
			t.Fatalf("attempt %d was refused", i+1)
		}
	}
	if left, ok := l.Begin("ana"); ok || left <= 0 {
		t.Fatal("a sixth attempt started while five were still being checked")
	}
	l.Release("ana")
	if _, ok := l.Begin("ana"); !ok {
		t.Fatal("an attempt that ended without failing kept its place")
	}
}

func TestASuccessKeepsTheAttemptsStillInFlight(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)

	for range 5 {
		l.Begin("ana")
	}
	l.Succeed("ana")
	l.Release("ana")
	if _, ok := l.Begin("ana"); !ok {
		t.Fatal("the place given back was not free")
	}
	if _, ok := l.Begin("ana"); ok {
		t.Error("a success forgot the attempts that had not finished")
	}
}

func TestOneMoreFailureAfterALockLocksAgain(t *testing.T) {
	c := &fakeClock{t: time.Unix(1_000_000, 0)}
	l := newTestLockout(c, 0)
	lock := func() {
		for range 5 {
			l.Fail("ana")
		}
	}

	lock()
	c.t = c.t.Add(5*time.Minute + time.Second)
	if _, ok := l.Begin("ana"); !ok {
		t.Fatal("still refused after the lock")
	}
	if _, ok := l.Begin("ana"); ok {
		t.Error("after a lock, a second attempt started beside the first")
	}
	l.Fail("ana")
	l.Release("ana")
	if _, locked := l.Locked("ana"); !locked {
		t.Fatal("the failure after a lock did not lock again")
	}

	c.t = c.t.Add(5*time.Minute + time.Hour + time.Second)
	l.Fail("ana")
	if _, locked := l.Locked("ana"); locked {
		t.Error("an hour after the last lock one failure still locks")
	}

	lock()
	c.t = c.t.Add(5*time.Minute + time.Second)
	l.Succeed("ana")
	l.Fail("ana")
	if _, locked := l.Locked("ana"); locked {
		t.Error("signing in did not clear the earlier lock")
	}
}
