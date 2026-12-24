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
)

// CustomerHandler manages the customer database and customer statements.
type CustomerHandler struct {
	db    *mongo.Database
	cfg   *config.Config
	audit *services.AuditService
}

// NewCustomerHandler constructs a CustomerHandler.
func NewCustomerHandler(database *mongo.Database, cfg *config.Config, audit *services.AuditService) *CustomerHandler {
	return &CustomerHandler{db: database, cfg: cfg, audit: audit}
}

type customerWebsiteUserRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
	Role     string `json:"role"`
}

type customerRequest struct {
	FullName               string                      `json:"full_name" binding:"required"`
	PhoneNumber            string                      `json:"phone_number" binding:"required"`
	AlternativePhoneNumber string                      `json:"alternative_phone_number"`
	Email                  string                      `json:"email"`
	DeliveryAddress        string                      `json:"delivery_address"`
	Location               string                      `json:"location"`
	Notes                  string                      `json:"notes"`
	SenderAccountID        string                      `json:"sender_account_id"`
	ClearWebsiteUser       bool                        `json:"clear_website_user"`
	WebsiteUser            *customerWebsiteUserRequest `json:"website_user"`
}

// ListCustomers returns all customers enriched with package counts, charges, payments, and outstanding balances.
func (h *CustomerHandler) ListCustomers(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid, "is_deleted": false}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		filter["$or"] = []bson.M{
			{"full_name": bson.M{"$regex": q, "$options": "i"}},
			{"phone_number": bson.M{"$regex": q, "$options": "i"}},
			{"alternative_phone_number": bson.M{"$regex": q, "$options": "i"}},
		}
	}

	cur, err := h.db.Collection(db.ColCustomers).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "full_name", Value: 1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list customers"})
		return
	}
	defer cur.Close(ctx)

	var customers []models.Customer
	if err := cur.All(ctx, &customers); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode customers"})
		return
	}

	// Preload packages and payments to compute balances in O(N) without N+1 queries.
	pkgByCustomer := map[primitive.ObjectID][]models.Package{}
	if pCur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}); err == nil {
		var pkgs []models.Package
		_ = pCur.All(ctx, &pkgs)
		pCur.Close(ctx)
		for _, p := range pkgs {
			pkgByCustomer[p.CustomerID] = append(pkgByCustomer[p.CustomerID], p)
		}
	}

	payByCustomer := map[primitive.ObjectID]decimal.Decimal{}
	if payCur, err := h.db.Collection(db.ColPayments).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}); err == nil {
		var pays []models.Payment
		_ = payCur.All(ctx, &pays)
		payCur.Close(ctx)
		for _, pay := range pays {
			payByCustomer[pay.CustomerID] = payByCustomer[pay.CustomerID].Add(pay.AmountETB.Decimal)
		}
	}

	result := make([]models.CustomerWithBalances, 0, len(customers))
	for _, cust := range customers {
		result = append(result, buildCustomerBalances(cust, pkgByCustomer[cust.ID], payByCustomer[cust.ID]))
	}
	c.JSON(http.StatusOK, gin.H{"customers": result})
}

// GetCustomerStatement returns full customer profile, package history, payment history, and statement totals.
func (h *CustomerHandler) GetCustomerStatement(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	var cust models.Customer
	if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&cust); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return
	}

	var pkgs []models.Package
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"owner_id": uid, "customer_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "collection_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &pkgs)
		cur.Close(ctx)
	}
	if pkgs == nil {
		pkgs = []models.Package{}
	}

	var pays []models.Payment
	if cur, err := h.db.Collection(db.ColPayments).Find(ctx, bson.M{"owner_id": uid, "customer_id": id, "is_deleted": false}, options.Find().SetSort(bson.D{{Key: "payment_date", Value: -1}})); err == nil {
		_ = cur.All(ctx, &pays)
		cur.Close(ctx)
	}
	if pays == nil {
		pays = []models.Payment{}
	}

	paidTotal := decimal.Zero
	for _, p := range pays {
		paidTotal = paidTotal.Add(p.AmountETB.Decimal)
	}
	profile := buildCustomerBalances(cust, pkgs, paidTotal)

	c.JSON(http.StatusOK, gin.H{
		"customer": profile,
		"packages": pkgs,
		"payments": pays,
	})
}

func (h *CustomerHandler) resolveOrCreateWebsiteUser(
	ctx context.Context,
	actorUID primitive.ObjectID,
	actorUsername string,
	clientIP string,
	req customerRequest,
	existingSenderID *primitive.ObjectID,
) (*primitive.ObjectID, *models.User, string, int, string) {
	emailNorm := strings.ToLower(strings.TrimSpace(req.Email))
	if req.WebsiteUser != nil {
		uEmail := strings.ToLower(strings.TrimSpace(req.WebsiteUser.Email))
		if uEmail == "" {
			uEmail = emailNorm
		}
		role := strings.TrimSpace(req.WebsiteUser.Role)
		if role == "" {
			role = "package_sender"
		}
		jwtSecret := ""
		if h.cfg != nil {
			jwtSecret = h.cfg.JWTSecret
		}
		newUser, status, errMsg := createPortalUser(
			ctx,
			h.db,
			jwtSecret,
			req.WebsiteUser.Username,
			uEmail,
			req.PhoneNumber,
			req.FullName,
			req.WebsiteUser.Password,
			role,
		)
		if errMsg != "" {
			return nil, nil, emailNorm, status, errMsg
		}
		h.audit.Log(ctx, actorUID, actorUsername, "CREATE", "user", newUser.ID.Hex(), "Created website user "+newUser.Username+" via customer form", clientIP, nil, newUser)
		if emailNorm == "" {
			emailNorm = newUser.Email
		}
		idCopy := newUser.ID
		return &idCopy, &newUser, emailNorm, http.StatusCreated, ""
	}

	if req.ClearWebsiteUser {
		return nil, nil, emailNorm, http.StatusOK, ""
	}

	matched := resolveSenderAccountFields(
		ctx,
		h.db,
		actorUID,
		req.SenderAccountID,
		emailNorm,
		req.PhoneNumber,
		req.AlternativePhoneNumber,
		existingSenderID,
	)
	if matched != nil {
		if emailNorm == "" && matched.Email != "" {
			emailNorm = strings.ToLower(strings.TrimSpace(matched.Email))
		}
		idCopy := matched.ID
		return &idCopy, nil, emailNorm, http.StatusOK, ""
	}
	return existingSenderID, nil, emailNorm, http.StatusOK, ""
}

// CreateCustomer adds a new customer to the database.
func (h *CustomerHandler) CreateCustomer(c *gin.Context) {
	var req customerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	uid, uname := middleware.CurrentUser(c)
	if middleware.CurrentUserRole(c) == "package_sender" && req.WebsiteUser != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "senders cannot create website user accounts"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	senderAccountID, createdUser, resolvedEmail, status, errMsg := h.resolveOrCreateWebsiteUser(ctx, uid, uname, c.ClientIP(), req, nil)
	if errMsg != "" {
		c.JSON(status, gin.H{"error": errMsg})
		return
	}

	now := time.Now().UTC()
	cust := models.Customer{
		ID:                     primitive.NewObjectID(),
		OwnerID:                uid,
		SenderAccountID:        senderAccountID,
		FullName:               strings.TrimSpace(req.FullName),
		PhoneNumber:            strings.TrimSpace(req.PhoneNumber),
		AlternativePhoneNumber: strings.TrimSpace(req.AlternativePhoneNumber),
		Email:                  resolvedEmail,
		DeliveryAddress:        strings.TrimSpace(req.DeliveryAddress),
		Location:               strings.TrimSpace(req.Location),
		Notes:                  strings.TrimSpace(req.Notes),
		IsDeleted:              false,
		CreatedAt:              now,
		UpdatedAt:              now,
	}

	if _, err := h.db.Collection(db.ColCustomers).InsertOne(ctx, cust); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create customer"})
		return
	}
	h.audit.Log(ctx, uid, uname, "CREATE", "customer", cust.ID.Hex(), "Created customer "+cust.FullName, c.ClientIP(), nil, cust)
	resp := gin.H{"customer": buildCustomerBalances(cust, nil, decimal.Zero)}
	if createdUser != nil {
		resp["website_user"] = createdUser
	}
	c.JSON(http.StatusCreated, resp)
}

// UpdateCustomer edits an existing customer profile.
func (h *CustomerHandler) UpdateCustomer(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer id"})
		return
	}
	var req customerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	if middleware.CurrentUserRole(c) == "package_sender" && req.WebsiteUser != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": "senders cannot create website user accounts"})
		return
	}
	var existing models.Customer
	if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return
	}

	senderAccountID, createdUser, resolvedEmail, status, errMsg := h.resolveOrCreateWebsiteUser(ctx, uid, uname, c.ClientIP(), req, existing.SenderAccountID)
	if errMsg != "" {
		c.JSON(status, gin.H{"error": errMsg})
		return
	}

	setFields := bson.M{
		"full_name":                strings.TrimSpace(req.FullName),
		"phone_number":             strings.TrimSpace(req.PhoneNumber),
		"alternative_phone_number": strings.TrimSpace(req.AlternativePhoneNumber),
		"email":                    resolvedEmail,
		"delivery_address":         strings.TrimSpace(req.DeliveryAddress),
		"location":                 strings.TrimSpace(req.Location),
		"notes":                    strings.TrimSpace(req.Notes),
		"updated_at":               time.Now().UTC(),
	}
	updateDoc := bson.M{"$set": setFields}
	if senderAccountID != nil {
		setFields["sender_account_id"] = *senderAccountID
	} else if req.ClearWebsiteUser {
		updateDoc["$unset"] = bson.M{"sender_account_id": ""}
	}

	res, err := h.db.Collection(db.ColCustomers).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}, updateDoc)
	if err != nil || res.MatchedCount == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return
	}
	if senderAccountID != nil {
		_, _ = h.db.Collection(db.ColPackages).UpdateMany(
			ctx,
			bson.M{"customer_id": id, "owner_id": uid, "is_deleted": false},
			bson.M{"$set": bson.M{"sender_account_id": *senderAccountID, "updated_at": time.Now().UTC()}},
		)
	} else if req.ClearWebsiteUser {
		_, _ = h.db.Collection(db.ColPackages).UpdateMany(
			ctx,
			bson.M{"customer_id": id, "owner_id": uid, "is_deleted": false},
			bson.M{"$unset": bson.M{"sender_account_id": ""}, "$set": bson.M{"updated_at": time.Now().UTC()}},
		)
	}
	var updated models.Customer
	_ = h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	resp := gin.H{"customer": updated}
	if createdUser != nil {
		resp["website_user"] = createdUser
	}
	c.JSON(http.StatusOK, resp)
}

func buildCustomerBalances(cust models.Customer, pkgs []models.Package, paidTotal decimal.Decimal) models.CustomerWithBalances {
	var pkgCount, deliveredCount int64
	earnedOwed := decimal.Zero
	totalAgreed := decimal.Zero
	for _, p := range pkgs {
		if p.Status == models.PkgStatusCancelled {
			continue
		}
		pkgCount++
		totalAgreed = totalAgreed.Add(p.AgreedTotalETB.Decimal)
		if p.Status == models.PkgStatusDelivered {
			deliveredCount++
			earnedOwed = earnedOwed.Add(p.AgreedTotalETB.Decimal)
		}
	}

	diff := earnedOwed.Sub(paidTotal)
	outstanding := decimal.Zero
	advance := decimal.Zero
	if diff.IsPositive() {
		outstanding = diff
	} else if diff.IsNegative() {
		advance = diff.Abs()
	}

	return models.CustomerWithBalances{
		Customer:           cust,
		PackageCount:       pkgCount,
		DeliveredCount:     deliveredCount,
		TotalAmountOwedETB: models.NewMoney(finance.RoundMoney(earnedOwed)),
		TotalAgreedETB:     models.NewMoney(finance.RoundMoney(totalAgreed)),
		TotalAmountPaidETB: models.NewMoney(finance.RoundMoney(paidTotal)),
		OutstandingBalance: models.NewMoney(finance.RoundMoney(outstanding)),
		AdvanceDepositETB:  models.NewMoney(finance.RoundMoney(advance)),
	}
}
