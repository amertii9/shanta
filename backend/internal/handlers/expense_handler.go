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

// ExpenseHandler manages travel/operational expenses and custom categories.
type ExpenseHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewExpenseHandler constructs an ExpenseHandler.
func NewExpenseHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *ExpenseHandler {
	return &ExpenseHandler{db: database, ledger: ledger, audit: audit}
}

// ListCategories returns built-in and custom expense categories.
func (h *ExpenseHandler) ListCategories(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	cur, err := h.db.Collection(db.ColExpenseCategories).Find(ctx, bson.M{
		"$or": []bson.M{
			{"is_custom": false},
			{"owner_id": uid},
		},
	}, options.Find().SetSort(bson.D{{Key: "group", Value: 1}, {Key: "name", Value: 1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load categories"})
		return
	}
	defer cur.Close(ctx)

	var cats []models.ExpenseCategory
	if err := cur.All(ctx, &cats); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode categories"})
		return
	}
	if cats == nil {
		cats = []models.ExpenseCategory{}
	}
	c.JSON(http.StatusOK, gin.H{"categories": cats})
}

// CreateCategory adds a custom expense category.
func (h *ExpenseHandler) CreateCategory(c *gin.Context) {
	var req struct {
		Group string `json:"group"`
		Name  string `json:"name" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	group := strings.TrimSpace(req.Group)
	if group == "" {
		group = "Custom"
	}
	uid, _ := middleware.CurrentUser(c)
	cat := models.ExpenseCategory{
		ID:        primitive.NewObjectID(),
		OwnerID:   &uid,
		Group:     group,
		Name:      strings.TrimSpace(req.Name),
		IsCustom:  true,
		CreatedAt: time.Now().UTC(),
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if _, err := h.db.Collection(db.ColExpenseCategories).InsertOne(ctx, cat); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "category already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create category"})
		return
	}
	c.JSON(http.StatusCreated, gin.H{"category": cat})
}

// UpdateCategory updates an expense category's group/name (custom categories by owner, built-in by admin) and syncs linked expenses.
func (h *ExpenseHandler) UpdateCategory(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid category id"})
		return
	}
	var req struct {
		Group string `json:"group"`
		Name  string `json:"name" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "category name is required"})
		return
	}
	group := strings.TrimSpace(req.Group)
	if group == "" {
		group = "Custom"
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)

	var existing models.ExpenseCategory
	if err := h.db.Collection(db.ColExpenseCategories).FindOne(ctx, bson.M{"_id": id}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "category not found"})
		return
	}
	if existing.IsCustom {
		if (existing.OwnerID == nil || *existing.OwnerID != uid) && role != "admin" {
			c.JSON(http.StatusForbidden, gin.H{"error": "not allowed to edit this category"})
			return
		}
	} else if role != "admin" {
		c.JSON(http.StatusForbidden, gin.H{"error": "built-in categories can only be edited by an administrator"})
		return
	}

	// Prevent duplicate name within the same scope (owner's custom categories or built-in categories)
	dupFilter := bson.M{"_id": bson.M{"$ne": id}, "name": name}
	if existing.IsCustom && existing.OwnerID != nil {
		dupFilter["owner_id"] = *existing.OwnerID
	} else {
		dupFilter["is_custom"] = false
	}
	if cnt, _ := h.db.Collection(db.ColExpenseCategories).CountDocuments(ctx, dupFilter); cnt > 0 {
		c.JSON(http.StatusConflict, gin.H{"error": "category already exists"})
		return
	}

	if _, err := h.db.Collection(db.ColExpenseCategories).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"group": group, "name": name},
	}); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "category already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update category"})
		return
	}

	// Keep existing expenses synchronized if name or group changed
	expFilter := bson.M{"category": existing.Name, "is_deleted": false}
	if existing.IsCustom && existing.OwnerID != nil {
		expFilter["owner_id"] = *existing.OwnerID
	}
	_, _ = h.db.Collection(db.ColExpenses).UpdateMany(ctx, expFilter, bson.M{
		"$set": bson.M{"category": name, "category_group": group, "updated_at": time.Now().UTC()},
	})

	var updated models.ExpenseCategory
	_ = h.db.Collection(db.ColExpenseCategories).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	h.audit.Log(ctx, uid, uname, "UPDATE", "expense_category", id.Hex(), "Updated expense category "+existing.Name+" -> "+name, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"category": updated})
}

// DeleteCategory removes an expense category (custom categories by owner, built-in by admin).
func (h *ExpenseHandler) DeleteCategory(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid category id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)

	var existing models.ExpenseCategory
	if err := h.db.Collection(db.ColExpenseCategories).FindOne(ctx, bson.M{"_id": id}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "category not found"})
		return
	}
	if existing.IsCustom {
		if (existing.OwnerID == nil || *existing.OwnerID != uid) && role != "admin" {
			c.JSON(http.StatusForbidden, gin.H{"error": "not allowed to delete this category"})
			return
		}
	} else if role != "admin" {
		c.JSON(http.StatusForbidden, gin.H{"error": "built-in categories can only be deleted by an administrator"})
		return
	}

	if _, err := h.db.Collection(db.ColExpenseCategories).DeleteOne(ctx, bson.M{"_id": id}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete category"})
		return
	}
	h.audit.Log(ctx, uid, uname, "DELETE", "expense_category", id.Hex(), "Deleted expense category "+existing.Name, c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "category deleted"})
}

// ListExpenses returns filtered expenses plus summaries by category, currency, and trip.
func (h *ExpenseHandler) ListExpenses(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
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
	if cat := strings.TrimSpace(c.Query("category")); cat != "" {
		filter["category"] = cat
	}
	if curFilter := strings.TrimSpace(c.Query("currency")); curFilter != "" {
		filter["original_currency"] = strings.ToUpper(curFilter)
	}
	if expType := strings.TrimSpace(c.Query("expense_type")); expType != "" {
		filter["expense_type"] = expType
	}

	dateRange := bson.M{}
	if from := strings.TrimSpace(c.Query("from")); from != "" {
		if t, err := parseFlexibleDate(from); err == nil {
			dateRange["$gte"] = t
		}
	}
	if to := strings.TrimSpace(c.Query("to")); to != "" {
		if t, err := parseFlexibleDate(to); err == nil {
			dateRange["$lte"] = t.Add(24*time.Hour - time.Second)
		}
	}
	if len(dateRange) > 0 {
		filter["date"] = dateRange
	}

	cur, err := h.db.Collection(db.ColExpenses).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list expenses"})
		return
	}
	defer cur.Close(ctx)

	var expenses []models.Expense
	if err := cur.All(ctx, &expenses); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode expenses"})
		return
	}
	if expenses == nil {
		expenses = []models.Expense{}
	}

	byCategory := map[string]decimal.Decimal{}
	byCurrency := map[string]decimal.Decimal{}
	byTrip := map[string]decimal.Decimal{}
	totalETB := decimal.Zero
	totalUnallocatedETB := decimal.Zero

	for _, e := range expenses {
		byCategory[e.Category] = byCategory[e.Category].Add(e.AmountETB.Decimal)
		byCurrency[e.OriginalCurrency] = byCurrency[e.OriginalCurrency].Add(e.OriginalAmount.Decimal)
		tripKey := "unassigned"
		if e.TripID != nil {
			tripKey = e.TripID.Hex()
		}
		byTrip[tripKey] = byTrip[tripKey].Add(e.AmountETB.Decimal)
		totalETB = totalETB.Add(e.AmountETB.Decimal)
		unalloc := e.AmountETB.Decimal.Sub(e.AllocatedAmountETB.Decimal)
		if !unalloc.IsNegative() {
			totalUnallocatedETB = totalUnallocatedETB.Add(unalloc)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"expenses": expenses,
		"summaries": gin.H{
			"total_etb":             models.NewMoney(finance.RoundMoney(totalETB)),
			"total_operating_etb":   models.NewMoney(finance.RoundMoney(totalUnallocatedETB)),
			"by_category_etb":       formatDecimalMap(byCategory),
			"by_currency_original":  formatDecimalMap(byCurrency),
			"by_trip_etb":           formatDecimalMap(byTrip),
		},
	})
}

type expenseRequest struct {
	Title          string           `json:"title" binding:"required"`
	CategoryGroup  string           `json:"category_group"`
	Category       string           `json:"category" binding:"required"`
	ExpenseType    string           `json:"expense_type"` // trip_expense | package_service_expense | personal_inventory_expense | general_business_expense
	Amount         models.Money     `json:"amount" binding:"required"`
	Currency       string           `json:"currency" binding:"required"`
	ExchangeRate   models.ExactRate `json:"exchange_rate"`
	Date           string           `json:"date" binding:"required"`
	Nights         *int             `json:"nights"`
	TripID         string           `json:"trip_id"`
	PaymentMethod  string           `json:"payment_method"`
	AccountType    string           `json:"account_type"` // cash | bank | ""
	AccountID      string           `json:"account_id"`
	Description    string           `json:"description"`
	ReceiptURL     string           `json:"receipt_url"`
}

// CreateExpense records an expense, preserves historical FX rate, deducts optional cash/bank account, and posts to ledger.
func (h *ExpenseHandler) CreateExpense(c *gin.Context) {
	var req expenseRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.Amount.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "amount must be positive"})
		return
	}
	if req.Nights != nil && *req.Nights < 1 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nights must be at least 1"})
		return
	}
	cur := strings.ToUpper(strings.TrimSpace(req.Currency))
	if !models.IsSupportedCurrency(cur) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "currency must be ETB, USD, or AED"})
		return
	}
	dt, err := parseFlexibleDate(req.Date)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid date"})
		return
	}

	expType := strings.TrimSpace(req.ExpenseType)
	if expType == "" {
		expType = "trip_expense"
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

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	rateToETB, err := h.ledger.ResolveRateToETB(ctx, uid, tripOID, cur, req.ExchangeRate.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	amountETB, usedRate, err := finance.ConvertToETB(req.Amount.Decimal, cur, rateToETB)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var accOID *primitive.ObjectID
	accName := strings.TrimSpace(req.PaymentMethod)
	if accName == "" {
		accName = "Cash"
	}
	if strings.TrimSpace(req.AccountID) != "" && strings.TrimSpace(req.AccountType) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.AccountID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid account_id"})
			return
		}
		info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, req.Amount.Decimal.Neg(), cur)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		accOID = &oid
		accName = info.Name
	}

	catGroup := strings.TrimSpace(req.CategoryGroup)
	if catGroup == "" {
		catGroup = "Business"
	}

	now := time.Now().UTC()
	exp := models.Expense{
		ID:                 primitive.NewObjectID(),
		OwnerID:            uid,
		Title:              strings.TrimSpace(req.Title),
		CategoryGroup:      catGroup,
		Category:           strings.TrimSpace(req.Category),
		ExpenseType:        expType,
		OriginalAmount:     models.NewMoney(finance.RoundMoney(req.Amount.Decimal)),
		OriginalCurrency:   cur,
		ExchangeRate:       models.NewExactRate(usedRate),
		AmountETB:          models.NewMoney(amountETB),
		AllocatedAmountETB: models.ZeroMoney(),
		Date:               dt,
		Nights:             req.Nights,
		TripID:             tripOID,
		PaymentMethod:      accName,
		AccountType:        strings.TrimSpace(req.AccountType),
		AccountID:          accOID,
		Description:        strings.TrimSpace(req.Description),
		ReceiptURL:         strings.TrimSpace(req.ReceiptURL),
		IsDeleted:          false,
		CreatedBy:          uid,
		CreatedAt:          now,
		UpdatedAt:          now,
	}

	if _, err := h.db.Collection(db.ColExpenses).InsertOne(ctx, exp); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save expense"})
		return
	}

	activity := "general"
	if expType == "package_service_expense" {
		activity = "package_service"
	} else if expType == "personal_inventory_expense" {
		activity = "personal_product"
	}

	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "expense",
		BusinessActivity: activity,
		TripID:           tripOID,
		ReferenceType:    "expense",
		ReferenceID:      exp.ID,
		DebitAccount:     "Expense: " + exp.Category,
		CreditAccount:    accName,
		OriginalAmount:   exp.OriginalAmount,
		OriginalCurrency: exp.OriginalCurrency,
		ExchangeRate:     exp.ExchangeRate,
		AmountETB:        exp.AmountETB,
		Description:      exp.Title,
		OccurredAt:       dt,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "expense", exp.ID.Hex(), "Recorded expense "+exp.Title+" ("+exp.AmountETB.StringFixed(2)+" ETB)", c.ClientIP(), nil, exp)
	c.JSON(http.StatusCreated, gin.H{"expense": exp})
}

// DeleteExpense soft-deletes an unallocated expense, restores account balance, and writes a reversal ledger entry.
func (h *ExpenseHandler) DeleteExpense(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expense id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var exp models.Expense
	if err := h.db.Collection(db.ColExpenses).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&exp); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "expense not found"})
		return
	}
	if exp.AllocatedAmountETB.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete an expense that has already been allocated to inventory landed cost"})
		return
	}

	if exp.AccountID != nil && exp.AccountType != "" {
		if _, err := h.ledger.AdjustAccountBalance(ctx, uid, exp.AccountType, *exp.AccountID, exp.OriginalAmount.Decimal, exp.OriginalCurrency); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "failed to restore account balance: " + err.Error()})
			return
		}
	}

	now := time.Now().UTC()
	_, err = h.db.Collection(db.ColExpenses).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid, "updated_at": now},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive expense"})
		return
	}
	_ = h.ledger.ReverseByReference(ctx, "expense", id, uid, "Expense deleted")
	h.audit.Log(ctx, uid, uname, "REVERSE", "expense", id.Hex(), "Reversed and archived expense "+exp.Title, c.ClientIP(), exp, nil)
	c.JSON(http.StatusOK, gin.H{"message": "expense reversed and archived"})
}

func formatDecimalMap(m map[string]decimal.Decimal) map[string]models.Money {
	out := make(map[string]models.Money, len(m))
	for k, v := range m {
		out[k] = models.NewMoney(finance.RoundMoney(v))
	}
	return out
}
