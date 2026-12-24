package server

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/handlers"
	"shanta-sira/backend/internal/middleware"
	"shanta-sira/backend/internal/services"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	mongo "shanta-sira/backend/internal/pgstore"
)

// NewRouter builds and returns the configured Gin engine with all API routes.
func NewRouter(cfg *config.Config, database *mongo.Database) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

	r.Use(cors.New(cors.Config{
		AllowOrigins:     cfg.AllowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization"},
		ExposeHeaders:    []string{"Content-Length", "Content-Disposition"},
		AllowCredentials: true,
	}))

	_ = os.MkdirAll(cfg.UploadDir, 0o755)
	_ = os.MkdirAll(cfg.BackupDir, 0o755)
	r.GET("/uploads/*filepath", func(c *gin.Context) {
		relPath := "/uploads" + c.Param("filepath")
		if contentType, data, err := database.GetUpload(c.Request.Context(), relPath); err == nil {
			c.Data(http.StatusOK, contentType, data)
			return
		}
		clean := filepath.Clean(strings.TrimPrefix(c.Param("filepath"), "/"))
		if clean == "." || strings.HasPrefix(clean, "..") {
			c.Status(http.StatusNotFound)
			return
		}
		diskPath := filepath.Join(filepath.Clean(cfg.UploadDir), clean)
		c.File(diskPath)
	})

	auditSvc := services.NewAuditService(database)
	ledgerSvc := services.NewLedgerService(database)

	authH := handlers.NewAuthHandler(database, cfg, auditSvc)
	tripH := handlers.NewTripHandler(database, ledgerSvc, auditSvc)
	finH := handlers.NewFinanceHandler(database, ledgerSvc, auditSvc)
	dashH := handlers.NewDashboardHandler(database)
	uploadH := handlers.NewUploadHandler(cfg, database)
	expH := handlers.NewExpenseHandler(database, ledgerSvc, auditSvc)
	custH := handlers.NewCustomerHandler(database, cfg, auditSvc)
	pkgH := handlers.NewPackageHandler(database, ledgerSvc, auditSvc)
	invH := handlers.NewInventoryHandler(database, ledgerSvc, auditSvc)
	salesH := handlers.NewSalesHandler(database, ledgerSvc, auditSvc)
	repH := handlers.NewReportsHandler(database)
	opsH := handlers.NewOpsHandler(database, cfg, auditSvc)
	adminH := handlers.NewAdminHandler(database, cfg, ledgerSvc, auditSvc)
	noteH := handlers.NewNoteHandler(database, auditSvc)

	r.GET("/api/v1/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "app": "Shanta", "db": "postgres"})
	})

	api := r.Group("/api/v1")
	{
		api.POST("/auth/login", authH.Login)
		api.POST("/auth/register", authH.Register)

		protected := api.Group("")
		protected.Use(middleware.AuthRequired(cfg.JWTSecret, database))
		{
			protected.GET("/auth/me", authH.Me)
			protected.PATCH("/auth/profile", authH.UpdateProfile)
			protected.PATCH("/auth/selling-rates", authH.UpdateSellingRates)
			protected.POST("/auth/change-password", authH.ChangePassword)

			admin := protected.Group("")
			admin.Use(middleware.AdminOnly())
			{
				admin.GET("/users", authH.ListUsers)
				admin.POST("/users", authH.CreateUser)
				admin.GET("/audit-logs", opsH.ListAuditLogs)
				admin.GET("/backups", opsH.ListBackups)
				admin.POST("/backups", opsH.CreateBackup)
				admin.GET("/backups/:filename", opsH.DownloadBackup)

				// Dedicated Admin Control Center routes (/api/v1/admin/*)
				adminGroup := admin.Group("/admin")
				{
					adminGroup.GET("/overview", adminH.GetOverview)
					adminGroup.GET("/users", adminH.ListUsers)
					adminGroup.POST("/users", authH.CreateUser)
					adminGroup.PATCH("/users/:id", adminH.UpdateUser)
					adminGroup.DELETE("/users/:id", adminH.DeleteUser)
					adminGroup.POST("/users/:id/reset-password", adminH.ResetUserPassword)
					adminGroup.GET("/users/:id/recovery-password", adminH.GetRecoveryPassword)
					adminGroup.POST("/users/:id/recovery-password", adminH.GenerateRecoveryPassword)
					adminGroup.GET("/expenses", adminH.ListAllExpenses)
					adminGroup.PATCH("/expenses/:id", adminH.UpdateExpense)
					adminGroup.DELETE("/expenses/:id", adminH.DeleteExpense)
					adminGroup.GET("/trips", adminH.ListAllTrips)
					adminGroup.PATCH("/trips/:id", adminH.UpdateTrip)
					adminGroup.DELETE("/trips/:id", adminH.DeleteTrip)
					adminGroup.GET("/audit-logs", opsH.ListAuditLogs)
					adminGroup.GET("/backups", opsH.ListBackups)
					adminGroup.POST("/backups", opsH.CreateBackup)
					adminGroup.GET("/backups/:filename", opsH.DownloadBackup)
				}
			}

			// Dashboard
			protected.GET("/dashboard", dashH.GetDashboard)

			// Trips
			protected.GET("/trips", tripH.ListTrips)
			protected.GET("/trips/:id", tripH.GetTrip)
			protected.POST("/trips", tripH.CreateTrip)
			protected.PUT("/trips/:id", tripH.UpdateTrip)
			protected.DELETE("/trips/:id", tripH.DeleteTrip)

			// Finances: Bank accounts, Cash accounts, Exchange rates, Currency exchanges, Ledger
			protected.GET("/bank-accounts", finH.ListBankAccounts)
			protected.POST("/bank-accounts", finH.CreateBankAccount)
			protected.PATCH("/bank-accounts/:id", finH.UpdateBankAccount)
			protected.PUT("/bank-accounts/:id", finH.UpdateBankAccount)
			protected.DELETE("/bank-accounts/:id", finH.DeleteBankAccount)

			protected.GET("/cash-accounts", finH.ListCashAccounts)
			protected.POST("/cash-accounts/:id/adjust", finH.AdjustCashAccount)

			protected.GET("/exchange-rates", finH.GetExchangeRates)
			protected.POST("/exchange-rates", finH.UpsertExchangeRate)

			protected.GET("/currency-exchanges", finH.ListCurrencyExchanges)
			protected.POST("/currency-exchanges", finH.CreateCurrencyExchange)

			protected.GET("/financial-transactions", finH.ListFinancialTransactions)

			// Uploads
			protected.POST("/uploads", uploadH.UploadFiles)

			// Expenses & Custom Categories
			protected.GET("/expense-categories", expH.ListCategories)
			protected.POST("/expense-categories", expH.CreateCategory)
			protected.PATCH("/expense-categories/:id", expH.UpdateCategory)
			protected.PUT("/expense-categories/:id", expH.UpdateCategory)
			protected.DELETE("/expense-categories/:id", expH.DeleteCategory)
			protected.GET("/expenses", expH.ListExpenses)
			protected.POST("/expenses", expH.CreateExpense)
			protected.DELETE("/expenses/:id", expH.DeleteExpense)

			// Customers & Statements
			protected.GET("/customers", custH.ListCustomers)
			protected.GET("/customers/:id/statement", custH.GetCustomerStatement)
			protected.POST("/customers", custH.CreateCustomer)
			protected.PUT("/customers/:id", custH.UpdateCustomer)

			// Packages & Delivery
			protected.GET("/packages", pkgH.ListPackages)
			protected.GET("/packages/sender-suggestions", pkgH.SuggestSenders)
			protected.GET("/packages/pending-approvals", pkgH.ListPendingApprovals)
			protected.POST("/packages", pkgH.CreatePackage)
			protected.PATCH("/packages/:id", pkgH.UpdatePackage)
			protected.PUT("/packages/:id", pkgH.UpdatePackage)
			protected.DELETE("/packages/:id", pkgH.DeletePackage)
			protected.POST("/packages/:id/approve", pkgH.ApprovePackage)
			protected.POST("/packages/:id/reject", pkgH.RejectPackage)
			protected.PATCH("/packages/:id/status", pkgH.UpdatePackageStatus)
			protected.POST("/packages/deliver", pkgH.DeliverPackages)

			// Customer Payments
			protected.GET("/payments", pkgH.ListPayments)
			protected.POST("/payments", pkgH.CreatePayment)
			protected.DELETE("/payments/:id", pkgH.DeletePayment)

			// Personal Products, Purchases, Inventory & Landed Cost Allocations
			protected.GET("/products", invH.ListProducts)
			protected.GET("/purchases", invH.ListPurchases)
			protected.POST("/purchases", invH.CreatePurchase)
			protected.PATCH("/purchases/:id", invH.UpdatePurchase)
			protected.DELETE("/purchases/:id", invH.DeletePurchase)
			protected.GET("/inventory", invH.ListInventory)
			protected.PATCH("/inventory/:id", invH.UpdateInventory)
			protected.DELETE("/inventory/:id", invH.DeleteInventory)
			protected.GET("/expense-allocations", invH.ListAllocations)
			protected.POST("/expense-allocations", invH.AllocateExpense)

			// Sales
			protected.GET("/sales", salesH.ListSales)
			protected.POST("/sales", salesH.CreateSale)
			protected.POST("/sales/:id/payments", salesH.CollectSalePayment)

			// Reports (JSON, PDF, Excel)
			protected.GET("/reports/:type", repH.GetReport)

			// Global Search
			protected.GET("/search", opsH.GlobalSearch)

			// Order Notes
			protected.GET("/notes", noteH.ListNotes)
			protected.POST("/notes", noteH.CreateNote)
			protected.PATCH("/notes/:id", noteH.UpdateNote)
			protected.PUT("/notes/:id", noteH.UpdateNote)
			protected.DELETE("/notes/:id", noteH.DeleteNote)
		}
	}

	return r
}
