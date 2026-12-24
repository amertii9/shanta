package services

import (
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	mongo "shanta-sira/backend/internal/pgstore"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

const MaxUploadBytes = 10 << 20 // 10 MB

var allowedImageMIMEs = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/gif":  ".gif",
	"application/pdf": ".pdf",
}

// SaveValidatedUpload validates file magic bytes & size and saves into uploadDir/category.
func SaveValidatedUpload(uploadDir, category string, fh *multipart.FileHeader) (string, error) {
	if fh.Size <= 0 {
		return "", fmt.Errorf("empty file")
	}
	if fh.Size > MaxUploadBytes {
		return "", fmt.Errorf("file %s exceeds 10 MB limit", fh.Filename)
	}

	src, err := fh.Open()
	if err != nil {
		return "", err
	}
	defer src.Close()

	// Sniff magic bytes
	buf := make([]byte, 512)
	n, err := src.Read(buf)
	if err != nil && err != io.EOF {
		return "", err
	}
	mimeType := http.DetectContentType(buf[:n])
	ext, ok := allowedImageMIMEs[mimeType]
	if !ok {
		return "", fmt.Errorf("unsupported file type %q (allowed: jpg, png, webp, gif, pdf)", mimeType)
	}

	if _, err := src.Seek(0, io.SeekStart); err != nil {
		return "", err
	}

	safeCategory := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			return r
		}
		return -1
	}, strings.ToLower(category))
	if safeCategory == "" {
		safeCategory = "general"
	}

	targetDir := filepath.Join(uploadDir, safeCategory)
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return "", err
	}

	filename := fmt.Sprintf("%d_%s%s", time.Now().UTC().UnixNano(), primitive.NewObjectID().Hex()[:8], ext)
	dstPath := filepath.Join(targetDir, filename)
	dst, err := os.Create(dstPath)
	if err != nil {
		return "", err
	}
	defer dst.Close()

	if _, err := io.Copy(dst, src); err != nil {
		return "", err
	}

	return fmt.Sprintf("/uploads/%s/%s", safeCategory, filename), nil
}

// SaveValidatedUploadPG validates file magic bytes & size and persists the bytes in PostgreSQL.
func SaveValidatedUploadPG(ctx context.Context, database *mongo.Database, category string, fh *multipart.FileHeader) (string, error) {
	if fh.Size <= 0 {
		return "", fmt.Errorf("empty file")
	}
	if fh.Size > MaxUploadBytes {
		return "", fmt.Errorf("file %s exceeds 10 MB limit", fh.Filename)
	}
	src, err := fh.Open()
	if err != nil {
		return "", err
	}
	defer src.Close()

	data, err := io.ReadAll(io.LimitReader(src, MaxUploadBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) == 0 {
		return "", fmt.Errorf("empty file")
	}
	if len(data) > MaxUploadBytes {
		return "", fmt.Errorf("file %s exceeds 10 MB limit", fh.Filename)
	}

	sniffLen := len(data)
	if sniffLen > 512 {
		sniffLen = 512
	}
	mimeType := http.DetectContentType(data[:sniffLen])
	ext, ok := allowedImageMIMEs[mimeType]
	if !ok {
		return "", fmt.Errorf("unsupported file type %q (allowed: jpg, png, webp, gif, pdf)", mimeType)
	}

	safeCategory := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			return r
		}
		return -1
	}, strings.ToLower(category))
	if safeCategory == "" {
		safeCategory = "general"
	}

	filename := fmt.Sprintf("%d_%s%s", time.Now().UTC().UnixNano(), primitive.NewObjectID().Hex()[:8], ext)
	relPath := fmt.Sprintf("/uploads/%s/%s", safeCategory, filename)
	if err := database.SaveUpload(ctx, relPath, mimeType, data); err != nil {
		return "", err
	}
	return relPath, nil
}
