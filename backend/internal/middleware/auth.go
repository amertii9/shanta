package middleware

import (
	"context"
	"net/http"
	"strings"
	"time"

	"shanta-sira/backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
)

const (
	ContextUserIDKey   = "user_id"
	ContextUsernameKey = "username"
	ContextUserRoleKey = "user_role"
)

// Claims defines JWT payload for Shanta Sira users.
type Claims struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Role     string `json:"role"`
	jwt.RegisteredClaims
}

// GenerateToken signs a JWT for an authenticated user.
func GenerateToken(user models.User, secret string, expiryHours int) (string, error) {
	now := time.Now().UTC()
	claims := Claims{
		UserID:   user.ID.Hex(),
		Username: user.Username,
		Role:     user.Role,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   user.ID.Hex(),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(time.Duration(expiryHours) * time.Hour)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(secret))
}

// AuthRequired enforces a valid Bearer JWT on protected routes and verifies active user status in MongoDB.
func AuthRequired(jwtSecret string, database *mongo.Database) gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "missing authorization header"})
			return
		}
		parts := strings.SplitN(authHeader, " ", 2)
		if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid authorization format"})
			return
		}

		tokenStr := strings.TrimSpace(parts[1])
		claims := &Claims{}
		token, err := jwt.ParseWithClaims(tokenStr, claims, func(t *jwt.Token) (any, error) {
			if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
				return nil, jwt.ErrSignatureInvalid
			}
			return []byte(jwtSecret), nil
		})
		if err != nil || !token.Valid {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid or expired token"})
			return
		}

		username := claims.Username
		role := claims.Role
		if database != nil {
			oid, err := primitive.ObjectIDFromHex(claims.UserID)
			if err != nil {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "invalid user session"})
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
			defer cancel()
			var liveUser models.User
			if err := database.Collection("users").FindOne(ctx, bson.M{"_id": oid, "is_active": true}).Decode(&liveUser); err != nil {
				c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "account is inactive or no longer exists"})
				return
			}
			username = liveUser.Username
			role = liveUser.Role
		}

		c.Set(ContextUserIDKey, claims.UserID)
		c.Set(ContextUsernameKey, username)
		c.Set(ContextUserRoleKey, role)
		c.Next()
	}
}

// AdminOnly ensures the caller has the admin role.
func AdminOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		role, _ := c.Get(ContextUserRoleKey)
		if role != "admin" {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "admin role required"})
			return
		}
		c.Next()
	}
}

// CurrentUser extracts user ObjectID and username from Gin context.
func CurrentUser(c *gin.Context) (primitive.ObjectID, string) {
	uidStr, _ := c.Get(ContextUserIDKey)
	username, _ := c.Get(ContextUsernameKey)
	oid, _ := primitive.ObjectIDFromHex(uidStr.(string))
	uname, _ := username.(string)
	return oid, uname
}

// CurrentUserRole extracts the user's role from Gin context.
func CurrentUserRole(c *gin.Context) string {
	role, _ := c.Get(ContextUserRoleKey)
	r, _ := role.(string)
	return r
}
