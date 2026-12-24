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
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"golang.org/x/crypto/bcrypt"
)

// AuthHandler handles authentication and user management endpoints.
type AuthHandler struct {
	db    *mongo.Database
	cfg   *config.Config
	audit *services.AuditService
}

// NewAuthHandler constructs an AuthHandler.
func NewAuthHandler(database *mongo.Database, cfg *config.Config, audit *services.AuditService) *AuthHandler {
	return &AuthHandler{db: database, cfg: cfg, audit: audit}
}

type loginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// Login authenticates a user by username, email, or phone number and returns a JWT token.
func (h *AuthHandler) Login(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "username and password are required"})
		return
	}
	ident := strings.TrimSpace(req.Username)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var user models.User
	err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{
		"$or": []bson.M{
			{"username": ident},
			{"email": strings.ToLower(ident)},
			{"phone_number": ident},
		},
		"is_active": true,
	}).Decode(&user)
	if err != nil {
		// Fallback to normalized phone number match (e.g. 0911223344 vs +251911223344)
		foundByPhone := false
		if len(digitsOnly(ident)) >= 7 {
			if cur, pErr := h.db.Collection(db.ColUsers).Find(ctx, bson.M{"is_active": true, "phone_number": bson.M{"$nin": []string{"", " "}}}); pErr == nil {
				var candidates []models.User
				_ = cur.All(ctx, &candidates)
				cur.Close(ctx)
				for _, cand := range candidates {
					if phonesMatch(cand.PhoneNumber, ident) {
						user = cand
						foundByPhone = true
						break
					}
				}
			}
		}
		if !foundByPhone {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid credentials"})
			return
		}
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid credentials"})
		return
	}

	token, err := middleware.GenerateToken(user, h.cfg.JWTSecret, h.cfg.JWTExpiryHours)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate token"})
		return
	}

	h.audit.Log(ctx, user.ID, user.Username, "LOGIN", "user", user.ID.Hex(), "User logged in", c.ClientIP(), nil, nil)
	c.JSON(http.StatusOK, gin.H{
		"token": token,
		"user":  user,
	})
}

// Me returns the currently authenticated user profile.
func (h *AuthHandler) Me(c *gin.Context) {
	uid, _ := middleware.CurrentUser(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var user models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid, "is_active": true}).Decode(&user); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"user": user})
}

type createUserRequest struct {
	Username    string `json:"username" binding:"required,min=3"`
	Email       string `json:"email" binding:"required,email"`
	PhoneNumber string `json:"phone_number"`
	FullName    string `json:"full_name" binding:"required"`
	Password    string `json:"password" binding:"required,min=8"`
	Role        string `json:"role"`
}

type registerRequest struct {
	Username    string `json:"username" binding:"required,min=3"`
	Email       string `json:"email" binding:"required,email"`
	PhoneNumber string `json:"phone_number"`
	FullName    string `json:"full_name" binding:"required"`
	Password    string `json:"password" binding:"required,min=8"`
	Role        string `json:"role"`
}

// createPortalUser validates role defaults, hashes the password, inserts a new user, and seeds its workspace.
func createPortalUser(
	ctx context.Context,
	database *mongo.Database,
	jwtSecret string,
	username, email, phoneNumber, fullName, password, role string,
) (models.User, int, string) {
	cleanUsername := strings.TrimSpace(username)
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	cleanFullName := strings.TrimSpace(fullName)
	if len(cleanUsername) < 3 {
		return models.User{}, http.StatusBadRequest, "username must be at least 3 characters"
	}
	if cleanEmail == "" || !strings.Contains(cleanEmail, "@") {
		return models.User{}, http.StatusBadRequest, "valid email is required for website user"
	}
	if cleanFullName == "" {
		return models.User{}, http.StatusBadRequest, "full_name is required"
	}
	if len(password) < 8 {
		return models.User{}, http.StatusBadRequest, "password must be at least 8 characters"
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return models.User{}, http.StatusInternalServerError, "failed to hash password"
	}

	cleanRole := strings.ToLower(strings.TrimSpace(role))
	if cleanRole != "package_picker" && cleanRole != "package_sender" && cleanRole != "user" {
		cleanRole = "user"
	}

	encRecovery, _ := services.EncryptRecoverySecret(jwtSecret, password)
	now := time.Now().UTC()
	newUser := models.User{
		ID:                  primitive.NewObjectID(),
		Username:            cleanUsername,
		Email:               cleanEmail,
		PhoneNumber:         strings.TrimSpace(phoneNumber),
		FullName:            cleanFullName,
		PasswordHash:        string(hash),
		RecoveryPasswordEnc: encRecovery,
		Role:                cleanRole,
		IsActive:            true,
		CreatedAt:           now,
		UpdatedAt:           now,
	}

	if _, err := database.Collection(db.ColUsers).InsertOne(ctx, newUser); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return models.User{}, http.StatusConflict, "username or email already exists"
		}
		return models.User{}, http.StatusInternalServerError, "failed to create account"
	}
	if err := db.SeedUserWorkspace(ctx, database, newUser.ID); err != nil {
		return models.User{}, http.StatusInternalServerError, "failed to initialize user workspace"
	}
	return newUser, http.StatusCreated, ""
}

// Register creates a new user account with its own isolated cash wallets and FX rates.
func (h *AuthHandler) Register(c *gin.Context) {
	var req registerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	newUser, status, errMsg := createPortalUser(ctx, h.db, h.cfg.JWTSecret, req.Username, req.Email, req.PhoneNumber, req.FullName, req.Password, req.Role)
	if errMsg != "" {
		c.JSON(status, gin.H{"error": errMsg})
		return
	}

	token, err := middleware.GenerateToken(newUser, h.cfg.JWTSecret, h.cfg.JWTExpiryHours)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate token"})
		return
	}

	h.audit.Log(ctx, newUser.ID, newUser.Username, "REGISTER", "user", newUser.ID.Hex(), "Registered user "+newUser.Username, c.ClientIP(), nil, newUser)
	c.JSON(http.StatusCreated, gin.H{"token": token, "user": newUser})
}

// CreateUser allows an admin to add additional users as the business grows.
func (h *AuthHandler) CreateUser(c *gin.Context) {
	var req createUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	role := strings.ToLower(strings.TrimSpace(req.Role))
	if role != "admin" && role != "staff" && role != "user" && role != "package_picker" && role != "package_sender" {
		role = "user"
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to hash password"})
		return
	}

	encRecovery, _ := services.EncryptRecoverySecret(h.cfg.JWTSecret, req.Password)
	now := time.Now().UTC()
	newUser := models.User{
		ID:                  primitive.NewObjectID(),
		Username:            strings.TrimSpace(req.Username),
		Email:               strings.ToLower(strings.TrimSpace(req.Email)),
		PhoneNumber:         strings.TrimSpace(req.PhoneNumber),
		FullName:            strings.TrimSpace(req.FullName),
		PasswordHash:        string(hash),
		RecoveryPasswordEnc: encRecovery,
		Role:                role,
		IsActive:            true,
		CreatedAt:           now,
		UpdatedAt:           now,
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	if _, err := h.db.Collection(db.ColUsers).InsertOne(ctx, newUser); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "username or email already exists"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to create user"})
		return
	}
	_ = db.SeedUserWorkspace(ctx, h.db, newUser.ID)

	actorID, actorName := middleware.CurrentUser(c)
	h.audit.Log(ctx, actorID, actorName, "CREATE", "user", newUser.ID.Hex(), "Created user "+newUser.Username+" ("+role+")", c.ClientIP(), nil, newUser)
	c.JSON(http.StatusCreated, gin.H{"user": newUser})
}

// ListUsers returns all system users (admin only).
func (h *AuthHandler) ListUsers(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	cur, err := h.db.Collection(db.ColUsers).Find(ctx, bson.M{})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch users"})
		return
	}
	defer cur.Close(ctx)

	var users []models.User
	if err := cur.All(ctx, &users); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to decode users"})
		return
	}
	if users == nil {
		users = []models.User{}
	}
	c.JSON(http.StatusOK, gin.H{"users": users})
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password" binding:"required"`
	NewPassword     string `json:"new_password" binding:"required,min=8"`
}

// ChangePassword lets the logged-in user update their password.
func (h *AuthHandler) ChangePassword(c *gin.Context) {
	var req changePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	uid, uname := middleware.CurrentUser(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var user models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid}).Decode(&user); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.CurrentPassword)); err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "current password is incorrect"})
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to hash password"})
		return
	}
	encRecovery, _ := services.EncryptRecoverySecret(h.cfg.JWTSecret, req.NewPassword)
	_, err = h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": uid}, bson.M{
		"$set": bson.M{
			"password_hash":         string(hash),
			"recovery_password_enc": encRecovery,
			"updated_at":            time.Now().UTC(),
		},
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update password"})
		return
	}
	h.audit.Log(ctx, uid, uname, "UPDATE", "user", uid.Hex(), "Changed password", c.ClientIP(), nil, nil)
	c.JSON(http.StatusOK, gin.H{"message": "password updated"})
}

type updateProfileRequest struct {
	FullName    string `json:"full_name" binding:"required"`
	Email       string `json:"email" binding:"required,email"`
	PhoneNumber string `json:"phone_number"`
}

// UpdateProfile lets the signed-in user update their own full name and email address.
func (h *AuthHandler) UpdateProfile(c *gin.Context) {
	var req updateProfileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	uid, uname := middleware.CurrentUser(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var existing models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid, "is_active": true}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	setFields := bson.M{
		"full_name":    strings.TrimSpace(req.FullName),
		"email":        strings.ToLower(strings.TrimSpace(req.Email)),
		"phone_number": strings.TrimSpace(req.PhoneNumber),
		"updated_at":   time.Now().UTC(),
	}
	if _, err := h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": uid}, bson.M{"$set": setFields}); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			c.JSON(http.StatusConflict, gin.H{"error": "email is already in use"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update profile"})
		return
	}

	var updated models.User
	_ = h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid}).Decode(&updated)
	h.audit.Log(ctx, uid, uname, "UPDATE_PROFILE", "user", uid.Hex(), "Updated personal profile", c.ClientIP(), existing, updated)
	c.JSON(http.StatusOK, gin.H{"user": updated})
}

type updateSellingRatesRequest struct {
	USDToETB models.ExactRate `json:"usd_to_etb"`
	AEDToETB models.ExactRate `json:"aed_to_etb"`
	USDToAED models.ExactRate `json:"usd_to_aed"`
}

// UpdateSellingRates lets the signed-in user set or clear optional default exchange rates for selling products.
func (h *AuthHandler) UpdateSellingRates(c *gin.Context) {
	var req updateSellingRatesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.USDToETB.Decimal.IsNegative() || req.AEDToETB.Decimal.IsNegative() || req.USDToAED.Decimal.IsNegative() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "exchange rates cannot be negative"})
		return
	}

	uid, uname := middleware.CurrentUser(c)
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()

	var existing models.User
	if err := h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid, "is_active": true}).Decode(&existing); err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
		return
	}

	rates := models.SellingExchangeRates{}
	if req.USDToETB.Decimal.IsPositive() {
		r := models.NewExactRate(req.USDToETB.Decimal)
		rates.USDToETB = &r
	}
	if req.USDToAED.Decimal.IsPositive() {
		r := models.NewExactRate(req.USDToAED.Decimal)
		rates.USDToAED = &r
	}
	if req.AEDToETB.Decimal.IsPositive() {
		r := models.NewExactRate(req.AEDToETB.Decimal)
		rates.AEDToETB = &r
	} else if rates.USDToETB != nil && rates.USDToAED != nil {
		if derived, err := finance.DeriveAEDToETB(rates.USDToETB.Decimal, rates.USDToAED.Decimal); err == nil && derived.IsPositive() {
			r := models.NewExactRate(derived)
			rates.AEDToETB = &r
		}
	}

	now := time.Now().UTC()
	var updateDoc bson.M
	if rates.USDToETB == nil && rates.AEDToETB == nil && rates.USDToAED == nil {
		updateDoc = bson.M{
			"$unset": bson.M{"default_selling_rates": ""},
			"$set":   bson.M{"updated_at": now},
		}
	} else {
		updateDoc = bson.M{
			"$set": bson.M{
				"default_selling_rates": rates,
				"updated_at":            now,
			},
		}
	}

	if _, err := h.db.Collection(db.ColUsers).UpdateOne(ctx, bson.M{"_id": uid}, updateDoc); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update default selling exchange rates"})
		return
	}

	var updated models.User
	_ = h.db.Collection(db.ColUsers).FindOne(ctx, bson.M{"_id": uid}).Decode(&updated)
	h.audit.Log(ctx, uid, uname, "UPDATE_SELLING_RATES", "user", uid.Hex(), "Updated default selling exchange rates", c.ClientIP(), existing.DefaultSellingRates, updated.DefaultSellingRates)
	c.JSON(http.StatusOK, gin.H{"user": updated})
}
