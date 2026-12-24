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

// SalesHandler manages personal product sales, COGS recognition, and partial sale collections.
type SalesHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewSalesHandler constructs a SalesHandler.
func NewSalesHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *SalesHandler {
	return &SalesHandler{db: database, ledger: ledger, audit: audit}
}

// ListSales returns personal product sales filtered optionally by trip_id or payment_status.
func (h *SalesHandler) ListSales(c *gin.Context) {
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
	if ps := strings.TrimSpace(c.Query("payment_status")); ps != "" {
		filter["payment_status"] = ps
	}

	cur, err := h.db.Collection(db.ColSales).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "sale_date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list sales"})
		return
	}
	defer cur.Close(ctx)

	var sales []models.Sale
	if err := cur.All(ctx, &sales); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode sales"})
		return
	}
	if sales == nil {
		sales = []models.Sale{}
	}
	c.JSON(http.StatusOK, gin.H{"sales": sales})
}

type createSaleRequest struct {
	InventoryID               string           `json:"inventory_id" binding:"required"`
	QuantitySold              int              `json:"quantity_sold" binding:"required,min=1"`
	SellingPricePerUnit       models.Money     `json:"selling_price_per_unit" binding:"required"`
	Currency                  string           `json:"currency"`
	ExchangeRate              models.ExactRate `json:"exchange_rate"`
	CustomerName              string           `json:"customer_name"`
	CustomerPhone             string           `json:"customer_phone"`
	SaleDate                  string           `json:"sale_date" binding:"required"`
	PaymentMethod             string           `json:"payment_method"`
	AccountType               string           `json:"account_type"`
	AccountID                 string           `json:"account_id"`
	AmountPaidOriginal        *models.Money    `json:"amount_paid"` // defaults to full total if nil
	Notes                     string           `json:"notes"`
}

// CreateSale sells from available inventory, prevents overselling, computes COGS & Gross Profit, and records ledger entries.
func (h *SalesHandler) CreateSale(c *gin.Context) {
	var req createSaleRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.SellingPricePerUnit.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "selling price cannot be negative"})
		return
	}
	invOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.InventoryID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid inventory_id"})
		return
	}
	saleDate, err := parseFlexibleDate(req.SaleDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid sale_date"})
		return
	}
	cur := strings.ToUpper(strings.TrimSpace(req.Currency))
	if cur == "" {
		cur = "ETB"
	}
	if !models.IsSupportedCurrency(cur) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "currency must be ETB, USD, or AED"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var inv models.InventoryBatch
	if err := h.db.Collection(db.ColInventory).FindOne(ctx, bson.M{"_id": invOID, "owner_id": uid, "is_deleted": false}).Decode(&inv); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "inventory item not found"})
		return
	}
	if req.QuantitySold > inv.QuantityAvailable {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("insufficient stock: requested %d, available %d", req.QuantitySold, inv.QuantityAvailable)})
		return
	}

	tripID := inv.TripID
	explicitRate := req.ExchangeRate.Decimal
	if !explicitRate.IsPositive() && cur != "ETB" {
		var u models.User
		if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid}).Decode(&u); err == nil && u.DefaultSellingRates != nil {
			switch cur {
			case "USD":
				if u.DefaultSellingRates.USDToETB != nil && u.DefaultSellingRates.USDToETB.Decimal.IsPositive() {
					explicitRate = u.DefaultSellingRates.USDToETB.Decimal
				}
			case "AED":
				if u.DefaultSellingRates.AEDToETB != nil && u.DefaultSellingRates.AEDToETB.Decimal.IsPositive() {
					explicitRate = u.DefaultSellingRates.AEDToETB.Decimal
				} else if u.DefaultSellingRates.USDToETB != nil && u.DefaultSellingRates.USDToAED != nil &&
					u.DefaultSellingRates.USDToETB.Decimal.IsPositive() && u.DefaultSellingRates.USDToAED.Decimal.IsPositive() {
					if derived, err := finance.DeriveAEDToETB(u.DefaultSellingRates.USDToETB.Decimal, u.DefaultSellingRates.USDToAED.Decimal); err == nil && derived.IsPositive() {
						explicitRate = derived
					}
				}
			}
		}
	}
	rateToETB, err := h.ledger.ResolveRateToETB(ctx, uid, &tripID, cur, explicitRate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	totalOrig := finance.RoundMoney(req.SellingPricePerUnit.Decimal.Mul(decimal.NewFromInt(int64(req.QuantitySold))))
	totalRevETB, usedRate, err := finance.ConvertToETB(totalOrig, cur, rateToETB)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	unitSellingETB, _, _ := finance.ConvertToETB(req.SellingPricePerUnit.Decimal, cur, usedRate)
	revETB, cogsETB, grossProfitETB, err := finance.CalculateSaleMetrics(req.QuantitySold, unitSellingETB, inv.LandedUnitCostETB.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	// Ensure exact match with rounded totalRevETB
	revETB = totalRevETB
	grossProfitETB = finance.RoundMoney(revETB.Sub(cogsETB))

	paidOrig := totalOrig
	if req.AmountPaidOriginal != nil {
		paidOrig = req.AmountPaidOriginal.Decimal
	}
	if paidOrig.IsNegative() || paidOrig.GreaterThan(totalOrig) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "amount_paid must be between 0 and total selling price"})
		return
	}
	paidETB, _, _ := finance.ConvertToETB(paidOrig, cur, usedRate)
	outstandingETB := finance.RoundMoney(revETB.Sub(paidETB))

	payStatus := "Paid"
	if paidETB.IsZero() {
		payStatus = "Unpaid"
	} else if outstandingETB.IsPositive() {
		payStatus = "Partial"
	}

	var accOID *primitive.ObjectID
	accName := defaultString(req.PaymentMethod, "Cash")
	if paidOrig.IsPositive() && strings.TrimSpace(req.AccountID) != "" && strings.TrimSpace(req.AccountType) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.AccountID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid account_id"})
			return
		}
		info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, paidOrig, cur)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		accOID = &oid
		accName = info.Name
	}

	// Atomically decrement inventory stock
	newAvail := inv.QuantityAvailable - req.QuantitySold
	newSold := inv.QuantitySold + req.QuantitySold
	newInvStatus := models.InvStatusPartial
	if newAvail == 0 {
		newInvStatus = models.InvStatusSoldOut
	}
	now := time.Now().UTC()
	res, err := h.db.Collection(db.ColInventory).UpdateOne(ctx, bson.M{
		"_id":                invOID,
		"owner_id":           uid,
		"quantity_available": bson.M{"$gte": req.QuantitySold},
	}, bson.M{
		"$set": bson.M{
			"quantity_available": newAvail,
			"quantity_sold":      newSold,
			"status":             newInvStatus,
			"updated_at":         now,
		},
	})
	if err != nil || res.MatchedCount == 0 {
		c.JSON(http.StatusConflict, gin.H{"error": "stock concurrency error; please retry"})
		return
	}

	count, _ := h.db.Collection(db.ColSales).CountDocuments(ctx, bson.M{"owner_id": uid})
	saleCode := fmt.Sprintf("SALE-%d-%04d", saleDate.Year(), count+1)

	history := []models.SalePayment{}
	if paidETB.IsPositive() {
		history = append(history, models.SalePayment{
			ID:            primitive.NewObjectID(),
			AmountETB:     models.NewMoney(paidETB),
			PaymentDate:   saleDate,
			PaymentMethod: accName,
			AccountType:   strings.TrimSpace(req.AccountType),
			AccountID:     accOID,
			Notes:         "Initial payment at sale",
		})
	}

	sale := models.Sale{
		ID:                        primitive.NewObjectID(),
		OwnerID:                   uid,
		SaleCode:                  saleCode,
		ProductID:                 inv.ProductID,
		ProductName:               inv.ProductName,
		InventoryID:               inv.ID,
		TripID:                    tripID,
		QuantitySold:              req.QuantitySold,
		SellingPricePerUnitOrig:   models.NewMoney(finance.RoundMoney(req.SellingPricePerUnit.Decimal)),
		TotalSellingPriceOriginal: models.NewMoney(totalOrig),
		OriginalCurrency:          cur,
		ExchangeRate:              models.NewExactRate(usedRate),
		TotalRevenueETB:           models.NewMoney(revETB),
		LandedUnitCostETB:         inv.LandedUnitCostETB,
		COGS_ETB:                  models.NewMoney(cogsETB),
		GrossProfitETB:            models.NewMoney(grossProfitETB),
		CustomerName:              strings.TrimSpace(req.CustomerName),
		CustomerPhone:             strings.TrimSpace(req.CustomerPhone),
		SaleDate:                  saleDate,
		PaymentMethod:             accName,
		AccountType:               strings.TrimSpace(req.AccountType),
		AccountID:                 accOID,
		PaymentStatus:             payStatus,
		AmountPaidETB:             models.NewMoney(paidETB),
		OutstandingBalanceETB:     models.NewMoney(outstandingETB),
		PaymentHistory:            history,
		Notes:                     strings.TrimSpace(req.Notes),
		IsDeleted:                 false,
		CreatedBy:                 uid,
		CreatedAt:                 now,
		UpdatedAt:                 now,
	}

	if _, err := h.db.Collection(db.ColSales).InsertOne(ctx, sale); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save sale"})
		return
	}

	// Ledger entry 1: Product Sales Revenue (Cash/Receivable -> Sales Revenue)
	debitAcc := accName
	if outstandingETB.IsPositive() && paidETB.IsZero() {
		debitAcc = "Sales Receivable"
	} else if outstandingETB.IsPositive() {
		debitAcc = accName + " + Sales Receivable"
	}
	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "product_sale",
		BusinessActivity: "personal_product",
		TripID:           &tripID,
		ReferenceType:    "sale",
		ReferenceID:      sale.ID,
		DebitAccount:     debitAcc,
		CreditAccount:    "Personal Product Sales Revenue",
		OriginalAmount:   sale.TotalSellingPriceOriginal,
		OriginalCurrency: cur,
		ExchangeRate:     sale.ExchangeRate,
		AmountETB:        sale.TotalRevenueETB,
		Description:      fmt.Sprintf("Sold %d × %s (%s)", req.QuantitySold, inv.ProductName, saleCode),
		OccurredAt:       saleDate,
		CreatedBy:        uid,
	})

	// Ledger entry 2: Cost of Goods Sold recognized at sale (Rule 6)
	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "sale_cogs",
		BusinessActivity: "personal_product",
		TripID:           &tripID,
		ReferenceType:    "sale",
		ReferenceID:      sale.ID,
		DebitAccount:     "Cost of Goods Sold (COGS)",
		CreditAccount:    "Inventory Asset: " + inv.ProductName,
		OriginalAmount:   sale.COGS_ETB,
		OriginalCurrency: "ETB",
		ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
		AmountETB:        sale.COGS_ETB,
		Description:      fmt.Sprintf("COGS for %s (%d units @ %s ETB)", saleCode, req.QuantitySold, inv.LandedUnitCostETB.String()),
		OccurredAt:       saleDate,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "sale", sale.ID.Hex(), "Recorded sale "+saleCode+" ("+sale.TotalRevenueETB.StringFixed(2)+" ETB)", c.ClientIP(), nil, sale)
	c.JSON(http.StatusCreated, gin.H{"sale": sale})
}

// CollectSalePayment records an installment against an unpaid/partial personal product sale.
func (h *SalesHandler) CollectSalePayment(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid sale id"})
		return
	}
	var req struct {
		AmountETB     models.Money `json:"amount_etb" binding:"required"`
		PaymentDate   string       `json:"payment_date" binding:"required"`
		PaymentMethod string       `json:"payment_method"`
		AccountType   string       `json:"account_type"`
		AccountID     string       `json:"account_id"`
		Notes         string       `json:"notes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.AmountETB.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "amount_etb must be positive"})
		return
	}
	payDate, err := parseFlexibleDate(req.PaymentDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payment_date"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var sale models.Sale
	if err := h.db.Collection(db.ColSales).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&sale); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "sale not found"})
		return
	}
	if req.AmountETB.Decimal.GreaterThan(sale.OutstandingBalanceETB.Decimal) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payment exceeds remaining outstanding balance"})
		return
	}

	var accOID *primitive.ObjectID
	accName := defaultString(req.PaymentMethod, "Cash")
	if strings.TrimSpace(req.AccountID) != "" && strings.TrimSpace(req.AccountType) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.AccountID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid account_id"})
			return
		}
		info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, req.AmountETB.Decimal, "ETB")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		accOID = &oid
		accName = info.Name
	}

	newPaid := finance.RoundMoney(sale.AmountPaidETB.Decimal.Add(req.AmountETB.Decimal))
	newOut := finance.RoundMoney(sale.TotalRevenueETB.Decimal.Sub(newPaid))
	status := "Partial"
	if newOut.IsZero() {
		status = "Paid"
	}
	entry := models.SalePayment{
		ID:            primitive.NewObjectID(),
		AmountETB:     models.NewMoney(finance.RoundMoney(req.AmountETB.Decimal)),
		PaymentDate:   payDate,
		PaymentMethod: accName,
		AccountType:   strings.TrimSpace(req.AccountType),
		AccountID:     accOID,
		Notes:         strings.TrimSpace(req.Notes),
	}

	now := time.Now().UTC()
	_, err = h.db.Collection(db.ColSales).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, bson.M{
		"$set": bson.M{
			"amount_paid_etb":         models.NewMoney(newPaid),
			"outstanding_balance_etb": models.NewMoney(newOut),
			"payment_status":          status,
			"updated_at":              now,
		},
		"$push": bson.M{"payment_history": entry},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update sale payment"})
		return
	}

	tripID := sale.TripID
	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "sale_payment",
		BusinessActivity: "personal_product",
		TripID:           &tripID,
		ReferenceType:    "sale",
		ReferenceID:      sale.ID,
		DebitAccount:     accName,
		CreditAccount:    "Sales Receivable: " + sale.SaleCode,
		OriginalAmount:   entry.AmountETB,
		OriginalCurrency: "ETB",
		ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
		AmountETB:        entry.AmountETB,
		Description:      "Collected installment for " + sale.SaleCode,
		OccurredAt:       payDate,
		CreatedBy:        uid,
	})
	h.audit.Log(ctx, uid, uname, "UPDATE", "sale", sale.ID.Hex(), "Collected "+entry.AmountETB.StringFixed(2)+" ETB on "+sale.SaleCode, c.ClientIP(), nil, entry)
	_ = h.db.Collection(db.ColSales).FindOne(ctx, bson.M{"_id": id}).Decode(&sale)
	c.JSON(http.StatusOK, gin.H{"sale": sale})
}
