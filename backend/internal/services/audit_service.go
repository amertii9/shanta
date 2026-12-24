package services

import (
	"context"
	"time"

	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/models"

	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
)

// AuditService persists immutable audit entries for financial and security actions.
type AuditService struct {
	database *mongo.Database
}

// NewAuditService creates an AuditService.
func NewAuditService(database *mongo.Database) *AuditService {
	return &AuditService{database: database}
}

// Log records an audit event without failing the primary operation if logging errors.
func (s *AuditService) Log(ctx context.Context, userID primitive.ObjectID, username, action, entityType, entityID, summary, ip string, beforeData, afterData any) {
	entry := models.AuditLog{
		ID:         primitive.NewObjectID(),
		UserID:     userID,
		Username:   username,
		Action:     action,
		EntityType: entityType,
		EntityID:   entityID,
		Summary:    summary,
		BeforeData: beforeData,
		AfterData:  afterData,
		IPAddress:  ip,
		CreatedAt:  time.Now().UTC(),
	}
	_, _ = s.database.Collection(db.ColAuditLogs).InsertOne(ctx, entry)
}
