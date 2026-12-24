package models

import (
	"time"

	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Inventory statuses
const (
	InvStatusInDubai   = "In Dubai"
	InvStatusInTransit = "In transit"
	InvStatusAvailable = "Available in Ethiopia"
	InvStatusPartial   = "Partially sold"
	InvStatusSoldOut   = "Sold out"
)

// Product stores the master catalog entry for personal resale products.
type Product struct {
	ID                     primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	OwnerID                primitive.ObjectID `bson:"owner_id" json:"owner_id"`
	SKU                    string             `bson:"sku" json:"sku"`
	Name                   string             `bson:"name" json:"name"`
	Category               string             `bson:"category" json:"category"`
	ImageURL               string             `bson:"image_url" json:"image_url"`
	DefaultSellingPriceETB Money              `bson:"default_selling_price_etb" json:"default_selling_price_etb"`
	Notes                  string             `bson:"notes" json:"notes"`
	IsDeleted              bool               `bson:"is_deleted" json:"is_deleted"`
	CreatedAt              time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt              time.Time          `bson:"updated_at" json:"updated_at"`
}

// PurchaseItem represents a single product line on a supplier purchase receipt.
type PurchaseItem struct {
	ItemID             primitive.ObjectID `bson:"item_id" json:"item_id"`
	ProductID          primitive.ObjectID `bson:"product_id" json:"product_id"`
	SKU                string             `bson:"sku" json:"sku"`
	ProductName        string             `bson:"product_name" json:"product_name"`
	Category           string             `bson:"category" json:"category"`
	ImageURL           string             `bson:"image_url" json:"image_url"`
	Quantity           int                `bson:"quantity" json:"quantity"`
	WeightKg           ExactRate          `bson:"weight_kg" json:"weight_kg"`
	UnitPriceOriginal  Money              `bson:"unit_price_original" json:"unit_price_original"`
	TotalPriceOriginal Money              `bson:"total_price_original" json:"total_price_original"`
	TotalCostETB       Money              `bson:"total_cost_etb" json:"total_cost_etb"`
	SellingPriceETB    Money              `bson:"selling_price_etb" json:"selling_price_etb"`
}

// ProductPurchase records a personal capital purchase (supports multiple items from one store/receipt).
type ProductPurchase struct {
	ID                  primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID             primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	TripID              primitive.ObjectID  `bson:"trip_id" json:"trip_id"`
	SupplierName        string              `bson:"supplier_name" json:"supplier_name"`
	PurchaseDate        time.Time           `bson:"purchase_date" json:"purchase_date"`
	OriginalCurrency    string              `bson:"original_currency" json:"original_currency"`
	ExchangeRate        ExactRate           `bson:"exchange_rate" json:"exchange_rate"`
	TotalOriginalAmount Money               `bson:"total_original_amount" json:"total_original_amount"`
	TotalCostETB        Money               `bson:"total_cost_etb" json:"total_cost_etb"`
	PaymentMethod       string              `bson:"payment_method" json:"payment_method"`
	AccountType         string              `bson:"account_type" json:"account_type"`
	AccountID           *primitive.ObjectID `bson:"account_id,omitempty" json:"account_id,omitempty"`
	ReceiptPhotoURL     string              `bson:"receipt_photo_url" json:"receipt_photo_url"`
	Notes               string              `bson:"notes" json:"notes"`
	Items               []PurchaseItem      `bson:"items" json:"items"`
	IsDeleted           bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedBy           primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt           time.Time           `bson:"created_at" json:"created_at"`
}

// InventoryBatch tracks personal stock quantities, landed cost, and valuation per purchased batch.
type InventoryBatch struct {
	ID                primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	OwnerID           primitive.ObjectID `bson:"owner_id" json:"owner_id"`
	ProductID         primitive.ObjectID `bson:"product_id" json:"product_id"`
	PurchaseID        primitive.ObjectID `bson:"purchase_id" json:"purchase_id"`
	PurchaseItemID    primitive.ObjectID `bson:"purchase_item_id" json:"purchase_item_id"`
	TripID            primitive.ObjectID `bson:"trip_id" json:"trip_id"`
	SKU               string             `bson:"sku" json:"sku"`
	ProductName       string             `bson:"product_name" json:"product_name"`
	Category          string             `bson:"category" json:"category"`
	ImageURL          string             `bson:"image_url" json:"image_url"`
	QuantityPurchased int                `bson:"quantity_purchased" json:"quantity_purchased"`
	QuantityAvailable int                `bson:"quantity_available" json:"quantity_available"`
	QuantitySold      int                `bson:"quantity_sold" json:"quantity_sold"`
	WeightKg          ExactRate          `bson:"weight_kg" json:"weight_kg"`
	PurchaseCostETB   Money              `bson:"purchase_cost_etb" json:"purchase_cost_etb"`
	AllocatedCostETB  Money              `bson:"allocated_cost_etb" json:"allocated_cost_etb"`
	LandedUnitCostETB ExactRate          `bson:"landed_unit_cost_etb" json:"landed_unit_cost_etb"`
	SellingPriceETB   Money              `bson:"selling_price_etb" json:"selling_price_etb"`
	Status            string             `bson:"status" json:"status"`
	IsDeleted         bool               `bson:"is_deleted" json:"is_deleted"`
	CreatedAt         time.Time          `bson:"created_at" json:"created_at"`
	UpdatedAt         time.Time          `bson:"updated_at" json:"updated_at"`
}

// InventoryView enriches InventoryBatch with calculated expected profit/unit and total inventory value.
type InventoryView struct {
	InventoryBatch
	ExpectedProfitPerUnitETB Money `json:"expected_profit_per_unit_etb"`
	TotalInventoryValueETB   Money `json:"total_inventory_value_etb"`
}

// AllocationTarget links an allocated expense amount to a specific inventory batch.
type AllocationTarget struct {
	InventoryID  primitive.ObjectID `bson:"inventory_id" json:"inventory_id"`
	AllocatedETB Money              `bson:"allocated_etb" json:"allocated_etb"`
}

// ExpenseAllocation records capitalization of eligible expenses into personal inventory landed cost.
type ExpenseAllocation struct {
	ID                primitive.ObjectID `bson:"_id,omitempty" json:"id"`
	OwnerID           primitive.ObjectID `bson:"owner_id" json:"owner_id"`
	ExpenseID         primitive.ObjectID `bson:"expense_id" json:"expense_id"`
	TripID            primitive.ObjectID `bson:"trip_id" json:"trip_id"`
	Method            string             `bson:"method" json:"method"` // equal | by_value | by_weight | manual
	TotalAllocatedETB Money              `bson:"total_allocated_etb" json:"total_allocated_etb"`
	Allocations       []AllocationTarget `bson:"allocations" json:"allocations"`
	Notes             string             `bson:"notes" json:"notes"`
	IsReversed        bool               `bson:"is_reversed" json:"is_reversed"`
	CreatedBy         primitive.ObjectID `bson:"created_by" json:"created_by"`
	CreatedAt         time.Time          `bson:"created_at" json:"created_at"`
}

// SalePayment tracks installments on a personal product sale.
type SalePayment struct {
	ID            primitive.ObjectID  `bson:"id" json:"id"`
	AmountETB     Money               `bson:"amount_etb" json:"amount_etb"`
	PaymentDate   time.Time           `bson:"payment_date" json:"payment_date"`
	PaymentMethod string              `bson:"payment_method" json:"payment_method"`
	AccountType   string              `bson:"account_type" json:"account_type"`
	AccountID     *primitive.ObjectID `bson:"account_id,omitempty" json:"account_id,omitempty"`
	Notes         string              `bson:"notes" json:"notes"`
}

// Sale records a personal product sale with COGS and gross profit calculation.
type Sale struct {
	ID                         primitive.ObjectID  `bson:"_id,omitempty" json:"id"`
	OwnerID                    primitive.ObjectID  `bson:"owner_id" json:"owner_id"`
	SaleCode                   string              `bson:"sale_code" json:"sale_code"`
	ProductID                  primitive.ObjectID  `bson:"product_id" json:"product_id"`
	ProductName                string              `bson:"product_name" json:"product_name"`
	InventoryID                primitive.ObjectID  `bson:"inventory_id" json:"inventory_id"`
	TripID                     primitive.ObjectID  `bson:"trip_id" json:"trip_id"`
	QuantitySold               int                 `bson:"quantity_sold" json:"quantity_sold"`
	SellingPricePerUnitOrig    Money               `bson:"selling_price_per_unit_original" json:"selling_price_per_unit_original"`
	TotalSellingPriceOriginal  Money               `bson:"total_selling_price_original" json:"total_selling_price_original"`
	OriginalCurrency           string              `bson:"original_currency" json:"original_currency"`
	ExchangeRate               ExactRate           `bson:"exchange_rate" json:"exchange_rate"`
	TotalRevenueETB            Money               `bson:"total_revenue_etb" json:"total_revenue_etb"`
	LandedUnitCostETB          ExactRate           `bson:"landed_unit_cost_etb" json:"landed_unit_cost_etb"`
	COGS_ETB                   Money               `bson:"cogs_etb" json:"cogs_etb"`
	GrossProfitETB             Money               `bson:"gross_profit_etb" json:"gross_profit_etb"`
	CustomerName               string              `bson:"customer_name" json:"customer_name"`
	CustomerPhone              string              `bson:"customer_phone" json:"customer_phone"`
	SaleDate                   time.Time           `bson:"sale_date" json:"sale_date"`
	PaymentMethod              string              `bson:"payment_method" json:"payment_method"`
	AccountType                string              `bson:"account_type" json:"account_type"`
	AccountID                  *primitive.ObjectID `bson:"account_id,omitempty" json:"account_id,omitempty"`
	PaymentStatus              string              `bson:"payment_status" json:"payment_status"` // Paid | Partial | Unpaid
	AmountPaidETB              Money               `bson:"amount_paid_etb" json:"amount_paid_etb"`
	OutstandingBalanceETB      Money               `bson:"outstanding_balance_etb" json:"outstanding_balance_etb"`
	PaymentHistory             []SalePayment       `bson:"payment_history" json:"payment_history"`
	Notes                      string              `bson:"notes" json:"notes"`
	IsDeleted                  bool                `bson:"is_deleted" json:"is_deleted"`
	CreatedBy                  primitive.ObjectID  `bson:"created_by" json:"created_by"`
	CreatedAt                  time.Time           `bson:"created_at" json:"created_at"`
	UpdatedAt                  time.Time           `bson:"updated_at" json:"updated_at"`
}
