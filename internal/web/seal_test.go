package web

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"
)

func sealed(t *testing.T, plain []byte, passphrase string) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := seal(&out, bytes.NewReader(plain), passphrase); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestASealedFileOpensOnlyWholeAndWithItsPassword(t *testing.T) {
	for _, size := range []int{0, 1, sealBlock - 1, sealBlock, sealBlock + 1, 3 * sealBlock} {
		plain := bytes.Repeat([]byte("x"), size)
		file := sealed(t, plain, "a long passphrase")
		if int64(len(file)) != sealedSize(int64(size)) {
			t.Errorf("%d bytes made %d, announced %d", size, len(file), sealedSize(int64(size)))
		}
		var back bytes.Buffer
		if err := unseal(&back, bytes.NewReader(file), "a long passphrase"); err != nil || !bytes.Equal(back.Bytes(), plain) {
			t.Errorf("%d bytes did not come back: %v", size, err)
		}
	}

	file := sealed(t, bytes.Repeat([]byte("y"), 2*sealBlock), "a long passphrase")
	changed := bytes.Clone(file)
	changed[len(sealMagic)+2] ^= 1
	for name, damaged := range map[string][]byte{
		"cut at a block":   file[:sealHeaderLen+sealBlock+16],
		"cut short":        file[:len(file)-1],
		"with extra bytes": append(bytes.Clone(file), 'z'),
		"with its header":  changed,
	} {
		if err := unseal(io.Discard, bytes.NewReader(damaged), "a long passphrase"); err == nil {
			t.Errorf("a file %s opened", name)
		}
	}
	if err := unseal(io.Discard, bytes.NewReader(file), "another passphrase"); err == nil {
		t.Error("the wrong password opened it")
	}
}

func TestAProtectedCopyIsRestoredWithItsPassword(t *testing.T) {
	admin, _ := newPushInstance(t)
	admin.claim()

	if got := statusOf(admin, http.MethodPost, "/api/backup", map[string]string{"password": "short"}); got != http.StatusBadRequest {
		t.Errorf("a short password answered %d", got)
	}

	res := admin.do(http.MethodPost, "/api/backup", map[string]string{"password": "a long passphrase"})
	defer func() { _ = res.Body.Close() }()
	file, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK || !isSealed(file) || bytes.Contains(file, []byte("SQLite format 3")) {
		t.Fatalf("the copy was not protected: %d, %d bytes", res.StatusCode, len(file))
	}

	// The right one last: it leaves the copy waiting to be restored.
	for _, step := range []struct{ passphrase, key string }{
		{"", "error.backup_password_required"},
		{"another passphrase", "error.backup_password_wrong"},
		{"a long passphrase", ""},
	} {
		status, got := sendRestore(t, admin, file, step.passphrase)
		if step.key == "" && status != http.StatusOK || step.key != "" && got != step.key {
			answer, _ := json.Marshal(got)
			t.Errorf("password %q: %d %s", step.passphrase, status, answer)
		}
	}
}
