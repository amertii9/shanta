package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"
)

func TestPhase4And5_ReportsExportsSearchAuditAndBackup(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	loginRes := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "admin",
		"password": "TestPass123!",
	})
	var loginData struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(loginRes.Body.Bytes(), &loginData)
	tok := loginData.Token

	// Seed trip, customer, package, purchase
	tripRes := doJSON(t, r, "POST", "/api/v1/trips", tok, map[string]any{
		"trip_code":      "TRIP-2026-999",
		"name":           "Phase 4 Dubai Trip",
		"departure_date": "2026-05-01",
		"status":         "Ongoing",
	})
	var tripOut struct {
		Trip struct {
			Trip struct {
				ID string `json:"id"`
			} `json:"trip"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(tripRes.Body.Bytes(), &tripOut)
	tripID := tripOut.Trip.Trip.ID

	pkgRes := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":         tripID,
		"package_code":    "PKG-FIND-001",
		"item_name":       "Samsung Watch",
		"pricing_method":  "fixed",
		"fixed_price":     "2500",
		"currency":        "ETB",
		"collection_date": "2026-05-02",
		"new_customer": map[string]string{
			"full_name":    "Sara Tesfaye",
			"phone_number": "+251922334455",
		},
	})
	var pkgOut struct {
		Customer struct {
			ID string `json:"id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(pkgRes.Body.Bytes(), &pkgOut)

	// 1. Verify all 10 reports return 200 OK
	reportTypes := []string{
		"trip-financial",
		"expenses",
		"customer-packages",
		"customer-statement?customer_id=" + pkgOut.Customer.ID,
		"outstanding-payments",
		"product-purchases",
		"inventory",
		"sales",
		"profit-and-loss",
		"cash-flow",
	}
	for _, rt := range reportTypes {
		res := doJSON(t, r, "GET", "/api/v1/reports/"+rt, tok, nil)
		if res.Code != http.StatusOK {
			t.Fatalf("report %s failed (%d): %s", rt, res.Code, res.Body.String())
		}
	}

	// 2. Verify PDF & Excel exports produce valid binary headers
	pdfRes := doJSON(t, r, "GET", "/api/v1/reports/profit-and-loss?format=pdf", tok, nil)
	if pdfRes.Code != http.StatusOK || !bytes.HasPrefix(pdfRes.Body.Bytes(), []byte("%PDF")) {
		t.Fatalf("expected valid PDF binary, got status %d", pdfRes.Code)
	}

	xlsxRes := doJSON(t, r, "GET", "/api/v1/reports/cash-flow?format=xlsx", tok, nil)
	if xlsxRes.Code != http.StatusOK || !bytes.HasPrefix(xlsxRes.Body.Bytes(), []byte("PK")) {
		t.Fatalf("expected valid XLSX binary, got status %d", xlsxRes.Code)
	}

	// 3. Verify Global Search finds customer, package, and trip
	sCust := doJSON(t, r, "GET", "/api/v1/search?q=Sara", tok, nil)
	if sCust.Code != http.StatusOK || !bytes.Contains(sCust.Body.Bytes(), []byte("Sara Tesfaye")) {
		t.Fatalf("global search failed for customer: %s", sCust.Body.String())
	}
	sPkg := doJSON(t, r, "GET", "/api/v1/search?q=PKG-FIND-001", tok, nil)
	if !bytes.Contains(sPkg.Body.Bytes(), []byte("Samsung Watch")) {
		t.Fatalf("global search failed for package: %s", sPkg.Body.String())
	}
	sTrip := doJSON(t, r, "GET", "/api/v1/search?q=TRIP-2026-999", tok, nil)
	if !bytes.Contains(sTrip.Body.Bytes(), []byte("Phase 4 Dubai Trip")) {
		t.Fatalf("global search failed for trip: %s", sTrip.Body.String())
	}

	// 4. Verify Audit Logs and Database Backup
	auditRes := doJSON(t, r, "GET", "/api/v1/audit-logs", tok, nil)
	if auditRes.Code != http.StatusOK || !bytes.Contains(auditRes.Body.Bytes(), []byte("LOGIN")) {
		t.Fatalf("audit logs missing LOGIN: %s", auditRes.Body.String())
	}

	bkCreate := doJSON(t, r, "POST", "/api/v1/backups", tok, nil)
	if bkCreate.Code != http.StatusCreated {
		t.Fatalf("backup create failed: %s", bkCreate.Body.String())
	}
	bkList := doJSON(t, r, "GET", "/api/v1/backups", tok, nil)
	if bkList.Code != http.StatusOK || !bytes.Contains(bkList.Body.Bytes(), []byte("shanta_sira_backup_")) {
		t.Fatalf("backup list missing snapshot: %s", bkList.Body.String())
	}
}

func TestFinancialConsistency_ReceivablesAdvancesAndDateFilters(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	loginRes := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "admin",
		"password": "TestPass123!",
	})
	var loginData struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(loginRes.Body.Bytes(), &loginData)
	tok := loginData.Token

	tripRes := doJSON(t, r, "POST", "/api/v1/trips", tok, map[string]any{
		"name":           "Consistency Trip",
		"departure_date": "2026-06-01",
		"status":         "Ongoing",
	})
	var tripOut struct {
		Trip struct {
			Trip struct {
				ID string `json:"id"`
			} `json:"trip"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(tripRes.Body.Bytes(), &tripOut)
	tripID := tripOut.Trip.Trip.ID

	// Customer A: delivered package 5000 ETB, unpaid
	pkgA := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":         tripID,
		"item_name":       "Box A",
		"pricing_method":  "fixed",
		"fixed_price":     "5000",
		"currency":        "ETB",
		"collection_date": "2026-06-02",
		"new_customer": map[string]string{
			"full_name":    "Customer A",
			"phone_number": "+251900000001",
		},
	})
	var pkgAOut struct {
		Package struct {
			ID string `json:"id"`
		} `json:"package"`
	}
	_ = json.Unmarshal(pkgA.Body.Bytes(), &pkgAOut)
	delivRes := doJSON(t, r, "POST", "/api/v1/packages/deliver", tok, map[string]any{
		"package_ids":     []string{pkgAOut.Package.ID},
		"delivery_date":   "2026-06-10",
		"received_by":     "Customer A",
		"amount_received": "0",
	})
	if delivRes.Code != http.StatusOK {
		t.Fatalf("deliver failed: %s", delivRes.Body.String())
	}

	// Customer B: undelivered package 5000 ETB, paid 5000 ETB advance
	pkgB := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":         tripID,
		"item_name":       "Box B",
		"pricing_method":  "fixed",
		"fixed_price":     "5000",
		"currency":        "ETB",
		"collection_date": "2026-06-02",
		"new_customer": map[string]string{
			"full_name":    "Customer B",
			"phone_number": "+251900000002",
		},
	})
	var pkgBOut struct {
		Package struct {
			ID string `json:"id"`
		} `json:"package"`
		Customer struct {
			ID string `json:"id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(pkgB.Body.Bytes(), &pkgBOut)
	payB := doJSON(t, r, "POST", "/api/v1/payments", tok, map[string]any{
		"customer_id":    pkgBOut.Customer.ID,
		"trip_id":        tripID,
		"package_ids":    []string{pkgBOut.Package.ID},
		"amount":         "5000",
		"currency":       "ETB",
		"payment_date":   "2026-06-03",
		"payment_method": "Cash",
		"payment_timing": "before_delivery",
	})
	if payB.Code != http.StatusCreated {
		t.Fatalf("payB failed: %s", payB.Body.String())
	}

	// Verify dashboard preserves BOTH 5000 receivable AND 5000 liability separately
	dashRes := doJSON(t, r, "GET", "/api/v1/dashboard?trip_id="+tripID, tok, nil)
	var dash struct {
		PackageDeliveryBusiness struct {
			Outstanding string `json:"outstanding_package_payments"`
			Earned      string `json:"total_service_charges_earned"`
		} `json:"package_delivery_business"`
		OverallBusiness struct {
			Liabilities string `json:"total_liabilities"`
		} `json:"overall_business"`
	}
	_ = json.Unmarshal(dashRes.Body.Bytes(), &dash)
	if dash.PackageDeliveryBusiness.Earned != "5000.00" {
		t.Fatalf("expected 5000.00 earned, got %s", dash.PackageDeliveryBusiness.Earned)
	}
	if dash.PackageDeliveryBusiness.Outstanding != "5000.00" {
		t.Fatalf("expected 5000.00 outstanding receivable, got %s", dash.PackageDeliveryBusiness.Outstanding)
	}
	if dash.OverallBusiness.Liabilities != "5000.00" {
		t.Fatalf("expected 5000.00 unearned liability, got %s", dash.OverallBusiness.Liabilities)
	}

	// Verify P&L date filter excludes June 10 delivery when querying July 2026
	pnlRes := doJSON(t, r, "GET", "/api/v1/reports/profit-and-loss?trip_id="+tripID+"&from=2026-07-01&to=2026-07-31", tok, nil)
	var pnl struct {
		Report struct {
			Summary []struct {
				Label string `json:"label"`
				Value string `json:"value"`
			} `json:"summary"`
		} `json:"report"`
	}
	_ = json.Unmarshal(pnlRes.Body.Bytes(), &pnl)
	if len(pnl.Report.Summary) == 0 || pnl.Report.Summary[0].Value != "0.00" {
		t.Fatalf("expected 0.00 revenue in July filter, got %+v", pnl.Report.Summary)
	}
}
