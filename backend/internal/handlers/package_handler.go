package handlers

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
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

// PackageHandler manages Dubai package collection, delivery (single/batch), and customer payments.
type PackageHandler struct {
	db     *mongo.Database
	ledger *services.LedgerService
	audit  *services.AuditService
}

// NewPackageHandler constructs a PackageHandler.
func NewPackageHandler(database *mongo.Database, ledger *services.LedgerService, audit *services.AuditService) *PackageHandler {
	return &PackageHandler{db: database, ledger: ledger, audit: audit}
}

func isValidPackageStatus(s string) bool {
	switch s {
	case models.PkgStatusPendingApproval,
		models.PkgStatusCollected,
		models.PkgStatusInTransit,
		models.PkgStatusArrived,
		models.PkgStatusReady,
		models.PkgStatusDelivered,
		models.PkgStatusCancelled:
		return true
	default:
		return false
	}
}

func digitsOnly(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func phonesMatch(a, b string) bool {
	ta := strings.TrimSpace(a)
	tb := strings.TrimSpace(b)
	if ta == "" || tb == "" {
		return false
	}
	if ta == tb {
		return true
	}
	da := digitsOnly(ta)
	db := digitsOnly(tb)
	if da == "" || db == "" {
		return false
	}
	if da == db {
		return true
	}
	// Compare local 9-digit suffix when one uses +251 / +971 and the other uses leading 0
	if len(da) >= 9 && len(db) >= 9 {
		return da[len(da)-9:] == db[len(db)-9:]
	}
	return false
}

func (h *PackageHandler) enrichPackagesWithTrips(ctx context.Context, pkgs []models.Package) {
	if len(pkgs) == 0 {
		return
	}
	idSet := map[primitive.ObjectID]struct{}{}
	ids := make([]primitive.ObjectID, 0, len(pkgs))
	for _, p := range pkgs {
		if _, ok := idSet[p.TripID]; !ok {
			idSet[p.TripID] = struct{}{}
			ids = append(ids, p.TripID)
		}
	}
	cur, err := h.db.Collection(db.ColTrips).Find(ctx, bson.M{"_id": bson.M{"$in": ids}})
	if err != nil {
		return
	}
	defer cur.Close(ctx)
	var trips []models.Trip
	if err := cur.All(ctx, &trips); err != nil {
		return
	}
	byID := make(map[primitive.ObjectID]models.Trip, len(trips))
	for _, t := range trips {
		byID[t.ID] = t
	}
	for i := range pkgs {
		if t, ok := byID[pkgs[i].TripID]; ok {
			pkgs[i].TripCode = t.TripCode
			pkgs[i].TripName = t.Name
		}
	}
}

func (h *PackageHandler) resolveSenderAccount(
	ctx context.Context,
	pickerUID primitive.ObjectID,
	explicitIdent string,
	senderEmail string,
	cust models.Customer,
) *models.User {
	emailCandidate := strings.ToLower(strings.TrimSpace(senderEmail))
	if emailCandidate == "" {
		emailCandidate = strings.ToLower(strings.TrimSpace(cust.Email))
	}
	return resolveSenderAccountFields(
		ctx,
		h.db,
		pickerUID,
		explicitIdent,
		emailCandidate,
		cust.PhoneNumber,
		cust.AlternativePhoneNumber,
		cust.SenderAccountID,
	)
}

func resolveSenderAccountFields(
	ctx context.Context,
	database *mongo.Database,
	actorUID primitive.ObjectID,
	explicitIdent string,
	emailCandidate string,
	phone string,
	altPhone string,
	linkedID *primitive.ObjectID,
) *models.User {
	// 1. Explicit sender_account_id (ObjectID hex, username, email, or phone)
	ident := strings.TrimSpace(explicitIdent)
	if ident != "" {
		var u models.User
		if oid, err := primitive.ObjectIDFromHex(ident); err == nil {
			if err := database.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": oid, "is_active": true}).Decode(&u); err == nil && u.ID != actorUID {
				return &u
			}
		}
		if err := database.Collection(db.ColUsers).FindOne(ctx, bson.M{
			"$or": []bson.M{
				{"username": ident},
				{"email": strings.ToLower(ident)},
				{"phone_number": ident},
			},
			"is_active": true,
		}).Decode(&u); err == nil && u.ID != actorUID {
			return &u
		}
	}

	// 2. Customer already linked to a sender account
	if linkedID != nil && *linkedID != actorUID {
		var u models.User
		if err := database.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": *linkedID, "is_active": true}).Decode(&u); err == nil {
			return &u
		}
	}

	// 3. Match by email or phone number across registered active users (preferring package_sender role)
	emailNorm := strings.ToLower(strings.TrimSpace(emailCandidate))
	cur, err := database.Collection(db.ColUsers).Find(ctx, bson.M{"is_active": true, "_id": bson.M{"$ne": actorUID}})
	if err != nil {
		return nil
	}
	defer cur.Close(ctx)

	var users []models.User
	if err := cur.All(ctx, &users); err != nil {
		return nil
	}

	var fallbackMatch *models.User
	for i := range users {
		u := &users[i]
		matched := false
		if emailNorm != "" && strings.EqualFold(strings.TrimSpace(u.Email), emailNorm) {
			matched = true
		}
		if !matched && (phonesMatch(u.PhoneNumber, phone) || phonesMatch(u.PhoneNumber, altPhone)) {
			matched = true
		}
		if !matched && ident != "" && phonesMatch(u.PhoneNumber, ident) {
			matched = true
		}
		if matched {
			if u.Role == "package_sender" {
				return u
			}
			if fallbackMatch == nil {
				fallbackMatch = u
			}
		}
	}
	return fallbackMatch
}

func (h *PackageHandler) linkedCustomerIDsForSender(ctx context.Context, uid primitive.ObjectID) []primitive.ObjectID {
	cur, err := h.db.Collection(db.ColCustomers).Find(ctx, bson.M{
		"sender_account_id": uid,
		"is_deleted":        false,
	})
	if err != nil {
		return nil
	}
	defer cur.Close(ctx)
	var rows []struct {
		ID primitive.ObjectID `bson:"_id"`
	}
	_ = cur.All(ctx, &rows)
	out := make([]primitive.ObjectID, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.ID)
	}
	return out
}

func (h *PackageHandler) linkedPackageIDsForSender(ctx context.Context, uid primitive.ObjectID, custIDs []primitive.ObjectID) []primitive.ObjectID {
	orClauses := []bson.M{
		{"sender_account_id": uid},
	}
	if len(custIDs) > 0 {
		orClauses = append(orClauses, bson.M{"customer_id": bson.M{"$in": custIDs}})
	}
	cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{
		"$or":        orClauses,
		"is_deleted": false,
	})
	if err != nil {
		return nil
	}
	defer cur.Close(ctx)
	var rows []struct {
		ID primitive.ObjectID `bson:"_id"`
	}
	_ = cur.All(ctx, &rows)
	out := make([]primitive.ObjectID, 0, len(rows))
	for _, r := range rows {
		out = append(out, r.ID)
	}
	return out
}

func (h *PackageHandler) findMatchingSenderCustomer(ctx context.Context, ownerID, senderUID primitive.ObjectID, phone string) *models.Customer {
	cur, err := h.db.Collection(db.ColCustomers).Find(ctx, bson.M{
		"owner_id":          ownerID,
		"sender_account_id": senderUID,
		"is_deleted":        false,
	})
	if err != nil {
		return nil
	}
	defer cur.Close(ctx)
	var list []models.Customer
	if err := cur.All(ctx, &list); err != nil || len(list) == 0 {
		return nil
	}
	cleanPhone := strings.TrimSpace(phone)
	for i := range list {
		if cleanPhone == "" || phonesMatch(list[i].PhoneNumber, cleanPhone) || strings.EqualFold(strings.TrimSpace(list[i].PhoneNumber), cleanPhone) {
			return &list[i]
		}
	}
	return nil
}

func (h *PackageHandler) nextUniquePackageCode(ctx context.Context, ownerID primitive.ObjectID, year int, seq int64) (string, int64) {
	for {
		seq++
		candidate := fmt.Sprintf("PKG-%d-%04d", year, seq)
		cnt, err := h.db.Collection(db.ColPackages).CountDocuments(ctx, bson.M{
			"owner_id":     ownerID,
			"package_code": candidate,
		})
		if err == nil && cnt == 0 {
			return candidate, seq
		}
	}
}

// ListPackages lists customer packages (owned by picker/workspace OR linked to signed-in sender) with filters.
func (h *PackageHandler) ListPackages(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	orClauses := []bson.M{
		{"owner_id": uid},
		{"sender_account_id": uid},
	}
	if custIDs := h.linkedCustomerIDsForSender(ctx, uid); len(custIDs) > 0 {
		orClauses = append(orClauses, bson.M{"customer_id": bson.M{"$in": custIDs}})
	}
	scope := bson.M{
		"$or":        orClauses,
		"is_deleted": false,
	}
	clauses := []bson.M{scope}

	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		clauses = append(clauses, bson.M{"trip_id": oid})
	}
	if cid := strings.TrimSpace(c.Query("customer_id")); cid != "" {
		oid, err := primitive.ObjectIDFromHex(cid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer_id"})
			return
		}
		clauses = append(clauses, bson.M{"customer_id": oid})
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		clauses = append(clauses, bson.M{"status": status})
	}
	if approvalStatus := strings.TrimSpace(c.Query("approval_status")); approvalStatus != "" {
		clauses = append(clauses, bson.M{"approval_status": approvalStatus})
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		clauses = append(clauses, bson.M{
			"$or": []bson.M{
				{"package_code": bson.M{"$regex": q, "$options": "i"}},
				{"customer_name": bson.M{"$regex": q, "$options": "i"}},
				{"customer_phone": bson.M{"$regex": q, "$options": "i"}},
				{"item_name": bson.M{"$regex": q, "$options": "i"}},
			},
		})
	}

	filter := bson.M{"$and": clauses}
	cur, err := h.db.Collection(db.ColPackages).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "collection_date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list packages"})
		return
	}
	defer cur.Close(ctx)

	var pkgs []models.Package
	if err := cur.All(ctx, &pkgs); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode packages"})
		return
	}
	if pkgs == nil {
		pkgs = []models.Package{}
	}
	h.enrichPackagesWithTrips(ctx, pkgs)
	c.JSON(http.StatusOK, gin.H{"packages": pkgs})
}

type senderSuggestion struct {
	ID          string `json:"id"`
	Username    string `json:"username"`
	FullName    string `json:"full_name"`
	Email       string `json:"email"`
	PhoneNumber string `json:"phone_number,omitempty"`
	Role        string `json:"role"`
}

// SuggestSenders returns active registered sender accounts (or package_picker accounts when requested by a sender) matching a name, username, email, or phone query.
func (h *PackageHandler) SuggestSenders(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	callerRole := middleware.CurrentUserRole(c)
	targetRole := strings.TrimSpace(c.Query("role"))
	q := strings.TrimSpace(c.Query("q"))

	roleFilter := any(bson.M{"$in": []string{"package_sender", "user"}})
	if callerRole == "package_sender" || targetRole == "package_picker" {
		roleFilter = "package_picker"
	}

	filter := bson.M{
		"_id":       bson.M{"$ne": uid},
		"is_active": true,
		"role":      roleFilter,
	}
	if q != "" {
		safeQ := regexp.QuoteMeta(q)
		filter["$or"] = []bson.M{
			{"full_name": bson.M{"$regex": safeQ, "$options": "i"}},
			{"username": bson.M{"$regex": safeQ, "$options": "i"}},
			{"email": bson.M{"$regex": safeQ, "$options": "i"}},
			{"phone_number": bson.M{"$regex": safeQ, "$options": "i"}},
		}
	}

	cur, err := h.db.Collection(db.ColUsers).Find(
		ctx,
		filter,
		options.Find().SetSort(bson.D{{Key: "full_name", Value: 1}}).SetLimit(12),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to search senders"})
		return
	}
	defer cur.Close(ctx)

	var users []models.User
	if err := cur.All(ctx, &users); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode senders"})
		return
	}

	out := make([]senderSuggestion, 0, len(users))
	// Put package_sender accounts first
	for _, u := range users {
		if u.Role == "package_sender" {
			out = append(out, senderSuggestion{
				ID:          u.ID.Hex(),
				Username:    u.Username,
				FullName:    u.FullName,
				Email:       u.Email,
				PhoneNumber: u.PhoneNumber,
				Role:        u.Role,
			})
		}
	}
	for _, u := range users {
		if u.Role != "package_sender" {
			out = append(out, senderSuggestion{
				ID:          u.ID.Hex(),
				Username:    u.Username,
				FullName:    u.FullName,
				Email:       u.Email,
				PhoneNumber: u.PhoneNumber,
				Role:        u.Role,
			})
		}
	}
	c.JSON(http.StatusOK, gin.H{"senders": out})
}

type createPackageItemInput struct {
	PackageCode   string           `json:"package_code"`
	ItemName      string           `json:"item_name"`
	Description   string           `json:"description"`
	Photos        []string         `json:"photos"`
	WeightKg      models.ExactRate `json:"weight_kg"`
	PricingMethod string           `json:"pricing_method"` // per_kg | fixed
	PricePerKg    models.Money     `json:"price_per_kg"`
	FixedPrice    models.Money     `json:"fixed_price"`
	Notes         string           `json:"notes"`
}

type createPackageRequest struct {
	PackageCode              string                   `json:"package_code"`
	CustomerID               string                   `json:"customer_id"`
	NewCustomer              *customerRequest         `json:"new_customer"`
	SenderAccountID          string                   `json:"sender_account_id"`
	SenderEmail              string                   `json:"sender_email"`
	TripID                   string                   `json:"trip_id" binding:"required"`
	ItemName                 string                   `json:"item_name"`
	Description              string                   `json:"description"`
	Photos                   []string                 `json:"photos"`
	WeightKg                 models.ExactRate         `json:"weight_kg"`
	PricingMethod            string                   `json:"pricing_method"` // per_kg | fixed
	PricePerKg               models.Money             `json:"price_per_kg"`
	FixedPrice               models.Money             `json:"fixed_price"`
	Items                    []createPackageItemInput `json:"items"`
	Currency                 string                   `json:"currency"`
	ExchangeRate             models.ExactRate         `json:"exchange_rate"`
	CollectionLocationDubai  string                   `json:"collection_location_dubai"`
	DeliveryLocationEthiopia string                   `json:"delivery_location_ethiopia"`
	CollectionDate           string                   `json:"collection_date" binding:"required"`
	ExpectedDeliveryDate     string                   `json:"expected_delivery_date"`
	Notes                    string                   `json:"notes"`
	RecordCollectorExpense   bool                     `json:"record_collector_expense"`
	CollectorAccountType     string                   `json:"collector_account_type"`
	CollectorAccountID       string                   `json:"collector_account_id"`
	CollectorPaymentMethod   string                   `json:"collector_payment_method"`
	CollectorAmount          models.Money             `json:"collector_amount"`
}

// CreatePackage records one or more packages collected in Dubai under a single customer (existing or inline).
func (h *PackageHandler) CreatePackage(c *gin.Context) {
	var req createPackageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	tripOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
		return
	}
	colDate, err := parseFlexibleDate(req.CollectionDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid collection_date"})
		return
	}
	var expDate *time.Time
	if strings.TrimSpace(req.ExpectedDeliveryDate) != "" {
		parsed, err := parseFlexibleDate(req.ExpectedDeliveryDate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expected_delivery_date"})
			return
		}
		expDate = &parsed
	}

	rawItems := req.Items
	if len(rawItems) == 0 {
		rawItems = []createPackageItemInput{
			{
				PackageCode:   req.PackageCode,
				ItemName:      req.ItemName,
				Description:   req.Description,
				Photos:        req.Photos,
				WeightKg:      req.WeightKg,
				PricingMethod: req.PricingMethod,
				PricePerKg:    req.PricePerKg,
				FixedPrice:    req.FixedPrice,
				Notes:         req.Notes,
			},
		}
	}

	type preparedItem struct {
		input         createPackageItemInput
		totalOriginal decimal.Decimal
	}
	prepared := make([]preparedItem, 0, len(rawItems))
	for i, item := range rawItems {
		if strings.TrimSpace(item.ItemName) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("product #%d item_name is required", i+1)})
			return
		}
		if strings.TrimSpace(item.PricingMethod) == "" {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("product #%d pricing_method is required", i+1)})
			return
		}
		totalOriginal, err := finance.CalculatePackageTotal(item.PricingMethod, item.WeightKg.Decimal, item.PricePerKg.Decimal, item.FixedPrice.Decimal)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("product #%d: %s", i+1, err.Error())})
			return
		}
		prepared = append(prepared, preparedItem{input: item, totalOriginal: totalOriginal})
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
	role := middleware.CurrentUserRole(c)
	if req.CollectorAmount.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "collector_amount cannot be negative"})
		return
	}
	// Verify trip exists (senders can request pickups on any active/upcoming trip)
	var trip models.Trip
	tripFilter := bson.M{"_id": tripOID, "is_deleted": false}
	if role != "package_sender" {
		tripFilter["owner_id"] = uid
	}
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, tripFilter).Decode(&trip); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	if role == "package_sender" && trip.OwnerID != uid && trip.Status == models.TripStatusCompleted {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot request pickup on a completed trip"})
		return
	}

	targetOwnerID := uid
	if role == "package_sender" && !trip.OwnerID.IsZero() {
		targetOwnerID = trip.OwnerID
	}

	// Resolve existing customer or create inline once for all products in this collection
	var cust models.Customer
	if strings.TrimSpace(req.CustomerID) != "" {
		cid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.CustomerID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer_id"})
			return
		}
		custFilter := bson.M{"_id": cid, "owner_id": targetOwnerID, "is_deleted": false}
		if role == "package_sender" {
			custFilter = bson.M{
				"_id": cid,
				"$or": []bson.M{
					{"owner_id": targetOwnerID},
					{"owner_id": uid},
					{"sender_account_id": uid},
				},
				"is_deleted": false,
			}
		}
		if err := h.db.Collection(db.ColCustomers).FindOne(ctx, custFilter).Decode(&cust); err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
			return
		}
		if role == "package_sender" && cust.OwnerID != targetOwnerID {
			if existingCust := h.findMatchingSenderCustomer(ctx, targetOwnerID, uid, cust.PhoneNumber); existingCust != nil {
				cust = *existingCust
			} else {
				now := time.Now().UTC()
				senderCopy := uid
				cust.ID = primitive.NewObjectID()
				cust.OwnerID = targetOwnerID
				cust.SenderAccountID = &senderCopy
				cust.CreatedAt = now
				cust.UpdatedAt = now
				if _, err := h.db.Collection(db.ColCustomers).InsertOne(ctx, cust); err != nil {
					c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create inline customer"})
					return
				}
			}
		}
	} else if req.NewCustomer != nil {
		if role == "package_sender" {
			if existingCust := h.findMatchingSenderCustomer(ctx, targetOwnerID, uid, req.NewCustomer.PhoneNumber); existingCust != nil {
				cust = *existingCust
			}
		}
		if cust.ID.IsZero() {
			now := time.Now().UTC()
			var senderCopy *primitive.ObjectID
			if role == "package_sender" {
				idCopy := uid
				senderCopy = &idCopy
			}
			cust = models.Customer{
				ID:                     primitive.NewObjectID(),
				OwnerID:                targetOwnerID,
				SenderAccountID:        senderCopy,
				FullName:               strings.TrimSpace(req.NewCustomer.FullName),
				PhoneNumber:            strings.TrimSpace(req.NewCustomer.PhoneNumber),
				AlternativePhoneNumber: strings.TrimSpace(req.NewCustomer.AlternativePhoneNumber),
				Email:                  strings.ToLower(strings.TrimSpace(req.NewCustomer.Email)),
				DeliveryAddress:        strings.TrimSpace(req.NewCustomer.DeliveryAddress),
				Location:               strings.TrimSpace(req.NewCustomer.Location),
				Notes:                  strings.TrimSpace(req.NewCustomer.Notes),
				IsDeleted:              false,
				CreatedAt:              now,
				UpdatedAt:              now,
			}
			if _, err := h.db.Collection(db.ColCustomers).InsertOne(ctx, cust); err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create inline customer"})
				return
			}
		}
	} else {
		c.JSON(http.StatusBadRequest, gin.H{"error": "either customer_id or new_customer is required"})
		return
	}

	// Match registered sender account (by account ID, email, or phone) to link to sender portal.
	// Packages start as Collected in Dubai and await sender receipt confirmation upon delivery.
	var senderOID *primitive.ObjectID
	approvalStatus := models.ApprovalNotRequired
	initialStatus := models.PkgStatusCollected
	if role == "package_sender" {
		idCopy := uid
		senderOID = &idCopy
		if cust.SenderAccountID == nil {
			cust.SenderAccountID = senderOID
			_, _ = h.db.Collection(db.ColCustomers).UpdateOne(ctx, bson.M{"_id": cust.ID}, bson.M{
				"$set": bson.M{"sender_account_id": uid, "updated_at": time.Now().UTC()},
			})
		}
	} else {
		matchedSender := h.resolveSenderAccount(ctx, uid, req.SenderAccountID, req.SenderEmail, cust)
		if matchedSender != nil {
			senderOID = &matchedSender.ID
			if cust.SenderAccountID == nil {
				custUpdate := bson.M{"sender_account_id": matchedSender.ID, "updated_at": time.Now().UTC()}
				if cust.Email == "" && matchedSender.Email != "" {
					custUpdate["email"] = matchedSender.Email
					cust.Email = matchedSender.Email
				}
				cust.SenderAccountID = senderOID
				_, _ = h.db.Collection(db.ColCustomers).UpdateOne(ctx, bson.M{"_id": cust.ID}, bson.M{"$set": custUpdate})
			}
		}
	}

	rateToETB, err := h.ledger.ResolveRateToETB(ctx, targetOwnerID, &tripOID, cur, req.ExchangeRate.Decimal)
	if err != nil && targetOwnerID != uid {
		rateToETB, err = h.ledger.ResolveRateToETB(ctx, uid, &tripOID, cur, req.ExchangeRate.Decimal)
	}
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	baseCount, _ := h.db.Collection(db.ColPackages).CountDocuments(ctx, bson.M{"owner_id": targetOwnerID})
	nextSeq := baseCount
	now := time.Now().UTC()
	created := make([]models.Package, 0, len(prepared))
	docs := make([]interface{}, 0, len(prepared))
	sumOrig := decimal.Zero
	itemTitles := make([]string, 0, len(prepared))
	pkgCodes := make([]string, 0, len(prepared))

	for _, p := range prepared {
		totalETB, usedRate, err := finance.ConvertToETB(p.totalOriginal, cur, rateToETB)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		sumOrig = sumOrig.Add(p.totalOriginal)

		code := strings.TrimSpace(p.input.PackageCode)
		if code == "" {
			code, nextSeq = h.nextUniquePackageCode(ctx, targetOwnerID, colDate.Year(), nextSeq)
		}

		photos := p.input.Photos
		if len(photos) == 0 && len(req.Photos) > 0 {
			photos = append([]string(nil), req.Photos...)
		}
		if photos == nil {
			photos = []string{}
		}

		notes := strings.TrimSpace(p.input.Notes)
		if notes == "" {
			notes = strings.TrimSpace(req.Notes)
		}

		itemTitle := strings.TrimSpace(p.input.ItemName)
		itemTitles = append(itemTitles, itemTitle)
		pkgCodes = append(pkgCodes, code)

		pkg := models.Package{
			ID:                       primitive.NewObjectID(),
			OwnerID:                  targetOwnerID,
			PackageCode:              code,
			CustomerID:               cust.ID,
			CustomerName:             cust.FullName,
			CustomerPhone:            cust.PhoneNumber,
			TripID:                   tripOID,
			ItemName:                 itemTitle,
			Description:              strings.TrimSpace(p.input.Description),
			Photos:                   photos,
			WeightKg:                 p.input.WeightKg,
			PricingMethod:            strings.ToLower(strings.TrimSpace(p.input.PricingMethod)),
			PricePerKg:               models.NewMoney(finance.RoundMoney(p.input.PricePerKg.Decimal)),
			FixedPrice:               models.NewMoney(finance.RoundMoney(p.input.FixedPrice.Decimal)),
			Currency:                 cur,
			ExchangeRate:             models.NewExactRate(usedRate),
			AgreedTotalOriginal:      models.NewMoney(p.totalOriginal),
			AgreedTotalETB:           models.NewMoney(totalETB),
			CollectionLocationDubai:  strings.TrimSpace(req.CollectionLocationDubai),
			DeliveryLocationEthiopia: strings.TrimSpace(req.DeliveryLocationEthiopia),
			CollectionDate:           colDate,
			ExpectedDeliveryDate:     expDate,
			Status:                   initialStatus,
			SenderAccountID:          senderOID,
			ApprovalStatus:           approvalStatus,
			Notes:                    notes,
			IsDeleted:                false,
			CreatedBy:                uid,
			CreatedAt:                now,
			UpdatedAt:                now,
		}
		created = append(created, pkg)
		docs = append(docs, pkg)
	}

	collectorOrig := finance.RoundMoney(sumOrig)
	if req.CollectorAmount.Decimal.IsPositive() {
		collectorOrig = finance.RoundMoney(req.CollectorAmount.Decimal)
	}
	shouldRecordExpense := (req.RecordCollectorExpense || role == "package_sender") && collectorOrig.IsPositive()

	var expETB decimal.Decimal
	var expRate decimal.Decimal
	var expAccOID *primitive.ObjectID
	expPayMethod := defaultString(req.CollectorPaymentMethod, "Cash")
	expAccName := expPayMethod
	if shouldRecordExpense {
		expETB, expRate, err = finance.ConvertToETB(collectorOrig, cur, rateToETB)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		if strings.TrimSpace(req.CollectorAccountID) != "" && strings.TrimSpace(req.CollectorAccountType) != "" {
			oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.CollectorAccountID))
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "invalid collector_account_id"})
				return
			}
			info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.CollectorAccountType, oid, collectorOrig.Neg(), cur)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			expAccOID = &oid
			expAccName = info.Name
		}
	}

	if _, err := h.db.Collection(db.ColPackages).InsertMany(ctx, docs); err != nil {
		if shouldRecordExpense && expAccOID != nil && req.CollectorAccountType != "" {
			_, _ = h.ledger.AdjustAccountBalance(ctx, uid, req.CollectorAccountType, *expAccOID, collectorOrig, cur)
		}
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "package_code already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create package"})
		return
	}

	var recordedExpense *models.Expense
	if shouldRecordExpense {
		itemSummary := itemTitles[0]
		if len(itemTitles) > 1 {
			itemSummary = fmt.Sprintf("%s +%d more", itemTitles[0], len(itemTitles)-1)
		}
		codeSummary := pkgCodes[0]
		if len(pkgCodes) > 1 {
			codeSummary = fmt.Sprintf("%s..%s", pkgCodes[0], pkgCodes[len(pkgCodes)-1])
		}
		exp := models.Expense{
			ID:               primitive.NewObjectID(),
			OwnerID:          uid,
			Title:            fmt.Sprintf("Collector payment: %s (%s)", itemSummary, codeSummary),
			CategoryGroup:    "Business",
			Category:         "Delivery expenses",
			ExpenseType:      "package_service_expense",
			OriginalAmount:   models.NewMoney(collectorOrig),
			OriginalCurrency: cur,
			ExchangeRate:     models.NewExactRate(expRate),
			AmountETB:          models.NewMoney(expETB),
			AllocatedAmountETB: models.NewMoney(decimal.Zero),
			Date:             colDate,
			TripID:           &tripOID,
			PaymentMethod:    expPayMethod,
			AccountType:      strings.TrimSpace(req.CollectorAccountType),
			AccountID:        expAccOID,
			Description:      "Paid collector for shipment " + strings.Join(pkgCodes, ", ") + " (" + cust.FullName + ")",
			IsDeleted:        false,
			CreatedBy:        uid,
			CreatedAt:        now,
			UpdatedAt:        now,
		}
		if _, err := h.db.Collection(db.ColExpenses).InsertOne(ctx, exp); err == nil {
			recordedExpense = &exp
			_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
				TransactionType:  "expense",
				BusinessActivity: "package_service",
				TripID:           &tripOID,
				ReferenceType:    "expense",
				ReferenceID:      exp.ID,
				DebitAccount:     "Expense: " + exp.Category,
				CreditAccount:    expAccName,
				OriginalAmount:   exp.OriginalAmount,
				OriginalCurrency: exp.OriginalCurrency,
				ExchangeRate:     exp.ExchangeRate,
				AmountETB:        exp.AmountETB,
				Description:      exp.Title,
				OccurredAt:       colDate,
				CreatedBy:        uid,
			})
			h.audit.Log(ctx, uid, uname, "CREATE", "expense", exp.ID.Hex(), "Recorded collector payment "+exp.Title+" ("+exp.AmountETB.StringFixed(2)+" ETB)", c.ClientIP(), nil, exp)
		}
	}

	h.enrichPackagesWithTrips(ctx, created)
	for _, pkg := range created {
		h.audit.Log(ctx, uid, uname, "CREATE", "package", pkg.ID.Hex(), "Collected package "+pkg.PackageCode+" for "+cust.FullName, c.ClientIP(), nil, pkg)
	}
	resp := gin.H{
		"package":  created[0],
		"packages": created,
		"customer": cust,
	}
	if recordedExpense != nil {
		resp["expense"] = recordedExpense
	}
	c.JSON(http.StatusCreated, resp)
}

// ListPendingApprovals returns packages linked to the signed-in user's sender account awaiting approval.
func (h *PackageHandler) ListPendingApprovals(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	orClauses := []bson.M{{"sender_account_id": uid}}
	if custIDs := h.linkedCustomerIDsForSender(ctx, uid); len(custIDs) > 0 {
		orClauses = append(orClauses, bson.M{"customer_id": bson.M{"$in": custIDs}})
	}
	cur, err := h.db.Collection(db.ColPackages).Find(
		ctx,
		bson.M{
			"$or":             orClauses,
			"approval_status": models.ApprovalPending,
			"is_deleted":      false,
		},
		options.Find().SetSort(bson.D{{Key: "created_at", Value: -1}}),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load pending approvals"})
		return
	}
	defer cur.Close(ctx)

	var pkgs []models.Package
	if err := cur.All(ctx, &pkgs); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode pending approvals"})
		return
	}
	if pkgs == nil {
		pkgs = []models.Package{}
	}
	h.enrichPackagesWithTrips(ctx, pkgs)
	c.JSON(http.StatusOK, gin.H{"packages": pkgs, "count": len(pkgs)})
}

// ApprovePackage lets the linked sender (or admin) confirm that they received the package.
func (h *PackageHandler) ApprovePackage(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package id"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)

	var existing models.Package
	if err := h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "package not found"})
		return
	}
	isLinkedSender := (existing.SenderAccountID != nil && *existing.SenderAccountID == uid) ||
		(role == "package_sender" && existing.OwnerID == uid)
	if !isLinkedSender && role != "admin" {
		var linkedCust models.Customer
		if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": existing.CustomerID, "sender_account_id": uid, "is_deleted": false}).Decode(&linkedCust); err == nil {
			isLinkedSender = true
		}
	}
	if !isLinkedSender && role != "admin" {
		c.JSON(http.StatusForbidden, gin.H{"error": "only the linked sender can confirm receipt of this package"})
		return
	}
	if existing.Status == models.PkgStatusCancelled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot confirm receipt of a cancelled package"})
		return
	}
	if existing.ApprovalStatus == models.ApprovalApproved {
		c.JSON(http.StatusBadRequest, gin.H{"error": "package receipt is already confirmed"})
		return
	}

	now := time.Now().UTC()
	setFields := bson.M{
		"approval_status":  models.ApprovalApproved,
		"status":           models.PkgStatusDelivered,
		"approved_at":      now,
		"rejection_reason": "",
		"updated_at":       now,
	}
	wasDelivered := existing.Status == models.PkgStatusDelivered
	if !wasDelivered {
		receiver := existing.CustomerName
		if receiver == "" {
			receiver = uname
		}
		setFields["delivery_info"] = models.PackageDeliveryInfo{
			DeliveryDate:     now,
			ReceivedBy:       receiver,
			ConfirmationNote: "Confirmed received by sender",
			AmountChargedETB: existing.AgreedTotalETB,
			AmountReceived:   models.NewMoney(decimal.Zero),
			PaymentMethod:    "Pending",
		}
	}

	_, err = h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set":   setFields,
		"$unset": bson.M{"rejected_at": ""},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to confirm package receipt"})
		return
	}

	if !wasDelivered {
		pTrip := existing.TripID
		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "package_revenue",
			BusinessActivity: "package_service",
			TripID:           &pTrip,
			ReferenceType:    "package",
			ReferenceID:      existing.ID,
			DebitAccount:     "Accounts Receivable / Customer Deposits: " + existing.CustomerName,
			CreditAccount:    "Package Service Revenue",
			OriginalAmount:   existing.AgreedTotalOriginal,
			OriginalCurrency: existing.Currency,
			ExchangeRate:     existing.ExchangeRate,
			AmountETB:        existing.AgreedTotalETB,
			Description:      "Earned revenue on sender receipt confirmation of " + existing.PackageCode + " (" + existing.ItemName + ")",
			OccurredAt:       now,
			CreatedBy:        existing.OwnerID,
		})
	}

	var updated models.Package
	_ = h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	pkgs := []models.Package{updated}
	h.enrichPackagesWithTrips(ctx, pkgs)
	updated = pkgs[0]

	h.audit.Log(ctx, uid, uname, "APPROVE", "package", id.Hex(), "Sender confirmed receipt of package "+updated.PackageCode, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"package": updated})
}

// RejectPackage lets the linked sender (or admin) dispute receipt of a delivered package with an optional reason.
func (h *PackageHandler) RejectPackage(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package id"})
		return
	}
	var req struct {
		Reason string `json:"reason"`
	}
	_ = c.ShouldBindJSON(&req)

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)

	var existing models.Package
	if err := h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "package not found"})
		return
	}
	isLinkedSender := (existing.SenderAccountID != nil && *existing.SenderAccountID == uid) ||
		(role == "package_sender" && existing.OwnerID == uid)
	if !isLinkedSender && role != "admin" {
		var linkedCust models.Customer
		if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": existing.CustomerID, "sender_account_id": uid, "is_deleted": false}).Decode(&linkedCust); err == nil {
			isLinkedSender = true
		}
	}
	if !isLinkedSender && role != "admin" {
		c.JSON(http.StatusForbidden, gin.H{"error": "only the linked sender can dispute receipt of this package"})
		return
	}
	if existing.Status != models.PkgStatusDelivered {
		c.JSON(http.StatusBadRequest, gin.H{"error": "package must be delivered before disputing receipt"})
		return
	}
	if existing.ApprovalStatus == models.ApprovalNotRequired || existing.ApprovalStatus == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "package does not require sender receipt confirmation"})
		return
	}

	now := time.Now().UTC()
	reason := strings.TrimSpace(req.Reason)
	_, err = h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{
			"approval_status":  models.ApprovalRejected,
			"status":           models.PkgStatusDelivered,
			"rejection_reason": reason,
			"rejected_at":      now,
			"updated_at":       now,
		},
		"$unset": bson.M{"approved_at": ""},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to dispute package receipt"})
		return
	}

	var updated models.Package
	_ = h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	pkgs := []models.Package{updated}
	h.enrichPackagesWithTrips(ctx, pkgs)
	updated = pkgs[0]

	h.audit.Log(ctx, uid, uname, "REJECT", "package", id.Hex(), "Sender disputed receipt of package "+updated.PackageCode+": "+reason, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"package": updated})
}

// UpdatePackageStatus transitions a package through transit statuses (use /deliver to complete delivery).
func (h *PackageHandler) UpdatePackageStatus(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package id"})
		return
	}
	var req struct {
		Status string `json:"status" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !isValidPackageStatus(req.Status) || req.Status == models.PkgStatusDelivered {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid status (use /packages/deliver to mark as Delivered)"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	role := middleware.CurrentUserRole(c)
	findFilter := bson.M{"_id": id, "is_deleted": false}
	if role != "admin" {
		orClauses := []bson.M{
			{"owner_id": uid},
			{"sender_account_id": uid},
		}
		if custIDs := h.linkedCustomerIDsForSender(ctx, uid); len(custIDs) > 0 {
			orClauses = append(orClauses, bson.M{"customer_id": bson.M{"$in": custIDs}})
		}
		findFilter["$or"] = orClauses
	}

	var existing models.Package
	if err := h.db.Collection(db.ColPackages).FindOne(ctx, findFilter).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "package not found"})
		return
	}
	if existing.Status == models.PkgStatusDelivered {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot change status of an already delivered package"})
		return
	}

	_, err = h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": id}, bson.M{
		"$set": bson.M{"status": req.Status, "updated_at": time.Now().UTC()},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update package status"})
		return
	}

	h.audit.Log(ctx, uid, uname, "UPDATE", "package", id.Hex(), "Updated package "+existing.PackageCode+" status to "+req.Status, c.ClientIP(), existing.Status, req.Status)
	existing.Status = req.Status
	enriched := []models.Package{existing}
	h.enrichPackagesWithTrips(ctx, enriched)
	c.JSON(http.StatusOK, gin.H{"package": enriched[0]})
}

type updatePackageRequest struct {
	TripID                   string           `json:"trip_id" binding:"required"`
	CustomerID               string           `json:"customer_id" binding:"required"`
	PackageCode              string           `json:"package_code"`
	ItemName                 string           `json:"item_name" binding:"required"`
	Description              string           `json:"description"`
	Photos                   []string         `json:"photos"`
	WeightKg                 models.ExactRate `json:"weight_kg"`
	PricingMethod            string           `json:"pricing_method" binding:"required"` // per_kg | fixed
	PricePerKg               models.Money     `json:"price_per_kg"`
	FixedPrice               models.Money     `json:"fixed_price"`
	Currency                 string           `json:"currency" binding:"required"`
	ExchangeRate             models.ExactRate `json:"exchange_rate"`
	CollectionLocationDubai  string           `json:"collection_location_dubai"`
	DeliveryLocationEthiopia string           `json:"delivery_location_ethiopia"`
	CollectionDate           string           `json:"collection_date" binding:"required"`
	ExpectedDeliveryDate     string           `json:"expected_delivery_date"`
	Notes                    string           `json:"notes"`
}

// UpdatePackage updates a recorded package's details, trip, customer, photos, and pricing.
func (h *PackageHandler) UpdatePackage(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package id"})
		return
	}
	var req updatePackageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	tripOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.TripID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
		return
	}
	custOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.CustomerID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer_id"})
		return
	}
	colDate, err := parseFlexibleDate(req.CollectionDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid collection_date"})
		return
	}
	var expDate *time.Time
	if strings.TrimSpace(req.ExpectedDeliveryDate) != "" {
		parsed, err := parseFlexibleDate(req.ExpectedDeliveryDate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expected_delivery_date"})
			return
		}
		expDate = &parsed
	}

	itemName := strings.TrimSpace(req.ItemName)
	if itemName == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "item_name is required"})
		return
	}
	pricingMethod := strings.ToLower(strings.TrimSpace(req.PricingMethod))
	totalOriginal, err := finance.CalculatePackageTotal(pricingMethod, req.WeightKg.Decimal, req.PricePerKg.Decimal, req.FixedPrice.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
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
	var existing models.Package
	if err := h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "package not found"})
		return
	}

	var trip models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"_id": tripOID, "owner_id": uid, "is_deleted": false}).Decode(&trip); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "trip not found"})
		return
	}
	var cust models.Customer
	if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": custOID, "owner_id": uid, "is_deleted": false}).Decode(&cust); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return
	}

	if custOID != existing.CustomerID {
		payCount, _ := h.db.Collection(db.ColPayments).CountDocuments(ctx, bson.M{
			"owner_id":    uid,
			"package_ids": id,
			"is_deleted":  false,
		})
		if existing.DeliveryInfo != nil && existing.DeliveryInfo.PaymentID != nil {
			cnt, _ := h.db.Collection(db.ColPayments).CountDocuments(ctx, bson.M{
				"_id":        *existing.DeliveryInfo.PaymentID,
				"owner_id":   uid,
				"is_deleted": false,
			})
			payCount += cnt
		}
		if payCount > 0 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot change customer on a package with recorded payments"})
			return
		}
	}

	rateToETB, err := h.ledger.ResolveRateToETB(ctx, uid, &tripOID, cur, req.ExchangeRate.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	totalETB, usedRate, err := finance.ConvertToETB(totalOriginal, cur, rateToETB)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	pkgCode := strings.TrimSpace(req.PackageCode)
	if pkgCode == "" {
		pkgCode = existing.PackageCode
	}
	photos := req.Photos
	if photos == nil {
		photos = []string{}
	}

	now := time.Now().UTC()
	setFields := bson.M{
		"trip_id":                    tripOID,
		"customer_id":                cust.ID,
		"customer_name":              cust.FullName,
		"customer_phone":             cust.PhoneNumber,
		"package_code":               pkgCode,
		"item_name":                  itemName,
		"description":                strings.TrimSpace(req.Description),
		"photos":                     photos,
		"weight_kg":                  req.WeightKg,
		"pricing_method":             pricingMethod,
		"price_per_kg":               models.NewMoney(finance.RoundMoney(req.PricePerKg.Decimal)),
		"fixed_price":                models.NewMoney(finance.RoundMoney(req.FixedPrice.Decimal)),
		"currency":                   cur,
		"exchange_rate":              models.NewExactRate(usedRate),
		"agreed_total_original":      models.NewMoney(totalOriginal),
		"agreed_total_etb":           models.NewMoney(totalETB),
		"collection_location_dubai":  strings.TrimSpace(req.CollectionLocationDubai),
		"delivery_location_ethiopia": strings.TrimSpace(req.DeliveryLocationEthiopia),
		"collection_date":            colDate,
		"notes":                      strings.TrimSpace(req.Notes),
		"updated_at":                 now,
	}
	if custOID != existing.CustomerID {
		setFields["sender_account_id"] = cust.SenderAccountID
	}
	if existing.Status == models.PkgStatusDelivered && existing.DeliveryInfo != nil {
		setFields["delivery_info.amount_charged_etb"] = models.NewMoney(totalETB)
	}

	updateDoc := bson.M{"$set": setFields}
	if expDate != nil {
		setFields["expected_delivery_date"] = *expDate
	} else {
		updateDoc["$unset"] = bson.M{"expected_delivery_date": ""}
	}

	if _, err := h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, updateDoc); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "package_code already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update package"})
		return
	}

	if existing.Status == models.PkgStatusDelivered {
		financialChanged := !existing.AgreedTotalETB.Decimal.Equal(totalETB) ||
			!existing.AgreedTotalOriginal.Decimal.Equal(totalOriginal) ||
			existing.Currency != cur ||
			existing.TripID != tripOID ||
			existing.CustomerID != cust.ID
		if financialChanged {
			_ = h.ledger.ReverseByReference(ctx, "package", id, uid, "Package updated")
			occurredAt := now
			if existing.DeliveryInfo != nil {
				occurredAt = existing.DeliveryInfo.DeliveryDate
			}
			_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
				TransactionType:  "package_revenue",
				BusinessActivity: "package_service",
				TripID:           &tripOID,
				ReferenceType:    "package",
				ReferenceID:      id,
				DebitAccount:     "Accounts Receivable / Customer Deposits: " + cust.FullName,
				CreditAccount:    "Package Service Revenue",
				OriginalAmount:   models.NewMoney(totalOriginal),
				OriginalCurrency: cur,
				ExchangeRate:     models.NewExactRate(usedRate),
				AmountETB:        models.NewMoney(totalETB),
				Description:      "Updated earned revenue on delivery of " + pkgCode + " (" + itemName + ")",
				OccurredAt:       occurredAt,
				CreatedBy:        uid,
			})
		}
	}

	var updated models.Package
	_ = h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	pkgs := []models.Package{updated}
	h.enrichPackagesWithTrips(ctx, pkgs)
	updated = pkgs[0]

	h.audit.Log(ctx, uid, uname, "UPDATE", "package", id.Hex(), "Updated package "+updated.PackageCode+" ("+updated.ItemName+")", c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"package": updated})
}

// DeletePackage soft-deletes a recorded package if it has no active payments, reversing any package revenue entry.
func (h *PackageHandler) DeletePackage(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.Package
	if err := h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "package not found"})
		return
	}

	payCount, _ := h.db.Collection(db.ColPayments).CountDocuments(ctx, bson.M{
		"owner_id":    uid,
		"package_ids": id,
		"is_deleted":  false,
	})
	if existing.DeliveryInfo != nil && existing.DeliveryInfo.PaymentID != nil {
		cnt, _ := h.db.Collection(db.ColPayments).CountDocuments(ctx, bson.M{
			"_id":        *existing.DeliveryInfo.PaymentID,
			"owner_id":   uid,
			"is_deleted": false,
		})
		payCount += cnt
	}
	if payCount > 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete a package that has recorded payments (reverse the payment first)"})
		return
	}

	now := time.Now().UTC()
	_, err = h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, bson.M{
		"$set": bson.M{"is_deleted": true, "deleted_at": now, "deleted_by": uid, "updated_at": now},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete package"})
		return
	}

	_ = h.ledger.ReverseByReference(ctx, "package", id, uid, "Package deleted")
	h.audit.Log(ctx, uid, uname, "DELETE", "package", id.Hex(), "Deleted package "+existing.PackageCode+" ("+existing.ItemName+")", c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "package deleted"})
}

type deliverPackagesRequest struct {
	PackageIDs       []string         `json:"package_ids" binding:"required,min=1"`
	DeliveryDate     string           `json:"delivery_date" binding:"required"`
	ReceivedBy       string           `json:"received_by" binding:"required"`
	ConfirmationNote string           `json:"confirmation_note"`
	AmountReceived   models.Money     `json:"amount_received"`
	Currency         string           `json:"currency"`
	ExchangeRate     models.ExactRate `json:"exchange_rate"`
	PaymentMethod    string           `json:"payment_method"`
	AccountType      string           `json:"account_type"` // cash | bank
	AccountID        string           `json:"account_id"`
}

// DeliverPackages marks one or multiple packages (for a customer) as Delivered, recognizes earned revenue,
// and optionally records payment received at delivery.
func (h *PackageHandler) DeliverPackages(c *gin.Context) {
	var req deliverPackagesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	delivDate, err := parseFlexibleDate(req.DeliveryDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid delivery_date"})
		return
	}
	if req.AmountReceived.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "amount_received cannot be negative"})
		return
	}

	pkgOIDs := make([]primitive.ObjectID, 0, len(req.PackageIDs))
	for _, raw := range req.PackageIDs {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(raw))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package_id: " + raw})
			return
		}
		pkgOIDs = append(pkgOIDs, oid)
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	cur, err := h.db.Collection(db.ColPackages).Find(ctx, bson.M{"_id": bson.M{"$in": pkgOIDs}, "owner_id": uid, "is_deleted": false})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load packages"})
		return
	}
	defer cur.Close(ctx)

	var pkgs []models.Package
	if err := cur.All(ctx, &pkgs); err != nil || len(pkgs) != len(pkgOIDs) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "one or more packages not found"})
		return
	}

	customerID := pkgs[0].CustomerID
	customerName := pkgs[0].CustomerName
	tripID := pkgs[0].TripID
	totalChargedETB := decimal.Zero
	for _, p := range pkgs {
		if p.CustomerID != customerID {
			c.JSON(http.StatusBadRequest, gin.H{"error": "batch delivery packages must belong to the same customer"})
			return
		}
		if p.Status == models.PkgStatusDelivered || p.Status == models.PkgStatusCancelled {
			c.JSON(http.StatusBadRequest, gin.H{"error": "package " + p.PackageCode + " is already " + p.Status})
			return
		}
		totalChargedETB = totalChargedETB.Add(p.AgreedTotalETB.Decimal)
	}

	now := time.Now().UTC()

	// Optional payment recorded on delivery
	var paymentID *primitive.ObjectID
	receivedETB := decimal.Zero
	if req.AmountReceived.Decimal.IsPositive() {
		pCur := strings.ToUpper(strings.TrimSpace(req.Currency))
		if pCur == "" {
			pCur = "ETB"
		}
		rate, err := h.ledger.ResolveRateToETB(ctx, uid, &tripID, pCur, req.ExchangeRate.Decimal)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		convETB, usedRate, err := finance.ConvertToETB(req.AmountReceived.Decimal, pCur, rate)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		receivedETB = convETB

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
			info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, req.AmountReceived.Decimal, pCur)
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			accOID = &oid
			accName = info.Name
		}

		pid := primitive.NewObjectID()
		paymentID = &pid
		payDoc := models.Payment{
			ID:               pid,
			OwnerID:          uid,
			CustomerID:       customerID,
			CustomerName:     customerName,
			TripID:           &tripID,
			PackageIDs:       pkgOIDs,
			OriginalAmount:   models.NewMoney(finance.RoundMoney(req.AmountReceived.Decimal)),
			OriginalCurrency: pCur,
			ExchangeRate:     models.NewExactRate(usedRate),
			AmountETB:        models.NewMoney(receivedETB),
			PaymentDate:      delivDate,
			PaymentMethod:    defaultString(req.PaymentMethod, "Cash"),
			AccountType:      strings.TrimSpace(req.AccountType),
			AccountID:        accOID,
			PaymentTiming:    "during_delivery",
			ReferenceNumber:  "",
			Notes:            "Payment recorded at package delivery",
			IsDeleted:        false,
			CreatedBy:        uid,
			CreatedAt:        now,
		}
		if _, err := h.db.Collection(db.ColPayments).InsertOne(ctx, payDoc); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to record delivery payment"})
			return
		}

		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "customer_payment",
			BusinessActivity: "package_service",
			TripID:           &tripID,
			ReferenceType:    "payment",
			ReferenceID:      pid,
			DebitAccount:     accName,
			CreditAccount:    "Customer Receivable / Deposits: " + customerName,
			OriginalAmount:   payDoc.OriginalAmount,
			OriginalCurrency: payDoc.OriginalCurrency,
			ExchangeRate:     payDoc.ExchangeRate,
			AmountETB:        payDoc.AmountETB,
			Description:      "Customer payment on delivery (" + customerName + ")",
			OccurredAt:       delivDate,
			CreatedBy:        uid,
		})
	}

	// Mark each package as Delivered and recognize earned package revenue!
	remainingReceived := receivedETB
	for idx, p := range pkgs {
		pkgReceived := decimal.Zero
		if remainingReceived.IsPositive() {
			if idx == len(pkgs)-1 || remainingReceived.LessThanOrEqual(p.AgreedTotalETB.Decimal) {
				pkgReceived = remainingReceived
			} else {
				pkgReceived = p.AgreedTotalETB.Decimal
			}
			remainingReceived = remainingReceived.Sub(pkgReceived)
		}
		info := models.PackageDeliveryInfo{
			DeliveryDate:     delivDate,
			ReceivedBy:       strings.TrimSpace(req.ReceivedBy),
			ConfirmationNote: strings.TrimSpace(req.ConfirmationNote),
			AmountChargedETB: p.AgreedTotalETB,
			AmountReceived:   models.NewMoney(finance.RoundMoney(pkgReceived)),
			PaymentMethod:    defaultString(req.PaymentMethod, "Cash"),
			PaymentID:        paymentID,
		}
		approvalStatus := models.ApprovalNotRequired
		if p.SenderAccountID != nil {
			approvalStatus = models.ApprovalPending
		}
		_, err := h.db.Collection(db.ColPackages).UpdateOne(ctx, bson.M{"_id": p.ID}, bson.M{
			"$set": bson.M{
				"status":           models.PkgStatusDelivered,
				"delivery_info":    info,
				"approval_status":  approvalStatus,
				"rejection_reason": "",
				"updated_at":       now,
			},
			"$unset": bson.M{
				"approved_at": "",
				"rejected_at": "",
			},
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update package delivery"})
			return
		}

		pTrip := p.TripID
		_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
			TransactionType:  "package_revenue",
			BusinessActivity: "package_service",
			TripID:           &pTrip,
			ReferenceType:    "package",
			ReferenceID:      p.ID,
			DebitAccount:     "Accounts Receivable / Customer Deposits: " + p.CustomerName,
			CreditAccount:    "Package Service Revenue",
			OriginalAmount:   p.AgreedTotalOriginal,
			OriginalCurrency: p.Currency,
			ExchangeRate:     p.ExchangeRate,
			AmountETB:        p.AgreedTotalETB,
			Description:      "Earned revenue on delivery of " + p.PackageCode + " (" + p.ItemName + ")",
			OccurredAt:       delivDate,
			CreatedBy:        uid,
		})
	}

	h.audit.Log(ctx, uid, uname, "UPDATE", "package_delivery", customerID.Hex(), fmt.Sprintf("Delivered %d package(s) for %s (Charged %s ETB)", len(pkgs), customerName, totalChargedETB.StringFixed(2)), c.ClientIP(), nil, req)
	c.JSON(http.StatusOK, gin.H{
		"delivered_count":   len(pkgs),
		"total_charged_etb": models.NewMoney(finance.RoundMoney(totalChargedETB)),
		"amount_received":   models.NewMoney(finance.RoundMoney(receivedETB)),
		"payment_id":        paymentID,
	})
}

// ListPayments returns customer payments, optionally filtered by customer_id or trip_id.
func (h *PackageHandler) ListPayments(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	orClauses := []bson.M{{"owner_id": uid}}
	linkedCustIDs := h.linkedCustomerIDsForSender(ctx, uid)
	if len(linkedCustIDs) > 0 {
		orClauses = append(orClauses, bson.M{"customer_id": bson.M{"$in": linkedCustIDs}})
	}
	if linkedPkgIDs := h.linkedPackageIDsForSender(ctx, uid, linkedCustIDs); len(linkedPkgIDs) > 0 {
		orClauses = append(orClauses, bson.M{"package_ids": bson.M{"$in": linkedPkgIDs}})
	}
	filter := bson.M{"$or": orClauses, "is_deleted": false}
	if cid := strings.TrimSpace(c.Query("customer_id")); cid != "" {
		oid, err := primitive.ObjectIDFromHex(cid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer_id"})
			return
		}
		filter["customer_id"] = oid
	}
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		filter["trip_id"] = oid
	}

	cur, err := h.db.Collection(db.ColPayments).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "payment_date", Value: -1}, {Key: "created_at", Value: -1}}))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list payments"})
		return
	}
	defer cur.Close(ctx)

	var payments []models.Payment
	if err := cur.All(ctx, &payments); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode payments"})
		return
	}
	if payments == nil {
		payments = []models.Payment{}
	}
	c.JSON(http.StatusOK, gin.H{"payments": payments})
}

type createPaymentRequest struct {
	CustomerID      string           `json:"customer_id" binding:"required"`
	TripID          string           `json:"trip_id"`
	PackageIDs      []string         `json:"package_ids"`
	Amount          models.Money     `json:"amount" binding:"required"`
	Currency        string           `json:"currency" binding:"required"`
	ExchangeRate    models.ExactRate `json:"exchange_rate"`
	PaymentDate     string           `json:"payment_date" binding:"required"`
	PaymentMethod   string           `json:"payment_method" binding:"required"` // Cash | Bank Transfer | Telebirr | Other
	AccountType     string           `json:"account_type"`                      // cash | bank
	AccountID       string           `json:"account_id"`
	PaymentTiming   string           `json:"payment_timing"` // before_delivery | during_delivery | after_delivery
	ReferenceNumber string           `json:"reference_number"`
	Notes           string           `json:"notes"`
}

// CreatePayment records an installment, advance deposit, or post-delivery settlement from a customer.
func (h *PackageHandler) CreatePayment(c *gin.Context) {
	var req createPaymentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if !req.Amount.Decimal.IsPositive() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "payment amount must be positive"})
		return
	}
	custOID, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.CustomerID))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid customer_id"})
		return
	}
	cur := strings.ToUpper(strings.TrimSpace(req.Currency))
	if !models.IsSupportedCurrency(cur) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "currency must be ETB, USD, or AED"})
		return
	}
	payDate, err := parseFlexibleDate(req.PaymentDate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payment_date"})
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

	pkgOIDs := make([]primitive.ObjectID, 0, len(req.PackageIDs))
	for _, raw := range req.PackageIDs {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(raw))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid package_id"})
			return
		}
		pkgOIDs = append(pkgOIDs, oid)
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var cust models.Customer
	if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": custOID, "owner_id": uid, "is_deleted": false}).Decode(&cust); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "customer not found"})
		return
	}

	// Infer trip_id from first linked package if omitted
	if tripOID == nil && len(pkgOIDs) > 0 {
		var pkg models.Package
		if err := h.db.Collection(db.ColPackages).FindOne(ctx, bson.M{"_id": pkgOIDs[0], "owner_id": uid}).Decode(&pkg); err == nil {
			tid := pkg.TripID
			tripOID = &tid
		}
	}

	rate, err := h.ledger.ResolveRateToETB(ctx, uid, tripOID, cur, req.ExchangeRate.Decimal)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	amountETB, usedRate, err := finance.ConvertToETB(req.Amount.Decimal, cur, rate)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var accOID *primitive.ObjectID
	accName := req.PaymentMethod
	if strings.TrimSpace(req.AccountID) != "" && strings.TrimSpace(req.AccountType) != "" {
		oid, err := primitive.ObjectIDFromHex(strings.TrimSpace(req.AccountID))
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid account_id"})
			return
		}
		info, err := h.ledger.AdjustAccountBalance(ctx, uid, req.AccountType, oid, req.Amount.Decimal, cur)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		accOID = &oid
		accName = info.Name
	}

	timing := strings.TrimSpace(req.PaymentTiming)
	if timing == "" {
		timing = "before_delivery"
	}
	creditAccount := "Unearned Customer Deposit (Liability): " + cust.FullName
	if timing != "before_delivery" {
		creditAccount = "Accounts Receivable / Deposits: " + cust.FullName
	}

	now := time.Now().UTC()
	payment := models.Payment{
		ID:               primitive.NewObjectID(),
		OwnerID:          uid,
		CustomerID:       custOID,
		CustomerName:     cust.FullName,
		TripID:           tripOID,
		PackageIDs:       pkgOIDs,
		OriginalAmount:   models.NewMoney(finance.RoundMoney(req.Amount.Decimal)),
		OriginalCurrency: cur,
		ExchangeRate:     models.NewExactRate(usedRate),
		AmountETB:        models.NewMoney(amountETB),
		PaymentDate:      payDate,
		PaymentMethod:    strings.TrimSpace(req.PaymentMethod),
		AccountType:      strings.TrimSpace(req.AccountType),
		AccountID:        accOID,
		PaymentTiming:    timing,
		ReferenceNumber:  strings.TrimSpace(req.ReferenceNumber),
		Notes:            strings.TrimSpace(req.Notes),
		IsDeleted:        false,
		CreatedBy:        uid,
		CreatedAt:        now,
	}

	if _, err := h.db.Collection(db.ColPayments).InsertOne(ctx, payment); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save payment"})
		return
	}

	_, _ = h.ledger.RecordEntry(ctx, models.FinancialTransaction{
		TransactionType:  "customer_payment",
		BusinessActivity: "package_service",
		TripID:           tripOID,
		ReferenceType:    "payment",
		ReferenceID:      payment.ID,
		DebitAccount:     accName,
		CreditAccount:    creditAccount,
		OriginalAmount:   payment.OriginalAmount,
		OriginalCurrency: payment.OriginalCurrency,
		ExchangeRate:     payment.ExchangeRate,
		AmountETB:        payment.AmountETB,
		Description:      "Customer payment (" + timing + ") from " + cust.FullName,
		OccurredAt:       payDate,
		CreatedBy:        uid,
	})

	h.audit.Log(ctx, uid, uname, "CREATE", "payment", payment.ID.Hex(), "Recorded payment "+payment.AmountETB.StringFixed(2)+" ETB from "+cust.FullName, c.ClientIP(), nil, payment)
	c.JSON(http.StatusCreated, gin.H{"payment": payment})
}

// DeletePayment reverses a customer payment (restores account balance & posts reversal ledger entry).
func (h *PackageHandler) DeletePayment(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payment id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var pay models.Payment
	if err := h.db.Collection(db.ColPayments).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&pay); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "payment not found"})
		return
	}

	if pay.AccountID != nil && pay.AccountType != "" {
		if _, err := h.ledger.AdjustAccountBalance(ctx, uid, pay.AccountType, *pay.AccountID, pay.OriginalAmount.Decimal.Neg(), pay.OriginalCurrency); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot reverse payment: " + err.Error()})
			return
		}
	}

	_, err = h.db.Collection(db.ColPayments).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, bson.M{"$set": bson.M{"is_deleted": true}})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to reverse payment"})
		return
	}
	_ = h.ledger.ReverseByReference(ctx, "payment", id, uid, "Payment reversed")
	h.audit.Log(ctx, uid, uname, "REVERSE", "payment", id.Hex(), "Reversed payment from "+pay.CustomerName, c.ClientIP(), pay, nil)
	c.JSON(http.StatusOK, gin.H{"message": "payment reversed"})
}

func defaultString(val, fallback string) string {
	if strings.TrimSpace(val) == "" {
		return fallback
	}
	return strings.TrimSpace(val)
}
