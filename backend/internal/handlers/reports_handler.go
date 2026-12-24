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
	"shanta-sira/backend/internal/reports"

	"github.com/gin-gonic/gin"
	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	mongo "shanta-sira/backend/internal/pgstore"
	"shanta-sira/backend/internal/pgstore/options"
)

// ReportsHandler generates all 10 business reports in JSON, PDF, or Excel (.xlsx).
type ReportsHandler struct {
	db *mongo.Database
}

// NewReportsHandler constructs a ReportsHandler.
func NewReportsHandler(database *mongo.Database) *ReportsHandler {
	return &ReportsHandler{db: database}
}

type reportParams struct {
	ownerOID    primitive.ObjectID
	tripOID     *primitive.ObjectID
	customerOID *primitive.ObjectID
	fromDate    *time.Time
	toDate      *time.Time
	subtitle    string
}

func parseReportParams(c *gin.Context) (reportParams, error) {
	uid, _ := middleware.CurrentUser(c)
	p := reportParams{ownerOID: uid}
	parts := []string{"Generated " + time.Now().UTC().Format("2006-01-02")}
	if tid := strings.TrimSpace(c.Query("trip_id")); tid != "" {
		oid, err := primitive.ObjectIDFromHex(tid)
		if err != nil {
			return p, fmt.Errorf("invalid trip_id")
		}
		p.tripOID = &oid
		parts = append(parts, "Trip filtered")
	}
	if cid := strings.TrimSpace(c.Query("customer_id")); cid != "" {
		oid, err := primitive.ObjectIDFromHex(cid)
		if err != nil {
			return p, fmt.Errorf("invalid customer_id")
		}
		p.customerOID = &oid
	}
	if f := strings.TrimSpace(c.Query("from")); f != "" {
		t, err := parseFlexibleDate(f)
		if err != nil {
			return p, fmt.Errorf("invalid from date")
		}
		p.fromDate = &t
		parts = append(parts, "From "+f)
	}
	if to := strings.TrimSpace(c.Query("to")); to != "" {
		t, err := parseFlexibleDate(to)
		if err != nil {
			return p, fmt.Errorf("invalid to date")
		}
		end := t.Add(24*time.Hour - time.Second)
		p.toDate = &end
		parts = append(parts, "To "+to)
	}
	p.subtitle = strings.Join(parts, " | ")
	return p, nil
}

func dateFilter(p reportParams, field string, filter bson.M) {
	if p.fromDate == nil && p.toDate == nil {
		return
	}
	r := bson.M{}
	if p.fromDate != nil {
		r["$gte"] = *p.fromDate
	}
	if p.toDate != nil {
		r["$lte"] = *p.toDate
	}
	filter[field] = r
}

// GetReport serves GET /reports/:type?format=json|pdf|xlsx&trip_id=...&from=...&to=...
func (h *ReportsHandler) GetReport(c *gin.Context) {
	repType := strings.TrimSpace(c.Param("type"))
	format := strings.ToLower(strings.TrimSpace(c.DefaultQuery("format", "json")))

	params, err := parseReportParams(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()

	var table reports.ReportTable
	switch repType {
	case "trip-financial":
		table, err = h.buildTripFinancialReport(ctx, params)
	case "expenses":
		table, err = h.buildExpenseReport(ctx, params)
	case "customer-packages":
		table, err = h.buildCustomerPackageReport(ctx, params)
	case "customer-statement":
		table, err = h.buildCustomerStatementReport(ctx, params)
	case "outstanding-payments":
		table, err = h.buildOutstandingPaymentReport(ctx, params)
	case "product-purchases":
		table, err = h.buildProductPurchaseReport(ctx, params)
	case "inventory":
		table, err = h.buildInventoryReport(ctx, params)
	case "sales":
		table, err = h.buildSalesReport(ctx, params)
	case "profit-and-loss":
		table, err = h.buildProfitAndLossReport(ctx, params)
	case "cash-flow":
		table, err = h.buildCashFlowReport(ctx, params)
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "unknown report type"})
		return
	}
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	switch format {
	case "json", "":
		c.JSON(http.StatusOK, gin.H{"report": table})
	case "pdf":
		data, err := reports.RenderPDF(table)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to render PDF"})
			return
		}
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s.pdf", repType))
		c.Data(http.StatusOK, "application/pdf", data)
	case "xlsx":
		data, err := reports.RenderExcel(table)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to render Excel"})
			return
		}
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s.xlsx", repType))
		c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
	default:
		c.JSON(http.StatusBadRequest, gin.H{"error": "format must be json, pdf, or xlsx"})
	}
}

func (h *ReportsHandler) buildTripFinancialReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["_id"] = *p.tripOID
	}
	dateFilter(p, "departure_date", filter)
	cur, err := h.db.Collection(db.ColTrips).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "departure_date", Value: -1}}))
	if err != nil {
		return reports.ReportTable{}, err
	}
	defer cur.Close(ctx)
	var trips []models.Trip
	_ = cur.All(ctx, &trips)

	th := &TripHandler{db: h.db}
	rows := make([][]string, 0, len(trips))
	totRev, totExp, totProfit := decimal.Zero, decimal.Zero, decimal.Zero
	for _, t := range trips {
		s, _ := th.computeTripSummary(ctx, t)
		rows = append(rows, []string{
			t.TripCode,
			t.Name,
			t.Status,
			s.TotalTripExpensesETB.StringFixed(2),
			s.PackageRevenueEarnedETB.StringFixed(2),
			s.PersonalSalesRevenueETB.StringFixed(2),
			s.NetTripProfitETB.StringFixed(2),
		})
		totRev = totRev.Add(s.TotalTripRevenueETB.Decimal)
		totExp = totExp.Add(s.TotalTripExpensesETB.Decimal)
		totProfit = totProfit.Add(s.NetTripProfitETB.Decimal)
	}
	return reports.ReportTable{
		Key:      "trip-financial",
		Title:    "Trip Financial Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Code", "Trip Name", "Status", "Expenses (ETB)", "Pkg Rev (ETB)", "Sales Rev (ETB)", "Net Profit (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Trip Revenue (ETB)", Value: finance.RoundMoney(totRev).StringFixed(2)},
			{Label: "Total Operating Expenses (ETB)", Value: finance.RoundMoney(totExp).StringFixed(2)},
			{Label: "Combined Net Trip Profit (ETB)", Value: finance.RoundMoney(totProfit).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildExpenseReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "date", filter)
	cur, err := h.db.Collection(db.ColExpenses).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "date", Value: -1}}))
	if err != nil {
		return reports.ReportTable{}, err
	}
	defer cur.Close(ctx)
	var list []models.Expense
	_ = cur.All(ctx, &list)

	rows := make([][]string, 0, len(list))
	totETB, totCap := decimal.Zero, decimal.Zero
	for _, e := range list {
		catDisplay := e.Category
		if e.Nights != nil && *e.Nights > 0 {
			catDisplay = fmt.Sprintf("%s (%d nights)", e.Category, *e.Nights)
		}
		rows = append(rows, []string{
			e.Date.Format("2006-01-02"),
			e.Title,
			catDisplay,
			e.ExpenseType,
			e.OriginalAmount.StringFixed(2) + " " + e.OriginalCurrency,
			e.AmountETB.StringFixed(2),
			e.AllocatedAmountETB.StringFixed(2),
		})
		totETB = totETB.Add(e.AmountETB.Decimal)
		totCap = totCap.Add(e.AllocatedAmountETB.Decimal)
	}
	return reports.ReportTable{
		Key:      "expenses",
		Title:    "Expense Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Date", "Title", "Category", "Type", "Original", "Amount (ETB)", "Capitalized (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Recorded Expenses (ETB)", Value: finance.RoundMoney(totETB).StringFixed(2)},
			{Label: "Capitalized into Inventory (ETB)", Value: finance.RoundMoney(totCap).StringFixed(2)},
			{Label: "Net Operating Expenses (ETB)", Value: finance.RoundMoney(totETB.Sub(totCap)).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildCustomerPackageReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["trip_id"] = *p.tripOID
	}
	if p.customerOID != nil {
		filter["customer_id"] = *p.customerOID
	}
	dateFilter(p, "collection_date", filter)
	cur, err := h.db.Collection(db.ColPackages).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "collection_date", Value: -1}}))
	if err != nil {
		return reports.ReportTable{}, err
	}
	defer cur.Close(ctx)
	var list []models.Package
	_ = cur.All(ctx, &list)

	rows := make([][]string, 0, len(list))
	totAgreed, totEarned := decimal.Zero, decimal.Zero
	for _, pkg := range list {
		rows = append(rows, []string{
			pkg.PackageCode,
			pkg.CustomerName,
			pkg.ItemName,
			pkg.PricingMethod,
			pkg.WeightKg.String() + " kg",
			pkg.Status,
			pkg.AgreedTotalETB.StringFixed(2),
		})
		if pkg.Status != models.PkgStatusCancelled {
			totAgreed = totAgreed.Add(pkg.AgreedTotalETB.Decimal)
		}
		if pkg.Status == models.PkgStatusDelivered {
			totEarned = totEarned.Add(pkg.AgreedTotalETB.Decimal)
		}
	}
	return reports.ReportTable{
		Key:      "customer-packages",
		Title:    "Customer Package Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Package ID", "Customer", "Item", "Pricing", "Weight", "Status", "Charge (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Packages", Value: fmt.Sprintf("%d", len(list))},
			{Label: "Total Agreed Charges (ETB)", Value: finance.RoundMoney(totAgreed).StringFixed(2)},
			{Label: "Earned Revenue - Delivered (ETB)", Value: finance.RoundMoney(totEarned).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildCustomerStatementReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	if p.customerOID == nil {
		return reports.ReportTable{}, fmt.Errorf("customer_id is required for customer-statement report")
	}
	var cust models.Customer
	if err := h.db.Collection(db.ColCustomers).FindOne(ctx, bson.M{"_id": *p.customerOID, "owner_id": p.ownerOID, "is_deleted": false}).Decode(&cust); err != nil {
		return reports.ReportTable{}, fmt.Errorf("customer not found")
	}

	pkgFilter := bson.M{"owner_id": p.ownerOID, "customer_id": *p.customerOID, "is_deleted": false}
	payFilter := bson.M{"owner_id": p.ownerOID, "customer_id": *p.customerOID, "is_deleted": false}
	if p.tripOID != nil {
		pkgFilter["trip_id"] = *p.tripOID
		payFilter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "collection_date", pkgFilter)
	dateFilter(p, "payment_date", payFilter)

	pkgCur, _ := h.db.Collection(db.ColPackages).Find(ctx, pkgFilter, options.Find().SetSort(bson.D{{Key: "collection_date", Value: 1}}))
	var pkgs []models.Package
	_ = pkgCur.All(ctx, &pkgs)
	pkgCur.Close(ctx)

	payCur, _ := h.db.Collection(db.ColPayments).Find(ctx, payFilter, options.Find().SetSort(bson.D{{Key: "payment_date", Value: 1}}))
	var pays []models.Payment
	_ = payCur.All(ctx, &pays)
	payCur.Close(ctx)

	rows := [][]string{}
	earned, paid := decimal.Zero, decimal.Zero
	for _, pkg := range pkgs {
		rows = append(rows, []string{
			pkg.CollectionDate.Format("2006-01-02"),
			"Package Charge",
			pkg.PackageCode + " - " + pkg.ItemName + " (" + pkg.Status + ")",
			pkg.AgreedTotalETB.StringFixed(2),
			"0.00",
		})
		if pkg.Status == models.PkgStatusDelivered {
			earned = earned.Add(pkg.AgreedTotalETB.Decimal)
		}
	}
	for _, pay := range pays {
		rows = append(rows, []string{
			pay.PaymentDate.Format("2006-01-02"),
			"Payment (" + pay.PaymentMethod + ")",
			pay.PaymentTiming + " " + pay.ReferenceNumber,
			"0.00",
			pay.AmountETB.StringFixed(2),
		})
		paid = paid.Add(pay.AmountETB.Decimal)
	}

	return reports.ReportTable{
		Key:      "customer-statement",
		Title:    "Customer Statement - " + cust.FullName,
		Subtitle: cust.PhoneNumber + " | " + p.subtitle,
		Headers:  []string{"Date", "Entry Type", "Details", "Charge (ETB)", "Paid (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Earned Charges (ETB)", Value: finance.RoundMoney(earned).StringFixed(2)},
			{Label: "Total Collected Payments (ETB)", Value: finance.RoundMoney(paid).StringFixed(2)},
			{Label: "Outstanding Balance (ETB)", Value: finance.RoundMoney(earned.Sub(paid)).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildOutstandingPaymentReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	custCur, _ := h.db.Collection(db.ColCustomers).Find(ctx, bson.M{"owner_id": p.ownerOID, "is_deleted": false})
	var customers []models.Customer
	_ = custCur.All(ctx, &customers)
	custCur.Close(ctx)

	rows := [][]string{}
	totOutstanding := decimal.Zero
	for _, c := range customers {
		pkgFilter := bson.M{"owner_id": p.ownerOID, "customer_id": c.ID, "is_deleted": false}
		payFilter := bson.M{"owner_id": p.ownerOID, "customer_id": c.ID, "is_deleted": false}
		if p.tripOID != nil {
			pkgFilter["trip_id"] = *p.tripOID
			payFilter["trip_id"] = *p.tripOID
		}
		pkgCur, _ := h.db.Collection(db.ColPackages).Find(ctx, pkgFilter)
		var pkgs []models.Package
		_ = pkgCur.All(ctx, &pkgs)
		pkgCur.Close(ctx)

		payCur, _ := h.db.Collection(db.ColPayments).Find(ctx, payFilter)
		var pays []models.Payment
		_ = payCur.All(ctx, &pays)
		payCur.Close(ctx)

		paid := decimal.Zero
		for _, py := range pays {
			paid = paid.Add(py.AmountETB.Decimal)
		}
		bal := buildCustomerBalances(c, pkgs, paid)
		if bal.OutstandingBalance.Decimal.IsPositive() {
			rows = append(rows, []string{
				"Package Service",
				c.FullName,
				c.PhoneNumber,
				bal.TotalAmountOwedETB.StringFixed(2),
				bal.TotalAmountPaidETB.StringFixed(2),
				bal.OutstandingBalance.StringFixed(2),
			})
			totOutstanding = totOutstanding.Add(bal.OutstandingBalance.Decimal)
		}
	}

	saleFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false, "payment_status": bson.M{"$ne": "Paid"}}
	if p.tripOID != nil {
		saleFilter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "sale_date", saleFilter)
	saleCur, _ := h.db.Collection(db.ColSales).Find(ctx, saleFilter)
	var sales []models.Sale
	_ = saleCur.All(ctx, &sales)
	saleCur.Close(ctx)
	for _, s := range sales {
		if s.OutstandingBalanceETB.Decimal.IsPositive() {
			rows = append(rows, []string{
				"Product Sale (" + s.SaleCode + ")",
				defaultString(s.CustomerName, "Walk-in"),
				s.CustomerPhone,
				s.TotalRevenueETB.StringFixed(2),
				s.AmountPaidETB.StringFixed(2),
				s.OutstandingBalanceETB.StringFixed(2),
			})
			totOutstanding = totOutstanding.Add(s.OutstandingBalanceETB.Decimal)
		}
	}

	return reports.ReportTable{
		Key:      "outstanding-payments",
		Title:    "Outstanding Payment Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Source", "Customer", "Phone", "Total Charge (ETB)", "Paid (ETB)", "Outstanding (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Outstanding Receivables (ETB)", Value: finance.RoundMoney(totOutstanding).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildProductPurchaseReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "purchase_date", filter)
	cur, _ := h.db.Collection(db.ColProductPurchases).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "purchase_date", Value: -1}}))
	var list []models.ProductPurchase
	_ = cur.All(ctx, &list)
	cur.Close(ctx)

	rows := [][]string{}
	tot := decimal.Zero
	for _, pu := range list {
		rows = append(rows, []string{
			pu.PurchaseDate.Format("2006-01-02"),
			pu.SupplierName,
			fmt.Sprintf("%d", len(pu.Items)),
			pu.TotalOriginalAmount.StringFixed(2) + " " + pu.OriginalCurrency,
			pu.ExchangeRate.String(),
			pu.TotalCostETB.StringFixed(2),
		})
		tot = tot.Add(pu.TotalCostETB.Decimal)
	}
	return reports.ReportTable{
		Key:      "product-purchases",
		Title:    "Product Purchase Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Date", "Supplier", "Line Items", "Original Cost", "Rate", "Total Cost (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Purchase Investment (ETB)", Value: finance.RoundMoney(tot).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildInventoryReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["trip_id"] = *p.tripOID
	}
	cur, _ := h.db.Collection(db.ColInventory).Find(ctx, filter)
	var list []models.InventoryBatch
	_ = cur.All(ctx, &list)
	cur.Close(ctx)

	rows := [][]string{}
	totVal := decimal.Zero
	for _, inv := range list {
		val := decimal.NewFromInt(int64(inv.QuantityAvailable)).Mul(inv.LandedUnitCostETB.Decimal)
		rows = append(rows, []string{
			inv.SKU,
			inv.ProductName,
			inv.Status,
			fmt.Sprintf("%d", inv.QuantityPurchased),
			fmt.Sprintf("%d", inv.QuantityAvailable),
			inv.LandedUnitCostETB.String(),
			finance.RoundMoney(val).StringFixed(2),
		})
		totVal = totVal.Add(val)
	}
	return reports.ReportTable{
		Key:      "inventory",
		Title:    "Personal Inventory Report",
		Subtitle: p.subtitle,
		Headers:  []string{"SKU", "Product", "Status", "Purchased", "Available", "Landed Unit (ETB)", "Stock Value (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Remaining Inventory Value (ETB)", Value: finance.RoundMoney(totVal).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildSalesReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	filter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		filter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "sale_date", filter)
	cur, _ := h.db.Collection(db.ColSales).Find(ctx, filter, options.Find().SetSort(bson.D{{Key: "sale_date", Value: -1}}))
	var list []models.Sale
	_ = cur.All(ctx, &list)
	cur.Close(ctx)

	rows := [][]string{}
	totRev, totCOGS, totProfit := decimal.Zero, decimal.Zero, decimal.Zero
	for _, s := range list {
		rows = append(rows, []string{
			s.SaleCode,
			s.SaleDate.Format("2006-01-02"),
			s.ProductName,
			fmt.Sprintf("%d", s.QuantitySold),
			s.TotalRevenueETB.StringFixed(2),
			s.COGS_ETB.StringFixed(2),
			s.GrossProfitETB.StringFixed(2),
			s.PaymentStatus,
		})
		totRev = totRev.Add(s.TotalRevenueETB.Decimal)
		totCOGS = totCOGS.Add(s.COGS_ETB.Decimal)
		totProfit = totProfit.Add(s.GrossProfitETB.Decimal)
	}
	return reports.ReportTable{
		Key:      "sales",
		Title:    "Personal Product Sales Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Code", "Date", "Product", "Qty", "Revenue (ETB)", "COGS (ETB)", "Gross Profit", "Status"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Sales Revenue (ETB)", Value: finance.RoundMoney(totRev).StringFixed(2)},
			{Label: "Total Cost of Goods Sold (ETB)", Value: finance.RoundMoney(totCOGS).StringFixed(2)},
			{Label: "Total Gross Profit (ETB)", Value: finance.RoundMoney(totProfit).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildProfitAndLossReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	// Strictly accrual-based P&L separating Package Services vs Personal Product Sales vs Operating Expenses
	pkgFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false, "status": models.PkgStatusDelivered}
	saleFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	expFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		pkgFilter["trip_id"] = *p.tripOID
		saleFilter["trip_id"] = *p.tripOID
		expFilter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "delivery_info.delivery_date", pkgFilter)
	dateFilter(p, "sale_date", saleFilter)
	dateFilter(p, "date", expFilter)

	pkgRev := decimal.Zero
	if cur, err := h.db.Collection(db.ColPackages).Find(ctx, pkgFilter); err == nil {
		var pkgs []models.Package
		_ = cur.All(ctx, &pkgs)
		cur.Close(ctx)
		for _, pkg := range pkgs {
			pkgRev = pkgRev.Add(pkg.AgreedTotalETB.Decimal)
		}
	}

	salesRev, salesCOGS := decimal.Zero, decimal.Zero
	if cur, err := h.db.Collection(db.ColSales).Find(ctx, saleFilter); err == nil {
		var sales []models.Sale
		_ = cur.All(ctx, &sales)
		cur.Close(ctx)
		for _, sl := range sales {
			salesRev = salesRev.Add(sl.TotalRevenueETB.Decimal)
			salesCOGS = salesCOGS.Add(sl.COGS_ETB.Decimal)
		}
	}

	pkgExp, genExp, tripExp, capExp := decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero
	if cur, err := h.db.Collection(db.ColExpenses).Find(ctx, expFilter); err == nil {
		var exps []models.Expense
		_ = cur.All(ctx, &exps)
		cur.Close(ctx)
		for _, e := range exps {
			capExp = capExp.Add(e.AllocatedAmountETB.Decimal)
			unalloc := e.AmountETB.Decimal.Sub(e.AllocatedAmountETB.Decimal)
			if unalloc.IsNegative() {
				unalloc = decimal.Zero
			}
			switch e.ExpenseType {
			case "package_service_expense":
				pkgExp = pkgExp.Add(unalloc)
			case "trip_expense":
				tripExp = tripExp.Add(unalloc)
			default:
				genExp = genExp.Add(unalloc)
			}
		}
	}

	totalRev := pkgRev.Add(salesRev)
	grossProfit := totalRev.Sub(salesCOGS)
	totalOpExp := pkgExp.Add(tripExp).Add(genExp)
	netProfit := grossProfit.Sub(totalOpExp)

	rows := [][]string{
		{"Revenue", "Package Delivery Service Revenue (Delivered)", finance.RoundMoney(pkgRev).StringFixed(2)},
		{"Revenue", "Personal Product Sales Revenue", finance.RoundMoney(salesRev).StringFixed(2)},
		{"COGS", "Cost of Goods Sold (Personal Inventory)", "(" + finance.RoundMoney(salesCOGS).StringFixed(2) + ")"},
		{"Gross Profit", "Total Gross Profit", finance.RoundMoney(grossProfit).StringFixed(2)},
		{"Operating Expense", "Package Service Expenses", "(" + finance.RoundMoney(pkgExp).StringFixed(2) + ")"},
		{"Operating Expense", "Unallocated Trip Expenses", "(" + finance.RoundMoney(tripExp).StringFixed(2) + ")"},
		{"Operating Expense", "General & Uncapitalized Expenses", "(" + finance.RoundMoney(genExp).StringFixed(2) + ")"},
		{"Memo (Capitalized)", "Expenses Capitalized into Inventory (Excluded from OpEx)", finance.RoundMoney(capExp).StringFixed(2)},
		{"Net Profit", "Net Business Profit (ETB)", finance.RoundMoney(netProfit).StringFixed(2)},
	}

	return reports.ReportTable{
		Key:      "profit-and-loss",
		Title:    "Profit and Loss Statement",
		Subtitle: p.subtitle,
		Headers:  []string{"Section", "Line Item", "Amount (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Business Revenue (ETB)", Value: finance.RoundMoney(totalRev).StringFixed(2)},
			{Label: "Total Gross Profit (ETB)", Value: finance.RoundMoney(grossProfit).StringFixed(2)},
			{Label: "Total Operating Expenses (ETB)", Value: finance.RoundMoney(totalOpExp).StringFixed(2)},
			{Label: "Net Business Profit (ETB)", Value: finance.RoundMoney(netProfit).StringFixed(2)},
		},
	}, nil
}

func (h *ReportsHandler) buildCashFlowReport(ctx context.Context, p reportParams) (reports.ReportTable, error) {
	payFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	saleFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	expFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	purFilter := bson.M{"owner_id": p.ownerOID, "is_deleted": false}
	if p.tripOID != nil {
		payFilter["trip_id"] = *p.tripOID
		saleFilter["trip_id"] = *p.tripOID
		expFilter["trip_id"] = *p.tripOID
		purFilter["trip_id"] = *p.tripOID
	}
	dateFilter(p, "payment_date", payFilter)
	dateFilter(p, "date", expFilter)
	dateFilter(p, "purchase_date", purFilter)

	custCashIn := decimal.Zero
	if cur, err := h.db.Collection(db.ColPayments).Find(ctx, payFilter); err == nil {
		var pays []models.Payment
		_ = cur.All(ctx, &pays)
		cur.Close(ctx)
		for _, py := range pays {
			custCashIn = custCashIn.Add(py.AmountETB.Decimal)
		}
	}

	saleCashIn := decimal.Zero
	if cur, err := h.db.Collection(db.ColSales).Find(ctx, saleFilter); err == nil {
		var sales []models.Sale
		_ = cur.All(ctx, &sales)
		cur.Close(ctx)
		for _, sl := range sales {
			if len(sl.PaymentHistory) > 0 {
				for _, ph := range sl.PaymentHistory {
					if p.fromDate != nil && ph.PaymentDate.Before(*p.fromDate) {
						continue
					}
					if p.toDate != nil && ph.PaymentDate.After(*p.toDate) {
						continue
					}
					saleCashIn = saleCashIn.Add(ph.AmountETB.Decimal)
				}
			} else if sl.AmountPaidETB.Decimal.IsPositive() {
				if p.fromDate != nil && sl.SaleDate.Before(*p.fromDate) {
					continue
				}
				if p.toDate != nil && sl.SaleDate.After(*p.toDate) {
					continue
				}
				saleCashIn = saleCashIn.Add(sl.AmountPaidETB.Decimal)
			}
		}
	}

	expCashOut := decimal.Zero
	if cur, err := h.db.Collection(db.ColExpenses).Find(ctx, expFilter); err == nil {
		var exps []models.Expense
		_ = cur.All(ctx, &exps)
		cur.Close(ctx)
		for _, e := range exps {
			expCashOut = expCashOut.Add(e.AmountETB.Decimal)
		}
	}

	purCashOut := decimal.Zero
	if cur, err := h.db.Collection(db.ColProductPurchases).Find(ctx, purFilter); err == nil {
		var purs []models.ProductPurchase
		_ = cur.All(ctx, &purs)
		cur.Close(ctx)
		for _, pu := range purs {
			purCashOut = purCashOut.Add(pu.TotalCostETB.Decimal)
		}
	}

	totalIn := custCashIn.Add(saleCashIn)
	totalOut := expCashOut.Add(purCashOut)
	netCash := totalIn.Sub(totalOut)

	rows := [][]string{
		{"Operating Inflow", "Customer Package Payments Collected", finance.RoundMoney(custCashIn).StringFixed(2)},
		{"Operating Inflow", "Personal Product Sales Cash Collected", finance.RoundMoney(saleCashIn).StringFixed(2)},
		{"Operating Outflow", "Expenses Paid", "(" + finance.RoundMoney(expCashOut).StringFixed(2) + ")"},
		{"Investing Outflow", "Personal Product Inventory Purchases", "(" + finance.RoundMoney(purCashOut).StringFixed(2) + ")"},
		{"Net Cash Flow", "Net Cash Movement (ETB Equivalent)", finance.RoundMoney(netCash).StringFixed(2)},
	}

	return reports.ReportTable{
		Key:      "cash-flow",
		Title:    "Cash Flow Report",
		Subtitle: p.subtitle,
		Headers:  []string{"Category", "Description", "Amount (ETB)"},
		Rows:     rows,
		Summary: []reports.SummaryItem{
			{Label: "Total Cash Inflows (ETB)", Value: finance.RoundMoney(totalIn).StringFixed(2)},
			{Label: "Total Cash Outflows (ETB)", Value: finance.RoundMoney(totalOut).StringFixed(2)},
			{Label: "Net Cash Flow (ETB)", Value: finance.RoundMoney(netCash).StringFixed(2)},
		},
	}, nil
}
