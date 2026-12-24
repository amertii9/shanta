package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Package statuses
const (
	PkgStatusPendingApproval = "Pending Sender Approval"
	PkgStatusCollected       = "Collected in Dubai"
	PkgStatusInTransit       = "In transit"
	PkgStatusArrived         = "Arrived in Ethiopia"
	PkgStatusReady           = "Ready for delivery"
	PkgStatusDelivered       = "Delivered"
	PkgStatusCancelled       = "Cancelled"
)

// Package sender approval statuses
const (
	ApprovalNotRequired = "not_required"
	ApprovalPending     = "pending_approval"
	ApprovalApproved    = "approved"
	ApprovalRejected    = "rejected"
)

// Customer stores persistent customer profiles so multiple packages can belong to one customer.
type Customer struct {
	ID                     primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID                primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	FullName               string              `bson:"full_name" json:"full_name"`
	PhoneNumber            string              `bson:"phone_number" json:"phone_number"`
	AlternativePhoneNumber string              `bson:"alternative_phone_number" json:"alternative_phone_number"`
	Email                  string              `bson:"email,omitempty" json:"email,omitempty"`
	SenderAccountID        *primitive.ObjectID `bson:"sender_account_id,omitempty" json:"sender_account_id,omitempty"`
	DeliveryAddress        string              `bson:"delivery_address" json:"delivery_address"`
	Location               string              `bson:"location" json:"location"`
	Notes                  string              `bson:"notes" json:"notes"`
	IsDeleted              bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedAt              time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt              time.Time           `bson:"updated_at" json:"updated_at"`
}

// CustomerWithBalances enriches Customer with calculated package & payment totals.
type CustomerWithBalances struct {
	Customer
	PackageCount        int64 `json:"package_count"`
	DeliveredCount      int64 `json:"delivered_count"`
	TotalAmountOwedETB  Money `json:"total_amount_owed_etb"`  // Earned charges from delivered packages (plus agreed pending if viewing total)
	TotalAgreedETB      Money `json:"total_agreed_etb"`       // All non-cancelled package charges
	TotalAmountPaidETB  Money `json:"total_amount_paid_etb"`  // All collected cash payments
	OutstandingBalance  Money `json:"outstanding_balance_etb"` // Delivered charges - paid (or 0 if credit)
	AdvanceDepositETB   Money `json:"advance_deposit_etb"`    // Excess paid before delivery (liability)
}

// PackageDeliveryInfo captures confirmation and settlement when a package is delivered.
type PackageDeliveryInfo struct {
	DeliveryDate     time.Time           `bson:"delivery_date" json:"delivery_date"`
	ReceivedBy       string              `bson:"received_by" json:"received_by"`
	ConfirmationNote string              `bson:"confirmation_note" json:"confirmation_note"`
	AmountChargedETB Money               `bson:"amount_charged_etb" json:"amount_charged_etb"`
	AmountReceived   Money               `bson:"amount_received" json:"amount_received"`
	PaymentMethod    string              `bson:"payment_method" json:"payment_method"`
	PaymentID        *primitive.ObjectID `bson:"payment_id,omitempty" json:"payment_id,omitempty"`
}

// Package represents a customer package collected in Dubai for delivery in Ethiopia.
type Package struct {
	ID                       primitive.ObjectID   `bson:"_id,omitempty" json:"id"`
	OwnerID                  primitive.ObjectID   `bson:"owner_id" json:"owner_id"`
	PackageCode              string               `bson:"package_code" json:"package_code"`
	CustomerID               primitive.ObjectID   `bson:"customer_id" json:"customer_id"`
	CustomerName             string               `bson:"customer_name" json:"customer_name"`
	CustomerPhone            string               `bson:"customer_phone" json:"customer_phone"`
	TripID                   primitive.ObjectID   `bson:"trip_id" json:"trip_id"`
	TripCode                 string               `bson:"-" json:"trip_code,omitempty"`
	TripName                 string               `bson:"-" json:"trip_name,omitempty"`
	ItemName                 string               `bson:"item_name" json:"item_name"`
	Description              string               `bson:"description" json:"description"`
	Photos                   []string             `bson:"photos" json:"photos"`
	WeightKg                 ExactRate            `bson:"weight_kg" json:"weight_kg"`
	PricingMethod            string               `bson:"pricing_method" json:"pricing_method"` // "per_kg" | "fixed"
	PricePerKg               Money                `bson:"price_per_kg" json:"price_per_kg"`
	FixedPrice               Money                `bson:"fixed_price" json:"fixed_price"`
	Currency                 string               `bson:"currency" json:"currency"`
	ExchangeRate             ExactRate            `bson:"exchange_rate" json:"exchange_rate"`
	AgreedTotalOriginal      Money                `bson:"agreed_total_original" json:"agreed_total_original"`
	AgreedTotalETB           Money                `bson:"agreed_total_etb" json:"agreed_total_etb"`
	CollectionLocationDubai  string               `bson:"collection_location_dubai" json:"collection_location_dubai"`
	DeliveryLocationEthiopia string               `bson:"delivery_location_ethiopia" json:"delivery_location_ethiopia"`
	CollectionDate           time.Time            `bson:"collection_date" json:"collection_date"`
	ExpectedDeliveryDate     *time.Time           `bson:"expected_delivery_date,omitempty" json:"expected_delivery_date,omitempty"`
	Status                   string               `bson:"status" json:"status"`
	SenderAccountID          *primitive.ObjectID  `bson:"sender_account_id,omitempty" json:"sender_account_id,omitempty"`
	ApprovalStatus           string               `bson:"approval_status" json:"approval_status"`
	ApprovedAt               *time.Time           `bson:"approved_at,omitempty" json:"approved_at,omitempty"`
	RejectionReason          string               `bson:"rejection_reason,omitempty" json:"rejection_reason,omitempty"`
	RejectedAt               *time.Time           `bson:"rejected_at,omitempty" json:"rejected_at,omitempty"`
	DeliveryInfo             *PackageDeliveryInfo `bson:"delivery_info,omitempty" json:"delivery_info,omitempty"`
	Notes                    string               `bson:"notes" json:"notes"`
	IsDeleted                bool                 `bson:"is_deleted" json:"is_deleted"`
	CreatedBy                primitive.ObjectID   `bson:"created_by" json:"created_by"`
	CreatedAt                time.Time            `bson:"created_at" json:"created_at"`
	UpdatedAt                time.Time            `bson:"updated_at" json:"updated_at"`
}

// Payment represents a customer installment or full payment for one or more packages.
type Payment struct {
	ID               primitive.ObjectID   `bson:"_id,omitempty" json:"id"`
	OwnerID          primitive.ObjectID   `bson:"owner_id" json:"owner_id"`
	CustomerID       primitive.ObjectID   `bson:"customer_id" json:"customer_id"`
	CustomerName     string               `bson:"customer_name" json:"customer_name"`
	TripID           *primitive.ObjectID  `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	PackageIDs       []primitive.ObjectID `bson:"package_ids" json:"package_ids"`
	OriginalAmount   Money                `bson:"original_amount" json:"original_amount"`
	OriginalCurrency string               `bson:"original_currency" json:"original_currency"`
	ExchangeRate     ExactRate            `bson:"exchange_rate" json:"exchange_rate"`
	AmountETB        Money                `bson:"amount_etb" json:"amount_etb"`
	PaymentDate      time.Time            `bson:"payment_date" json:"payment_date"`
	PaymentMethod    string               `bson:"payment_method" json:"payment_method"` // Cash | Bank Transfer | Telebirr | Other
	AccountType      string               `bson:"account_type" json:"account_type"`     // cash | bank | ""
	AccountID        *primitive.ObjectID  `bson:"account_id,omitempty" json:"account_id,omitempty"`
	PaymentTiming    string               `bson:"payment_timing" json:"payment_timing"` // before_delivery | during_delivery | after_delivery
	ReferenceNumber  string               `bson:"reference_number" json:"reference_number"`
	Notes            string               `bson:"notes" json:"notes"`
	IsDeleted        bool                 `bson:"is_deleted" json:"is_deleted"`
	CreatedBy        primitive.ObjectID   `bson:"created_by" json:"created_by"`
	CreatedAt        time.Time            `bson:"created_at" json:"created_at"`
}
