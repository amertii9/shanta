package handlers

import (
	"net/http"

	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/services"

	"github.com/gin-gonic/gin"
)

// UploadHandler validates and stores single or multiple uploaded images/receipts.
type UploadHandler struct {
	cfg *config.Config
}

// NewUploadHandler constructs an UploadHandler.
func NewUploadHandler(cfg *config.Config) *UploadHandler {
	return &UploadHandler{cfg: cfg}
}

// UploadFiles accepts multipart form field "files" (or "file") and returns saved URLs.
func (h *UploadHandler) UploadFiles(c *gin.Context) {
	category := c.DefaultPostForm("category", "general")
	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid multipart form"})
		return
	}

	files := form.File["files"]
	if len(files) == 0 {
		files = form.File["file"]
	}
	if len(files) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "no files uploaded"})
		return
	}

	urls := make([]string, 0, len(files))
	for _, fh := range files {
		url, err := services.SaveValidatedUpload(h.cfg.UploadDir, category, fh)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		urls = append(urls, url)
	}
	c.JSON(http.StatusCreated, gin.H{"urls": urls})
}
