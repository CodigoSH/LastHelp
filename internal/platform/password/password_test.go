package password

import (
	"encoding/base64"
	"errors"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/argon2"
)

func TestARoundTrip(t *testing.T) {
	hash, err := Hash("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if err := Verify("correct horse battery staple", hash); err != nil {
		t.Fatalf("the right password did not verify: %v", err)
	}
	if err := Verify("wrong horse battery staple", hash); !errors.Is(err, ErrMismatch) {
		t.Fatalf("the wrong password gave %v, want ErrMismatch", err)
	}
}

// TestTheSamePasswordHashesDifferently is the salt, asserted. Without it, two
// people who chose the same password are visibly the same in the database.
func TestTheSamePasswordHashesDifferently(t *testing.T) {
	a, err := Hash("same")
	if err != nil {
		t.Fatal(err)
	}
	b, err := Hash("same")
	if err != nil {
		t.Fatal(err)
	}
	if a == b {
		t.Error("two hashes of the same password are identical: the salt is not being used")
	}
}

// TestALongPassphraseIsNotTruncated is why this is not bcrypt.
//
// bcrypt stops at 72 bytes, so two passphrases that share a long prefix verify
// against each other's hash and nobody is told.
func TestALongPassphraseIsNotTruncated(t *testing.T) {
	prefix := strings.Repeat("a", 72)
	hash, err := Hash(prefix + "ending one")
	if err != nil {
		t.Fatal(err)
	}
	if err := Verify(prefix+"ending two", hash); !errors.Is(err, ErrMismatch) {
		t.Error("two passphrases differing after 72 bytes verified against the same hash")
	}
}

// TestAMalformedHashDoesNotPanicAndDoesNotPass.
//
// A truncated column, a hash from a different tool, an empty string in a row
// somebody inserted by hand: none of them may be a way in, and none of them may
// take the server down either.
func TestAMalformedHashDoesNotPanicAndDoesNotPass(t *testing.T) {
	for _, bad := range []string{
		"",
		"$argon2id$",
		"$2a$10$abcdefghijklmnopqrstuv", // a bcrypt hash
		"$argon2id$v=19$m=x,t=y,p=z$AAAA$BBBB",
		"$argon2id$v=19$m=65536,t=3,p=2$not-base64!$also-not",
		strings.Repeat("$", 6),
	} {
		if err := Verify("anything", bad); err == nil {
			t.Errorf("the malformed hash %q accepted a password", bad)
		}
	}
}

// TestParametersComeFromTheStoredHash.
//
// The constants above will be raised one day. Everything stored before that
// must keep verifying, or raising them locks the whole team out at once.
func TestParametersComeFromTheStoredHash(t *testing.T) {
	// A hash made with deliberately weaker parameters than the current
	// constants, as an old one would be.
	old := "$argon2id$v=19$m=8192,t=1,p=1$" +
		"c2FsdHNhbHRzYWx0c2FsdA" + "$"
	// Build the digest for those parameters the same way Hash would.
	weak, err := hashWith("legacy", []byte("saltsaltsaltsalt"), 1, 8192, 1)
	if err != nil {
		t.Fatal(err)
	}
	old += weak

	if err := Verify("legacy", old); err != nil {
		t.Errorf("a hash written with older parameters stopped verifying: %v", err)
	}
}

// hashWith is the test's own encoder for parameters other than the current
// ones, so the test above does not need a hash pasted in from somewhere.
func hashWith(plain string, salt []byte, time, memory uint32, threads uint8) (string, error) {
	key := argon2.IDKey([]byte(plain), salt, time, memory, threads, keyLength)
	return base64.RawStdEncoding.EncodeToString(key), nil
}

// Only two hashes are computed at once: each holds 64 MiB, and a form anybody can
// post to must not turn a burst of requests into a burst of allocations.
func TestOnlyTwoHashesAreComputedAtOnce(t *testing.T) {
	for i := 0; i < maxConcurrent; i++ {
		slots <- struct{}{}
	}
	released := false
	defer func() {
		if !released {
			for i := 0; i < maxConcurrent; i++ {
				<-slots
			}
		}
	}()

	done := make(chan struct{})
	go func() {
		_, _ = Hash("waits for its turn")
		close(done)
	}()

	select {
	case <-done:
		t.Fatal("a third hash ran while two were already being computed")
	case <-time.After(150 * time.Millisecond):
	}

	released = true
	for i := 0; i < maxConcurrent; i++ {
		<-slots
	}
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("the waiting hash never ran once the slots were free")
	}
}

// The cost is read from the stored hash, and a restored copy is a file somebody
// may have edited. A cost this server never wrote is refused, not paid: these
// would ask for terabytes, run for hours or panic.
func TestAStoredCostOutOfRangeIsRefused(t *testing.T) {
	salt := base64.RawStdEncoding.EncodeToString(make([]byte, 16))
	key := base64.RawStdEncoding.EncodeToString(make([]byte, 32))
	for name, encoded := range map[string]string{
		"memory":  "$argon2id$v=19$m=4294967295,t=3,p=2$" + salt + "$" + key,
		"time":    "$argon2id$v=19$m=65536,t=4294967295,p=2$" + salt + "$" + key,
		"no time": "$argon2id$v=19$m=65536,t=0,p=2$" + salt + "$" + key,
		"threads": "$argon2id$v=19$m=65536,t=3,p=0$" + salt + "$" + key,
		"length":  "$argon2id$v=19$m=65536,t=3,p=2$" + salt + "$" + strings.Repeat("A", 4096),
		"empty":   "$argon2id$v=19$m=65536,t=3,p=2$" + salt + "$",
	} {
		done := make(chan error, 1)
		go func() { done <- Verify("anything", encoded) }()
		select {
		case err := <-done:
			if !errors.Is(err, ErrMismatch) {
				t.Errorf("%s: got %v", name, err)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%s: still computing", name)
		}
	}
}
