package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Trip statuses
const (
	TripStatusPlanning  = "Planning"
	TripStatusOngoing   = "Ongoing"
	TripStatusCompleted = "Completed"
)

// Trip represents a single Dubai-Ethiopia business trip with isolated financial records.
type Trip struct {
	ID                     primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID                primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	TripCode               string              `bson:"trip_code" json:"trip_code"`
	Name                   string              `bson:"name" json:"name"`
	DepartureDate          time.Time           `bson:"departure_date" json:"departure_date"`
	ReturnDate             *time.Time          `bson:"return_date,omitempty" json:"return_date,omitempty"`
	Status                 string              `bson:"status" json:"status"`
	StartingBankBalanceETB Money               `bson:"starting_bank_balance_etb" json:"starting_bank_balance_etb"`
	InitialTripCapitalETB  Money               `bson:"initial_trip_capital_etb" json:"initial_trip_capital_etb"`
	FlightTicketExpenseETB Money               `bson:"flight_ticket_expense_etb" json:"flight_ticket_expense_etb"`
	VisaExpenseETB         Money               `bson:"visa_expense_etb" json:"visa_expense_etb"`
	Notes                  string              `bson:"notes" json:"notes"`
	IsDeleted              bool                `bson:"is_deleted" json:"is_deleted"`
	DeletedAt              *time.Time          `bson:"deleted_at,omitempty" json:"deleted_at,omitempty"`
	DeletedBy              *primitive.ObjectID `bson:"deleted_by,omitempty" json:"deleted_by,omitempty"`
	CreatedBy              primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt              time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt              time.Time           `bson:"updated_at" json:"updated_at"`
}

// TripSummary combines the Trip document with computed isolated financial metrics.
type TripSummary struct {
	Trip                       Trip  `json:"trip"`
	TotalTripExpensesETB       Money `json:"total_trip_expenses_etb"`
	PackageExpensesETB         Money `json:"package_expenses_etb"`
	InventoryExpensesETB       Money `json:"inventory_expenses_etb"`
	ExchangeFeesETB            Money `json:"exchange_fees_etb"`
	CurrencyExchangeCount      int64 `json:"currency_exchange_count"`
	TotalExchangedToUSD        Money `json:"total_exchanged_to_usd"`
	TotalExchangedToAED        Money `json:"total_exchanged_to_aed"`
	PackagesCollected          int64 `json:"packages_collected"`
	PackagesDelivered          int64 `json:"packages_delivered"`
	PackageRevenueEarnedETB    Money `json:"package_revenue_earned_etb"`
	PersonalProductsPurchased  int64 `json:"personal_products_purchased"`
	PersonalPurchaseCostETB    Money `json:"personal_purchase_cost_etb"`
	PersonalSalesRevenueETB    Money `json:"personal_sales_revenue_etb"`
	PersonalCOGS_ETB           Money `json:"personal_cogs_etb"`
	TotalTripRevenueETB        Money `json:"total_trip_revenue_etb"`
	NetTripProfitETB           Money `json:"net_trip_profit_etb"`
}
