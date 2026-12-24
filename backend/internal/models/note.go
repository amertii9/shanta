package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// OrderNote types
const (
	NoteTypeOrder   = "order"
	NoteTypeGeneral = "note"
)

// OrderNote statuses
const (
	NoteStatusOpen      = "open"
	NoteStatusPurchased = "purchased"
	NoteStatusCompleted = "completed"
)

// OrderNote stores customer product order notes for buying in Dubai and reselling in Ethiopia.
type OrderNote struct {
	ID              primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID         primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	NoteType        string              `bson:"note_type" json:"note_type"` // order | note
	Title           string              `bson:"title" json:"title"`
	Content         string              `bson:"content" json:"content"`
	Quantity        int                 `bson:"quantity" json:"quantity"`
	BuyPrice        Money               `bson:"buy_price" json:"buy_price"`
	BuyCurrency     string              `bson:"buy_currency" json:"buy_currency"`
	SellingPriceETB Money               `bson:"selling_price_etb" json:"selling_price_etb"`
	SupplierName    string              `bson:"supplier_name" json:"supplier_name"`
	PurchaseDate    string              `bson:"purchase_date" json:"purchase_date"`
	CustomerName    string              `bson:"customer_name" json:"customer_name"`
	CustomerPhone   string              `bson:"customer_phone" json:"customer_phone"`
	TripID          *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	TripCode        string              `bson:"-" json:"trip_code,omitempty"`
	TripName        string              `bson:"-" json:"trip_name,omitempty"`
	Status          string              `bson:"status" json:"status"` // open | purchased | completed
	IsPinned        bool                `bson:"is_pinned" json:"is_pinned"`
	IsDeleted       bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedAt       time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt       time.Time           `bson:"updated_at" json:"updated_at"`
}
