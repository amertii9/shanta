package services

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"math/big"
)

func deriveAESKey(secret string) []byte {
	sum := sha256.Sum256([]byte(secret))
	return sum[:]
}

// EncryptRecoverySecret encrypts an admin-issued or recovery password using AES-256-GCM.
func EncryptRecoverySecret(secretKey, plaintext string) (string, error) {
	block, err := aes.NewCipher(deriveAESKey(secretKey))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

// DecryptRecoverySecret decrypts an AES-256-GCM encoded recovery password.
func DecryptRecoverySecret(secretKey, cipherTextB64 string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(cipherTextB64)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(deriveAESKey(secretKey))
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("ciphertext too short")
	}
	nonce, ciphertext := raw[:gcm.NonceSize()], raw[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

// GenerateReadableRecoveryPassword creates a cryptographically random 12+ char recovery password.
func GenerateReadableRecoveryPassword() (string, error) {
	const charset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	part := func(n int) (string, error) {
		buf := make([]byte, n)
		for i := 0; i < n; i++ {
			idx, err := rand.Int(rand.Reader, big.NewInt(int64(len(charset))))
			if err != nil {
				return "", err
			}
			buf[i] = charset[idx.Int64()]
		}
		return string(buf), nil
	}
	p1, err := part(4)
	if err != nil {
		return "", err
	}
	p2, err := part(4)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("Shanta-%s-%s", p1, p2), nil
}
