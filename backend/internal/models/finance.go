package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// BankAccount tracks an Ethiopian bank account in ETB.
type BankAccount struct {
	ID              primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID         primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	AccountName     string              `bson:"account_name" json:"account_name"`
	BankName        string              `bson:"bank_name" json:"bank_name"`
	AccountNumber   string              `bson:"account_number" json:"account_number"`
	Currency        string              `bson:"currency" json:"currency"` // ETB
	StartingBalance Money               `bson:"starting_balance" json:"starting_balance"`
	CurrentBalance  Money               `bson:"current_balance" json:"current_balance"`
	TripID          *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	Notes           string              `bson:"notes" json:"notes"`
	IsActive        bool                `bson:"is_active" json:"is_active"`
	IsDeleted       bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedAt       time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt       time.Time           `bson:"updated_at" json:"updated_at"`
}

// CashAccount tracks physical cash wallets separately by currency (ETB, USD, AED).
type CashAccount struct {
	ID             primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	OwnerID        primitive.ObjectID `bson:"owner_id" json:"owner_id"`
	Name           string             `bson:"name" json:"name"`
	Currency       string             `bson:"currency" json:"currency"` // ETB | USD | AED
	CurrentBalance Money              `bson:"current_balance" json:"current_balance"`
	Notes          string             `bson:"notes" json:"notes"`
	IsActive       bool               `bson:"is_active" json:"is_active"`
	IsDeleted      bool               `bson:"is_deleted" json:"is_deleted"`
	CreatedAt      time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt      time.Time          `bson:"updated_at" json:"updated_at"`
}

// ExchangeRate stores editable currency conversion rates globally or per trip.
// Updating rates never alters historical transactions which snapshot their own rate.
type ExchangeRate struct {
	ID            primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID       primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	TripID        *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	USDToETB      ExactRate           `bson:"usd_to_etb" json:"usd_to_etb"`
	USDToAED      ExactRate           `bson:"usd_to_aed" json:"usd_to_aed"`
	AEDToETB      ExactRate           `bson:"aed_to_etb" json:"aed_to_etb"`
	EffectiveDate time.Time           `bson:"effective_date" json:"effective_date"`
	Notes         string              `bson:"notes" json:"notes"`
	UpdatedBy     primitive.ObjectID  `bson:"updated_by" json:"updated_by"`
	CreatedAt     time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt     time.Time           `bson:"updated_at" json:"updated_at"`
}

// CurrencyExchangeTransaction records a currency conversion transfer between accounts.
// Principal conversion is NOT an expense; only FeeAmount is recorded as an expense.
type CurrencyExchangeTransaction struct {
	ID                    primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID               primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	TripID                *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	Date                  time.Time           `bson:"date" json:"date"`
	SourceAccountType     string              `bson:"source_account_type" json:"source_account_type"` // "bank" | "cash"
	SourceAccountID       primitive.ObjectID  `bson:"source_account_id" json:"source_account_id"`
	SourceAccountName     string              `bson:"source_account_name" json:"source_account_name"`
	SourceCurrency        string              `bson:"source_currency" json:"source_currency"`
	SourceAmount          Money               `bson:"source_amount" json:"source_amount"`
	TargetAccountType     string              `bson:"target_account_type" json:"target_account_type"` // "bank" | "cash"
	TargetAccountID       primitive.ObjectID  `bson:"target_account_id" json:"target_account_id"`
	TargetAccountName     string              `bson:"target_account_name" json:"target_account_name"`
	TargetCurrency        string              `bson:"target_currency" json:"target_currency"`
	TargetAmount          Money               `bson:"target_amount" json:"target_amount"`
	ExchangeRate          ExactRate           `bson:"exchange_rate" json:"exchange_rate"`
	EffectiveExchangeRate ExactRate           `bson:"effective_exchange_rate" json:"effective_exchange_rate"`
	FeeAmount             Money               `bson:"fee_amount" json:"fee_amount"`
	FeeCurrency           string              `bson:"fee_currency" json:"fee_currency"`
	FeeETB                Money               `bson:"fee_etb" json:"fee_etb"`
	FeeExpenseID          *primitive.ObjectID `bson:"fee_expense_id,omitempty" json:"fee_expense_id,omitempty"`
	Notes                 string              `bson:"notes" json:"notes"`
	IsDeleted             bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedBy             primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt             time.Time           `bson:"created_at" json:"created_at"`
}

// FinancialTransaction represents an immutable double-entry-inspired ledger line.
type FinancialTransaction struct {
	ID               primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID          primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	TransactionType  string              `bson:"transaction_type" json:"transaction_type"`
	BusinessActivity string              `bson:"business_activity" json:"business_activity"` // "package_service" | "personal_product" | "general" | "transfer"
	TripID           *primitive.ObjectID `bson:"trip_id,omitempty" json:"trip_id,omitempty"`
	ReferenceType    string              `bson:"reference_type" json:"reference_type"`
	ReferenceID      primitive.ObjectID  `bson:"reference_id" json:"reference_id"`
	DebitAccount     string              `bson:"debit_account" json:"debit_account"`
	CreditAccount    string              `bson:"credit_account" json:"credit_account"`
	OriginalAmount   Money               `bson:"original_amount" json:"original_amount"`
	OriginalCurrency string              `bson:"original_currency" json:"original_currency"`
	ExchangeRate     ExactRate           `bson:"exchange_rate" json:"exchange_rate"`
	AmountETB        Money               `bson:"amount_etb" json:"amount_etb"`
	Description      string              `bson:"description" json:"description"`
	OccurredAt       time.Time           `bson:"occurred_at" json:"occurred_at"`
	IsReversed       bool                `bson:"is_reversed" json:"is_reversed"`
	ReversalOfID     *primitive.ObjectID `bson:"reversal_of_id,omitempty" json:"reversal_of_id,omitempty"`
	CreatedBy        primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt        time.Time           `bson:"created_at" json:"created_at"`
}
