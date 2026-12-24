package handlers

import (
	"net/http"

	"shanta-sira/backend/internal/config"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/services"

	"github.com/gin-gonic/gin"
)

// UploadHandler validates and stores single or multiple uploaded images/receipts.
type UploadHandler struct {
	cfg *config.Config
	db  *mongo.Database
}

// NewUploadHandler constructs an UploadHandler.
func NewUploadHandler(cfg *config.Config, database ...*mongo.Database) *UploadHandler {
	var d *mongo.Database
	if len(database) > 0 {
		d = database[0]
	}
	return &UploadHandler{cfg: cfg, db: d}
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
		var (
			url string
			err error
		)
		if h.db != nil {
			url, err = services.SaveValidatedUploadPG(c.Request.Context(), h.db, category, fh)
		} else {
			url, err = services.SaveValidatedUpload(h.cfg.UploadDir, category, fh)
		}
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		urls = append(urls, url)
	}
	c.JSON(http.StatusCreated, gin.H{"urls": urls})
}
