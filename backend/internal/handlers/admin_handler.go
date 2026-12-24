package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"shanta-sira/backend/internal/config"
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
	"golang.org/x/crypto/bcrypt"
)

// AdminHandler serves platform-wide administration, user management, and cross-user expense/trip oversight.
type AdminHandler struct {
	db     *mongo.Database
	cfg    *config.Config
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewAdminHandler constructs an AdminHandler.
func NewAdminHandler(database *mongo.Database, cfg *config.Config, ledger *services.LedgerService, audit *services.AuditService) *AdminHandler {
	return &AdminHandler{db: database, cfg: cfg, ledger: ledger, audit: audit}
}

type adminUserSummary struct {
	models.User
	HasRecoveryPassword bool         `json:"has_recovery_password"`
	TripsCount          int64        `json:"trips_count"`
	ExpensesCount       int64        `json:"expenses_count"`
	TotalExpensesETB    models.Money `json:"total_expenses_etb"`
	PackagesCount       int64        `json:"packages_count"`
	SalesCount          int64        `json:"sales_count"`
	TotalSalesETB       models.Money `json:"total_sales_etb"`
}

func (h *AdminHandler) buildUserSummaries(ctx context.Context) ([]adminUserSummary, error) {
	uCur, err := h.db.Collection(db.ColUsers).Find(ctx, bson.M{}, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}))
	if err != nil {
		return nil, err
	}
	defer uCur.Close(ctx)
	var users []models.User
	if err := uCur.All(ctx, &users); err != nil {
		return nil, err
	}

	tripsCount := map[primitive.ObjectID]int64{}
	if cur, err := h.db.Collection(db.ColTrips).Find(ctx, bson.M{"is_deleted": false}); err == nil {
		for cur.Next(ctx) {
			var doc struct {
				OwnerID primitive.ObjectID `bson:"owner_id"`
			}
			if cur.Decode(&doc) == nil {
				tripsCount[doc.OwnerID]++
			}
		}
		cur.Close(ctx)
	}

	expCount := map[primitive.ObjectID]int64{}
	expTotals := map[primitive.ObjectID]decimal.Decimal{}
	if cur, err := h.db.Collection(db.ColExpenses).Find(ctx, bson.M{"is_deleted": false}); err == nil {
		for cur.Next(ctx) {
			var doc struct {
				OwnerID   primitive.ObjectID `bson:"owner_id"`
				AmountETB models.Money       `bson:"amount_etb"`
			}
			if cur.Decode(&doc) == nil {
				expCount[doc.OwnerID]++
				expTotals[doc.OwnerID] = expTotals[doc.OwnerID].Add(doc.AmountETB.Decimal)
			}
		}
		cur.Close(ctx)
	}

	pkgCount := map[primitive.ObjectID]int64{}
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"is_deleted": false}); err == nil {
		for cur.Next(ctx) {
			var doc struct {
				OwnerID primitive.ObjectID `bson:"owner_id"`
			}
			if cur.Decode(&doc) == nil {
				pkgCount[doc.OwnerID]++
			}
		}
		cur.Close(ctx)
	}

	saleCount := map[primitive.ObjectID]int64{}
	saleTotals := map[primitive.ObjectID]decimal.Decimal{}
	if cur, err := h.db.Collection(db.ColSales).Find(ctx, bson.M{"is_deleted": false}); err == nil {
		for cur.Next(ctx) {
			var doc struct {
				OwnerID         primitive.ObjectID `bson:"owner_id"`
				TotalRevenueETB models.Money       `bson:"total_revenue_etb"`
			}
			if cur.Decode(&doc) == nil {
				saleCount[doc.OwnerID]++
				saleTotals[doc.OwnerID] = saleTotals[doc.OwnerID].Add(doc.TotalRevenueETB.Decimal)
			}
		}
		cur.Close(ctx)
	}

	summaries := make([]adminUserSummary, 0, len(users))
	for _, u := range users {
		summaries = append(summaries, adminUserSummary{
			User:                u,
			HasRecoveryPassword: u.RecoveryPasswordEnc != "",
			TripsCount:          tripsCount[u.ID],
			ExpensesCount:       expCount[u.ID],
			TotalExpensesETB:    models.NewMoney(finance.RoundMoney(expTotals[u.ID])),
			PackagesCount:       pkgCount[u.ID],
			SalesCount:          saleCount[u.ID],
			TotalSalesETB:       models.NewMoney(finance.RoundMoney(saleTotals[u.ID])),
		})
	}
	return summaries, nil
}

// GetOverview returns platform-wide KPIs and per-user summaries.
func (h *AdminHandler) GetOverview(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	summaries, err := h.buildUserSummaries(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to build admin overview"})
		return
	}

	var totalUsers, activeUsers, totalTrips, totalPackages int64
	totalExp := decimal.Zero
	totalSales := decimal.Zero
	serviceSummaries := make([]adminUserSummary, 0, len(summaries))
	for _, s := range summaries {
		if s.Role == "admin" {
			continue
		}
		serviceSummaries = append(serviceSummaries, s)
		totalUsers++
		if s.IsActive {
			activeUsers++
		}
		totalTrips += s.TripsCount
		totalPackages += s.PackagesCount
		totalExp = totalExp.Add(s.TotalExpensesETB.Decimal)
		totalSales = totalSales.Add(s.TotalSalesETB.Decimal)
	}

	c.JSON(http.StatusOK, gin.H{
		"stats": gin.H{
			"total_users":        totalUsers,
			"active_users":       activeUsers,
			"total_trips":        totalTrips,
			"total_packages":     totalPackages,
			"total_expenses_etb": models.NewMoney(finance.RoundMoney(totalExp)),
			"total_sales_etb":    models.NewMoney(finance.RoundMoney(totalSales)),
		},
		"user_summaries": serviceSummaries,
	})
}

// ListUsers returns all users with activity summaries.
func (h *AdminHandler) ListUsers(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	summaries, err := h.buildUserSummaries(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list users"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"users": summaries})
}

// UpdateUser updates a user's username, full name, email, role, or active status.
func (h *AdminHandler) UpdateUser(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user id"})
		return
	}
	var req struct {
		Username    string  `json:"username"`
		FullName    string  `json:"full_name"`
		Email       string  `json:"email"`
		PhoneNumber *string `json:"phone_number"`
		Role        string  `json:"role"`
		IsActive    *bool   `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	actorID, actorName := middleware.CurrentUser(c)
	if req.IsActive != nil && !*req.IsActive && id == actorID {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot deactivate your own admin account"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var existing models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": id}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	setFields := bson.M{"updated_at": time.Now().UTC()}
	if u := strings.TrimSpace(req.Username); u != "" {
		if len(u) < 3 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "username must be at least 3 characters"})
			return
		}
		setFields["username"] = u
	}
	if strings.TrimSpace(req.FullName) != "" {
		setFields["full_name"] = strings.TrimSpace(req.FullName)
	}
	if strings.TrimSpace(req.Email) != "" {
		setFields["email"] = strings.ToLower(strings.TrimSpace(req.Email))
	}
	if req.PhoneNumber != nil {
		setFields["phone_number"] = strings.TrimSpace(*req.PhoneNumber)
	}
	if strings.TrimSpace(req.Role) != "" {
		role := strings.ToLower(strings.TrimSpace(req.Role))
		if role != "admin" && role != "staff" && role != "user" && role != "package_picker" && role != "package_sender" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "role must be admin, staff, user, package_picker, or package_sender"})
			return
		}
		if id == actorID && role != "admin" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot remove admin role from your own account"})
			return
		}
		setFields["role"] = role
	}
	if req.IsActive != nil {
		setFields["is_active"] = *req.IsActive
	}

	if _, err := h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": setFields}); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "username or email already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update user"})
		return
	}

	var updated models.User
	_ = h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	h.audit.Log(ctx, actorID, actorName, "UPDATE", "user", id.Hex(), "Admin updated user "+updated.Username, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"user": updated})
}

// DeleteUser removes a user account and all of their workspace records.
func (h *AdminHandler) DeleteUser(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user id"})
		return
	}
	actorID, actorName := middleware.CurrentUser(c)
	if id == actorID {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot remove your own admin account"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	var existing models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": id}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	ownedCollections := []string{
		db.ColTrips, db.ColCustomers, db.ColPackages, db.ColPayments, db.ColExpenses,
		db.ColExpenseCategories, db.ColBankAccounts, db.ColCashAccounts, db.ColCurrencyExchanges,
		db.ColExchangeRates, db.ColProducts, db.ColProductPurchases, db.ColInventory,
		db.ColSales, db.ColExpenseAllocations, db.ColFinancialTx,
	}
	for _, col := range ownedCollections {
		_, _ = h.db.Collection(col).DeleteMany(ctx, bson.M{"owner_id": id})
	}
	if _, err := h.db.Collection(db.ColUsers).DeleteOne(ctx, bson.M{"_id": id}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to remove user"})
		return
	}

	h.audit.Log(ctx, actorID, actorName, "DELETE", "user", id.Hex(), "Admin removed user "+existing.Username+" and workspace data", c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "user and workspace records removed"})
}

// ResetUserPassword lets an admin reset another user's password.
func (h *AdminHandler) ResetUserPassword(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user id"})
		return
	}
	var req struct {
		NewPassword string `json:"new_password" binding:"required,min=8"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to hash password"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	encRecovery, _ := services.EncryptRecoverySecret(h.cfg.JWTSecret, req.NewPassword)
	res, err := h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"password_hash":         string(hash),
			"recovery_password_enc": encRecovery,
			"updated_at":            time.Now().UTC(),
		},
	})
	if err != nil || res.MatchedCount == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	actorID, actorName := middleware.CurrentUser(c)
	h.audit.Log(ctx, actorID, actorName, "RESET_PASSWORD", "user", id.Hex(), "Admin reset password for user "+id.Hex(), c.ClientIP(), nil, nil)
	c.JSON(http.StatusOK, gin.H{"message": "password reset", "recovery_password": req.NewPassword})
}

// GetRecoveryPassword reveals an admin-issued or recovery password for customer account recovery.
func (h *AdminHandler) GetRecoveryPassword(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var u models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": id}).Decode(&u); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}
	if u.RecoveryPasswordEnc == "" {
		c.JSON(http.StatusNotFound, gin.H{"error": "user password is privately hashed; generate a recovery password to view and share"})
		return
	}
	plain, err := services.DecryptRecoverySecret(h.cfg.JWTSecret, u.RecoveryPasswordEnc)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decrypt recovery password"})
		return
	}

	actorID, actorName := middleware.CurrentUser(c)
	h.audit.Log(ctx, actorID, actorName, "VIEW_RECOVERY_PASSWORD", "user", id.Hex(), "Admin viewed recovery password for @"+u.Username, c.ClientIP(), nil, nil)
	c.JSON(http.StatusOK, gin.H{"recovery_password": plain})
}

// GenerateRecoveryPassword issues a fresh readable recovery password for account recovery and returns it to Admin.
func (h *AdminHandler) GenerateRecoveryPassword(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user id"})
		return
	}
	actorID, actorName := middleware.CurrentUser(c)
	if id == actorID {
		c.JSON(http.StatusBadRequest, gin.H{"error": "use Change Password for your own admin account"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var u models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": id}).Decode(&u); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	recoveryPw, err := services.GenerateReadableRecoveryPassword()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate recovery password"})
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(recoveryPw), bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to hash recovery password"})
		return
	}
	encRecovery, err := services.EncryptRecoverySecret(h.cfg.JWTSecret, recoveryPw)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to encrypt recovery password"})
		return
	}

	if _, err := h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"password_hash":         string(hash),
			"recovery_password_enc": encRecovery,
			"updated_at":            time.Now().UTC(),
		},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save recovery password"})
		return
	}

	h.audit.Log(ctx, actorID, actorName, "GENERATE_RECOVERY_PASSWORD", "user", id.Hex(), "Admin generated recovery password for @"+u.Username, c.ClientIP(), nil, nil)
	c.JSON(http.StatusOK, gin.H{"recovery_password": recoveryPw})
}

func (h *AdminHandler) loadUserMap(ctx context.Context) map[primitive.ObjectID]models.User {
	out := map[primitive.ObjectID]models.User{}
	if cur, err := h.db.Collection(db.ColUsers).Find(ctx, bson.M{}); err == nil {
		var users []models.User
		_ = cur.All(ctx, &users)
		cur.Close(ctx)
		for _, u := range users {
			out[u.ID] = u
		}
	}
	return out
}

// ListAllExpenses provides cross-user expense oversight for administrators.
func (h *AdminHandler) ListAllExpenses(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	filter := bson.M{"is_deleted": false}
	if uidStr := strings.TrimSpace(c.Query("user_id")); uidStr != "" {
		oid, err := primitive.ObjectIDFromHex(uidStr)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user_id"})
			return
		}
		filter["owner_id"] = oid
	}
	if cat := strings.TrimSpace(c.Query("category")); cat != "" {
		filter["category"] = cat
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

	cur, err := h.db.Collection(db.ColExpenses).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "date", Value: -1}, {Key: "created_at", Value: -1}}).SetLimit(300))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load expenses"})
		return
	}
	defer cur.Close(ctx)

	var list []models.Expense
	_ = cur.All(ctx, &list)
	userMap := h.loadUserMap(ctx)

	type adminExpenseRow struct {
		models.Expense
		OwnerUsername string `json:"owner_username"`
		OwnerFullName string `json:"owner_full_name"`
	}

	rows := make([]adminExpenseRow, 0, len(list))
	totalETB := decimal.Zero
	for _, e := range list {
		u := userMap[e.OwnerID]
		rows = append(rows, adminExpenseRow{
			Expense:       e,
			OwnerUsername: u.Username,
			OwnerFullName: u.FullName,
		})
		totalETB = totalETB.Add(e.AmountETB.Decimal)
	}

	c.JSON(http.StatusOK, gin.H{
		"expenses":  rows,
		"total_etb": models.NewMoney(finance.RoundMoney(totalETB)),
	})
}

// ListAllTrips provides cross-user trip oversight for administrators.
func (h *AdminHandler) ListAllTrips(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	filter := bson.M{"is_deleted": false}
	if uidStr := strings.TrimSpace(c.Query("user_id")); uidStr != "" {
		oid, err := primitive.ObjectIDFromHex(uidStr)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid user_id"})
			return
		}
		filter["owner_id"] = oid
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		filter["status"] = status
	}

	cur, err := h.db.Collection(db.ColTrips).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "departure_date", Value: -1}}).SetLimit(200))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load trips"})
		return
	}
	defer cur.Close(ctx)

	var trips []models.Trip
	_ = cur.All(ctx, &trips)
	userMap := h.loadUserMap(ctx)
	th := &TripHandler{db: h.db}

	type adminTripRow struct {
		models.TripSummary
		OwnerUsername string `json:"owner_username"`
		OwnerFullName string `json:"owner_full_name"`
	}

	rows := make([]adminTripRow, 0, len(trips))
	for _, t := range trips {
		sum, _ := th.computeTripSummary(ctx, t)
		u := userMap[t.OwnerID]
		rows = append(rows, adminTripRow{
			TripSummary:   sum,
			OwnerUsername: u.Username,
			OwnerFullName: u.FullName,
		})
	}
	c.JSON(http.StatusOK, gin.H{"trips": rows})
}

// UpdateExpense lets an admin edit a user's expense record.
func (h *AdminHandler) UpdateExpense(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expense id"})
		return
	}
	var req struct {
		Title         string       `json:"title" binding:"required"`
		CategoryGroup string       `json:"category_group"`
		Category      string       `json:"category" binding:"required"`
		Amount        models.Money `json:"amount" binding:"required"`
		Currency      string       `json:"currency" binding:"required"`
		Date          string       `json:"date" binding:"required"`
		Nights        *int         `json:"nights"`
		Description   string       `json:"description"`
	}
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

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	var existing models.Expense
	if err := h.db.Collection(db.ColExpenses).FindOne(ctx, bson.M{"_id": id, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "expense not found"})
		return
	}

	if existing.AccountID != nil && existing.AccountType != "" {
		if !strings.EqualFold(existing.OriginalCurrency, cur) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot change currency of an expense linked to a wallet; remove and recreate instead"})
			return
		}
		delta := existing.OriginalAmount.Decimal.Sub(req.Amount.Decimal) // positive refunds wallet, negative deducts more
		if !delta.IsZero() {
			if _, err := h.ledger.AdjustAccountBalance(ctx, existing.OwnerID, existing.AccountType, *existing.AccountID, delta, cur); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
		}
	}

	rateToETB, err := h.ledger.ResolveRateToETB(ctx, existing.OwnerID, existing.TripID, cur, decimal.Zero)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	amountETB, usedRate, err := finance.ConvertToETB(req.Amount.Decimal, cur, rateToETB)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	catGroup := strings.TrimSpace(req.CategoryGroup)
	if catGroup == "" {
		catGroup = existing.CategoryGroup
	}
	update := bson.M{
		"$set": bson.M{
			"title":             strings.TrimSpace(req.Title),
			"category_group":    catGroup,
			"category":          strings.TrimSpace(req.Category),
			"original_amount":   models.NewMoney(finance.RoundMoney(req.Amount.Decimal)),
			"original_currency": cur,
			"exchange_rate":     models.NewExactRate(usedRate),
			"amount_etb":        models.NewMoney(amountETB),
			"date":              dt,
			"nights":            req.Nights,
			"description":       strings.TrimSpace(req.Description),
			"updated_at":        time.Now().UTC(),
		},
	}
	if _, err := h.db.Collection(db.ColExpenses).UpdateOne(ctx, bson.M{"_id": id}, update); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update expense"})
		return
	}

	var updated models.Expense
	_ = h.db.Collection(db.ColExpenses).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	actorID, actorName := middleware.CurrentUser(c)
	h.audit.Log(ctx, actorID, actorName, "UPDATE", "expense", id.Hex(), "Admin updated expense "+updated.Title, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"expense": updated})
}

// DeleteExpense lets an admin reverse & archive a user's unallocated expense.
func (h *AdminHandler) DeleteExpense(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expense id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	var exp models.Expense
	if err := h.db.Collection(db.ColExpenses).FindOne(ctx, bson.M{"_id": id, "is_deleted": false}).Decode(&exp); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "expense not found"})
		return
	}
	if exp.AllocatedAmountETB.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete an expense already allocated to inventory landed cost"})
		return
	}
	if exp.AccountID != nil && exp.AccountType != "" {
		if _, err := h.ledger.AdjustAccountBalance(ctx, exp.OwnerID, exp.AccountType, *exp.AccountID, exp.OriginalAmount.Decimal, exp.OriginalCurrency); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "failed to restore account balance: " + err.Error()})
			return
		}
	}

	actorID, actorName := middleware.CurrentUser(c)
	now := time.Now().UTC()
	if _, err := h.db.Collection(db.ColExpenses).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": actorID, "updated_at": now},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to remove expense"})
		return
	}
	_ = h.ledger.ReverseByReference(ctx, "expense", id, actorID, "Admin removed expense")
	h.audit.Log(ctx, actorID, actorName, "REVERSE", "expense", id.Hex(), "Admin removed expense "+exp.Title, c.ClientIP(), exp, nil)
	c.JSON(http.StatusOK, gin.H{"message": "expense removed"})
}

// UpdateTrip lets an admin update a user's trip metadata or status.
func (h *AdminHandler) UpdateTrip(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip id"})
		return
	}
	var req struct {
		TripCode      string `json:"trip_code"`
		Name          string `json:"name" binding:"required"`
		DepartureDate string `json:"departure_date" binding:"required"`
		ReturnDate    string `json:"return_date"`
		Status        string `json:"status"`
		Notes         string `json:"notes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	depDate, err := parseFlexibleDate(req.DepartureDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid departure_date"})
		return
	}
	var retDate *time.Time
	if strings.TrimSpace(req.ReturnDate) != "" {
		parsed, err := parseFlexibleDate(req.ReturnDate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid return_date"})
			return
		}
		retDate = &parsed
	}
	if req.Status != "" && !isValidTripStatus(req.Status) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "status must be Planning, Ongoing, or Completed"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	var existing models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	update := bson.M{
		"name":           strings.TrimSpace(req.Name),
		"departure_date": depDate,
		"return_date":    retDate,
		"notes":          strings.TrimSpace(req.Notes),
		"updated_at":     time.Now().UTC(),
	}
	if req.Status != "" {
		update["status"] = req.Status
	}
	if strings.TrimSpace(req.TripCode) != "" {
		update["trip_code"] = strings.TrimSpace(req.TripCode)
	}
	if _, err := h.db.Collection(db.ColTrips).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": update}); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "trip_code already exists for this user"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update trip"})
		return
	}

	var updated models.Trip
	_ = h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	actorID, actorName := middleware.CurrentUser(c)
	h.audit.Log(ctx, actorID, actorName, "UPDATE", "trip", id.Hex(), "Admin updated trip "+updated.TripCode, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"trip": updated})
}

// DeleteTrip lets an admin permanently delete a user's trip and all linked records.
func (h *AdminHandler) DeleteTrip(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	var existing models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	actorID, actorName := middleware.CurrentUser(c)
	if err := purgeTripCompletely(ctx, h.db, h.ledger, existing); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete trip: " + err.Error()})
		return
	}
	h.audit.Log(ctx, actorID, actorName, "DELETE", "trip", id.Hex(), "Admin permanently deleted trip "+existing.TripCode, c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "trip deleted"})
}
