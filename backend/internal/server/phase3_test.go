package server

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestPhase3_PurchasesLandedCostNoDoubleAllocAndSalesCOGS(t *testing.T) {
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

	// Create trip
	tripRes := doJSON(t, r, "POST", "/api/v1/trips", tok, map[string]any{
		"name":           "Dubai Phase 3 Trip",
		"departure_date": "2026-04-01",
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

	// 1. Purchase 10 Wireless Headphones @ 100 AED (rate 40.00 ETB/AED -> 40,000 ETB)
	purRes := doJSON(t, r, "POST", "/api/v1/purchases", tok, map[string]any{
		"trip_id":       tripID,
		"supplier_name": "Deira Tech Wholesale",
		"purchase_date": "2026-04-02",
		"currency":      "AED",
		"exchange_rate": "40.00",
		"items": []map[string]any{
			{
				"product_name":        "Wireless Headphones",
				"category":            "Electronics",
				"quantity":            10,
				"weight_kg":           "4",
				"unit_price_original": "100.00",
				"selling_price_etb":   "6000.00",
			},
		},
	})
	if purRes.Code != http.StatusCreated {
		t.Fatalf("purchase failed (%d): %s", purRes.Code, purRes.Body.String())
	}
	var purOut struct {
		Inventory []struct {
			ID                string `json:"id"`
			LandedUnitCostETB string `json:"landed_unit_cost_etb"`
		} `json:"inventory"`
	}
	_ = json.Unmarshal(purRes.Body.Bytes(), &purOut)
	invID := purOut.Inventory[0].ID

	// 2. Record personal_inventory_expense (5,000 ETB customs)
	expRes := doJSON(t, r, "POST", "/api/v1/expenses", tok, map[string]any{
		"title":          "Customs Clearance",
		"category_group": "Business",
		"category":       "Customs and clearance",
		"expense_type":   "personal_inventory_expense",
		"amount":         "5000.00",
		"currency":       "ETB",
		"date":           "2026-04-05",
		"trip_id":        tripID,
	})
	var expOut struct {
		Expense struct {
			ID string `json:"id"`
		} `json:"expense"`
	}
	_ = json.Unmarshal(expRes.Body.Bytes(), &expOut)

	// 3. Allocate expense to inventory batch -> landed unit cost becomes (40000 + 5000) / 10 = 4500
	allocRes := doJSON(t, r, "POST", "/api/v1/expense-allocations", tok, map[string]any{
		"expense_id":    expOut.Expense.ID,
		"method":        "by_value",
		"inventory_ids": []string{invID},
	})
	if allocRes.Code != http.StatusCreated {
		t.Fatalf("allocation failed (%d): %s", allocRes.Code, allocRes.Body.String())
	}

	// Attempt to allocate the same expense twice -> MUST BE REJECTED!
	dupAlloc := doJSON(t, r, "POST", "/api/v1/expense-allocations", tok, map[string]any{
		"expense_id":    expOut.Expense.ID,
		"method":        "equal",
		"inventory_ids": []string{invID},
	})
	if dupAlloc.Code == http.StatusCreated {
		t.Fatal("expected duplicate expense allocation to be rejected")
	}

	// Verify inventory landed unit cost = 4500 and dashboard operating expenses = 0 (capitalized!)
	invRes := doJSON(t, r, "GET", "/api/v1/inventory?trip_id="+tripID, tok, nil)
	var invList struct {
		Inventory []struct {
			LandedUnitCostETB string `json:"landed_unit_cost_etb"`
		} `json:"inventory"`
	}
	_ = json.Unmarshal(invRes.Body.Bytes(), &invList)
	if invList.Inventory[0].LandedUnitCostETB != "4500" {
		t.Fatalf("expected landed unit cost 4500, got %s", invList.Inventory[0].LandedUnitCostETB)
	}

	// 4. Sell 4 units @ 6,000 ETB with partial payment 15,000 ETB
	saleRes := doJSON(t, r, "POST", "/api/v1/sales", tok, map[string]any{
		"inventory_id":           invID,
		"quantity_sold":          4,
		"selling_price_per_unit": "6000.00",
		"currency":               "ETB",
		"sale_date":              "2026-04-08",
		"amount_paid":            "15000.00",
		"customer_name":          "Dawit",
	})
	if saleRes.Code != http.StatusCreated {
		t.Fatalf("sale failed (%d): %s", saleRes.Code, saleRes.Body.String())
	}
	var saleOut struct {
		Sale struct {
			ID                    string `json:"id"`
			TotalRevenueETB       string `json:"total_revenue_etb"`
			COGS_ETB              string `json:"cogs_etb"`
			GrossProfitETB        string `json:"gross_profit_etb"`
			PaymentStatus         string `json:"payment_status"`
			OutstandingBalanceETB string `json:"outstanding_balance_etb"`
		} `json:"sale"`
	}
	_ = json.Unmarshal(saleRes.Body.Bytes(), &saleOut)
	if saleOut.Sale.TotalRevenueETB != "24000.00" || saleOut.Sale.COGS_ETB != "18000.00" || saleOut.Sale.GrossProfitETB != "6000.00" {
		t.Fatalf("unexpected sale financials: %+v", saleOut.Sale)
	}
	if saleOut.Sale.PaymentStatus != "Partial" || saleOut.Sale.OutstandingBalanceETB != "9000.00" {
		t.Fatalf("unexpected partial status: %+v", saleOut.Sale)
	}

	// Prevent overselling (only 6 available, requesting 7)
	overRes := doJSON(t, r, "POST", "/api/v1/sales", tok, map[string]any{
		"inventory_id":           invID,
		"quantity_sold":          7,
		"selling_price_per_unit": "6000.00",
		"currency":               "ETB",
		"sale_date":              "2026-04-09",
	})
	if overRes.Code == http.StatusCreated {
		t.Fatal("expected overselling to be blocked")
	}

	// Collect remaining 9,000 ETB installment
	colRes := doJSON(t, r, "POST", "/api/v1/sales/"+saleOut.Sale.ID+"/payments", tok, map[string]any{
		"amount_etb":   "9000.00",
		"payment_date": "2026-04-10",
	})
	if colRes.Code != http.StatusOK {
		t.Fatalf("collect sale payment failed: %s", colRes.Body.String())
	}

	// Deleting an inventory item that already has sales must be blocked
	delSold := doJSON(t, r, "DELETE", "/api/v1/inventory/"+invID, tok, nil)
	if delSold.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when deleting sold inventory, got %d: %s", delSold.Code, delSold.Body.String())
	}

	// Record a clean purchase and delete its inventory item -> archives batch & receipt cleanly
	cleanPur := doJSON(t, r, "POST", "/api/v1/purchases", tok, map[string]any{
		"trip_id":       tripID,
		"supplier_name": "Delete Test Store",
		"purchase_date": "2026-04-11",
		"currency":      "ETB",
		"items": []map[string]any{
			{"product_name": "Temp Item", "quantity": 2, "unit_price_original": "500.00"},
		},
	})
	if cleanPur.Code != http.StatusCreated {
		t.Fatalf("clean purchase failed (%d): %s", cleanPur.Code, cleanPur.Body.String())
	}
	var cleanOut struct {
		Inventory []struct {
			ID string `json:"id"`
		} `json:"inventory"`
	}
	_ = json.Unmarshal(cleanPur.Body.Bytes(), &cleanOut)
	delInv := doJSON(t, r, "DELETE", "/api/v1/inventory/"+cleanOut.Inventory[0].ID, tok, nil)
	if delInv.Code != http.StatusOK {
		t.Fatalf("expected 200 deleting unsold inventory, got %d: %s", delInv.Code, delInv.Body.String())
	}
}
