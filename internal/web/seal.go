package web

// A backup protected with a password.
//
// The file is a header (what it is, the version and a salt) followed by the
// database in blocks, each sealed with AES-256-GCM under a key made from the
// password with Argon2id. Blocks rather than one seal, so a large database is
// never held in memory. The block number and whether it is the last one are the
// nonce, and the header is authenticated with every block: a file cut short, put
// in another order or with its header changed does not open.
//
// The cost of the key is fixed by the version, never read from the file, so a
// file cannot choose how much memory the server spends trying to open it.

import (
	"bufio"
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"io"

	"git.codigosh.com/CodigoSH/LastHelp/internal/platform/password"
)

const (
	sealMagic     = "LASTHELP-SEALED\x00"
	sealVersion   = 1
	sealSaltBytes = 16
	sealHeaderLen = len(sealMagic) + 1 + sealSaltBytes
	sealBlock     = 64 << 10
)

// errSealed is what a wrong password and a damaged file both look like: the
// cipher cannot tell them apart.
var errSealed = errors.New("the backup password is wrong or the file is damaged")

// isSealed says whether a file starting with these bytes is a protected backup.
func isSealed(start []byte) bool { return bytes.HasPrefix(start, []byte(sealMagic)) }

// sealedSize is how long a protected copy of n bytes is.
func sealedSize(n int64) int64 {
	blocks := (n + sealBlock - 1) / sealBlock
	if blocks == 0 {
		blocks = 1
	}
	return int64(sealHeaderLen) + n + blocks*16
}

func sealCipher(passphrase string, salt []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(password.Key(passphrase, salt))
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func sealNonce(size int, block uint64, last bool) []byte {
	nonce := make([]byte, size)
	binary.BigEndian.PutUint64(nonce[size-9:], block)
	if last {
		nonce[size-1] = 1
	}
	return nonce
}

// seal writes src to dst protected with passphrase.
func seal(dst io.Writer, src io.Reader, passphrase string) error {
	salt := make([]byte, sealSaltBytes)
	if _, err := rand.Read(salt); err != nil {
		return fmt.Errorf("generating a salt: %w", err)
	}
	gcm, err := sealCipher(passphrase, salt)
	if err != nil {
		return err
	}
	header := append(append([]byte(sealMagic), sealVersion), salt...)
	if _, err := dst.Write(header); err != nil {
		return err
	}
	return eachBlock(src, sealBlock, func(i uint64, data []byte, last bool) error {
		_, err := dst.Write(gcm.Seal(nil, sealNonce(gcm.NonceSize(), i, last), data, header))
		return err
	})
}

// unseal writes to dst what the protected file src holds. What reaches dst
// before an error is not the backup and must be thrown away.
func unseal(dst io.Writer, src io.Reader, passphrase string) error {
	header := make([]byte, sealHeaderLen)
	if _, err := io.ReadFull(src, header); err != nil || !isSealed(header) || header[len(sealMagic)] != sealVersion {
		return errSealed
	}
	gcm, err := sealCipher(passphrase, header[len(sealMagic)+1:])
	if err != nil {
		return err
	}
	return eachBlock(src, sealBlock+gcm.Overhead(), func(i uint64, data []byte, last bool) error {
		plain, err := gcm.Open(nil, sealNonce(gcm.NonceSize(), i, last), data, header)
		if err != nil {
			return errSealed
		}
		_, err = dst.Write(plain)
		return err
	})
}

// eachBlock hands src over in blocks of size, saying which one is the last. An
// empty source is one empty block.
func eachBlock(src io.Reader, size int, handle func(i uint64, data []byte, last bool) error) error {
	in := bufio.NewReaderSize(src, size+1)
	buf := make([]byte, size)
	for i := uint64(0); ; i++ {
		n, err := io.ReadFull(in, buf)
		if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
			return err
		}
		last := n < size
		if !last {
			if _, peek := in.Peek(1); errors.Is(peek, io.EOF) {
				last = true
			} else if peek != nil {
				return peek
			}
		}
		if err := handle(i, buf[:n], last); err != nil {
			return err
		}
		if last {
			return nil
		}
	}
}
