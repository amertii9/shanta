package db

import (
	"context"
	"fmt"
	"log"
	"time"

	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/finance"
	"shanta-sira/backend/internal/models"

	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
	"golang.org/x/crypto/bcrypt"
)

// Collections centralizes all MongoDB collection names.
const (
	ColUsers               = "users"
	ColTrips               = "trips"
	ColCustomers           = "customers"
	ColPackages            = "packages"
	ColPayments            = "payments"
	ColExpenses            = "expenses"
	ColExpenseCategories   = "expense_categories"
	ColBankAccounts        = "bank_accounts"
	ColCashAccounts        = "cash_accounts"
	ColCurrencyExchanges   = "currency_exchange_transactions"
	ColExchangeRates       = "exchange_rates"
	ColProducts            = "products"
	ColProductPurchases    = "product_purchases"
	ColInventory           = "inventory"
	ColSales               = "sales"
	ColExpenseAllocations  = "expense_allocations"
	ColFinancialTx         = "financial_transactions"
	ColAuditLogs           = "audit_logs"
	ColOrderNotes          = "order_notes"
)

// Connect establishes the PostgreSQL connection (via pgstore), creates indexes, and seeds initial records.
func Connect(ctx context.Context, cfg *config.Config) (*mongo.Client, *mongo.Database, error) {
	connStr := cfg.DatabaseURL
	if connStr == "" {
		return nil, nil, fmt.Errorf("DATABASE_URL is required (PostgreSQL / Neon)")
	}
	client, err := mongo.Connect(ctx, connStr)
	if err != nil {
		return nil, nil, fmt.Errorf("postgres connect: %w", err)
	}

	database := client.Database(cfg.MongoDB)
	// Fast path: if schema and seeded admin already exist, skip DDL completely for instant cold starts.
	var initialized bool
	if err := database.Pool().QueryRow(ctx, `SELECT to_regclass('public.users') IS NOT NULL AND to_regclass('public.shanta_uploads') IS NOT NULL AND to_regclass('public.order_notes') IS NOT NULL AND EXISTS (SELECT 1 FROM users)`).Scan(&initialized); err == nil && initialized {
		database.MarkEnsured(
			ColUsers, ColTrips, ColCustomers, ColPackages, ColPayments,
			ColExpenses, ColExpenseCategories, ColBankAccounts, ColCashAccounts,
			ColCurrencyExchanges, ColExchangeRates, ColProducts, ColProductPurchases,
			ColInventory, ColSales, ColExpenseAllocations, ColFinancialTx,
			ColAuditLogs, ColOrderNotes,
		)
		return client, database, nil
	}

	// Serialize first-time bootstrap DDL + seeding using a session lock inside one short tx.
	if err := database.WithAdvisoryLock(ctx, 73849201, func() error {
		if err := ensureIndexes(ctx, database); err != nil {
			return fmt.Errorf("ensure indexes: %w", err)
		}
		if err := database.EnsureUploadsTable(ctx); err != nil {
			return fmt.Errorf("ensure uploads table: %w", err)
		}
		if err := seedInitialData(ctx, database, cfg); err != nil {
			return fmt.Errorf("seed initial data: %w", err)
		}
		return nil
	}); err != nil {
		return nil, nil, err
	}
	return client, database, nil
}

func ensureIndexes(ctx context.Context, db *mongo.Database) error {
	// Drop legacy global single-field unique indexes if migrating an existing DB
	legacyDrops := map[string][]string{
		ColTrips:             {"trip_code_1"},
		ColPackages:          {"package_code_1"},
		ColProducts:          {"sku_1"},
		ColSales:             {"sale_code_1"},
		ColExpenseCategories: {"name_1"},
	}
	for col, names := range legacyDrops {
		for _, idxName := range names {
			_, _ = db.Collection(col).Indexes().DropOne(ctx, idxName)
		}
	}

	specs := map[string][]mongo.IndexModel{
		ColUsers: {
			{Keys: bson.D{{Key: "username", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "email", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "phone_number", Value: 1}}},
		},
		ColTrips: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_code", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "status", Value: 1}, {Key: "departure_date", Value: -1}}},
		},
		ColCustomers: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "full_name", Value: 1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "phone_number", Value: 1}}},
		},
		ColPackages: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "package_code", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "customer_id", Value: 1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "status", Value: 1}}},
			{Keys: bson.D{{Key: "sender_account_id", Value: 1}, {Key: "approval_status", Value: 1}}},
		},
		ColPayments: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "customer_id", Value: 1}, {Key: "payment_date", Value: -1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}}},
			{Keys: bson.D{{Key: "package_ids", Value: 1}}},
		},
		ColExpenses: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "date", Value: -1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "category", Value: 1}, {Key: "expense_type", Value: 1}}},
		},
		ColExpenseCategories: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "name", Value: 1}}, Options: options.Index().SetUnique(true)},
		},
		ColBankAccounts: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "account_name", Value: 1}}},
		},
		ColCashAccounts: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "currency", Value: 1}}},
		},
		ColCurrencyExchanges: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "date", Value: -1}}},
		},
		ColExchangeRates: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "effective_date", Value: -1}}},
		},
		ColProducts: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "sku", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "name", Value: 1}}},
		},
		ColProductPurchases: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "purchase_date", Value: -1}}},
		},
		ColInventory: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "product_id", Value: 1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "status", Value: 1}}},
		},
		ColSales: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "sale_code", Value: 1}}, Options: options.Index().SetUnique(true)},
			{Keys: bson.D{{Key: "inventory_id", Value: 1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "sale_date", Value: -1}}},
		},
		ColExpenseAllocations: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "expense_id", Value: 1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}}},
		},
		ColFinancialTx: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "trip_id", Value: 1}, {Key: "occurred_at", Value: -1}}},
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "business_activity", Value: 1}, {Key: "transaction_type", Value: 1}}},
			{Keys: bson.D{{Key: "reference_type", Value: 1}, {Key: "reference_id", Value: 1}}},
		},
		ColAuditLogs: {
			{Keys: bson.D{{Key: "created_at", Value: -1}}},
			{Keys: bson.D{{Key: "entity_type", Value: 1}, {Key: "entity_id", Value: 1}}},
		},
		ColOrderNotes: {
			{Keys: bson.D{{Key: "owner_id", Value: 1}, {Key: "is_deleted", Value: 1}, {Key: "is_pinned", Value: -1}, {Key: "updated_at", Value: -1}}},
		},
	}

	for colName, idxModels := range specs {
		if _, err := db.Collection(colName).Indexes().CreateMany(ctx, idxModels); err != nil {
			return fmt.Errorf("collection %s: %w", colName, err)
		}
	}
	return nil
}

func seedInitialData(ctx context.Context, db *mongo.Database, cfg *config.Config) error {
	now := time.Now().UTC()

	// 1. Seed initial admin user if users collection is empty.
	userCount, err := db.Collection(ColUsers).CountDocuments(ctx, bson.M{})
	if err != nil {
		return err
	}
	var adminID primitive.ObjectID
	if userCount == 0 {
		hash, err := bcrypt.GenerateFromPassword([]byte(cfg.AdminPassword), bcrypt.DefaultCost)
		if err != nil {
			return err
		}
		adminID = primitive.NewObjectID()
		admin := models.User{
			ID:           adminID,
			Username:     cfg.AdminUsername,
			Email:        cfg.AdminEmail,
			FullName:     cfg.AdminFullName,
			PasswordHash: string(hash),
			Role:         "admin",
			IsActive:     true,
			CreatedAt:    now,
			UpdatedAt:    now,
		}
		if _, err := db.Collection(ColUsers).InsertOne(ctx, admin); err != nil {
			return err
		}
		log.Printf("Seeded initial admin user: %s", cfg.AdminUsername)
	} else {
		var u models.User
		_ = db.Collection(ColUsers).FindOne(ctx, bson.M{"role": "admin"}).Decode(&u)
		adminID = u.ID
	}

	// 2. Backfill owner_id on any legacy documents created prior to multi-user isolation.
	tenantCollections := []string{
		ColTrips, ColCustomers, ColPackages, ColPayments, ColExpenses,
		ColBankAccounts, ColCashAccounts, ColCurrencyExchanges, ColExchangeRates,
		ColProducts, ColProductPurchases, ColInventory, ColSales,
		ColExpenseAllocations, ColFinancialTx,
	}
	for _, col := range tenantCollections {
		_, _ = db.Collection(col).UpdateMany(
			ctx,
			bson.M{"owner_id": bson.M{"$exists": false}},
			bson.M{"$set": bson.M{"owner_id": adminID}},
		)
	}

	// 3. Seed separate cash accounts and default FX rates for initial admin if missing.
	if err := SeedUserWorkspace(ctx, db, adminID); err != nil {
		return err
	}

	// 4. Seed built-in expense categories if empty.
	catCount, err := db.Collection(ColExpenseCategories).CountDocuments(ctx, bson.M{})
	if err != nil {
		return err
	}
	if catCount == 0 {
		builtIns := []struct {
			group string
			name  string
		}{
			{"Travel", "Flight ticket"},
			{"Travel", "Visa"},
			{"Travel", "Airport transportation"},
			{"Travel", "Baggage fees"},
			{"Accommodation", "Hotel"},
			{"Accommodation", "Apartment"},
			{"Accommodation", "Other accommodation"},
			{"Daily", "Food"},
			{"Daily", "Local transportation"},
			{"Daily", "Shopping-related transportation"},
			{"Daily", "Communication and internet"},
			{"Business", "Packaging materials"},
			{"Business", "Delivery expenses"},
			{"Business", "Storage"},
			{"Business", "Customs and clearance"},
			{"Business", "Other business expenses"},
		}
		var docs []any
		for _, c := range builtIns {
			docs = append(docs, bson.M{
				"_id":        primitive.NewObjectID(),
				"group":      c.group,
				"name":       c.name,
				"is_custom":  false,
				"created_at": now,
			})
		}
		if _, err := db.Collection(ColExpenseCategories).InsertMany(ctx, docs); err != nil {
			return err
		}
	}

	return nil
}

// SeedUserWorkspace idempotently provisions separate ETB/USD/AED cash wallets and a default FX rate for a user.
func SeedUserWorkspace(ctx context.Context, database *mongo.Database, userID primitive.ObjectID) error {
	now := time.Now().UTC()
	cashCount, err := database.Collection(ColCashAccounts).CountDocuments(ctx, bson.M{"owner_id": userID, "is_deleted": false})
	if err != nil {
		return err
	}
	if cashCount == 0 {
		defaults := []any{
			models.CashAccount{
				ID:             primitive.NewObjectID(),
				OwnerID:        userID,
				Name:           "ETB Cash Wallet",
				Currency:       "ETB",
				CurrentBalance: models.ZeroMoney(),
				Notes:          "Ethiopian Birr physical cash",
				IsActive:       true,
				CreatedAt:      now,
				UpdatedAt:      now,
			},
			models.CashAccount{
				ID:             primitive.NewObjectID(),
				OwnerID:        userID,
				Name:           "USD Cash Wallet",
				Currency:       "USD",
				CurrentBalance: models.ZeroMoney(),
				Notes:          "US Dollar travel cash",
				IsActive:       true,
				CreatedAt:      now,
				UpdatedAt:      now,
			},
			models.CashAccount{
				ID:             primitive.NewObjectID(),
				OwnerID:        userID,
				Name:           "AED Cash Wallet",
				Currency:       "AED",
				CurrentBalance: models.ZeroMoney(),
				Notes:          "UAE Dirham travel cash",
				IsActive:       true,
				CreatedAt:      now,
				UpdatedAt:      now,
			},
		}
		if _, err := database.Collection(ColCashAccounts).InsertMany(ctx, defaults); err != nil {
			return err
		}
	}

	rateCount, err := database.Collection(ColExchangeRates).CountDocuments(ctx, bson.M{"owner_id": userID, "trip_id": nil})
	if err != nil {
		return err
	}
	if rateCount == 0 {
		usdETB := decimal.NewFromInt(150)
		usdAED := decimal.RequireFromString("3.67")
		aedETB, _ := finance.DeriveAEDToETB(usdETB, usdAED)
		rate := models.ExchangeRate{
			ID:            primitive.NewObjectID(),
			OwnerID:       userID,
			TripID:        nil,
			USDToETB:      models.NewExactRate(usdETB),
			USDToAED:      models.NewExactRate(usdAED),
			AEDToETB:      models.NewExactRate(aedETB),
			EffectiveDate: now,
			Notes:         "Initial default exchange rates",
			UpdatedBy:     userID,
			CreatedAt:     now,
			UpdatedAt:     now,
		}
		if _, err := database.Collection(ColExchangeRates).InsertOne(ctx, rate); err != nil {
			return err
		}
	}
	return nil
}
