package handlers

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"shanta-sira/backend/internal/db"
	"shanta-sira/backend/internal/finance"
	"shanta-sira/backend/internal/middleware"
	"shanta-sira/backend/internal/models"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// DashboardHandler serves combined & separated KPIs, cash balances, and chart series.
type DashboardHandler struct {
	db *mongo.Database
}

// NewDashboardHandler constructs a DashboardHandler.
func NewDashboardHandler(database *mongo.Database) *DashboardHandler {
	return &DashboardHandler{db: database}
}

func matchesMonthYear(t time.Time, month, year int) bool {
	if year > 0 && t.Year() != year {
		return false
	}
	if month > 0 && int(t.Month()) != month {
		return false
	}
	return true
}

// GetDashboard computes top-level KPIs, separated business summaries, and all 6 chart datasets.
func (h *DashboardHandler) GetDashboard(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	var tripOID *primitive.ObjectID
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid trip_id"})
			return
		}
		tripOID = &oid
	}
	filterMonth, _ := strconv.Atoi(strings.TrimSpace(c.Query("month")))
	filterYear, _ := strconv.Atoi(strings.TrimSpace(c.Query("year")))
	activity := strings.TrimSpace(c.Query("activity"))
	if activity == "" {
		activity = "all"
	}

	uid, _ := middleware.CurrentUser(c)

	// Active trip status
	var activeTrip *models.Trip
	var ongoing models.Trip
	if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"owner_id": uid, "status": models.TripStatusOngoing, "is_deleted": false}, options.FindOne().SetSort(bson.D{{Key: "departure_date", Value: -1}})).Decode(&ongoing); err == nil {
		activeTrip = &ongoing
	} else {
		var latest models.Trip
		if err := h.db.Collection(db.ColTrips).FindOne(ctx, bson.M{"owner_id": uid, "is_deleted": false}, options.FindOne().SetSort(bson.D{{Key: "departure_date", Value: -1}})).Decode(&latest); err == nil {
			activeTrip = &latest
		}
	}

	// Trip name lookup for Revenue by Trip chart
	tripNameMap := map[primitive.ObjectID]string{}
	if tCur, err := h.db.Collection(db.ColTrips).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}); err == nil {
		var allTrips []models.Trip
		_ = tCur.All(ctx, &allTrips)
		tCur.Close(ctx)
		for _, t := range allTrips {
			tripNameMap[t.ID] = t.TripCode
		}
	}

	// Current FX rate
	var fx models.ExchangeRate
	fxOpts := options.FindOne().SetSort(bson.D{{Key: "effective_date", Value: -1}, {Key: "created_at", Value: -1}})
	if tripOID != nil {
		if err := h.db.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": uid, "trip_id": tripOID}, fxOpts).Decode(&fx); err != nil {
			_ = h.db.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": uid, "trip_id": nil}, fxOpts).Decode(&fx)
		}
	} else {
		_ = h.db.Collection(db.ColExchangeRates).FindOne(ctx, bson.M{"owner_id": uid, "trip_id": nil}, fxOpts).Decode(&fx)
	}

	// Cash & bank balances
	bankTotalETB := decimal.Zero
	var banks []models.BankAccount
	if cur, err := h.db.Collection(db.ColBankAccounts).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}); err == nil {
		_ = cur.All(ctx, &banks)
		cur.Close(ctx)
		for _, b := range banks {
			bankTotalETB = bankTotalETB.Add(b.CurrentBalance.Decimal)
		}
	}

	cashByCurrency := map[string]decimal.Decimal{
		"ETB": decimal.Zero,
		"USD": decimal.Zero,
		"AED": decimal.Zero,
	}
	var cashes []models.CashAccount
	if cur, err := h.db.Collection(db.ColCashAccounts).Find(ctx, bson.M{"owner_id": uid, "is_deleted": false}); err == nil {
		_ = cur.All(ctx, &cashes)
		cur.Close(ctx)
		for _, ca := range cashes {
			cashByCurrency[ca.Currency] = cashByCurrency[ca.Currency].Add(ca.CurrentBalance.Decimal)
		}
	}

	usdInETB := cashByCurrency["USD"].Mul(fx.USDToETB.Decimal)
	aedInETB := cashByCurrency["AED"].Mul(fx.AEDToETB.Decimal)
	totalCashAvailableETB := finance.RoundMoney(bankTotalETB.Add(cashByCurrency["ETB"]).Add(usdInETB).Add(aedInETB))

	monthlyRev := map[string]decimal.Decimal{}
	monthlyExp := map[string]decimal.Decimal{}
	monthlyCOGS := map[string]decimal.Decimal{}
	revByTrip := map[string]decimal.Decimal{}

	// Expenses (excluding capitalized allocations)
	expFilter := bson.M{"owner_id": uid, "is_deleted": false}
	if tripOID != nil {
		expFilter["trip_id"] = *tripOID
	}
	totalOperatingExpenses := decimal.Zero
	packageExpenses := decimal.Zero
	personalInvExpenses := decimal.Zero
	expensesByCategory := map[string]decimal.Decimal{}
	if cur, err := h.db.Collection(db.ColExpenses).Find(ctx, expFilter); err == nil {
		defer cur.Close(ctx)
		for cur.Next(ctx) {
			var doc models.Expense
			if err := cur.Decode(&doc); err == nil {
				if !matchesMonthYear(doc.Date, filterMonth, filterYear) {
					continue
				}
				unallocated := doc.AmountETB.Decimal.Sub(doc.AllocatedAmountETB.Decimal)
				if unallocated.IsNegative() {
					unallocated = decimal.Zero
				}
				totalOperatingExpenses = totalOperatingExpenses.Add(unallocated)
				includeInChart := activity == "all" ||
					(activity == "package_service" && doc.ExpenseType == "package_service_expense") ||
					(activity == "personal_product" && doc.ExpenseType == "personal_inventory_expense")
				if includeInChart {
					expensesByCategory[doc.Category] = expensesByCategory[doc.Category].Add(unallocated)
					mKey := doc.Date.Format("2006-01")
					monthlyExp[mKey] = monthlyExp[mKey].Add(unallocated)
				}
				if doc.ExpenseType == "package_service_expense" {
					packageExpenses = packageExpenses.Add(unallocated)
				} else if doc.ExpenseType == "personal_inventory_expense" {
					personalInvExpenses = personalInvExpenses.Add(unallocated)
				}
			}
		}
	}

	// Packages (earned revenue ONLY when Delivered)
	pkgFilter := bson.M{"owner_id": uid, "is_deleted": false}
	if tripOID != nil {
		pkgFilter["trip_id"] = *tripOID
	}
	var packagesCollected, packagesDelivered int64
	packageEarnedRevenue := decimal.Zero
	earnedByCust := map[primitive.ObjectID]decimal.Decimal{}
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, pkgFilter); err == nil {
		defer cur.Close(ctx)
		for cur.Next(ctx) {
			var p models.Package
			if err := cur.Decode(&p); err == nil {
				if p.Status != models.PkgStatusCancelled && matchesMonthYear(p.CollectionDate, filterMonth, filterYear) {
					packagesCollected++
				}
				if p.Status == models.PkgStatusDelivered {
					dt := p.CollectionDate
					if p.DeliveryInfo != nil {
						dt = p.DeliveryInfo.DeliveryDate
					}
					if !matchesMonthYear(dt, filterMonth, filterYear) {
						continue
					}
					packagesDelivered++
					packageEarnedRevenue = packageEarnedRevenue.Add(p.AgreedTotalETB.Decimal)
					earnedByCust[p.CustomerID] = earnedByCust[p.CustomerID].Add(p.AgreedTotalETB.Decimal)
					if activity == "all" || activity == "package_service" {
						mKey := dt.Format("2006-01")
						monthlyRev[mKey] = monthlyRev[mKey].Add(p.AgreedTotalETB.Decimal)
						tLabel := tripNameMap[p.TripID]
						if tLabel == "" {
							tLabel = "Trip"
						}
						revByTrip[tLabel] = revByTrip[tLabel].Add(p.AgreedTotalETB.Decimal)
					}
				}
			}
		}
	}

	// Customer payments
	payFilter := bson.M{"owner_id": uid, "is_deleted": false}
	if tripOID != nil {
		payFilter["trip_id"] = *tripOID
	}
	customerPaymentsReceived := decimal.Zero
	paidByCust := map[primitive.ObjectID]decimal.Decimal{}
	if cur, err := h.db.Collection(db.ColPayments).Find(ctx, payFilter); err == nil {
		defer cur.Close(ctx)
		for cur.Next(ctx) {
			var pay models.Payment
			if err := cur.Decode(&pay); err == nil {
				if !matchesMonthYear(pay.PaymentDate, filterMonth, filterYear) {
					continue
				}
				customerPaymentsReceived = customerPaymentsReceived.Add(pay.AmountETB.Decimal)
				paidByCust[pay.CustomerID] = paidByCust[pay.CustomerID].Add(pay.AmountETB.Decimal)
			}
		}
	}
	// Compute receivables and unearned deposits per customer so one customer's advance never cancels another's unpaid debt.
	outstandingPackagePayments := decimal.Zero
	unearnedDeposits := decimal.Zero
	custSet := map[primitive.ObjectID]bool{}
	for cid := range earnedByCust {
		custSet[cid] = true
	}
	for cid := range paidByCust {
		custSet[cid] = true
	}
	for cid := range custSet {
		diff := earnedByCust[cid].Sub(paidByCust[cid])
		if diff.IsPositive() {
			outstandingPackagePayments = outstandingPackagePayments.Add(diff)
		} else if diff.IsNegative() {
			unearnedDeposits = unearnedDeposits.Add(diff.Abs())
		}
	}

	// Personal purchases, inventory, sales
	invFilter := bson.M{"owner_id": uid, "is_deleted": false}
	if tripOID != nil {
		invFilter["trip_id"] = *tripOID
	}
	totalPurchaseInvestment := decimal.Zero
	remainingInventoryValue := decimal.Zero
	if cur, err := h.db.Collection(db.ColInventory).Find(ctx, invFilter); err == nil {
		defer cur.Close(ctx)
		for cur.Next(ctx) {
			var inv models.InventoryBatch
			if err := cur.Decode(&inv); err == nil {
				totalPurchaseInvestment = totalPurchaseInvestment.Add(inv.PurchaseCostETB.Decimal)
				remainingInventoryValue = remainingInventoryValue.Add(decimal.NewFromInt(int64(inv.QuantityAvailable)).Mul(inv.LandedUnitCostETB.Decimal))
			}
		}
	}

	saleFilter := bson.M{"owner_id": uid, "is_deleted": false}
	if tripOID != nil {
		saleFilter["trip_id"] = *tripOID
	}
	salesRevenue := decimal.Zero
	salesCOGS := decimal.Zero
	outstandingSalesPayments := decimal.Zero
	if cur, err := h.db.Collection(db.ColSales).Find(ctx, saleFilter); err == nil {
		defer cur.Close(ctx)
		for cur.Next(ctx) {
			var sl models.Sale
			if err := cur.Decode(&sl); err == nil {
				if !matchesMonthYear(sl.SaleDate, filterMonth, filterYear) {
					continue
				}
				salesRevenue = salesRevenue.Add(sl.TotalRevenueETB.Decimal)
				salesCOGS = salesCOGS.Add(sl.COGS_ETB.Decimal)
				outstandingSalesPayments = outstandingSalesPayments.Add(sl.OutstandingBalanceETB.Decimal)
				if activity == "all" || activity == "personal_product" {
					mKey := sl.SaleDate.Format("2006-01")
					monthlyRev[mKey] = monthlyRev[mKey].Add(sl.TotalRevenueETB.Decimal)
					monthlyCOGS[mKey] = monthlyCOGS[mKey].Add(sl.COGS_ETB.Decimal)
					tLabel := tripNameMap[sl.TripID]
					if tLabel == "" {
						tLabel = "Trip"
					}
					revByTrip[tLabel] = revByTrip[tLabel].Add(sl.TotalRevenueETB.Decimal)
				}
			}
		}
	}

	salesGrossProfit := salesRevenue.Sub(salesCOGS)
	packageServiceProfit := packageEarnedRevenue.Sub(packageExpenses)
	totalBusinessRevenue := packageEarnedRevenue.Add(salesRevenue)
	totalGrossProfit := packageEarnedRevenue.Add(salesGrossProfit)
	netBusinessProfit := totalBusinessRevenue.Sub(salesCOGS).Sub(totalOperatingExpenses)
	totalOutstandingCustomerPayments := outstandingPackagePayments.Add(outstandingSalesPayments)
	totalAssets := totalCashAvailableETB.Add(remainingInventoryValue).Add(totalOutstandingCustomerPayments)
	totalLiabilities := unearnedDeposits

	topRevenue := totalBusinessRevenue
	topExpenses := totalOperatingExpenses
	topNetProfit := netBusinessProfit
	topOutstanding := totalOutstandingCustomerPayments
	topInventoryVal := remainingInventoryValue
	if activity == "package_service" {
		topRevenue = packageEarnedRevenue
		topExpenses = packageExpenses
		topNetProfit = packageServiceProfit
		topOutstanding = outstandingPackagePayments
		topInventoryVal = decimal.Zero
	} else if activity == "personal_product" {
		topRevenue = salesRevenue
		topExpenses = personalInvExpenses
		topNetProfit = salesGrossProfit.Sub(personalInvExpenses)
		topOutstanding = outstandingSalesPayments
	}

	catSeries := make([]gin.H, 0, len(expensesByCategory))
	for name, val := range expensesByCategory {
		catSeries = append(catSeries, gin.H{"category": name, "amount_etb": models.NewMoney(finance.RoundMoney(val))})
	}

	monthSet := map[string]bool{}
	for k := range monthlyRev {
		monthSet[k] = true
	}
	for k := range monthlyExp {
		monthSet[k] = true
	}
	months := make([]string, 0, len(monthSet))
	for m := range monthSet {
		months = append(months, m)
	}
	sort.Strings(months)
	monthlySeries := make([]gin.H, 0, len(months))
	for _, m := range months {
		r := monthlyRev[m]
		e := monthlyExp[m]
		cgs := monthlyCOGS[m]
		p := r.Sub(cgs).Sub(e)
		monthlySeries = append(monthlySeries, gin.H{
			"month":       m,
			"revenue_etb": models.NewMoney(finance.RoundMoney(r)),
			"expense_etb": models.NewMoney(finance.RoundMoney(e)),
			"profit_etb":  models.NewMoney(finance.RoundMoney(p)),
		})
	}

	tripRevSeries := make([]gin.H, 0, len(revByTrip))
	for tCode, val := range revByTrip {
		tripRevSeries = append(tripRevSeries, gin.H{"trip_code": tCode, "revenue_etb": models.NewMoney(finance.RoundMoney(val))})
	}

	c.JSON(http.StatusOK, gin.H{
		"top_kpis": gin.H{
			"total_business_revenue_etb":        models.NewMoney(finance.RoundMoney(topRevenue)),
			"total_business_expenses_etb":       models.NewMoney(finance.RoundMoney(topExpenses)),
			"net_profit_etb":                    models.NewMoney(finance.RoundMoney(topNetProfit)),
			"outstanding_customer_payments_etb": models.NewMoney(finance.RoundMoney(topOutstanding)),
			"total_inventory_value_etb":         models.NewMoney(finance.RoundMoney(topInventoryVal)),
			"cash_available_etb":                models.NewMoney(totalCashAvailableETB),
			"active_trip":                       activeTrip,
		},
		"balances": gin.H{
			"bank_etb": models.NewMoney(finance.RoundMoney(bankTotalETB)),
			"cash_etb": models.NewMoney(finance.RoundMoney(cashByCurrency["ETB"])),
			"cash_usd": models.NewMoney(finance.RoundMoney(cashByCurrency["USD"])),
			"cash_aed": models.NewMoney(finance.RoundMoney(cashByCurrency["AED"])),
			"fx_rate":  fx,
		},
		"package_delivery_business": gin.H{
			"packages_collected":           packagesCollected,
			"packages_delivered":           packagesDelivered,
			"total_service_charges_earned": models.NewMoney(finance.RoundMoney(packageEarnedRevenue)),
			"total_customer_payments":      models.NewMoney(finance.RoundMoney(customerPaymentsReceived)),
			"outstanding_package_payments": models.NewMoney(finance.RoundMoney(outstandingPackagePayments)),
			"package_related_expenses":     models.NewMoney(finance.RoundMoney(packageExpenses)),
			"package_service_profit":       models.NewMoney(finance.RoundMoney(packageServiceProfit)),
		},
		"personal_product_business": gin.H{
			"total_purchase_investment":  models.NewMoney(finance.RoundMoney(totalPurchaseInvestment)),
			"total_sales_revenue":        models.NewMoney(finance.RoundMoney(salesRevenue)),
			"cost_of_goods_sold":         models.NewMoney(finance.RoundMoney(salesCOGS)),
			"gross_profit":               models.NewMoney(finance.RoundMoney(salesGrossProfit)),
			"remaining_inventory_value":  models.NewMoney(finance.RoundMoney(remainingInventoryValue)),
			"outstanding_sales_payments": models.NewMoney(finance.RoundMoney(outstandingSalesPayments)),
		},
		"overall_business": gin.H{
			"total_revenue":            models.NewMoney(finance.RoundMoney(totalBusinessRevenue)),
			"total_operating_expenses": models.NewMoney(finance.RoundMoney(totalOperatingExpenses)),
			"total_gross_profit":       models.NewMoney(finance.RoundMoney(totalGrossProfit)),
			"net_business_profit":      models.NewMoney(finance.RoundMoney(netBusinessProfit)),
			"total_assets":             models.NewMoney(finance.RoundMoney(totalAssets)),
			"total_liabilities":        models.NewMoney(finance.RoundMoney(totalLiabilities)),
		},
		"charts": gin.H{
			"expenses_by_category": catSeries,
			"monthly_series":       monthlySeries,
			"revenue_by_trip":      tripRevSeries,
			"package_vs_product": []gin.H{
				{"name": "Package Services", "revenue_etb": models.NewMoney(finance.RoundMoney(packageEarnedRevenue))},
				{"name": "Personal Sales", "revenue_etb": models.NewMoney(finance.RoundMoney(salesRevenue))},
			},
		},
	})
}
