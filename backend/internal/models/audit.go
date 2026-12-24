package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// AuditLog records financial changes, logins, deletions, reversals, and backups.
type AuditLog struct {
	ID         primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	UserID     primitive.ObjectID `bson:"user_id" json:"user_id"`
	Username   string             `bson:"username" json:"username"`
	Action     string             `bson:"action" json:"action"` // CREATE | UPDATE | DELETE | REVERSE | LOGIN | BACKUP
	EntityType string             `bson:"entity_type" json:"entity_type"`
	EntityID   string             `bson:"entity_id" json:"entity_id"`
	Summary    string             `bson:"summary" json:"summary"`
	BeforeData any                `bson:"before_data,omitempty" json:"before_data,omitempty"`
	AfterData  any                `bson:"after_data,omitempty" json:"after_data,omitempty"`
	IPAddress  string             `bson:"ip_address" json:"ip_address"`
	CreatedAt  time.Time          `bson:"created_at" json:"created_at"`
}
