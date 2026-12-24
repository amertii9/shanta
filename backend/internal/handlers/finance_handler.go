package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/finance"
	"shanta-sira/backend/internal/middleware"
	"shanta-sira/backend/internal/models"
	"shanta-sira/backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// FinanceHandler manages bank accounts, cash accounts, FX rates, currency exchanges, and the ledger.
type FinanceHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewFinanceHandler constructs a FinanceHandler.
func NewFinanceHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *FinanceHandler {
	return &FinanceHandler{db: database, ledger: ledger, audit: audit}
}

// ListBankAccounts returns all active non-deleted bank accounts.
func (h *FinanceHandler) ListBankAccounts(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	cur, err := h.db.Collection(db.ColBankAccounts).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list bank accounts"})
		return
	}
	defer cur.Close(ctx)

	var accounts []models.BankAccount
	if err := cur.All(ctx, &accounts); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode bank accounts"})
		return
	}
	if accounts == nil {
		accounts = []models.BankAccount{}
	}
	c.JSON(http.StatusOK, gin.H{"bank_accounts": accounts})
}

type bankAccountRequest struct {
	AccountName     string       `json:"account_name" binding:"required"`
	BankName        string       `json:"bank_name" binding:"required"`
	AccountNumber   string       `json:"account_number"`
	StartingBalance models.Money `json:"starting_balance"`
	TripID          string       `json:"trip_id"`
	Notes           string       `json:"notes"`
}

// CreateBankAccount creates an Ethiopian bank account (ETB) with optional starting balance.
func (h *FinanceHandler) CreateBankAccount(c *gin.Context) {
	var req bankAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.StartingBalance.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "starting_balance cannot be negative"})
		return
	}

	var tripOID *primitive.ObjectID
	if strings.TrimSpace(req.TripID) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}

	uid, uname := middleware.CurrentUser(c)
	now := time.Now().UTC()
	bal := models.NewMoney(finance.RoundMoney(req.StartingBalance.Decimal))
	acc := models.BankAccount{
		ID:              primitive.NewObjectID(),
		OwnerID:         uid,
		AccountName:     strings.TrimSpace(req.AccountName),
		BankName:        strings.TrimSpace(req.BankName),
		AccountNumber:   strings.TrimSpace(req.AccountNumber),
		Currency:        "ETB",
		StartingBalance: bal,
		CurrentBalance:  bal,
		TripID:          tripOID,
		Notes:           strings.TrimSpace(req.Notes),
		IsActive:        true,
		IsDeleted:       false,
		CreatedAt:       now,
		UpdatedAt:       now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if _, err := h.db.Collection(db.ColBankAccounts).InsertOne(ctx, acc); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create bank account"})
		return
	}

	if bal.Decimal.IsPositive() {
		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "account_adjustment",
			BusinessActivity: "general",
			TripID:           tripOID,
			ReferenceType:    "bank_account",
			ReferenceID:      acc.ID,
			DebitAccount:     "Bank: " + acc.AccountName,
			CreditAccount:    "Owner Initial Capital",
			OriginalAmount:   bal,
			OriginalCurrency: "ETB",
			ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
			AmountETB:        bal,
			Description:      "Opening balance for bank account " + acc.AccountName,
			OccurredAt:       now,
			CreatedBy:        uid,
		})
	}
	h.audit.Log(ctx, uid, uname, "CREATE", "bank_account", acc.ID.Hex(), "Created bank account "+acc.AccountName, c.ClientIP(), nil, acc)
	c.JSON(http.StatusCreated, gin.H{"bank_account": acc})
}

// UpdateBankAccount edits an Ethiopian bank account's label, bank name, account number, notes, or starting balance.
func (h *FinanceHandler) UpdateBankAccount(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid bank account id"})
		return
	}
	var req struct {
		AccountName     string        `json:"account_name"`
		BankName        string        `json:"bank_name"`
		AccountNumber   *string       `json:"account_number"`
		StartingBalance *models.Money `json:"starting_balance"`
		Notes           *string       `json:"notes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.BankAccount
	if err := h.db.Collection(db.ColBankAccounts).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "bank account not found"})
		return
	}

	now := time.Now().UTC()
	setFields := bson.M{"updated_at": now}
	if name := strings.TrimSpace(req.AccountName); name != "" {
		setFields["account_name"] = name
	}
	if bankName := strings.TrimSpace(req.BankName); bankName != "" {
		setFields["bank_name"] = bankName
	}
	if req.AccountNumber != nil {
		setFields["account_number"] = strings.TrimSpace(*req.AccountNumber)
	}
	if req.Notes != nil {
		setFields["notes"] = strings.TrimSpace(*req.Notes)
	}

	var delta decimal.Decimal
	if req.StartingBalance != nil {
		if req.StartingBalance.Decimal.IsNegative() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "starting_balance cannot be negative"})
			return
		}
		newStart := finance.RoundMoney(req.StartingBalance.Decimal)
		delta = finance.RoundMoney(newStart.Sub(existing.StartingBalance.Decimal))
		newCurrent := finance.RoundMoney(existing.CurrentBalance.Decimal.Add(delta))
		if newCurrent.IsNegative() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "new starting balance would make current balance negative"})
			return
		}
		setFields["starting_balance"] = models.NewMoney(newStart)
		setFields["current_balance"] = models.NewMoney(newCurrent)
	}

	if _, err := h.db.Collection(db.ColBankAccounts).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": setFields}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update bank account"})
		return
	}

	var updated models.BankAccount
	_ = h.db.Collection(db.ColBankAccounts).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)

	if !delta.IsZero() {
		debit, credit := "Bank: "+updated.AccountName, "Owner Capital Adjustment"
		absDelta := delta
		if delta.IsNegative() {
			debit, credit = "Owner Capital Adjustment", "Bank: "+updated.AccountName
			absDelta = delta.Abs()
		}
		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "account_adjustment",
			BusinessActivity: "general",
			ReferenceType:    "bank_account",
			ReferenceID:      updated.ID,
			DebitAccount:     debit,
			CreditAccount:    credit,
			OriginalAmount:   models.NewMoney(absDelta),
			OriginalCurrency: "ETB",
			ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
			AmountETB:        models.NewMoney(absDelta),
			Description:      "Adjusted opening balance for bank account " + updated.AccountName,
			OccurredAt:       now,
			CreatedBy:        uid,
		})
	}

	h.audit.Log(ctx, uid, uname, "UPDATE", "bank_account", id.Hex(), "Updated bank account "+updated.AccountName, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"bank_account": updated})
}

// DeleteBankAccount soft-deletes an Ethiopian bank account if no active transactions reference it.
func (h *FinanceHandler) DeleteBankAccount(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid bank account id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.BankAccount
	if err := h.db.Collection(db.ColBankAccounts).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "bank account not found"})
		return
	}

	// Ensure no active records depend on this bank account.
	exCount, _ := h.db.Collection(db.ColCurrencyExchanges).CountDocuments(ctx, bson.M{
		"owner_id":   uid,
		"is_deleted": false,
		"$or": []bson.M{
			{"source_account_type": "bank", "source_account_id": id},
			{"target_account_type": "bank", "target_account_id": id},
		},
	})
	expCount, _ := h.db.Collection(db.ColExpenses).CountDocuments(ctx, bson.M{"owner_id": uid, "is_deleted": false, "account_type": "bank", "account_id": id})
	purCount, _ := h.db.Collection(db.ColProductPurchases).CountDocuments(ctx, bson.M{"owner_id": uid, "is_deleted": false, "account_type": "bank", "account_id": id})
	payCount, _ := h.db.Collection(db.ColPayments).CountDocuments(ctx, bson.M{"owner_id": uid, "is_deleted": false, "account_type": "bank", "account_id": id})
	saleCount, _ := h.db.Collection(db.ColSales).CountDocuments(ctx, bson.M{"owner_id": uid, "is_deleted": false, "account_type": "bank", "account_id": id})
	tripCount, _ := h.db.Collection(db.ColTrips).CountDocuments(ctx, bson.M{"owner_id": uid, "is_deleted": false, "bank_account_id": id})

	if exCount+expCount+purCount+payCount+saleCount+tripCount > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete a bank account that is linked to existing trips, expenses, currency exchanges, purchases, payments, or sales"})
		return
	}

	now := time.Now().UTC()
	if _, err := h.db.Collection(db.ColBankAccounts).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"is_deleted": true, "is_active": false, "deleted_at": now, "deleted_by": uid, "updated_at": now},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete bank account"})
		return
	}

	_ = h.ledger.ReverseByReference(ctx, "bank_account", id, uid, "Bank account deleted")
	h.audit.Log(ctx, uid, uname, "DELETE", "bank_account", id.Hex(), "Deleted bank account "+existing.AccountName, c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "bank account deleted"})
}

// ListCashAccounts returns separate cash wallets (ETB, USD, AED).
func (h *FinanceHandler) ListCashAccounts(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	cur, err := h.db.Collection(db.ColCashAccounts).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "currency", Value: 1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list cash accounts"})
		return
	}
	defer cur.Close(ctx)

	var accounts []models.CashAccount
	if err := cur.All(ctx, &accounts); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode cash accounts"})
		return
	}
	if accounts == nil {
		accounts = []models.CashAccount{}
	}
	c.JSON(http.StatusOK, gin.H{"cash_accounts": accounts})
}

type cashAdjustRequest struct {
	Amount       models.Money     `json:"amount" binding:"required"`
	Direction    string           `json:"direction" binding:"required"` // "deposit" | "withdraw"
	ExchangeRate models.ExactRate `json:"exchange_rate"`
	TripID       string           `json:"trip_id"`
	Notes        string           `json:"notes"`
}

// AdjustCashAccount lets the user record opening cash or manual cash deposits/withdrawals in ETB, USD, or AED.
func (h *FinanceHandler) AdjustCashAccount(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid cash account id"})
		return
	}
	var req cashAdjustRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.Amount.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "amount must be positive"})
		return
	}
	dir := strings.ToLower(strings.TrimSpace(req.Direction))
	if dir != "deposit" && dir != "withdraw" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "direction must be 'deposit' or 'withdraw'"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var cashAcc models.CashAccount
	if err := h.db.Collection(db.ColCashAccounts).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&cashAcc); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "cash account not found"})
		return
	}

	var tripOID *primitive.ObjectID
	if strings.TrimSpace(req.TripID) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}

	rate, err := h.ledger.ResolveRateToETB(ctx, uid, tripOID, cashAcc.Currency, req.ExchangeRate.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	etbAmount, usedRate, err := finance.ConvertToETB(req.Amount.Decimal, cashAcc.Currency, rate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	delta := req.Amount.Decimal
	debitAcc, creditAcc := "Cash: "+cashAcc.Name, "Owner Capital / Cash Adjustment"
	if dir == "withdraw" {
		delta = delta.Neg()
		debitAcc, creditAcc = "Owner Withdrawal / Cash Adjustment", "Cash: "+cashAcc.Name
	}

	if _, err := h.ledger.AdjustAccountBalance(ctx, uid, "cash", id, delta, cashAcc.Currency); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	now := time.Now().UTC()
	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "account_adjustment",
		BusinessActivity: "general",
		TripID:           tripOID,
		ReferenceType:    "cash_account",
		ReferenceID:      id,
		DebitAccount:     debitAcc,
		CreditAccount:    creditAcc,
		OriginalAmount:   models.NewMoney(finance.RoundMoney(req.Amount.Decimal)),
		OriginalCurrency: cashAcc.Currency,
		ExchangeRate:     models.NewExactRate(usedRate),
		AmountETB:        models.NewMoney(etbAmount),
		Description:      strings.TrimSpace(req.Notes),
		OccurredAt:       now,
		CreatedBy:        uid,
	})
	h.audit.Log(ctx, uid, uname, "UPDATE", "cash_account", id.Hex(), "Adjusted "+cashAcc.Name+" ("+dir+" "+req.Amount.StringFixed(2)+" "+cashAcc.Currency+")", c.ClientIP(), cashAcc, nil)

	var updated models.CashAccount
	_ = h.db.Collection(db.ColCashAccounts).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	c.JSON(http.StatusOK, gin.H{"cash_account": updated})
}

// GetExchangeRates lists global and trip-specific exchange rates.
func (h *FinanceHandler) GetExchangeRates(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid}
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		if tid == "global" {
			filter["trip_id"] = nil
		} else {
			oid, err := primitive.ObjectIDFromHex(tid)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
				return
			}
			filter["trip_id"] = oid
		}
	}

	cur, err := h.db.Collection(db.ColExchangeRates).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "effective_date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load exchange rates"})
		return
	}
	defer cur.Close(ctx)

	var rates []models.ExchangeRate
	if err := cur.All(ctx, &rates); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode exchange rates"})
		return
	}
	if rates == nil {
		rates = []models.ExchangeRate{}
	}
	c.JSON(http.StatusOK, gin.H{"exchange_rates": rates})
}

type upsertRateRequest struct {
	TripID        string           `json:"trip_id"`
	USDToETB      models.ExactRate `json:"usd_to_etb" binding:"required"`
	USDToAED      models.ExactRate `json:"usd_to_aed" binding:"required"`
	AEDToETB      models.ExactRate `json:"aed_to_etb"`
	EffectiveDate string           `json:"effective_date"`
	Notes         string           `json:"notes"`
}

// UpsertExchangeRate saves a new exchange rate entry globally or for a specific trip.
// Existing historical transactions are never mutated.
func (h *FinanceHandler) UpsertExchangeRate(c *gin.Context) {
	var req upsertRateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.USDToETB.Decimal.IsPositive() || !req.USDToAED.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "usd_to_etb and usd_to_aed must be positive"})
		return
	}

	aedToETB := req.AEDToETB.Decimal
	if !aedToETB.IsPositive() {
		derived, err := finance.DeriveAEDToETB(req.USDToETB.Decimal, req.USDToAED.Decimal)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		aedToETB = derived
	}

	var tripOID *primitive.ObjectID
	if strings.TrimSpace(req.TripID) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}

	effDate := time.Now().UTC()
	if strings.TrimSpace(req.EffectiveDate) != "" {
		parsed, err := parseFlexibleDate(req.EffectiveDate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid effective_date"})
			return
		}
		effDate = parsed
	}

	uid, uname := middleware.CurrentUser(c)
	now := time.Now().UTC()
	rate := models.ExchangeRate{
		ID:            primitive.NewObjectID(),
		OwnerID:       uid,
		TripID:        tripOID,
		USDToETB:      req.USDToETB,
		USDToAED:      req.USDToAED,
		AEDToETB:      models.NewExactRate(aedToETB),
		EffectiveDate: effDate,
		Notes:         strings.TrimSpace(req.Notes),
		UpdatedBy:     uid,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if _, err := h.db.Collection(db.ColExchangeRates).InsertOne(ctx, rate); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save exchange rate"})
		return
	}

	h.audit.Log(ctx, uid, uname, "CREATE", "exchange_rate", rate.ID.Hex(), "Saved FX rate (1 USD = "+rate.USDToETB.String()+" ETB, 1 USD = "+rate.USDToAED.String()+" AED)", c.ClientIP(), nil, rate)
	c.JSON(http.StatusCreated, gin.H{"exchange_rate": rate})
}

// ListCurrencyExchanges lists currency transfer records, optionally filtered by trip_id.
func (h *FinanceHandler) ListCurrencyExchanges(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid, "is_deleted": false}
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		filter["trip_id"] = oid
	}

	cur, err := h.db.Collection(db.ColCurrencyExchanges).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list currency exchanges"})
		return
	}
	defer cur.Close(ctx)

	var list []models.CurrencyExchangeTransaction
	if err := cur.All(ctx, &list); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode exchanges"})
		return
	}
	if list == nil {
		list = []models.CurrencyExchangeTransaction{}
	}
	c.JSON(http.StatusOK, gin.H{"exchanges": list})
}

type currencyExchangeRequest struct {
	TripID            string           `json:"trip_id"`
	Date              string           `json:"date"`
	SourceAccountType string           `json:"source_account_type" binding:"required"` // "bank" | "cash"
	SourceAccountID   string           `json:"source_account_id" binding:"required"`
	SourceAmount      models.Money     `json:"source_amount" binding:"required"`
	TargetAccountType string           `json:"target_account_type" binding:"required"` // "bank" | "cash"
	TargetAccountID   string           `json:"target_account_id" binding:"required"`
	TargetAmount      models.Money     `json:"target_amount" binding:"required"`
	ExchangeRate      models.ExactRate `json:"exchange_rate"`
	FeeAmount         models.Money     `json:"fee_amount"`
	Notes             string           `json:"notes"`
}

// CreateCurrencyExchange converts funds between two accounts (e.g., ETB bank -> USD cash, or USD cash -> AED cash).
// Principal is treated strictly as a balance transfer (NOT an expense); only FeeAmount is recorded as an expense.
func (h *FinanceHandler) CreateCurrencyExchange(c *gin.Context) {
	var req currencyExchangeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.SourceAmount.Decimal.IsPositive() || !req.TargetAmount.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source_amount and target_amount must be positive"})
		return
	}
	if req.FeeAmount.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "fee_amount cannot be negative"})
		return
	}

	srcID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.SourceAccountID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid source_account_id"})
		return
	}
	tgtID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TargetAccountID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid target_account_id"})
		return
	}
	if srcID == tgtID && strings.EqualFold(req.SourceAccountType, req.TargetAccountType) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "source and target accounts must be different"})
		return
	}

	var tripOID *primitive.ObjectID
	if strings.TrimSpace(req.TripID) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}

	txDate := time.Now().UTC()
	if strings.TrimSpace(req.Date) != "" {
		parsed, err := parseFlexibleDate(req.Date)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid date"})
			return
		}
		txDate = parsed
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	// Deduct source_amount + fee_amount from source account.
	totalDeduction := req.SourceAmount.Decimal.Add(req.FeeAmount.Decimal)
	srcInfo, err := h.ledger.AdjustAccountBalance(ctx, uid, req.SourceAccountType, srcID, totalDeduction.Neg(), "")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	// Credit target_amount to target account; roll back source if target fails.
	tgtInfo, err := h.ledger.AdjustAccountBalance(ctx, uid, req.TargetAccountType, tgtID, req.TargetAmount.Decimal, "")
	if err != nil {
		_, _ = h.ledger.AdjustAccountBalance(ctx, uid, req.SourceAccountType, srcID, totalDeduction, srcInfo.Currency)
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	effRate, _ := finance.CalculateEffectiveExchangeRate(req.SourceAmount.Decimal, req.TargetAmount.Decimal)
	statedRate := req.ExchangeRate.Decimal
	if !statedRate.IsPositive() {
		statedRate = effRate
	}

	// Compute ETB equivalent of source principal & fee for ledger reporting.
	srcRateToETB, err := h.ledger.ResolveRateToETB(ctx, uid, tripOID, srcInfo.Currency, decimal.Zero)
	if err != nil {
		srcRateToETB = decimal.NewFromInt(1)
	}
	principalETB, _, _ := finance.ConvertToETB(req.SourceAmount.Decimal, srcInfo.Currency, srcRateToETB)
	if strings.EqualFold(tgtInfo.Currency, "ETB") {
		principalETB = finance.RoundMoney(req.TargetAmount.Decimal)
	}
	feeETB, _, _ := finance.ConvertToETB(req.FeeAmount.Decimal, srcInfo.Currency, srcRateToETB)

	now := time.Now().UTC()
	exID := primitive.NewObjectID()

	var feeExpenseID *primitive.ObjectID
	if req.FeeAmount.Decimal.IsPositive() {
		expID := primitive.NewObjectID()
		feeExpenseID = &expID
		_, _ = h.db.Collection(db.ColExpenses).InsertOne(ctx, bson.M{
			"_id":                  expID,
			"owner_id":             uid,
			"title":                "Currency exchange fee (" + srcInfo.Currency + " -> " + tgtInfo.Currency + ")",
			"category_group":       "Business",
			"category":             "Other business expenses",
			"expense_type":         "trip_expense",
			"original_amount":      models.NewMoney(finance.RoundMoney(req.FeeAmount.Decimal)),
			"original_currency":    srcInfo.Currency,
			"exchange_rate":        models.NewExactRate(srcRateToETB),
			"amount_etb":           models.NewMoney(feeETB),
			"allocated_amount_etb": models.ZeroMoney(),
			"date":                 txDate,
			"trip_id":              tripOID,
			"payment_method":       strings.ToUpper(req.SourceAccountType),
			"account_type":         req.SourceAccountType,
			"account_id":           srcID,
			"description":          "Bank/exchange fee on currency conversion",
			"receipt_url":          "",
			"is_deleted":           false,
			"created_by":           uid,
			"created_at":           now,
			"updated_at":           now,
		})

		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "exchange_fee",
			BusinessActivity: "general",
			TripID:           tripOID,
			ReferenceType:    "currency_exchange",
			ReferenceID:      exID,
			DebitAccount:     "Operating Expense: Exchange Fee",
			CreditAccount:    srcInfo.Name,
			OriginalAmount:   models.NewMoney(finance.RoundMoney(req.FeeAmount.Decimal)),
			OriginalCurrency: srcInfo.Currency,
			ExchangeRate:     models.NewExactRate(srcRateToETB),
			AmountETB:        models.NewMoney(feeETB),
			Description:      "Bank/exchange fee on " + srcInfo.Currency + " to " + tgtInfo.Currency,
			OccurredAt:       txDate,
			CreatedBy:        uid,
		})
	}

	exDoc := models.CurrencyExchangeTransaction{
		ID:                    exID,
		OwnerID:               uid,
		TripID:                tripOID,
		Date:                  txDate,
		SourceAccountType:     req.SourceAccountType,
		SourceAccountID:       srcID,
		SourceAccountName:     srcInfo.Name,
		SourceCurrency:        srcInfo.Currency,
		SourceAmount:          models.NewMoney(finance.RoundMoney(req.SourceAmount.Decimal)),
		TargetAccountType:     req.TargetAccountType,
		TargetAccountID:       tgtID,
		TargetAccountName:     tgtInfo.Name,
		TargetCurrency:        tgtInfo.Currency,
		TargetAmount:          models.NewMoney(finance.RoundMoney(req.TargetAmount.Decimal)),
		ExchangeRate:          models.NewExactRate(statedRate),
		EffectiveExchangeRate: models.NewExactRate(effRate),
		FeeAmount:             models.NewMoney(finance.RoundMoney(req.FeeAmount.Decimal)),
		FeeCurrency:           srcInfo.Currency,
		FeeETB:                models.NewMoney(feeETB),
		FeeExpenseID:          feeExpenseID,
		Notes:                 strings.TrimSpace(req.Notes),
		IsDeleted:             false,
		CreatedBy:             uid,
		CreatedAt:             now,
	}

	if _, err := h.db.Collection(db.ColCurrencyExchanges).InsertOne(ctx, exDoc); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save currency exchange"})
		return
	}

	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "exchange",
		BusinessActivity: "transfer",
		TripID:           tripOID,
		ReferenceType:    "currency_exchange",
		ReferenceID:      exID,
		DebitAccount:     tgtInfo.Name + " (" + tgtInfo.Currency + ")",
		CreditAccount:    srcInfo.Name + " (" + srcInfo.Currency + ")",
		OriginalAmount:   exDoc.SourceAmount,
		OriginalCurrency: srcInfo.Currency,
		ExchangeRate:     models.NewExactRate(srcRateToETB),
		AmountETB:        models.NewMoney(principalETB),
		Description:      "Currency exchange transfer: " + exDoc.SourceAmount.StringFixed(2) + " " + srcInfo.Currency + " -> " + exDoc.TargetAmount.StringFixed(2) + " " + tgtInfo.Currency,
		OccurredAt:       txDate,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "currency_exchange", exID.Hex(), "Exchanged "+exDoc.SourceAmount.StringFixed(2)+" "+srcInfo.Currency+" -> "+exDoc.TargetAmount.StringFixed(2)+" "+tgtInfo.Currency, c.ClientIP(), nil, exDoc)
	c.JSON(http.StatusCreated, gin.H{"exchange": exDoc})
}

// ListFinancialTransactions returns ledger entries with optional filters.
func (h *FinanceHandler) ListFinancialTransactions(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid}
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		filter["trip_id"] = oid
	}
	if act := strings.TrimSpace(c.Query("business_activity")); act != "" {
		filter["business_activity"] = act
	}
	if txType := strings.TrimSpace(c.Query("transaction_type")); txType != "" {
		filter["transaction_type"] = txType
	}

	cur, err := h.db.Collection(db.ColFinancialTx).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "occurred_at", Value: -1}, {Key: "created_at", Value: -1}}).SetLimit(200))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to query ledger"})
		return
	}
	defer cur.Close(ctx)

	var entries []models.FinancialTransaction
	if err := cur.All(ctx, &entries); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode ledger"})
		return
	}
	if entries == nil {
		entries = []models.FinancialTransaction{}
	}
	c.JSON(http.StatusOK, gin.H{"transactions": entries})
}
