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

// InventoryHandler manages personal product purchases, landed-cost expense allocations, and inventory batches.
type InventoryHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewInventoryHandler constructs an InventoryHandler.
func NewInventoryHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *InventoryHandler {
	return &InventoryHandler{db: database, ledger: ledger, audit: audit}
}

// ListProducts returns the master product catalog.
func (h *InventoryHandler) ListProducts(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid, "is_deleted": false}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		filter["$or"] = []bson.M{
			{"name": bson.M{"$regex": q, "$options": "i"}},
			{"sku": bson.M{"$regex": q, "$options": "i"}},
			{"category": bson.M{"$regex": q, "$options": "i"}},
		}
	}
	cur, err := h.db.Collection(db.ColProducts).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "name", Value: 1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list products"})
		return
	}
	defer cur.Close(ctx)

	var products []models.Product
	if err := cur.All(ctx, &products); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode products"})
		return
	}
	if products == nil {
		products = []models.Product{}
	}
	c.JSON(http.StatusOK, gin.H{"products": products})
}

// ListPurchases returns personal product purchase receipts.
func (h *InventoryHandler) ListPurchases(c *gin.Context) {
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

	cur, err := h.db.Collection(db.ColProductPurchases).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "purchase_date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list purchases"})
		return
	}
	defer cur.Close(ctx)

	var purchases []models.ProductPurchase
	if err := cur.All(ctx, &purchases); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode purchases"})
		return
	}
	if purchases == nil {
		purchases = []models.ProductPurchase{}
	}
	c.JSON(http.StatusOK, gin.H{"purchases": purchases})
}

type purchaseItemReq struct {
	ProductID         string           `json:"product_id"`
	ProductName       string           `json:"product_name" binding:"required"`
	Category          string           `json:"category"`
	SKU               string           `json:"sku"`
	ImageURL          string           `json:"image_url"`
	Quantity          int              `json:"quantity" binding:"required,min=1"`
	WeightKg          models.ExactRate `json:"weight_kg"`
	UnitPriceOriginal models.Money     `json:"unit_price_original" binding:"required"`
	SellingPriceETB   models.Money     `json:"selling_price_etb"`
}

type createPurchaseRequest struct {
	TripID          string            `json:"trip_id" binding:"required"`
	SupplierName    string            `json:"supplier_name" binding:"required"`
	PurchaseDate    string            `json:"purchase_date" binding:"required"`
	Currency        string            `json:"currency" binding:"required"`
	ExchangeRate    models.ExactRate  `json:"exchange_rate"`
	PaymentMethod   string            `json:"payment_method"`
	AccountType     string            `json:"account_type"`
	AccountID       string            `json:"account_id"`
	ReceiptPhotoURL string            `json:"receipt_photo_url"`
	Notes           string            `json:"notes"`
	Items           []purchaseItemReq `json:"items" binding:"required,min=1"`
}

// CreatePurchase records a personal capital purchase (1 or more products on one receipt) and creates inventory batches.
func (h *InventoryHandler) CreatePurchase(c *gin.Context) {
	var req createPurchaseRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	tripOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
		return
	}
	purDate, err := parseFlexibleDate(req.PurchaseDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid purchase_date"})
		return
	}
	cur := strings.ToUpper(strings.TrimSpace(req.Currency))
	if !models.IsSupportedCurrency(cur) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "currency must be ETB, USD, or AED"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	tripFilter := bson.M{"_id": tripOID, "owner_id": uid, "is_deleted": false}
	if middleware.CurrentUserRole(c) == "package_sender" {
		tripFilter = bson.M{"_id": tripOID, "is_deleted": false}
	}
	var trip models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, tripFilter).Decode(&trip); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}

	rateToETB, err := h.ledger.ResolveRateToETB(ctx, uid, &tripOID, cur, req.ExchangeRate.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	totalOrig := decimal.Zero
	for _, it := range req.Items {
		if it.UnitPriceOriginal.Decimal.IsNegative() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "unit price cannot be negative"})
			return
		}
		lineOrig := it.UnitPriceOriginal.Decimal.Mul(decimal.NewFromInt(int64(it.Quantity)))
		totalOrig = totalOrig.Add(lineOrig)
	}
	totalETB, usedRate, err := finance.ConvertToETB(totalOrig, cur, rateToETB)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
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
		info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, totalOrig.Neg(), cur)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		accOID = &oid
		accName = info.Name
	}

	now := time.Now().UTC()
	purchaseID := primitive.NewObjectID()

	purchaseItems := make([]models.PurchaseItem, 0, len(req.Items))
	invBatches := make([]any, 0, len(req.Items))
	prodCount, _ := h.db.Collection(db.ColProducts).CountDocuments(ctx, bson.M{"owner_id": uid})

	for idx, it := range req.Items {
		var product models.Product
		if strings.TrimSpace(it.ProductID) != "" {
			pid, err := primitive.ObjectIDFromHex(strings.TrimSpace(it.ProductID))
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "invalid product_id"})
				return
			}
			if err := h.db.Collection(db.ColProducts).FindOne(ctx, bson.M{"_id": pid, "owner_id": uid, "is_deleted": false}).Decode(&product); err != nil {
				c.JSON(http.StatusNotFound, gin.H{"error": "product not found"})
				return
			}
		} else {
			sku := strings.TrimSpace(it.SKU)
			if sku == "" {
				sku = fmt.Sprintf("SS-%04d", prodCount+int64(idx)+1)
			}
			product = models.Product{
				ID:                     primitive.NewObjectID(),
				OwnerID:                uid,
				SKU:                    sku,
				Name:                   strings.TrimSpace(it.ProductName),
				Category:               defaultString(it.Category, "General"),
				ImageURL:               strings.TrimSpace(it.ImageURL),
				DefaultSellingPriceETB: models.NewMoney(finance.RoundMoney(it.SellingPriceETB.Decimal)),
				IsDeleted:              false,
				CreatedAt:              now,
				UpdatedAt:              now,
			}
			if _, err := h.db.Collection(db.ColProducts).InsertOne(ctx, product); err != nil {
				if mongo.IsDuplicateKeyError(err) {
					_ = h.db.Collection(db.ColProducts).FindOne(ctx, bson.M{"owner_id": uid, "sku": sku}).Decode(&product)
				} else {
					c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create product"})
					return
				}
			}
		}

		lineOrig := finance.RoundMoney(it.UnitPriceOriginal.Decimal.Mul(decimal.NewFromInt(int64(it.Quantity))))
		lineETB, _, _ := finance.ConvertToETB(lineOrig, cur, usedRate)
		landedUnit, _ := finance.CalculateLandedUnitCost(lineETB, decimal.Zero, it.Quantity)

		sellingPrice := it.SellingPriceETB.Decimal
		if !sellingPrice.IsPositive() {
			sellingPrice = product.DefaultSellingPriceETB.Decimal
		}

		itemID := primitive.NewObjectID()
		purchaseItems = append(purchaseItems, models.PurchaseItem{
			ItemID:             itemID,
			ProductID:          product.ID,
			SKU:                product.SKU,
			ProductName:        product.Name,
			Category:           product.Category,
			ImageURL:           defaultString(it.ImageURL, product.ImageURL),
			Quantity:           it.Quantity,
			WeightKg:           it.WeightKg,
			UnitPriceOriginal:  models.NewMoney(finance.RoundMoney(it.UnitPriceOriginal.Decimal)),
			TotalPriceOriginal: models.NewMoney(lineOrig),
			TotalCostETB:       models.NewMoney(lineETB),
			SellingPriceETB:    models.NewMoney(finance.RoundMoney(sellingPrice)),
		})

		invBatches = append(invBatches, models.InventoryBatch{
			ID:                primitive.NewObjectID(),
			OwnerID:           uid,
			ProductID:         product.ID,
			PurchaseID:        purchaseID,
			PurchaseItemID:    itemID,
			TripID:            tripOID,
			SKU:               product.SKU,
			ProductName:       product.Name,
			Category:          product.Category,
			ImageURL:          defaultString(it.ImageURL, product.ImageURL),
			QuantityPurchased: it.Quantity,
			QuantityAvailable: it.Quantity,
			QuantitySold:      0,
			WeightKg:          it.WeightKg,
			PurchaseCostETB:   models.NewMoney(lineETB),
			AllocatedCostETB:  models.ZeroMoney(),
			LandedUnitCostETB: models.NewExactRate(landedUnit),
			SellingPriceETB:   models.NewMoney(finance.RoundMoney(sellingPrice)),
			Status:            models.InvStatusInDubai,
			IsDeleted:         false,
			CreatedAt:         now,
			UpdatedAt:         now,
		})
	}

	purchase := models.ProductPurchase{
		ID:                  purchaseID,
		OwnerID:             uid,
		TripID:              tripOID,
		SupplierName:        strings.TrimSpace(req.SupplierName),
		PurchaseDate:        purDate,
		OriginalCurrency:    cur,
		ExchangeRate:        models.NewExactRate(usedRate),
		TotalOriginalAmount: models.NewMoney(finance.RoundMoney(totalOrig)),
		TotalCostETB:        models.NewMoney(totalETB),
		PaymentMethod:       accName,
		AccountType:         strings.TrimSpace(req.AccountType),
		AccountID:           accOID,
		ReceiptPhotoURL:     strings.TrimSpace(req.ReceiptPhotoURL),
		Notes:               strings.TrimSpace(req.Notes),
		Items:               purchaseItems,
		IsDeleted:           false,
		CreatedBy:           uid,
		CreatedAt:           now,
	}

	if _, err := h.db.Collection(db.ColProductPurchases).InsertOne(ctx, purchase); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save purchase"})
		return
	}
	if _, err := h.db.Collection(db.ColInventory).InsertMany(ctx, invBatches); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create inventory batches"})
		return
	}

	// Rule 5: Personal product purchases are Inventory Assets, NOT immediate expenses.
	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "inventory_purchase",
		BusinessActivity: "personal_product",
		TripID:           &tripOID,
		ReferenceType:    "product_purchase",
		ReferenceID:      purchaseID,
		DebitAccount:     "Inventory Asset",
		CreditAccount:    accName,
		OriginalAmount:   purchase.TotalOriginalAmount,
		OriginalCurrency: cur,
		ExchangeRate:     purchase.ExchangeRate,
		AmountETB:        purchase.TotalCostETB,
		Description:      fmt.Sprintf("Purchased %d product line(s) from %s", len(purchaseItems), purchase.SupplierName),
		OccurredAt:       purDate,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "product_purchase", purchaseID.Hex(), "Purchased personal inventory from "+purchase.SupplierName+" ("+purchase.TotalCostETB.StringFixed(2)+" ETB)", c.ClientIP(), nil, purchase)
	c.JSON(http.StatusCreated, gin.H{"purchase": purchase, "inventory": invBatches})
}

// ListInventory returns personal inventory batches with expected profit and total valuation.
func (h *InventoryHandler) ListInventory(c *gin.Context) {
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
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		filter["status"] = status
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		filter["$or"] = []bson.M{
			{"product_name": bson.M{"$regex": q, "$options": "i"}},
			{"sku": bson.M{"$regex": q, "$options": "i"}},
			{"category": bson.M{"$regex": q, "$options": "i"}},
		}
	}

	cur, err := h.db.Collection(db.ColInventory).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list inventory"})
		return
	}
	defer cur.Close(ctx)

	var batches []models.InventoryBatch
	if err := cur.All(ctx, &batches); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode inventory"})
		return
	}

	views := make([]models.InventoryView, 0, len(batches))
	for _, b := range batches {
		expProfit := b.SellingPriceETB.Decimal.Sub(b.LandedUnitCostETB.Decimal)
		val := decimal.NewFromInt(int64(b.QuantityAvailable)).Mul(b.LandedUnitCostETB.Decimal)
		views = append(views, models.InventoryView{
			InventoryBatch:           b,
			ExpectedProfitPerUnitETB: models.NewMoney(finance.RoundMoney(expProfit)),
			TotalInventoryValueETB:   models.NewMoney(finance.RoundMoney(val)),
		})
	}
	c.JSON(http.StatusOK, gin.H{"inventory": views})
}

// UpdateInventory updates product details, quantities, costs, selling price, or arrival status for an inventory batch.
func (h *InventoryHandler) UpdateInventory(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid inventory id"})
		return
	}
	var req struct {
		ProductName       string            `json:"product_name"`
		SKU               string            `json:"sku"`
		Category          string            `json:"category"`
		ImageURL          *string           `json:"image_url"`
		TripID            string            `json:"trip_id"`
		WeightKg          *models.ExactRate `json:"weight_kg"`
		QuantityPurchased *int              `json:"quantity_purchased"`
		PurchaseCostETB   *models.Money     `json:"purchase_cost_etb"`
		Status            string            `json:"status"`
		SellingPriceETB   *models.Money     `json:"selling_price_etb"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var batch models.InventoryBatch
	if err := h.db.Collection(db.ColInventory).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&batch); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "inventory item not found"})
		return
	}

	now := time.Now().UTC()
	update := bson.M{"updated_at": now}
	prodSet := bson.M{"updated_at": now}
	purItemSet := bson.M{}

	newQty := batch.QuantityPurchased
	if req.QuantityPurchased != nil {
		if *req.QuantityPurchased < 1 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "quantity_purchased must be at least 1"})
			return
		}
		if *req.QuantityPurchased < batch.QuantitySold {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("cannot reduce purchased quantity below already sold quantity (%d)", batch.QuantitySold)})
			return
		}
		newQty = *req.QuantityPurchased
		newAvail := newQty - batch.QuantitySold
		update["quantity_purchased"] = newQty
		update["quantity_available"] = newAvail
		purItemSet["items.$.quantity"] = newQty
	}

	newPurCost := batch.PurchaseCostETB.Decimal
	if req.PurchaseCostETB != nil {
		if req.PurchaseCostETB.Decimal.IsNegative() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "purchase_cost_etb cannot be negative"})
			return
		}
		newPurCost = finance.RoundMoney(req.PurchaseCostETB.Decimal)
		update["purchase_cost_etb"] = models.NewMoney(newPurCost)
		purItemSet["items.$.total_cost_etb"] = models.NewMoney(newPurCost)
	}

	if req.QuantityPurchased != nil || req.PurchaseCostETB != nil {
		landedUnit, err := finance.CalculateLandedUnitCost(newPurCost, batch.AllocatedCostETB.Decimal, newQty)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		update["landed_unit_cost_etb"] = models.NewExactRate(landedUnit)
	}

	if name := strings.TrimSpace(req.ProductName); name != "" {
		update["product_name"] = name
		prodSet["name"] = name
		purItemSet["items.$.product_name"] = name
	}
	if sku := strings.TrimSpace(req.SKU); sku != "" {
		update["sku"] = sku
		prodSet["sku"] = sku
		purItemSet["items.$.sku"] = sku
	}
	if cat := strings.TrimSpace(req.Category); cat != "" {
		update["category"] = cat
		prodSet["category"] = cat
		purItemSet["items.$.category"] = cat
	}
	if req.ImageURL != nil {
		img := strings.TrimSpace(*req.ImageURL)
		update["image_url"] = img
		prodSet["image_url"] = img
		purItemSet["items.$.image_url"] = img
	}
	if req.WeightKg != nil {
		if req.WeightKg.Decimal.IsNegative() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "weight_kg cannot be negative"})
			return
		}
		update["weight_kg"] = *req.WeightKg
		purItemSet["items.$.weight_kg"] = *req.WeightKg
	}
	if tid := strings.TrimSpace(req.TripID); tid != "" {
		tripOID, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		var trip models.Trip
		if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": tripOID, "owner_id": uid, "is_deleted": false}).Decode(&trip); err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
			return
		}
		update["trip_id"] = tripOID
	}
	if strings.TrimSpace(req.Status) != "" {
		update["status"] = strings.TrimSpace(req.Status)
	} else if req.QuantityPurchased != nil {
		if newQty-batch.QuantitySold == 0 {
			update["status"] = models.InvStatusSoldOut
		} else if batch.QuantitySold > 0 {
			update["status"] = models.InvStatusPartial
		}
	}
	if req.SellingPriceETB != nil && !req.SellingPriceETB.Decimal.IsNegative() {
		rounded := models.NewMoney(finance.RoundMoney(req.SellingPriceETB.Decimal))
		update["selling_price_etb"] = rounded
		prodSet["default_selling_price_etb"] = rounded
		purItemSet["items.$.selling_price_etb"] = rounded
	}

	if _, err := h.db.Collection(db.ColInventory).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": update}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update inventory"})
		return
	}
	if len(prodSet) > 1 {
		_, _ = h.db.Collection(db.ColProducts).UpdateOne(ctx, bson.M{"_id": batch.ProductID, "owner_id": uid}, bson.M{"$set": prodSet})
	}
	if len(purItemSet) > 0 {
		_, _ = h.db.Collection(db.ColProductPurchases).UpdateOne(
			ctx,
			bson.M{"_id": batch.PurchaseID, "owner_id": uid, "items.item_id": batch.PurchaseItemID},
			bson.M{"$set": purItemSet},
		)
	}

	var updated models.InventoryBatch
	_ = h.db.Collection(db.ColInventory).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	expProfit := updated.SellingPriceETB.Decimal.Sub(updated.LandedUnitCostETB.Decimal)
	val := decimal.NewFromInt(int64(updated.QuantityAvailable)).Mul(updated.LandedUnitCostETB.Decimal)
	view := models.InventoryView{
		InventoryBatch:           updated,
		ExpectedProfitPerUnitETB: models.NewMoney(finance.RoundMoney(expProfit)),
		TotalInventoryValueETB:   models.NewMoney(finance.RoundMoney(val)),
	}
	h.audit.Log(ctx, uid, uname, "UPDATE", "inventory", id.Hex(), "Updated inventory item "+updated.ProductName, c.ClientIP(), batch, updated)
	c.JSON(http.StatusOK, gin.H{"inventory": view})
}

// UpdatePurchase lets users edit supplier, date, receipt photo, or notes on a personal purchase receipt.
func (h *InventoryHandler) UpdatePurchase(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid purchase id"})
		return
	}
	var req struct {
		SupplierName    string `json:"supplier_name" binding:"required"`
		PurchaseDate    string `json:"purchase_date" binding:"required"`
		ReceiptPhotoURL string `json:"receipt_photo_url"`
		Notes           string `json:"notes"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	purDate, err := parseFlexibleDate(req.PurchaseDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid purchase_date"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	uid, uname := middleware.CurrentUser(c)

	var existing models.ProductPurchase
	if err := h.db.Collection(db.ColProductPurchases).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "purchase receipt not found"})
		return
	}

	setFields := bson.M{
		"supplier_name":     strings.TrimSpace(req.SupplierName),
		"purchase_date":     purDate,
		"receipt_photo_url": strings.TrimSpace(req.ReceiptPhotoURL),
		"notes":             strings.TrimSpace(req.Notes),
	}
	if _, err := h.db.Collection(db.ColProductPurchases).UpdateOne(ctx, bson.M{"_id": id}, bson.M{"$set": setFields}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update purchase"})
		return
	}

	var updated models.ProductPurchase
	_ = h.db.Collection(db.ColProductPurchases).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	h.audit.Log(ctx, uid, uname, "UPDATE", "product_purchase", id.Hex(), "Updated purchase receipt from "+updated.SupplierName, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"purchase": updated})
}

func (h *InventoryHandler) archiveOrphanProduct(ctx context.Context, uid, productID primitive.ObjectID, now time.Time) {
	if productID.IsZero() {
		return
	}
	cnt, err := h.db.Collection(db.ColInventory).CountDocuments(ctx, bson.M{
		"owner_id":   uid,
		"product_id": productID,
		"is_deleted": false,
	})
	if err == nil && cnt == 0 {
		_, _ = h.db.Collection(db.ColProducts).UpdateOne(ctx, bson.M{"_id": productID, "owner_id": uid}, bson.M{
			"$set": bson.M{"is_deleted": true, "updated_at": now},
		})
	}
}

// DeleteInventory soft-deletes an inventory batch that has no sales or allocated landed costs,
// updating/reversing its parent purchase receipt and restoring any wallet payment.
func (h *InventoryHandler) DeleteInventory(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid inventory id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var batch models.InventoryBatch
	if err := h.db.Collection(db.ColInventory).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&batch); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "inventory item not found"})
		return
	}
	if batch.QuantitySold > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete an inventory item that already has recorded sales"})
		return
	}
	salesCount, _ := h.db.Collection(db.ColSales).CountDocuments(ctx, bson.M{"owner_id": uid, "inventory_id": id, "is_deleted": false})
	if salesCount > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete an inventory item that has active sales records"})
		return
	}
	if batch.AllocatedCostETB.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete an inventory item that has allocated landed costs"})
		return
	}

	now := time.Now().UTC()

	// Check parent purchase receipt before archiving this batch.
	var purchase models.ProductPurchase
	hasPurchase := h.db.Collection(db.ColProductPurchases).FindOne(ctx, bson.M{
		"_id":        batch.PurchaseID,
		"owner_id":   uid,
		"is_deleted": false,
	}).Decode(&purchase) == nil

	otherCount, _ := h.db.Collection(db.ColInventory).CountDocuments(ctx, bson.M{
		"_id":         bson.M{"$ne": id},
		"owner_id":    uid,
		"purchase_id": batch.PurchaseID,
		"is_deleted":  false,
	})

	if hasPurchase {
		if otherCount == 0 {
			if purchase.AccountID != nil && purchase.AccountType != "" && purchase.TotalOriginalAmount.Decimal.IsPositive() {
				if _, err := h.ledger.AdjustAccountBalance(ctx, uid, purchase.AccountType, *purchase.AccountID, purchase.TotalOriginalAmount.Decimal, purchase.OriginalCurrency); err != nil {
					c.JSON(http.StatusBadRequest, gin.H{"error": "failed to restore wallet balance: " + err.Error()})
					return
				}
			}
			_, _ = h.db.Collection(db.ColProductPurchases).UpdateOne(ctx, bson.M{"_id": purchase.ID}, bson.M{
				"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid},
			})
			_ = h.ledger.ReverseByReference(ctx, "product_purchase", purchase.ID, uid, "Inventory item deleted")
		} else {
			var removedItem *models.PurchaseItem
			remainingItems := make([]models.PurchaseItem, 0, len(purchase.Items))
			for _, it := range purchase.Items {
				if it.ItemID == batch.PurchaseItemID {
					copyIt := it
					removedItem = &copyIt
					continue
				}
				remainingItems = append(remainingItems, it)
			}
			if removedItem != nil {
				if purchase.AccountID != nil && purchase.AccountType != "" && removedItem.TotalPriceOriginal.Decimal.IsPositive() {
					if _, err := h.ledger.AdjustAccountBalance(ctx, uid, purchase.AccountType, *purchase.AccountID, removedItem.TotalPriceOriginal.Decimal, purchase.OriginalCurrency); err != nil {
						c.JSON(http.StatusBadRequest, gin.H{"error": "failed to restore wallet balance: " + err.Error()})
						return
					}
				}
				newTotalOrig := finance.RoundMoney(purchase.TotalOriginalAmount.Decimal.Sub(removedItem.TotalPriceOriginal.Decimal))
				if newTotalOrig.IsNegative() {
					newTotalOrig = decimal.Zero
				}
				newTotalETB := finance.RoundMoney(purchase.TotalCostETB.Decimal.Sub(removedItem.TotalCostETB.Decimal))
				if newTotalETB.IsNegative() {
					newTotalETB = decimal.Zero
				}
				_, _ = h.db.Collection(db.ColProductPurchases).UpdateOne(ctx, bson.M{"_id": purchase.ID}, bson.M{
					"$set": bson.M{
						"items":                 remainingItems,
						"total_original_amount": models.NewMoney(newTotalOrig),
						"total_cost_etb":        models.NewMoney(newTotalETB),
					},
				})
			}
		}
	}

	if _, err := h.db.Collection(db.ColInventory).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid, "updated_at": now},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to remove inventory item"})
		return
	}

	h.archiveOrphanProduct(ctx, uid, batch.ProductID, now)
	h.audit.Log(ctx, uid, uname, "DELETE", "inventory", id.Hex(), "Removed inventory item "+batch.ProductName, c.ClientIP(), batch, nil)
	c.JSON(http.StatusOK, gin.H{"message": "inventory item removed"})
}

// DeletePurchase soft-deletes a personal purchase receipt and all its inventory batches when none have sales or allocated costs.
func (h *InventoryHandler) DeletePurchase(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid purchase id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var purchase models.ProductPurchase
	if err := h.db.Collection(db.ColProductPurchases).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&purchase); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "purchase receipt not found"})
		return
	}

	cur, err := h.db.Collection(db.ColInventory).Find(ctx, bson.M{"owner_id": uid, "purchase_id": id, "is_deleted": false})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to inspect linked inventory"})
		return
	}
	var batches []models.InventoryBatch
	_ = cur.All(ctx, &batches)
	cur.Close(ctx)

	for _, b := range batches {
		if b.QuantitySold > 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete purchase receipt because \"" + b.ProductName + "\" already has recorded sales"})
			return
		}
		if b.AllocatedCostETB.Decimal.IsPositive() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete purchase receipt because \"" + b.ProductName + "\" already has allocated landed costs"})
			return
		}
	}

	if purchase.AccountID != nil && purchase.AccountType != "" && purchase.TotalOriginalAmount.Decimal.IsPositive() {
		if _, err := h.ledger.AdjustAccountBalance(ctx, uid, purchase.AccountType, *purchase.AccountID, purchase.TotalOriginalAmount.Decimal, purchase.OriginalCurrency); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "failed to restore wallet balance: " + err.Error()})
			return
		}
	}

	now := time.Now().UTC()
	_, _ = h.db.Collection(db.ColInventory).UpdateMany(ctx, bson.M{"owner_id": uid, "purchase_id": id, "is_deleted": false}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid, "updated_at": now},
	})
	if _, err := h.db.Collection(db.ColProductPurchases).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to remove purchase receipt"})
		return
	}

	for _, b := range batches {
		h.archiveOrphanProduct(ctx, uid, b.ProductID, now)
	}
	_ = h.ledger.ReverseByReference(ctx, "product_purchase", id, uid, "Purchase receipt deleted")
	h.audit.Log(ctx, uid, uname, "REVERSE", "product_purchase", id.Hex(), "Reversed and removed purchase receipt from "+purchase.SupplierName, c.ClientIP(), purchase, nil)
	c.JSON(http.StatusOK, gin.H{"message": "purchase receipt and linked inventory removed"})
}

type allocateExpenseRequest struct {
	ExpenseID     string                  `json:"expense_id" binding:"required"`
	Method        string                  `json:"method" binding:"required"` // equal | by_value | by_weight | manual
	InventoryIDs  []string                `json:"inventory_ids" binding:"required,min=1"`
	AmountETB     models.Money            `json:"amount_etb"` // optional partial allocation; defaults to remaining unallocated amount
	ManualAmounts map[string]models.Money `json:"manual_amounts"`
	Notes         string                  `json:"notes"`
}

// AllocateExpense capitalizes eligible expenses into personal inventory landed cost without double-allocating.
func (h *InventoryHandler) AllocateExpense(c *gin.Context) {
	var req allocateExpenseRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	expOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.ExpenseID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expense_id"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var exp models.Expense
	if err := h.db.Collection(db.ColExpenses).FindOne(ctx, bson.M{"_id": expOID, "owner_id": uid, "is_deleted": false}).Decode(&exp); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "expense not found"})
		return
	}
	if exp.ExpenseType == "package_service_expense" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "package service expenses cannot be allocated to personal inventory"})
		return
	}

	remaining := exp.AmountETB.Decimal.Sub(exp.AllocatedAmountETB.Decimal)
	if !remaining.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "this expense has already been fully allocated (cannot allocate twice)"})
		return
	}
	toAllocate := remaining
	if req.AmountETB.Decimal.IsPositive() {
		if req.AmountETB.Decimal.GreaterThan(remaining) {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("requested allocation (%s) exceeds remaining unallocated amount (%s)", req.AmountETB.StringFixed(2), remaining.StringFixed(2))})
			return
		}
		toAllocate = req.AmountETB.Decimal
	}

	invOIDs := make([]primitive.ObjectID, 0, len(req.InventoryIDs))
	for _, raw := range req.InventoryIDs {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(raw))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid inventory_id: " + raw})
			return
		}
		invOIDs = append(invOIDs, oid)
	}

	cur, err := h.db.Collection(db.ColInventory).Find(ctx, bson.M{"_id": bson.M{"$in": invOIDs}, "owner_id": uid, "is_deleted": false})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load target inventory"})
		return
	}
	defer cur.Close(ctx)

	var batches []models.InventoryBatch
	if err := cur.All(ctx, &batches); err != nil || len(batches) != len(invOIDs) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "one or more target inventory items not found"})
		return
	}

	inputs := make([]finance.AllocationItemInput, 0, len(batches))
	batchMap := make(map[string]models.InventoryBatch, len(batches))
	for _, b := range batches {
		idStr := b.ID.Hex()
		batchMap[idStr] = b
		inputs = append(inputs, finance.AllocationItemInput{
			ID:              idStr,
			PurchaseCostETB: b.PurchaseCostETB.Decimal,
			WeightKg:        b.WeightKg.Decimal,
		})
	}
	manualDec := map[string]decimal.Decimal{}
	for k, v := range req.ManualAmounts {
		manualDec[k] = v.Decimal
	}

	shares, err := finance.AllocateExpense(toAllocate, req.Method, inputs, manualDec)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	now := time.Now().UTC()
	newAllocatedTotal := finance.RoundMoney(exp.AllocatedAmountETB.Decimal.Add(toAllocate))
	// Atomic guard against concurrent double-allocation
	res, err := h.db.Collection(db.ColExpenses).UpdateOne(ctx, bson.M{
		"_id":                  expOID,
		"allocated_amount_etb": exp.AllocatedAmountETB,
	}, bson.M{
		"$set": bson.M{"allocated_amount_etb": models.NewMoney(newAllocatedTotal), "updated_at": now},
	})
	if err != nil || res.MatchedCount == 0 {
		c.JSON(http.StatusConflict, gin.H{"error": "expense allocation conflict; please retry"})
		return
	}

	targets := make([]models.AllocationTarget, 0, len(shares))
	for idStr, share := range shares {
		b := batchMap[idStr]
		newAlloc := finance.RoundMoney(b.AllocatedCostETB.Decimal.Add(share))
		newLanded, _ := finance.CalculateLandedUnitCost(b.PurchaseCostETB.Decimal, newAlloc, b.QuantityPurchased)
		_, _ = h.db.Collection(db.ColInventory).UpdateOne(ctx, bson.M{"_id": b.ID}, bson.M{
			"$set": bson.M{
				"allocated_cost_etb":   models.NewMoney(newAlloc),
				"landed_unit_cost_etb": models.NewExactRate(newLanded),
				"updated_at":           now,
			},
		})
		targets = append(targets, models.AllocationTarget{
			InventoryID:  b.ID,
			AllocatedETB: models.NewMoney(share),
		})
	}

	tripID := batches[0].TripID
	if exp.TripID != nil {
		tripID = *exp.TripID
	}
	allocDoc := models.ExpenseAllocation{
		ID:                primitive.NewObjectID(),
		OwnerID:           uid,
		ExpenseID:         expOID,
		TripID:            tripID,
		Method:            strings.ToLower(strings.TrimSpace(req.Method)),
		TotalAllocatedETB: models.NewMoney(finance.RoundMoney(toAllocate)),
		Allocations:       targets,
		Notes:             strings.TrimSpace(req.Notes),
		IsReversed:        false,
		CreatedBy:         uid,
		CreatedAt:         now,
	}
	_, _ = h.db.Collection(db.ColExpenseAllocations).InsertOne(ctx, allocDoc)

	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "expense_capitalization",
		BusinessActivity: "personal_product",
		TripID:           &tripID,
		ReferenceType:    "expense_allocation",
		ReferenceID:      allocDoc.ID,
		DebitAccount:     "Inventory Asset (Landed Cost)",
		CreditAccount:    "Expense Reclassification: " + exp.Title,
		OriginalAmount:   allocDoc.TotalAllocatedETB,
		OriginalCurrency: "ETB",
		ExchangeRate:     models.NewExactRate(decimal.NewFromInt(1)),
		AmountETB:        allocDoc.TotalAllocatedETB,
		Description:      fmt.Sprintf("Capitalized %s (%s) into %d inventory batch(es)", exp.Title, allocDoc.Method, len(targets)),
		OccurredAt:       now,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "expense_allocation", allocDoc.ID.Hex(), "Allocated "+allocDoc.TotalAllocatedETB.StringFixed(2)+" ETB from "+exp.Title, c.ClientIP(), nil, allocDoc)
	c.JSON(http.StatusCreated, gin.H{"allocation": allocDoc})
}

// ListAllocations returns past expense capitalizations.
func (h *InventoryHandler) ListAllocations(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	cur, err := h.db.Collection(db.ColExpenseAllocations).Find(ctx, bson.M{"owner_id": uid, "is_reversed": false}, options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list allocations"})
		return
	}
	defer cur.Close(ctx)

	var list []models.ExpenseAllocation
	_ = cur.All(ctx, &list)
	if list == nil {
		list = []models.ExpenseAllocation{}
	}
	c.JSON(http.StatusOK, gin.H{"allocations": list})
}
