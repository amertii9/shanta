package handlers

import (
	"context"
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
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// NoteHandler manages order-taking notes for Dubai purchasing and Ethiopia resale.
type NoteHandler struct {
	db    *mongo.Database
	audit *services.AuditService
}

// NewNoteHandler constructs a NoteHandler.
func NewNoteHandler(database *mongo.Database, audit *services.AuditService) *NoteHandler {
	return &NoteHandler{db: database, audit: audit}
}

type noteRequest struct {
	NoteType        string       `json:"note_type"`
	Title           string       `json:"title"`
	Content         string       `json:"content"`
	Quantity        int          `json:"quantity"`
	BuyPrice        models.Money `json:"buy_price"`
	BuyCurrency     string       `json:"buy_currency"`
	SellingPriceETB models.Money `json:"selling_price_etb"`
	SupplierName    string       `json:"supplier_name"`
	PurchaseDate    string       `json:"purchase_date"`
	CustomerName    string       `json:"customer_name"`
	CustomerPhone   string       `json:"customer_phone"`
	TripID          string       `json:"trip_id"`
	Status          string       `json:"status"`
	IsPinned        *bool        `json:"is_pinned"`
}

func normalizeNoteType(t string) string {
	if strings.ToLower(strings.TrimSpace(t)) == models.NoteTypeGeneral {
		return models.NoteTypeGeneral
	}
	return models.NoteTypeOrder
}

func normalizeNoteStatus(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case models.NoteStatusPurchased:
		return models.NoteStatusPurchased
	case models.NoteStatusCompleted:
		return models.NoteStatusCompleted
	default:
		return models.NoteStatusOpen
	}
}

func normalizeBuyCurrency(c string) string {
	cur := strings.ToUpper(strings.TrimSpace(c))
	if models.IsSupportedCurrency(cur) {
		return cur
	}
	return "AED"
}

func (h *NoteHandler) enrichNotesWithTrips(ctx context.Context, notes []models.OrderNote) {
	if len(notes) == 0 {
		return
	}
	seen := map[primitive.ObjectID]bool{}
	ids := make([]primitive.ObjectID, 0)
	for i := range notes {
		if notes[i].NoteType == "" {
			notes[i].NoteType = models.NoteTypeOrder
		}
		if notes[i].TripID != nil && !notes[i].TripID.IsZero() && !seen[*notes[i].TripID] {
			seen[*notes[i].TripID] = true
			ids = append(ids, *notes[i].TripID)
		}
	}
	if len(ids) == 0 {
		return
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
	for i := range notes {
		if notes[i].TripID != nil {
			if t, ok := byID[*notes[i].TripID]; ok {
				notes[i].TripCode = t.TripCode
				notes[i].TripName = t.Name
			}
		}
	}
}

// ListNotes returns the signed-in user's order notes, pinned first then most recently updated.
func (h *NoteHandler) ListNotes(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, _ := middleware.CurrentUser(c)
	filter := bson.M{"owner_id": uid, "is_deleted": false}

	if status := strings.ToLower(strings.TrimSpace(c.Query("status"))); status == models.NoteStatusOpen || status == models.NoteStatusPurchased || status == models.NoteStatusCompleted {
		filter["status"] = status
	}
	if nt := strings.ToLower(strings.TrimSpace(c.Query("note_type"))); nt == models.NoteTypeGeneral {
		filter["note_type"] = models.NoteTypeGeneral
	} else if nt == models.NoteTypeOrder {
		filter["note_type"] = bson.M{"$ne": models.NoteTypeGeneral}
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		safeQ := regexp.QuoteMeta(q)
		regex := bson.M{"$regex": safeQ, "$options": "i"}
		filter["$or"] = []bson.M{
			{"title": regex},
			{"content": regex},
			{"customer_name": regex},
			{"customer_phone": regex},
			{"supplier_name": regex},
		}
	}

	opts := options.Find().SetSort(bson.D{
		{Key: "is_pinned", Value: -1},
		{Key: "updated_at", Value: -1},
		{Key: "created_at", Value: -1},
	})
	cur, err := h.db.Collection(db.ColOrderNotes).Find(ctx, filter, opts)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to list notes"})
		return
	}
	defer cur.Close(ctx)

	var notes []models.OrderNote
	if err := cur.All(ctx, &notes); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode notes"})
		return
	}
	if notes == nil {
		notes = []models.OrderNote{}
	}
	h.enrichNotesWithTrips(ctx, notes)
	c.JSON(http.StatusOK, gin.H{"notes": notes})
}

// CreateNote saves a new order-taking note.
func (h *NoteHandler) CreateNote(c *gin.Context) {
	var req noteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	title := strings.TrimSpace(req.Title)
	content := strings.TrimSpace(req.Content)
	if title == "" && content == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "product title or order details are required"})
		return
	}
	if title == "" {
		lines := strings.SplitN(content, "\n", 2)
		title = strings.TrimSpace(lines[0])
		if len(title) > 60 {
			title = title[:60] + "..."
		}
	}
	if req.BuyPrice.Decimal.IsNegative() || req.SellingPriceETB.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "prices cannot be negative"})
		return
	}
	qty := req.Quantity
	if qty <= 0 {
		qty = 1
	}

	var tripOID *primitive.ObjectID
	if rawTID := strings.TrimSpace(req.TripID); rawTID != "" {
		oid, err := primitive.ObjectIDFromHex(rawTID)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	now := time.Now().UTC()
	pinned := false
	if req.IsPinned != nil {
		pinned = *req.IsPinned
	}

	note := models.OrderNote{
		ID:              primitive.NewObjectID(),
		OwnerID:         uid,
		NoteType:        normalizeNoteType(req.NoteType),
		Title:           title,
		Content:         content,
		Quantity:        qty,
		BuyPrice:        models.NewMoney(finance.RoundMoney(req.BuyPrice.Decimal)),
		BuyCurrency:     normalizeBuyCurrency(req.BuyCurrency),
		SellingPriceETB: models.NewMoney(finance.RoundMoney(req.SellingPriceETB.Decimal)),
		SupplierName:    strings.TrimSpace(req.SupplierName),
		PurchaseDate:    strings.TrimSpace(req.PurchaseDate),
		CustomerName:    strings.TrimSpace(req.CustomerName),
		CustomerPhone:   strings.TrimSpace(req.CustomerPhone),
		TripID:          tripOID,
		Status:          normalizeNoteStatus(req.Status),
		IsPinned:        pinned,
		IsDeleted:       false,
		CreatedAt:       now,
		UpdatedAt:       now,
	}

	if _, err := h.db.Collection(db.ColOrderNotes).InsertOne(ctx, note); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create note"})
		return
	}

	notes := []models.OrderNote{note}
	h.enrichNotesWithTrips(ctx, notes)
	note = notes[0]

	h.audit.Log(ctx, uid, uname, "CREATE", "order_note", note.ID.Hex(), "Created order note "+note.Title, c.ClientIP(), nil, note)
	c.JSON(http.StatusCreated, gin.H{"note": note})
}

// UpdateNote updates an existing order note's fields, pin state, or status.
func (h *NoteHandler) UpdateNote(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid note id"})
		return
	}
	var req noteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.OrderNote
	if err := h.db.Collection(db.ColOrderNotes).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "note not found"})
		return
	}

	title := strings.TrimSpace(req.Title)
	content := strings.TrimSpace(req.Content)
	if title == "" && content == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "product title or order details are required"})
		return
	}
	if title == "" {
		title = existing.Title
	}
	if req.BuyPrice.Decimal.IsNegative() || req.SellingPriceETB.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "prices cannot be negative"})
		return
	}
	qty := req.Quantity
	if qty <= 0 {
		qty = existing.Quantity
		if qty <= 0 {
			qty = 1
		}
	}

	setFields := bson.M{
		"title":             title,
		"content":           content,
		"quantity":          qty,
		"buy_price":         models.NewMoney(finance.RoundMoney(req.BuyPrice.Decimal)),
		"buy_currency":      normalizeBuyCurrency(req.BuyCurrency),
		"selling_price_etb": models.NewMoney(finance.RoundMoney(req.SellingPriceETB.Decimal)),
		"supplier_name":     strings.TrimSpace(req.SupplierName),
		"purchase_date":     strings.TrimSpace(req.PurchaseDate),
		"customer_name":     strings.TrimSpace(req.CustomerName),
		"customer_phone":    strings.TrimSpace(req.CustomerPhone),
		"updated_at":        time.Now().UTC(),
	}
	if strings.TrimSpace(req.NoteType) != "" {
		setFields["note_type"] = normalizeNoteType(req.NoteType)
	} else if existing.NoteType == "" {
		setFields["note_type"] = models.NoteTypeOrder
	}
	if strings.TrimSpace(req.Status) != "" {
		setFields["status"] = normalizeNoteStatus(req.Status)
	}
	if req.IsPinned != nil {
		setFields["is_pinned"] = *req.IsPinned
	}

	updateDoc := bson.M{"$set": setFields}
	if rawTID := strings.TrimSpace(req.TripID); rawTID != "" {
		oid, err := primitive.ObjectIDFromHex(rawTID)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		setFields["trip_id"] = oid
	} else {
		updateDoc["$unset"] = bson.M{"trip_id": ""}
	}

	if _, err := h.db.Collection(db.ColOrderNotes).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, updateDoc); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update note"})
		return
	}

	var updated models.OrderNote
	_ = h.db.Collection(db.ColOrderNotes).FindOne(ctx, bson.M{"_id": id}).Decode(&updated)
	notes := []models.OrderNote{updated}
	h.enrichNotesWithTrips(ctx, notes)
	updated = notes[0]

	h.audit.Log(ctx, uid, uname, "UPDATE", "order_note", id.Hex(), "Updated order note "+updated.Title, c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"note": updated})
}

// DeleteNote soft-deletes an order note.
func (h *NoteHandler) DeleteNote(c *gin.Context) {
	id, err := primitive.ObjectIDFromHex(c.Param("id"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid note id"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	uid, uname := middleware.CurrentUser(c)
	var existing models.OrderNote
	if err := h.db.Collection(db.ColOrderNotes).FindOne(ctx, bson.M{"_id": id, "owner_id": uid, "is_deleted": false}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "note not found"})
		return
	}

	if _, err := h.db.Collection(db.ColOrderNotes).UpdateOne(ctx, bson.M{"_id": id, "owner_id": uid}, bson.M{
		"$set": bson.M{"is_deleted": true, "updated_at": time.Now().UTC()},
	}); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete note"})
		return
	}

	h.audit.Log(ctx, uid, uname, "DELETE", "order_note", id.Hex(), "Deleted order note "+existing.Title, c.ClientIP(), existing, nil)
	c.JSON(http.StatusOK, gin.H{"message": "note deleted"})
}
