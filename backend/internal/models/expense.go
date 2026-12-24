package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// ExpenseCategory represents a built-in or user-created expense category.
type ExpenseCategory struct {
	ID        primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID   *primitive.ObjectID `bson:"owner_id,omitempty" json:"owner_id,omitempty"`
	Group     string              `bson:"group" json:"group"` // Travel | Accommodation | Daily | Business | Custom
	Name      string             `bson:"name" json:"name"`
	IsCustom  bool               `bson:"is_custom" json:"is_custom"`
	CreatedAt time.Time          `bson:"created_at" json:"created_at"`
}

// Expense represents a travel, package, personal inventory, or general business expense.
type Expense struct {
	ID                 primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID            primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	Title              string              `bson:"title" json:"title"`
	CategoryGroup      string              `bson:"category_group" json:"category_group"`
	Category           string              `bson:"category" json:"category"`
	ExpenseType        string              `bson:"expense_type" json:"expense_type"` // trip_expense | package_service_expense | personal_inventory_expense | general_business_expense
	OriginalAmount     Money               `bson:"original_amount" json:"original_amount"`
	OriginalCurrency   string              `bson:"original_currency" json:"original_currency"`
	ExchangeRate       ExactRate           `bson:"exchange_rate" json:"exchange_rate"`
	AmountETB          Money               `bson:"amount_etb" json:"amount_etb"`
	AllocatedAmountETB Money               `bson:"allocated_amount_etb" json:"allocated_amount_etb"`
	Date               time.Time           `bson:"date" json:"date"`
	Nights             *int                `bson:"nights,omitempty" json:"nights,omitempty"`
	TripID             *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	PaymentMethod      string              `bson:"payment_method" json:"payment_method"`
	AccountType        string              `bson:"account_type" json:"account_type"` // "cash" | "bank" | ""
	AccountID          *primitive.ObjectID `bson:"account_id,omitempty" json:"account_id,omitempty"`
	Description        string              `bson:"description" json:"description"`
	ReceiptURL         string              `bson:"receipt_url" json:"receipt_url"`
	IsDeleted          bool                `bson:"is_deleted" json:"is_deleted"`
	DeletedAt          *time.Time          `bson:"deleted_at,omitempty" json:"deleted_at,omitempty"`
	DeletedBy          *primitive.ObjectID `bson:"deleted_by,omitempty" json:"deleted_by,omitempty"`
	CreatedBy          primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt          time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt          time.Time           `bson:"updated_at" json:"updated_at"`
}
