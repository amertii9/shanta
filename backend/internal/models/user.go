package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// SellingExchangeRates holds a user's optional default exchange rates used when selling products.
type SellingExchangeRates struct {
	USDToETB *ExactRate `bson:"usd_to_etb,omitempty" json:"usd_to_etb,omitempty"`
	AEDToETB *ExactRate `bson:"aed_to_etb,omitempty" json:"aed_to_etb,omitempty"`
	USDToAED *ExactRate `bson:"usd_to_aed,omitempty" json:"usd_to_aed,omitempty"`
}

// User represents an authenticated system account (starts with 1 admin, extensible for staff).
type User struct {
	ID                  primitive.ObjectID    `bson:"_id,omitempty" json:"id"`
	Username            string                `bson:"username" json:"username"`
	Email               string                `bson:"email" json:"email"`
	PhoneNumber         string                `bson:"phone_number,omitempty" json:"phone_number,omitempty"`
	FullName            string                `bson:"full_name" json:"full_name"`
	PasswordHash        string                `bson:"password_hash" json:"-"`
	RecoveryPasswordEnc string                `bson:"recovery_password_enc,omitempty" json:"-"`
	Role                string                `bson:"role" json:"role"` // "admin" | "staff" | "user" | "package_picker" | "package_sender"
	IsActive            bool                  `bson:"is_active" json:"is_active"`
	DefaultSellingRates *SellingExchangeRates `bson:"default_selling_rates,omitempty" json:"default_selling_rates,omitempty"`
	CreatedAt           time.Time             `bson:"created_at" json:"created_at"`
	UpdatedAt           time.Time             `bson:"updated_at" json:"updated_at"`
}
