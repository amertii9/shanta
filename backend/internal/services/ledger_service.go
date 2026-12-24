package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/finance"
	"shanta-sira/backend/internal/models"

	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// LedgerService manages financial_transactions and atomic cash/bank balance updates.
type LedgerService struct {
	database *mongo.Database
}

// NewLedgerService creates a LedgerService.
func NewLedgerService(database *mongo.Database) *LedgerService {
	return &LedgerService{database: database}
}

// AccountInfo holds minimal account metadata returned by AdjustAccountBalance.
type AccountInfo struct {
	ID       primitive.ObjectID
	Name     string
	Currency string
}

// AdjustAccountBalance adds delta (positive for inflow, negative for outflow) to a bank or cash account.
// It uses Money decimal math rather than float arithmetic.
func (s *LedgerService) AdjustAccountBalance(ctx context.Context, ownerID primitive.ObjectID, accountType string, accountID primitive.ObjectID, delta decimal.Decimal, expectedCurrency string) (*AccountInfo, error) {
	now := time.Now().UTC()
	switch strings.ToLower(strings.TrimSpace(accountType)) {
	case "bank":
		var acc models.BankAccount
		err := s.database.Collection(db.ColBankAccounts).FindOne(ctx, bson.M{"_id": accountID, "owner_id": ownerID, "is_deleted": false}).Decode(&acc)
		if err != nil {
			return nil, fmt.Errorf("bank account not found: %w", err)
		}
		if expectedCurrency != "" && !strings.EqualFold(acc.Currency, expectedCurrency) {
			return nil, fmt.Errorf("currency mismatch: bank account %s is %s, got %s", acc.AccountName, acc.Currency, expectedCurrency)
		}
		newBal := finance.RoundMoney(acc.CurrentBalance.Decimal.Add(delta))
		if newBal.IsNegative() {
			return nil, fmt.Errorf("insufficient balance in bank account %s (available %s %s)", acc.AccountName, acc.CurrentBalance.StringFixed(2), acc.Currency)
		}
		_, err = s.database.Collection(db.ColBankAccounts).UpdateOne(
			ctx,
			bson.M{"_id": accountID},
			bson.M{"$set": bson.M{"current_balance": models.NewMoney(newBal), "updated_at": now}},
		)
		if err != nil {
			return nil, err
		}
		return &AccountInfo{ID: acc.ID, Name: acc.AccountName, Currency: acc.Currency}, nil

	case "cash":
		var acc models.CashAccount
		err := s.database.Collection(db.ColCashAccounts).FindOne(ctx, bson.M{"_id": accountID, "owner_id": ownerID, "is_deleted": false}).Decode(&acc)
		if err != nil {
			return nil, fmt.Errorf("cash account not found: %w", err)
		}
		if expectedCurrency != "" && !strings.EqualFold(acc.Currency, expectedCurrency) {
			return nil, fmt.Errorf("currency mismatch: cash account %s is %s, got %s", acc.Name, acc.Currency, expectedCurrency)
		}
		newBal := finance.RoundMoney(acc.CurrentBalance.Decimal.Add(delta))
		if newBal.IsNegative() {
			return nil, fmt.Errorf("insufficient balance in cash account %s (available %s %s)", acc.Name, acc.CurrentBalance.StringFixed(2), acc.Currency)
		}
		_, err = s.database.Collection(db.ColCashAccounts).UpdateOne(
			ctx,
			bson.M{"_id": accountID},
			bson.M{"$set": bson.M{"current_balance": models.NewMoney(newBal), "updated_at": now}},
		)
		if err != nil {
			return nil, err
		}
		return &AccountInfo{ID: acc.ID, Name: acc.Name, Currency: acc.Currency}, nil

	default:
		return nil, errors.New("account_type must be 'bank' or 'cash'")
	}
}

// RecordEntry inserts an immutable financial ledger entry.
func (s *LedgerService) RecordEntry(ctx context.Context, entry models.FinancialTransaction) (primitive.ObjectID, error) {
	if entry.ID.IsZero() {
		entry.ID = primitive.NewObjectID()
	}
	if entry.OwnerID.IsZero() {
		entry.OwnerID = entry.CreatedBy
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now().UTC()
	}
	if entry.OccurredAt.IsZero() {
		entry.OccurredAt = entry.CreatedAt
	}
	_, err := s.database.Collection(db.ColFinancialTx).InsertOne(ctx, entry)
	return entry.ID, err
}

// ReverseByReference marks original ledger entries for a reference as reversed and appends compensating entries.
func (s *LedgerService) ReverseByReference(ctx context.Context, refType string, refID primitive.ObjectID, userID primitive.ObjectID, reason string) error {
	cursor, err := s.database.Collection(db.ColFinancialTx).Find(ctx, bson.M{
		"reference_type": refType,
		"reference_id":   refID,
		"is_reversed":    false,
	})
	if err != nil {
		return err
	}
	defer cursor.Close(ctx)

	var entries []models.FinancialTransaction
	if err := cursor.All(ctx, &entries); err != nil {
		return err
	}
	now := time.Now().UTC()
	for _, orig := range entries {
		_, err := s.database.Collection(db.ColFinancialTx).UpdateOne(
			ctx,
			bson.M{"_id": orig.ID},
			bson.M{"$set": bson.M{"is_reversed": true}},
		)
		if err != nil {
			return err
		}
		origID := orig.ID
		rev := models.FinancialTransaction{
			ID:               primitive.NewObjectID(),
			OwnerID:          orig.OwnerID,
			TransactionType:  "reversal",
			BusinessActivity: orig.BusinessActivity,
			TripID:           orig.TripID,
			ReferenceType:    orig.ReferenceType,
			ReferenceID:      orig.ReferenceID,
			DebitAccount:     orig.CreditAccount,
			CreditAccount:    orig.DebitAccount,
			OriginalAmount:   orig.OriginalAmount,
			OriginalCurrency: orig.OriginalCurrency,
			ExchangeRate:     orig.ExchangeRate,
			AmountETB:        orig.AmountETB,
			Description:      fmt.Sprintf("REVERSAL (%s): %s", reason, orig.Description),
			OccurredAt:       now,
			IsReversed:       false,
			ReversalOfID:     &origID,
			CreatedBy:        userID,
			CreatedAt:        now,
		}
		if _, err := s.database.Collection(db.ColFinancialTx).InsertOne(ctx, rev); err != nil {
			return err
		}
	}
	return nil
}

// ResolveRateToETB returns the applicable exchange rate to ETB for a currency (trip-specific first, then global default).
// Callers may also pass an explicit rate override (> 0), which always takes precedence.
func (s *LedgerService) ResolveRateToETB(ctx context.Context, ownerID primitive.ObjectID, tripID *primitive.ObjectID, currency string, explicitRate decimal.Decimal) (decimal.Decimal, error) {
	cur := strings.ToUpper(strings.TrimSpace(currency))
	if cur == "ETB" {
		return decimal.NewFromInt(1), nil
	}
	if explicitRate.IsPositive() {
		return explicitRate, nil
	}

	var rateDoc models.ExchangeRate
	opts := options.FindOne().SetSort(bson.D{{Key: "effective_date", Value: -1}, {Key: "created_at", Value: -1}})
	if tripID != nil && !tripID.IsZero() {
		err := s.database.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": ownerID, "trip_id": tripID}, opts).Decode(&rateDoc)
		if err == nil {
			if cur == "USD" {
				return rateDoc.USDToETB.Decimal, nil
			}
			return rateDoc.AEDToETB.Decimal, nil
		}
	}
	err := s.database.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": ownerID, "trip_id": nil}, opts).Decode(&rateDoc)
	if err != nil {
		return decimal.Zero, fmt.Errorf("no exchange rate configured for %s", cur)
	}
	if cur == "USD" {
		return rateDoc.USDToETB.Decimal, nil
	}
	return rateDoc.AEDToETB.Decimal, nil
}
