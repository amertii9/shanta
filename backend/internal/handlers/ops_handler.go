package handlers

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"shanta-sira/backend/internal/backup"
	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/middleware"
	"shanta-sira/backend/internal/models"
	"shanta-sira/backend/internal/services"

	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// OpsHandler handles Global Search, Audit Logs, and Database Backups.
type OpsHandler struct {
	db    *mongo.Database
	cfg   *config.Config
	audit *services.AuditService
}

// NewOpsHandler constructs an OpsHandler.
func NewOpsHandler(database *mongo.Database, cfg *config.Config, audit *services.AuditService) *OpsHandler {
	return &OpsHandler{db: database, cfg: cfg, audit: audit}
}

// GlobalSearch searches across customers, phone numbers, package IDs, products, and trips.
func (h *OpsHandler) GlobalSearch(c *gin.Context) {
	q := strings.TrimSpace(c.Query("q"))
	if q == "" {
		c.JSON(http.StatusOK, gin.H{
			"customers": []any{},
			"packages":  []any{},
			"products":  []any{},
			"trips":     []any{},
		})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)
	regex := bson.M{"$regex": q, "$options": "i"}
	limit := options.Find().SetLimit(20)

	customers := []models.Customer{}
	if cur, err := h.db.Collection(db.ColCustomers).Find(ctx, bson.M{
		"owner_id":   uid,
		"is_deleted": false,
		"$or": []bson.M{
			{"full_name": regex},
			{"phone_number": regex},
			{"alternative_phone_number": regex},
		},
	}, limit); err == nil {
		_ = cur.All(ctx, &customers)
		cur.Close(ctx)
	}
	if customers == nil {
		customers = []models.Customer{}
	}

	pkgScope := []bson.M{
		{"owner_id": uid},
		{"sender_account_id": uid},
	}
	if custCur, err := h.db.Collection(db.ColCustomers).Find(ctx, bson.M{"sender_account_id": uid, "is_deleted": false}); err == nil {
		var linked []struct {
			ID primitive.ObjectID `bson:"_id"`
		}
		_ = custCur.All(ctx, &linked)
		custCur.Close(ctx)
		if len(linked) > 0 {
			cids := make([]primitive.ObjectID, 0, len(linked))
			for _, item := range linked {
				cids = append(cids, item.ID)
			}
			pkgScope = append(pkgScope, bson.M{"customer_id": bson.M{"$in": cids}})
		}
	}

	var packages []models.Package
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{
		"is_deleted": false,
		"$and": []bson.M{
			{"$or": pkgScope},
			{"$or": []bson.M{
				{"package_code": regex},
				{"item_name": regex},
				{"customer_name": regex},
				{"customer_phone": regex},
			}},
		},
	}, limit); err == nil {
		_ = cur.All(ctx, &packages)
		cur.Close(ctx)
	}
	if packages == nil {
		packages = []models.Package{}
	}

	products := []models.InventoryBatch{}
	if role != "package_sender" {
		if cur, err := h.db.Collection(db.ColInventory).Find(ctx, bson.M{
			"owner_id":   uid,
			"is_deleted": false,
			"$or": []bson.M{
				{"product_name": regex},
				{"sku": regex},
				{"category": regex},
			},
		}, limit); err == nil {
			_ = cur.All(ctx, &products)
			cur.Close(ctx)
		}
		if products == nil {
			products = []models.InventoryBatch{}
		}
	}

	trips := []models.Trip{}
	if role != "package_sender" {
		if cur, err := h.db.Collection(db.ColTrips).Find(ctx, bson.M{
			"owner_id":   uid,
			"is_deleted": false,
			"$or": []bson.M{
				{"trip_code": regex},
				{"name": regex},
			},
		}, limit); err == nil {
			_ = cur.All(ctx, &trips)
			cur.Close(ctx)
		}
		if trips == nil {
			trips = []models.Trip{}
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"customers": customers,
		"packages":  packages,
		"products":  products,
		"trips":     trips,
	})
}

// ListAuditLogs returns recent audit trail entries, optionally filtered by user_id or action.
func (h *OpsHandler) ListAuditLogs(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	filter := bson.M{}
	if uid := strings.TrimSpace(c.Query("user_id")); uid != "" {
		if oid, err := primitive.ObjectIDFromHex(uid); err == nil {
			filter["user_id"] = oid
		}
	}
	if action := strings.TrimSpace(c.Query("action")); action != "" {
		filter["action"] = strings.ToUpper(action)
	}

	cur, err := h.db.Collection(db.ColAuditLogs).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}).SetLimit(200))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load audit logs"})
		return
	}
	defer cur.Close(ctx)

	var logs []models.AuditLog
	_ = cur.All(ctx, &logs)
	if logs == nil {
		logs = []models.AuditLog{}
	}
	c.JSON(http.StatusOK, gin.H{"audit_logs": logs})
}

// CreateBackup exports a full MongoDB JSON snapshot.
func (h *OpsHandler) CreateBackup(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()

	info, err := backup.CreateSnapshot(ctx, h.db, h.cfg.BackupDir)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "backup failed: " + err.Error()})
		return
	}
	uid, uname := middleware.CurrentUser(c)
	h.audit.Log(ctx, uid, uname, "BACKUP", "database", info.Filename, "Created database backup "+info.Filename, c.ClientIP(), nil, info)
	c.JSON(http.StatusCreated, gin.H{"backup": info})
}

// ListBackups lists saved backup snapshots.
func (h *OpsHandler) ListBackups(c *gin.Context) {
	list, err := backup.ListSnapshots(h.cfg.BackupDir)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list backups"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"backups": list})
}

// DownloadBackup serves a specific backup file safely.
func (h *OpsHandler) DownloadBackup(c *gin.Context) {
	filename := filepath.Base(c.Param("filename"))
	if filepath.Ext(filename) != ".json" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid backup filename"})
		return
	}
	fullPath := filepath.Join(h.cfg.BackupDir, filename)
	c.FileAttachment(fullPath, filename)
}
