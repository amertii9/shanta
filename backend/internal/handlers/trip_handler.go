package handlers

import (
	"context"
	"fmt"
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

// TripHandler handles Dubai-Ethiopia trip lifecycle and isolated trip financial summaries.
type TripHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewTripHandler constructs a TripHandler.
func NewTripHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *TripHandler {
	return &TripHandler{db: database, ledger: ledger, audit: audit}
}

type tripRequest struct {
	TripCode               string       `json:"trip_code"`
	Name                   string       `json:"name" binding:"required"`
	DepartureDate          string       `json:"departure_date" binding:"required"`
	ReturnDate             string       `json:"return_date"`
	Status                 string       `json:"status"`
	BankAccountID          string       `json:"bank_account_id"`
	DeductInitialExpenses  bool         `json:"deduct_initial_expenses"`
	StartingBankBalanceETB models.Money `json:"starting_bank_balance_etb"`
	InitialTripCapitalETB  models.Money `json:"initial_trip_capital_etb"`
	FlightTicketExpenseETB models.Money `json:"flight_ticket_expense_etb"`
	VisaExpenseETB         models.Money `json:"visa_expense_etb"`
	Notes                  string       `json:"notes"`
}

func isValidTripStatus(s string) bool {
	switch s {
	case models.TripStatusPlanning, models.TripStatusOngoing, models.TripStatusCompleted:
		return true
	default:
		return false
	}
}

// ListTrips returns all non-deleted trips with isolated financial summaries.
func (h *TripHandler) ListTrips(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)

	var filter bson.M
	if role == "package_sender" {
		// Senders see upcoming/ongoing trips to request pickups on, plus any trips linked to their packages.
		var linkedTripIDs []primitive.ObjectID
		if pCur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{
			"$or": []bson.M{
				{"owner_id": uid},
				{"sender_account_id": uid},
			},
			"is_deleted": false,
		}); err == nil {
			var linkedPkgs []struct {
				TripID primitive.ObjectID `bson:"trip_id"`
			}
			_ = pCur.All(ctx, &linkedPkgs)
			pCur.Close(ctx)
			seen := map[primitive.ObjectID]bool{}
			for _, p := range linkedPkgs {
				if !p.TripID.IsZero() && !seen[p.TripID] {
					seen[p.TripID] = true
					linkedTripIDs = append(linkedTripIDs, p.TripID)
				}
			}
		}

		accessOr := []bson.M{
			{"owner_id": uid},
			{"status": bson.M{"$in": []string{models.TripStatusPlanning, models.TripStatusOngoing}}},
		}
		if len(linkedTripIDs) > 0 {
			accessOr = append(accessOr, bson.M{"_id": bson.M{"$in": linkedTripIDs}})
		}
		clauses := []bson.M{
			{"is_deleted": false},
			{"$or": accessOr},
		}
		if status := strings.TrimSpace(c.Query("status")); status != "" {
			clauses = append(clauses, bson.M{"status": status})
		}
		if search := strings.TrimSpace(c.Query("q")); search != "" {
			clauses = append(clauses, bson.M{
				"$or": []bson.M{
					{"trip_code": bson.M{"$regex": search, "$options": "i"}},
					{"name": bson.M{"$regex": search, "$options": "i"}},
				},
			})
		}
		filter = bson.M{"$and": clauses}
	} else {
		filter = bson.M{"owner_id": uid, "is_deleted": false}
		if status := strings.TrimSpace(c.Query("status")); status != "" {
			filter["status"] = status
		}
		if search := strings.TrimSpace(c.Query("q")); search != "" {
			filter["$or"] = []bson.M{
				{"trip_code": bson.M{"$regex": search, "$options": "i"}},
				{"name": bson.M{"$regex": search, "$options": "i"}},
			}
		}
	}

	opts := options.Find().SetSort(bson.D{{Key: "departure_date", Value: -1}, {Key: "created_at", Value: -1}})
	cur, err := h.db.Collection(db.ColTrips).Find(ctx, filter, opts)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list trips"})
		return
	}
	defer cur.Close(ctx)

	var trips []models.Trip
	if err := cur.All(ctx, &trips); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode trips"})
		return
	}

	summaries := make([]models.TripSummary, 0, len(trips))
	for _, t := range trips {
		if role == "package_sender" && t.OwnerID != uid {
			summaries = append(summaries, h.buildSanitizedSenderTripSummary(ctx, t, uid))
			continue
		}
		sum, err := h.computeTripSummary(ctx, t)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to compute trip summary"})
			return
		}
		summaries = append(summaries, sum)
	}
	c.JSON(http.StatusOK, gin.H{"trips": summaries})
}

// GetTrip returns one trip and its isolated financial summary, exchanges, packages, expenses, and purchases.
func (h *TripHandler) GetTrip(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	var trip models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&trip); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}

	summary, err := h.computeTripSummary(ctx, trip)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to calculate trip summary"})
		return
	}

	// Also fetch trip-specific exchange rates and currency exchanges.
	var exchanges []models.CurrencyExchangeTransaction
	exCur, err := h.db.Collection(db.ColCurrencyExchanges).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "date", Value: -1}}))
	if err == nil {
		_ = exCur.All(ctx, &exchanges)
		exCur.Close(ctx)
	}
	if exchanges == nil {
		exchanges = []models.CurrencyExchangeTransaction{}
	}

	var rate models.ExchangeRate
	rateErr := h.db.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": uid, "trip_id": id}, options.FindOne().SetSort(bson.D{{Key: "effective_date", Value: -1}})).Decode(&rate)
	var rateResp any
	if rateErr == nil {
		rateResp = rate
	}

	// Fetch linked expenses, packages, purchases, inventory, sales, and payments for unified Trip Hub view.
	var expenses []models.Expense
	if cur, err := h.db.Collection(db.ColExpenses).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &expenses)
		cur.Close(ctx)
	}
	if expenses == nil {
		expenses = []models.Expense{}
	}

	var packages []models.Package
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "collection_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &packages)
		cur.Close(ctx)
	}
	if packages == nil {
		packages = []models.Package{}
	}

	var purchases []models.ProductPurchase
	if cur, err := h.db.Collection(db.ColProductPurchases).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "purchase_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &purchases)
		cur.Close(ctx)
	}
	if purchases == nil {
		purchases = []models.ProductPurchase{}
	}

	var inventory []models.InventoryBatch
	if cur, err := h.db.Collection(db.ColInventory).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}})); err == nil {
		_ = cur.All(ctx, &inventory)
		cur.Close(ctx)
	}
	if inventory == nil {
		inventory = []models.InventoryBatch{}
	}

	var sales []models.Sale
	if cur, err := h.db.Collection(db.ColSales).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "sale_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &sales)
		cur.Close(ctx)
	}
	if sales == nil {
		sales = []models.Sale{}
	}

	var payments []models.Payment
	if cur, err := h.db.Collection(db.ColPayments).Find(ctx, bson.M{"owner_id": uid, "trip_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "payment_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &payments)
		cur.Close(ctx)
	}
	if payments == nil {
		payments = []models.Payment{}
	}

	c.JSON(http.StatusOK, gin.H{
		"summary":       summary,
		"exchanges":     exchanges,
		"exchange_rate": rateResp,
		"expenses":      expenses,
		"packages":      packages,
		"purchases":     purchases,
		"inventory":     inventory,
		"sales":         sales,
		"payments":      payments,
	})
}

// CreateTrip creates a new Dubai trip and optional initial flight/visa expense records.
func (h *TripHandler) CreateTrip(c *gin.Context) {
	var req tripRequest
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

	status := strings.TrimSpace(req.Status)
	if status == "" {
		status = models.TripStatusPlanning
	}
	if !isValidTripStatus(status) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "status must be Planning, Ongoing, or Completed"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	code := strings.TrimSpace(req.TripCode)
	if code == "" {
		count, _ := h.db.Collection(db.ColTrips).CountDocuments(ctx, bson.M{"owner_id": uid})
		code = fmt.Sprintf("TRIP-%d-%03d", depDate.Year(), count+1)
	}

	// Optional bank account linkage for starting balance & initial flight/visa deductions
	var linkedBankID *primitive.ObjectID
	startBankBal := finance.RoundMoney(req.StartingBankBalanceETB.Decimal)
	if strings.TrimSpace(req.BankAccountID) != "" {
		bid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.BankAccountID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid bank_account_id"})
			return
		}
		var bankAcc models.BankAccount
		if err := h.db.Collection(db.ColBankAccounts).FindOne(ctx, bson.M{"_id": bid, "owner_id": uid, "is_deleted": false}).Decode(&bankAcc); err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "linked bank account not found"})
			return
		}
		linkedBankID = &bid
		if !startBankBal.IsPositive() {
			startBankBal = bankAcc.CurrentBalance.Decimal
		}
		if req.DeductInitialExpenses {
			needed := finance.RoundMoney(req.FlightTicketExpenseETB.Decimal.Add(req.VisaExpenseETB.Decimal))
			if needed.IsPositive() && bankAcc.CurrentBalance.Decimal.LessThan(needed) {
				c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("insufficient balance in %s for initial flight/visa expenses (available %s ETB)", bankAcc.AccountName, bankAcc.CurrentBalance.StringFixed(2))})
				return
			}
		}
	}

	now := time.Now().UTC()
	trip := models.Trip{
		ID:                     primitive.NewObjectID(),
		OwnerID:                uid,
		TripCode:               code,
		Name:                   strings.TrimSpace(req.Name),
		DepartureDate:          depDate,
		ReturnDate:             retDate,
		Status:                 status,
		StartingBankBalanceETB: models.NewMoney(startBankBal),
		InitialTripCapitalETB:  models.NewMoney(finance.RoundMoney(req.InitialTripCapitalETB.Decimal)),
		FlightTicketExpenseETB: models.NewMoney(finance.RoundMoney(req.FlightTicketExpenseETB.Decimal)),
		VisaExpenseETB:         models.NewMoney(finance.RoundMoney(req.VisaExpenseETB.Decimal)),
		Notes:                  strings.TrimSpace(req.Notes),
		IsDeleted:              false,
		CreatedBy:              uid,
		CreatedAt:              now,
		UpdatedAt:              now,
	}

	if _, err := h.db.Collection(db.ColTrips).InsertOne(ctx, trip); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "trip_code already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create trip"})
		return
	}

	// If initial flight ticket or visa expense was provided on creation, record them cleanly in expenses & ledger
	// (and deduct from linked bank account when requested) without double counting.
	deductBankID := (*primitive.ObjectID)(nil)
	if req.DeductInitialExpenses && linkedBankID != nil {
		deductBankID = linkedBankID
	}
	h.recordInitialTripExpenseIfPositive(ctx, trip.ID, "Flight ticket for "+trip.TripCode, "Travel", "Flight ticket", trip.FlightTicketExpenseETB.Decimal, depDate, uid, deductBankID)
	h.recordInitialTripExpenseIfPositive(ctx, trip.ID, "Visa fee for "+trip.TripCode, "Travel", "Visa", trip.VisaExpenseETB.Decimal, depDate, uid, deductBankID)

	h.audit.Log(ctx, uid, uname, "CREATE", "trip", trip.ID.Hex(), "Created trip "+trip.TripCode, c.ClientIP(), nil, trip)
	summary, _ := h.computeTripSummary(ctx, trip)
	c.JSON(http.StatusCreated, gin.H{"trip": summary})
}

func (h *TripHandler) recordInitialTripExpenseIfPositive(ctx context.Context, tripID primitive.ObjectID, title, group, category string, amountETB decimal.Decimal, date time.Time, uid primitive.ObjectID, bankID *primitive.ObjectID) {
	if !amountETB.IsPositive() {
		return
	}
	payMethod := "Bank Transfer"
	accType := ""
	var accID *primitive.ObjectID
	creditAcc := "Trip Initial Capital / Bank"
	if bankID != nil {
		if info, err := h.ledger.AdjustAccountBalance(ctx, uid, "bank", *bankID, amountETB.Neg(), "ETB"); err == nil {
			accType = "bank"
			accID = bankID
			payMethod = info.Name
			creditAcc = info.Name
		}
	}
	now := time.Now().UTC()
	expID := primitive.NewObjectID()
	doc := bson.M{
		"_id":                  expID,
		"owner_id":             uid,
		"title":                title,
		"category_group":       group,
		"category":             category,
		"expense_type":         "trip_expense",
		"original_amount":      models.NewMoney(amountETB),
		"original_currency":    "ETB",
		"exchange_rate":        models.NewExactRate(decimal.NewFromInt(1)),
		"amount_etb":           models.NewMoney(amountETB),
		"allocated_amount_etb": models.ZeroMoney(),
		"date":                 date,
		"trip_id":              tripID,
		"payment_method":       payMethod,
		"account_type":         accType,
		"account_id":           accID,
		"description":          "Initial trip " + strings.ToLower(category) + " cost",
		"receipt_url":          "",
		"is_deleted":           false,
		"created_by":           uid,
		"created_at":           now,
		"updated_at":           now,
	}
	if _, err := h.db.Collection(db.ColExpenses).InsertOne(ctx, doc); err == nil {
		tid := tripID
		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "expense",
			BusinessActivity: "general",
			TripID:           &tid,
			ReferenceType:    "expense",
			ReferenceID:      expID,
			DebitAccount:     "Operating Expense: " + category,
			CreditAccount:    creditAcc,
			OriginalAmount:   models.NewMoney(amountETB),
			OriginalCurrency: "ETB",
			ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
			AmountETB:        models.NewMoney(amountETB),
			Description:      title,
			OccurredAt:       date,
			CreatedBy:        uid,
		})
	}
}

// UpdateTrip edits an existing trip's metadata or status.
func (h *TripHandler) UpdateTrip(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip id"})
		return
	}
	var req tripRequest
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
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip status"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	update := bson.M{
		"name":                      strings.TrimSpace(req.Name),
		"departure_date":            depDate,
		"return_date":               retDate,
		"starting_bank_balance_etb": models.NewMoney(finance.RoundMoney(req.StartingBankBalanceETB.Decimal)),
		"initial_trip_capital_etb":  models.NewMoney(finance.RoundMoney(req.InitialTripCapitalETB.Decimal)),
		"flight_ticket_expense_etb": models.NewMoney(finance.RoundMoney(req.FlightTicketExpenseETB.Decimal)),
		"visa_expense_etb":          models.NewMoney(finance.RoundMoney(req.VisaExpenseETB.Decimal)),
		"notes":                     strings.TrimSpace(req.Notes),
		"updated_at":                time.Now().UTC(),
	}
	if req.Status != "" {
		update["status"] = req.Status
	}
	if strings.TrimSpace(req.TripCode) != "" {
		update["trip_code"] = strings.TrimSpace(req.TripCode)
	}

	if _, err := h.db.Collection(db.ColTrips).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": update}); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "trip_code already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update trip"})
		return
	}

	var updated models.Trip
	_ = h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	h.audit.Log(ctx, uid, uname, "UPDATE", "trip", id.Hex(), "Updated trip "+updated.TripCode, c.ClientIP(), existing, updated)
	summary, _ := h.computeTripSummary(ctx, updated)
	c.JSON(http.StatusOK, gin.H{"trip": summary})
}

// purgeTripCompletely reverses wallet/bank balance adjustments and permanently deletes a trip and all linked records.
func purgeTripCompletely(ctx context.Context, database *mongo.Database, ledger *services.LedgerService, trip models.Trip) error {
	type acctKey struct {
		acctType string
		acctID   primitive.ObjectID
		currency string
	}
	deltas := map[acctKey]decimal.Decimal{}
	addDelta := func(acctType string, acctID *primitive.ObjectID, currency string, delta decimal.Decimal) {
		if acctID == nil || strings.TrimSpace(acctType) == "" || delta.IsZero() {
			return
		}
		k := acctKey{
			acctType: strings.ToLower(strings.TrimSpace(acctType)),
			acctID:   *acctID,
			currency: strings.ToUpper(strings.TrimSpace(currency)),
		}
		deltas[k] = deltas[k].Add(delta)
	}

	// 1. Expenses linked to this trip -> add back original outflow
	if cur, err := database.Collection(db.ColExpenses).Find(ctx, bson.M{"trip_id": trip.ID, "is_deleted": false}); err == nil {
		var exps []models.Expense
		_ = cur.All(ctx, &exps)
		cur.Close(ctx)
		for _, exp := range exps {
			addDelta(exp.AccountType, exp.AccountID, exp.OriginalCurrency, exp.OriginalAmount.Decimal)
		}
	}

	// 2. Product purchases linked to this trip -> add back original outflow
	if cur, err := database.Collection(db.ColProductPurchases).Find(ctx, bson.M{"trip_id": trip.ID, "is_deleted": false}); err == nil {
		var purs []models.ProductPurchase
		_ = cur.All(ctx, &purs)
		cur.Close(ctx)
		for _, p := range purs {
			addDelta(p.AccountType, p.AccountID, p.OriginalCurrency, p.TotalOriginalAmount.Decimal)
		}
	}

	// 3. Customer payments linked to this trip -> reverse inflow
	if cur, err := database.Collection(db.ColPayments).Find(ctx, bson.M{"trip_id": trip.ID, "is_deleted": false}); err == nil {
		var pays []models.Payment
		_ = cur.All(ctx, &pays)
		cur.Close(ctx)
		for _, pay := range pays {
			addDelta(pay.AccountType, pay.AccountID, pay.OriginalCurrency, pay.OriginalAmount.Decimal.Neg())
		}
	}

	// 4. Sales linked to this trip -> reverse collected ETB inflows
	if cur, err := database.Collection(db.ColSales).Find(ctx, bson.M{"trip_id": trip.ID, "is_deleted": false}); err == nil {
		var sales []models.Sale
		_ = cur.All(ctx, &sales)
		cur.Close(ctx)
		for _, s := range sales {
			if len(s.PaymentHistory) > 0 {
				for _, sp := range s.PaymentHistory {
					addDelta(sp.AccountType, sp.AccountID, "ETB", sp.AmountETB.Decimal.Neg())
				}
			} else if s.AmountPaidETB.Decimal.IsPositive() {
				addDelta(s.AccountType, s.AccountID, "ETB", s.AmountPaidETB.Decimal.Neg())
			}
		}
	}

	// 5. Currency exchanges linked to this trip -> reverse source & target legs
	if cur, err := database.Collection(db.ColCurrencyExchanges).Find(ctx, bson.M{"trip_id": trip.ID, "is_deleted": false}); err == nil {
		var exs []models.CurrencyExchangeTransaction
		_ = cur.All(ctx, &exs)
		cur.Close(ctx)
		for _, ex := range exs {
			srcID := ex.SourceAccountID
			tgtID := ex.TargetAccountID
			addDelta(ex.SourceAccountType, &srcID, ex.SourceCurrency, ex.SourceAmount.Decimal)
			addDelta(ex.TargetAccountType, &tgtID, ex.TargetCurrency, ex.TargetAmount.Decimal.Neg())
		}
	}

	// Apply net wallet/bank adjustments (ignore missing/deleted accounts)
	for k, delta := range deltas {
		if delta.IsZero() {
			continue
		}
		if _, err := ledger.AdjustAccountBalance(ctx, trip.OwnerID, k.acctType, k.acctID, delta, k.currency); err != nil {
			if !strings.Contains(err.Error(), "not found") {
				return err
			}
		}
	}

	// Track product IDs referenced by this trip's inventory so orphan products can be cleaned up
	var invProductIDs []primitive.ObjectID
	if cur, err := database.Collection(db.ColInventory).Find(ctx, bson.M{"trip_id": trip.ID}); err == nil {
		var batches []models.InventoryBatch
		_ = cur.All(ctx, &batches)
		cur.Close(ctx)
		seen := map[primitive.ObjectID]struct{}{}
		for _, b := range batches {
			if !b.ProductID.IsZero() {
				if _, ok := seen[b.ProductID]; !ok {
					seen[b.ProductID] = struct{}{}
					invProductIDs = append(invProductIDs, b.ProductID)
				}
			}
		}
	}

	// Hard-delete all trip-linked documents across collections
	tripFilter := bson.M{"trip_id": trip.ID}
	collections := []string{
		db.ColExpenses,
		db.ColPackages,
		db.ColPayments,
		db.ColCurrencyExchanges,
		db.ColExchangeRates,
		db.ColProductPurchases,
		db.ColInventory,
		db.ColSales,
		db.ColExpenseAllocations,
		db.ColFinancialTx,
	}
	for _, col := range collections {
		if _, err := database.Collection(col).DeleteMany(ctx, tripFilter); err != nil {
			return err
		}
	}

	// Remove orphan products left with zero inventory batches
	for _, pid := range invProductIDs {
		cnt, err := database.Collection(db.ColInventory).CountDocuments(ctx, bson.M{
			"owner_id":   trip.OwnerID,
			"product_id": pid,
		})
		if err == nil && cnt == 0 {
			_, _ = database.Collection(db.ColProducts).DeleteOne(ctx, bson.M{"_id": pid, "owner_id": trip.OwnerID})
		}
	}

	// Unlink any bank account tagged with this trip
	_, _ = database.Collection(db.ColBankAccounts).UpdateMany(ctx, bson.M{
		"owner_id": trip.OwnerID,
		"trip_id":  trip.ID,
	}, bson.M{"$unset": bson.M{"trip_id": ""}})

	// Finally remove the trip record itself completely
	if _, err := database.Collection(db.ColTrips).DeleteOne(ctx, bson.M{"_id": trip.ID}); err != nil {
		return err
	}
	return nil
}

// DeleteTrip completely removes a trip and all records linked to it, restoring wallet/bank balances.
func (h *TripHandler) DeleteTrip(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": id, "owner_id": uid}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	if err := purgeTripCompletely(ctx, h.db, h.ledger, existing); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete trip: " + err.Error()})
		return
	}
	h.audit.Log(ctx, uid, uname, "DELETE", "trip", id.Hex(), "Permanently deleted trip "+existing.TripCode, c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "trip deleted"})
}

// buildSanitizedSenderTripSummary returns trip metadata without exposing another user's private financials.
func (h *TripHandler) buildSanitizedSenderTripSummary(ctx context.Context, trip models.Trip, senderUID primitive.ObjectID) models.TripSummary {
	safeTrip := trip
	safeTrip.StartingBankBalanceETB = models.ZeroMoney()
	safeTrip.InitialTripCapitalETB = models.ZeroMoney()
	safeTrip.FlightTicketExpenseETB = models.ZeroMoney()
	safeTrip.VisaExpenseETB = models.ZeroMoney()

	summary := models.TripSummary{
		Trip:                    safeTrip,
		TotalTripExpensesETB:    models.ZeroMoney(),
		PackageExpensesETB:      models.ZeroMoney(),
		InventoryExpensesETB:    models.ZeroMoney(),
		ExchangeFeesETB:         models.ZeroMoney(),
		TotalExchangedToUSD:     models.ZeroMoney(),
		TotalExchangedToAED:     models.ZeroMoney(),
		PackageRevenueEarnedETB: models.ZeroMoney(),
		PersonalPurchaseCostETB: models.ZeroMoney(),
		PersonalSalesRevenueETB: models.ZeroMoney(),
		PersonalCOGS_ETB:        models.ZeroMoney(),
		TotalTripRevenueETB:     models.ZeroMoney(),
		NetTripProfitETB:        models.ZeroMoney(),
	}
	pkgCur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{
		"trip_id": trip.ID,
		"$or": []bson.M{
			{"owner_id": senderUID},
			{"sender_account_id": senderUID},
		},
		"is_deleted": false,
	})
	if err == nil {
		defer pkgCur.Close(ctx)
		for pkgCur.Next(ctx) {
			var p struct {
				Status string `bson:"status"`
			}
			if err := pkgCur.Decode(&p); err == nil {
				if p.Status != models.PkgStatusCancelled {
					summary.PackagesCollected++
				}
				if p.Status == models.PkgStatusDelivered {
					summary.PackagesDelivered++
				}
			}
		}
	}
	return summary
}

// computeTripSummary calculates strictly isolated metrics for a single trip.
func (h *TripHandler) computeTripSummary(ctx context.Context, trip models.Trip) (models.TripSummary, error) {
	summary := models.TripSummary{
		Trip:                    trip,
		TotalTripExpensesETB:    models.ZeroMoney(),
		PackageExpensesETB:      models.ZeroMoney(),
		InventoryExpensesETB:    models.ZeroMoney(),
		ExchangeFeesETB:         models.ZeroMoney(),
		TotalExchangedToUSD:     models.ZeroMoney(),
		TotalExchangedToAED:     models.ZeroMoney(),
		PackageRevenueEarnedETB: models.ZeroMoney(),
		PersonalPurchaseCostETB: models.ZeroMoney(),
		PersonalSalesRevenueETB: models.ZeroMoney(),
		PersonalCOGS_ETB:        models.ZeroMoney(),
		TotalTripRevenueETB:     models.ZeroMoney(),
		NetTripProfitETB:        models.ZeroMoney(),
	}

	// 1. Expenses linked to this trip (excluding capitalized portion already in inventory cost to avoid double-counting).
	expCur, err := h.db.Collection(db.ColExpenses).Find(ctx, bson.M{"owner_id": trip.OwnerID, "trip_id": trip.ID, "is_deleted": false})
	if err == nil {
		defer expCur.Close(ctx)
		totalExp := decimal.Zero
		pkgExp := decimal.Zero
		invExp := decimal.Zero
		for expCur.Next(ctx) {
			var doc struct {
				AmountETB          models.Money `bson:"amount_etb"`
				AllocatedAmountETB models.Money `bson:"allocated_amount_etb"`
				ExpenseType        string       `bson:"expense_type"`
			}
			if err := expCur.Decode(&doc); err == nil {
				// Unallocated portion is an immediate operating expense; allocated portion is capitalized into inventory COGS.
				netOperating := doc.AmountETB.Decimal.Sub(doc.AllocatedAmountETB.Decimal)
				if netOperating.IsNegative() {
					netOperating = decimal.Zero
				}
				totalExp = totalExp.Add(netOperating)
				switch doc.ExpenseType {
				case "package_service_expense":
					pkgExp = pkgExp.Add(netOperating)
				case "personal_inventory_expense":
					invExp = invExp.Add(doc.AmountETB.Decimal)
				}
			}
		}
		summary.TotalTripExpensesETB = models.NewMoney(finance.RoundMoney(totalExp))
		summary.PackageExpensesETB = models.NewMoney(finance.RoundMoney(pkgExp))
		summary.InventoryExpensesETB = models.NewMoney(finance.RoundMoney(invExp))
	}

	// 2. Currency exchanges linked to this trip.
	exCur, err := h.db.Collection(db.ColCurrencyExchanges).Find(ctx, bson.M{"owner_id": trip.OwnerID, "trip_id": trip.ID, "is_deleted": false})
	if err == nil {
		defer exCur.Close(ctx)
		var exCount int64
		usdTot := decimal.Zero
		aedTot := decimal.Zero
		feeTot := decimal.Zero
		for exCur.Next(ctx) {
			var ex models.CurrencyExchangeTransaction
			if err := exCur.Decode(&ex); err == nil {
				exCount++
				if ex.TargetCurrency == "USD" {
					usdTot = usdTot.Add(ex.TargetAmount.Decimal)
				} else if ex.TargetCurrency == "AED" {
					aedTot = aedTot.Add(ex.TargetAmount.Decimal)
				}
				feeTot = feeTot.Add(ex.FeeETB.Decimal)
			}
		}
		summary.CurrencyExchangeCount = exCount
		summary.TotalExchangedToUSD = models.NewMoney(finance.RoundMoney(usdTot))
		summary.TotalExchangedToAED = models.NewMoney(finance.RoundMoney(aedTot))
		summary.ExchangeFeesETB = models.NewMoney(finance.RoundMoney(feeTot))
	}

	// 3. Packages collected & delivered in this trip (earned revenue ONLY on Delivered).
	pkgCur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"owner_id": trip.OwnerID, "trip_id": trip.ID, "is_deleted": false})
	if err == nil {
		defer pkgCur.Close(ctx)
		var collected, delivered int64
		pkgRev := decimal.Zero
		for pkgCur.Next(ctx) {
			var p struct {
				Status         string       `bson:"status"`
				AgreedTotalETB models.Money `bson:"agreed_total_etb"`
			}
			if err := pkgCur.Decode(&p); err == nil {
				if p.Status != "Cancelled" {
					collected++
				}
				if p.Status == "Delivered" {
					delivered++
					pkgRev = pkgRev.Add(p.AgreedTotalETB.Decimal)
				}
			}
		}
		summary.PackagesCollected = collected
		summary.PackagesDelivered = delivered
		summary.PackageRevenueEarnedETB = models.NewMoney(finance.RoundMoney(pkgRev))
	}

	// 4. Personal product purchases & sales linked to this trip.
	purCur, err := h.db.Collection(db.ColProductPurchases).Find(ctx, bson.M{"owner_id": trip.OwnerID, "trip_id": trip.ID, "is_deleted": false})
	if err == nil {
		defer purCur.Close(ctx)
		var itemsCount int64
		purTotal := decimal.Zero
		for purCur.Next(ctx) {
			var pu struct {
				TotalCostETB models.Money `bson:"total_cost_etb"`
				Items        []bson.M     `bson:"items"`
			}
			if err := purCur.Decode(&pu); err == nil {
				itemsCount += int64(len(pu.Items))
				purTotal = purTotal.Add(pu.TotalCostETB.Decimal)
			}
		}
		summary.PersonalProductsPurchased = itemsCount
		summary.PersonalPurchaseCostETB = models.NewMoney(finance.RoundMoney(purTotal))
	}

	saleCur, err := h.db.Collection(db.ColSales).Find(ctx, bson.M{"owner_id": trip.OwnerID, "trip_id": trip.ID, "is_deleted": false})
	if err == nil {
		defer saleCur.Close(ctx)
		saleRev := decimal.Zero
		saleCogs := decimal.Zero
		for saleCur.Next(ctx) {
			var sl struct {
				TotalRevenueETB models.Money `bson:"total_revenue_etb"`
				COGS_ETB        models.Money `bson:"cogs_etb"`
			}
			if err := saleCur.Decode(&sl); err == nil {
				saleRev = saleRev.Add(sl.TotalRevenueETB.Decimal)
				saleCogs = saleCogs.Add(sl.COGS_ETB.Decimal)
			}
		}
		summary.PersonalSalesRevenueETB = models.NewMoney(finance.RoundMoney(saleRev))
		summary.PersonalCOGS_ETB = models.NewMoney(finance.RoundMoney(saleCogs))
	}

	totalRev := summary.PackageRevenueEarnedETB.Decimal.Add(summary.PersonalSalesRevenueETB.Decimal)
	netProfit := totalRev.Sub(summary.PersonalCOGS_ETB.Decimal).Sub(summary.TotalTripExpensesETB.Decimal)
	summary.TotalTripRevenueETB = models.NewMoney(finance.RoundMoney(totalRev))
	summary.NetTripProfitETB = models.NewMoney(finance.RoundMoney(netProfit))
	return summary, nil
}

func parseFlexibleDate(raw string) (time.Time, error) {
	s := strings.TrimSpace(raw)
	for _, layout := range []string{time.RFC3339, "2006-01-02"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unsupported date format %q", raw)
}
