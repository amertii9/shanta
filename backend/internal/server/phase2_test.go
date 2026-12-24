package server

import (
	"encoding/json"
	"net/http"
	"testing"
)

func TestPhase2_ExpensesPackagesDeliveryAndCustomerAdvanceRule(t *testing.T) {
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
		"name":           "Dubai Phase 2 Trip",
		"departure_date": "2026-03-01",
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

	// 1. Custom expense category + package service expense
	catRes := doJSON(t, r, "POST", "/api/v1/expense-categories", tok, map[string]string{
		"group": "Custom",
		"name":  "Dubai Courier Pickup",
	})
	if catRes.Code != http.StatusCreated {
		t.Fatalf("create category failed: %s", catRes.Body.String())
	}

	expRes := doJSON(t, r, "POST", "/api/v1/expenses", tok, map[string]any{
		"title":          "Customs Packaging",
		"category_group": "Business",
		"category":       "Packaging materials",
		"expense_type":   "package_service_expense",
		"amount":         "100.00",
		"currency":       "AED",
		"exchange_rate":  "40.00",
		"date":           "2026-03-02",
		"trip_id":        tripID,
		"payment_method": "Cash",
	})
	if expRes.Code != http.StatusCreated {
		t.Fatalf("create expense failed: %s", expRes.Body.String())
	}

	// 1b. Hotel accommodation expense with nights stayed
	badHotelRes := doJSON(t, r, "POST", "/api/v1/expenses", tok, map[string]any{
		"title":          "Invalid Hotel Nights",
		"category_group": "Accommodation",
		"category":       "Hotel",
		"expense_type":   "trip_expense",
		"amount":         "500.00",
		"currency":       "AED",
		"exchange_rate":  "40.00",
		"date":           "2026-03-02",
		"nights":         0,
		"trip_id":        tripID,
	})
	if badHotelRes.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for nights=0, got %d", badHotelRes.Code)
	}

	hotelRes := doJSON(t, r, "POST", "/api/v1/expenses", tok, map[string]any{
		"title":          "Deira Hotel Stay",
		"category_group": "Accommodation",
		"category":       "Hotel",
		"expense_type":   "trip_expense",
		"amount":         "1500.00",
		"currency":       "AED",
		"exchange_rate":  "40.00",
		"date":           "2026-03-02",
		"nights":         5,
		"trip_id":        tripID,
	})
	if hotelRes.Code != http.StatusCreated {
		t.Fatalf("create hotel expense failed: %s", hotelRes.Body.String())
	}
	var hotelOut struct {
		Expense struct {
			Nights *int `json:"nights"`
		} `json:"expense"`
	}
	_ = json.Unmarshal(hotelRes.Body.Bytes(), &hotelOut)
	if hotelOut.Expense.Nights == nil || *hotelOut.Expense.Nights != 5 {
		t.Fatalf("expected nights=5, got %v", hotelOut.Expense.Nights)
	}

	// 2. Collect package #1 (per_kg: 5kg * 1000 ETB = 5000 ETB) with inline customer creation
	pkg1Res := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":        tripID,
		"item_name":      "Clothes & Shoes",
		"pricing_method": "per_kg",
		"weight_kg":      "5",
		"price_per_kg":   "1000",
		"currency":       "ETB",
		"collection_date": "2026-03-03",
		"new_customer": map[string]string{
			"full_name":    "Abebe Kebede",
			"phone_number": "+251911223344",
			"location":     "Addis Ababa",
		},
	})
	if pkg1Res.Code != http.StatusCreated {
		t.Fatalf("pkg1 failed: %s", pkg1Res.Body.String())
	}
	var pkg1Out struct {
		Package struct {
			ID             string `json:"id"`
			AgreedTotalETB string `json:"agreed_total_etb"`
		} `json:"package"`
		Customer struct {
			ID string `json:"id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(pkg1Res.Body.Bytes(), &pkg1Out)
	if pkg1Out.Package.AgreedTotalETB != "5000.00" {
		t.Fatalf("expected 5000.00 ETB for 5kg, got %s", pkg1Out.Package.AgreedTotalETB)
	}

	// 3. Collect package #2 (fixed: iPhone 3000 ETB) for same existing customer
	pkg2Res := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":         tripID,
		"customer_id":     pkg1Out.Customer.ID,
		"item_name":       "iPhone 16 Pro",
		"pricing_method":  "fixed",
		"fixed_price":     "3000",
		"currency":        "ETB",
		"collection_date": "2026-03-03",
	})
	if pkg2Res.Code != http.StatusCreated {
		t.Fatalf("pkg2 failed: %s", pkg2Res.Body.String())
	}
	var pkg2Out struct {
		Package struct {
			ID string `json:"id"`
		} `json:"package"`
	}
	_ = json.Unmarshal(pkg2Res.Body.Bytes(), &pkg2Out)

	// 4. Customer pays 2,000 ETB advance BEFORE delivery
	payRes := doJSON(t, r, "POST", "/api/v1/payments", tok, map[string]any{
		"customer_id":    pkg1Out.Customer.ID,
		"trip_id":        tripID,
		"package_ids":    []string{pkg1Out.Package.ID, pkg2Out.Package.ID},
		"amount":         "2000.00",
		"currency":       "ETB",
		"payment_date":   "2026-03-04",
		"payment_method": "Telebirr",
		"payment_timing": "before_delivery",
	})
	if payRes.Code != http.StatusCreated {
		t.Fatalf("advance payment failed: %s", payRes.Body.String())
	}

	// Verify advance deposit is NOT counted as earned revenue before delivery!
	dashBefore := doJSON(t, r, "GET", "/api/v1/dashboard?trip_id="+tripID, tok, nil)
	var dBefore struct {
		PackageDeliveryBusiness struct {
			Earned   string `json:"total_service_charges_earned"`
			Payments string `json:"total_customer_payments"`
		} `json:"package_delivery_business"`
		Overall struct {
			Liabilities string `json:"total_liabilities"`
		} `json:"overall_business"`
	}
	_ = json.Unmarshal(dashBefore.Body.Bytes(), &dBefore)
	if dBefore.PackageDeliveryBusiness.Earned != "0.00" {
		t.Fatalf("expected 0.00 earned revenue before delivery, got %s", dBefore.PackageDeliveryBusiness.Earned)
	}
	if dBefore.PackageDeliveryBusiness.Payments != "2000.00" || dBefore.Overall.Liabilities != "2000.00" {
		t.Fatalf("expected 2000.00 collected deposit & liability, got %+v", dBefore)
	}

	// 5. Batch deliver both packages together with 3,500 ETB paid at delivery
	delivRes := doJSON(t, r, "POST", "/api/v1/packages/deliver", tok, map[string]any{
		"package_ids":     []string{pkg1Out.Package.ID, pkg2Out.Package.ID},
		"delivery_date":   "2026-03-10",
		"received_by":     "Abebe Kebede",
		"amount_received": "3500.00",
		"currency":        "ETB",
		"payment_method":  "Cash",
	})
	if delivRes.Code != http.StatusOK {
		t.Fatalf("batch deliver failed (%d): %s", delivRes.Code, delivRes.Body.String())
	}

	// Verify customer statement: 8000 charged, 5500 paid, 2500 outstanding
	stmtRes := doJSON(t, r, "GET", "/api/v1/customers/"+pkg1Out.Customer.ID+"/statement", tok, nil)
	var stmt struct {
		Customer struct {
			TotalOwed   string `json:"total_amount_owed_etb"`
			TotalPaid   string `json:"total_amount_paid_etb"`
			Outstanding string `json:"outstanding_balance_etb"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(stmtRes.Body.Bytes(), &stmt)
	if stmt.Customer.TotalOwed != "8000.00" || stmt.Customer.TotalPaid != "5500.00" || stmt.Customer.Outstanding != "2500.00" {
		t.Fatalf("unexpected statement balances: %+v", stmt.Customer)
	}
}

func TestPhase2_MultiProductCollectionUnderSingleCustomer(t *testing.T) {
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
		"name":           "Multi Product Trip",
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

	res := doJSON(t, r, "POST", "/api/v1/packages", tok, map[string]any{
		"trip_id":                    tripID,
		"currency":                   "ETB",
		"collection_date":            "2026-04-02",
		"collection_location_dubai":  "Deira",
		"delivery_location_ethiopia": "Bole",
		"photos":                     []string{"/uploads/packages/sample-lot.jpg"},
		"new_customer": map[string]string{
			"full_name":    "Sara Tesfaye",
			"phone_number": "+251922334455",
			"location":     "Addis Ababa",
		},
		"items": []map[string]any{
			{
				"item_name":      "Perfume Gift Set",
				"pricing_method": "per_kg",
				"weight_kg":      "2.5",
				"price_per_kg":   "1000",
				"description":    "Fragile glass box",
			},
			{
				"item_name":      "MacBook Air",
				"pricing_method": "fixed",
				"fixed_price":    "4500",
				"weight_kg":      "1.4",
				"description":    "Sealed laptop",
			},
		},
	})
	if res.Code != http.StatusCreated {
		t.Fatalf("multi-product create failed (%d): %s", res.Code, res.Body.String())
	}

	var out struct {
		Packages []struct {
			ID             string   `json:"id"`
			PackageCode    string   `json:"package_code"`
			CustomerID     string   `json:"customer_id"`
			ItemName       string   `json:"item_name"`
			Photos         []string `json:"photos"`
			AgreedTotalETB string   `json:"agreed_total_etb"`
		} `json:"packages"`
		Customer struct {
			ID       string `json:"id"`
			FullName string `json:"full_name"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(res.Body.Bytes(), &out)
	if len(out.Packages) != 2 {
		t.Fatalf("expected 2 created packages, got %d", len(out.Packages))
	}
	if out.Packages[0].PackageCode == out.Packages[1].PackageCode {
		t.Fatalf("expected distinct package codes, both were %s", out.Packages[0].PackageCode)
	}
	if out.Packages[0].CustomerID != out.Customer.ID || out.Packages[1].CustomerID != out.Customer.ID {
		t.Fatalf("expected both packages linked to customer %s", out.Customer.ID)
	}
	if out.Packages[0].AgreedTotalETB != "2500.00" || out.Packages[1].AgreedTotalETB != "4500.00" {
		t.Fatalf("unexpected package totals: %+v", out.Packages)
	}
	if len(out.Packages[0].Photos) != 1 || len(out.Packages[1].Photos) != 1 {
		t.Fatalf("expected shared customer photos on both packages, got %+v", out.Packages)
	}
}

func TestPhase2_AutomaticSenderLinkingAndApprovalWorkflow(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Register a Picker and a Sender (with phone number)
	pickerReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "picker_one",
		"email":        "picker1@shanta.test",
		"phone_number": "+971501112233",
		"full_name":    "Dubai Picker",
		"password":     "PickerPass123!",
		"role":         "package_picker",
	})
	if pickerReg.Code != http.StatusCreated {
		t.Fatalf("picker register failed: %s", pickerReg.Body.String())
	}
	var pickerAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(pickerReg.Body.Bytes(), &pickerAuth)

	senderReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "sender_hana",
		"email":        "hana@shanta.test",
		"phone_number": "+251911556677",
		"full_name":    "Hana Sender",
		"password":     "SenderPass123!",
		"role":         "package_sender",
	})
	if senderReg.Code != http.StatusCreated {
		t.Fatalf("sender register failed: %s", senderReg.Body.String())
	}
	var senderAuth struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(senderReg.Body.Bytes(), &senderAuth)

	// 1b. Picker searches for sender by typing partial name
	sugRes := doJSON(t, r, "GET", "/api/v1/packages/sender-suggestions?q=Hana", pickerAuth.Token, nil)
	if sugRes.Code != http.StatusOK {
		t.Fatalf("sender-suggestions failed: %s", sugRes.Body.String())
	}
	var sugOut struct {
		Senders []struct {
			ID       string `json:"id"`
			FullName string `json:"full_name"`
			Username string `json:"username"`
		} `json:"senders"`
	}
	_ = json.Unmarshal(sugRes.Body.Bytes(), &sugOut)
	if len(sugOut.Senders) != 1 || sugOut.Senders[0].ID != senderAuth.User.ID {
		t.Fatalf("expected Hana Sender suggestion (%s), got %+v", senderAuth.User.ID, sugOut.Senders)
	}

	// 1c. Sender can log in using their phone number (exact or local format)
	phoneLoginExact := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "+251911556677",
		"password": "SenderPass123!",
	})
	if phoneLoginExact.Code != http.StatusOK {
		t.Fatalf("exact phone login failed: %s", phoneLoginExact.Body.String())
	}
	phoneLoginLocal := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "0911556677",
		"password": "SenderPass123!",
	})
	if phoneLoginLocal.Code != http.StatusOK {
		t.Fatalf("local phone login failed: %s", phoneLoginLocal.Body.String())
	}

	// 2. Picker creates a trip and collects 2 packages matching sender phone (local format 0911556677)
	tripRes := doJSON(t, r, "POST", "/api/v1/trips", pickerAuth.Token, map[string]any{
		"name":           "Dubai Approval Trip",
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

	collectRes := doJSON(t, r, "POST", "/api/v1/packages", pickerAuth.Token, map[string]any{
		"trip_id":         tripID,
		"currency":        "ETB",
		"collection_date": "2026-05-02",
		"new_customer": map[string]string{
			"full_name":    "Hana Sender",
			"phone_number": "0911556677",
			"location":     "Addis Ababa",
		},
		"items": []map[string]any{
			{
				"item_name":      "Cosmetics Box",
				"pricing_method": "per_kg",
				"weight_kg":      "3",
				"price_per_kg":   "1000",
			},
			{
				"item_name":      "Laptop Bag",
				"pricing_method": "fixed",
				"fixed_price":    "3500",
				"weight_kg":      "2",
			},
		},
	})
	if collectRes.Code != http.StatusCreated {
		t.Fatalf("collect linked packages failed: %s", collectRes.Body.String())
	}

	var collectOut struct {
		Packages []struct {
			ID              string `json:"id"`
			Status          string `json:"status"`
			ApprovalStatus  string `json:"approval_status"`
			SenderAccountID string `json:"sender_account_id"`
			TripCode        string `json:"trip_code"`
		} `json:"packages"`
	}
	_ = json.Unmarshal(collectRes.Body.Bytes(), &collectOut)
	if len(collectOut.Packages) != 2 {
		t.Fatalf("expected 2 packages, got %d", len(collectOut.Packages))
	}
	for _, p := range collectOut.Packages {
		if p.SenderAccountID != senderAuth.User.ID {
			t.Fatalf("expected sender_account_id=%s, got %s", senderAuth.User.ID, p.SenderAccountID)
		}
		if p.ApprovalStatus != "not_required" || p.Status != "Collected in Dubai" {
			t.Fatalf("expected not_required / Collected in Dubai at collection, got %+v", p)
		}
		if p.TripCode == "" {
			t.Fatalf("expected enriched trip_code on package")
		}
	}

	// Sender immediately sees the collected packages, with 0 pending receipt approvals before delivery
	listRes := doJSON(t, r, "GET", "/api/v1/packages", senderAuth.Token, nil)
	var listOut struct {
		Packages []struct {
			ID string `json:"id"`
		} `json:"packages"`
	}
	_ = json.Unmarshal(listRes.Body.Bytes(), &listOut)
	if len(listOut.Packages) != 2 {
		t.Fatalf("expected sender /packages to include 2 linked packages, got %d", len(listOut.Packages))
	}

	// 3. Picker delivers both packages -> triggers sender receipt confirmation (pending_approval)
	delivRes := doJSON(t, r, "POST", "/api/v1/packages/deliver", pickerAuth.Token, map[string]any{
		"package_ids":     []string{collectOut.Packages[0].ID, collectOut.Packages[1].ID},
		"delivery_date":   "2026-05-05",
		"received_by":     "Hana Sender",
		"amount_received": "0",
	})
	if delivRes.Code != http.StatusOK {
		t.Fatalf("deliver failed (%d): %s", delivRes.Code, delivRes.Body.String())
	}

	pendRes := doJSON(t, r, "GET", "/api/v1/packages/pending-approvals", senderAuth.Token, nil)
	if pendRes.Code != http.StatusOK {
		t.Fatalf("pending-approvals failed: %s", pendRes.Body.String())
	}
	var pendOut struct {
		Count int `json:"count"`
	}
	_ = json.Unmarshal(pendRes.Body.Bytes(), &pendOut)
	if pendOut.Count != 2 {
		t.Fatalf("expected 2 pending receipt approvals after delivery, got %d", pendOut.Count)
	}

	// 4. Sender approves receipt of package #1
	appRes := doJSON(t, r, "POST", "/api/v1/packages/"+collectOut.Packages[0].ID+"/approve", senderAuth.Token, map[string]any{})
	if appRes.Code != http.StatusOK {
		t.Fatalf("approve receipt failed: %s", appRes.Body.String())
	}
	var appOut struct {
		Package struct {
			Status         string  `json:"status"`
			ApprovalStatus string  `json:"approval_status"`
			ApprovedAt     *string `json:"approved_at"`
		} `json:"package"`
	}
	_ = json.Unmarshal(appRes.Body.Bytes(), &appOut)
	if appOut.Package.ApprovalStatus != "approved" || appOut.Package.Status != "Delivered" || appOut.Package.ApprovedAt == nil {
		t.Fatalf("unexpected approved receipt state: %+v", appOut.Package)
	}

	// 5. Sender disputes receipt of package #2 with reason
	rejRes := doJSON(t, r, "POST", "/api/v1/packages/"+collectOut.Packages[1].ID+"/reject", senderAuth.Token, map[string]string{
		"reason": "Package not received yet / wrong item",
	})
	if rejRes.Code != http.StatusOK {
		t.Fatalf("reject receipt failed: %s", rejRes.Body.String())
	}
	var rejOut struct {
		Package struct {
			Status          string `json:"status"`
			ApprovalStatus  string `json:"approval_status"`
			RejectionReason string `json:"rejection_reason"`
		} `json:"package"`
	}
	_ = json.Unmarshal(rejRes.Body.Bytes(), &rejOut)
	if rejOut.Package.ApprovalStatus != "rejected" || rejOut.Package.Status != "Delivered" || rejOut.Package.RejectionReason != "Package not received yet / wrong item" {
		t.Fatalf("unexpected rejected receipt state: %+v", rejOut.Package)
	}

	// Pending count should now be 0
	pendAfter := doJSON(t, r, "GET", "/api/v1/packages/pending-approvals", senderAuth.Token, nil)
	_ = json.Unmarshal(pendAfter.Body.Bytes(), &pendOut)
	if pendOut.Count != 0 {
		t.Fatalf("expected 0 pending approvals after review, got %d", pendOut.Count)
	}

	// 6. Unregistered customer skips receipt approval step even after delivery
	unregRes := doJSON(t, r, "POST", "/api/v1/packages", pickerAuth.Token, map[string]any{
		"trip_id":         tripID,
		"item_name":       "Gift Box",
		"pricing_method":  "fixed",
		"fixed_price":     "1200",
		"currency":        "ETB",
		"collection_date": "2026-05-02",
		"new_customer": map[string]string{
			"full_name":    "Unregistered Walkin",
			"phone_number": "+251988776655",
		},
	})
	if unregRes.Code != http.StatusCreated {
		t.Fatalf("unregistered create failed: %s", unregRes.Body.String())
	}
	var unregOut struct {
		Package struct {
			ID             string `json:"id"`
			Status         string `json:"status"`
			ApprovalStatus string `json:"approval_status"`
		} `json:"package"`
	}
	_ = json.Unmarshal(unregRes.Body.Bytes(), &unregOut)
	if unregOut.Package.ApprovalStatus != "not_required" || unregOut.Package.Status != "Collected in Dubai" {
		t.Fatalf("expected not_required / Collected in Dubai for walk-in, got %+v", unregOut.Package)
	}
	unregDeliv := doJSON(t, r, "POST", "/api/v1/packages/deliver", pickerAuth.Token, map[string]any{
		"package_ids":     []string{unregOut.Package.ID},
		"delivery_date":   "2026-05-05",
		"received_by":     "Walkin",
		"amount_received": "1200",
	})
	if unregDeliv.Code != http.StatusOK {
		t.Fatalf("unregistered deliver failed: %s", unregDeliv.Body.String())
	}

	// 7. Linked sender can also click Approve / Received directly when package hasn't been marked Delivered yet
	directPkgRes := doJSON(t, r, "POST", "/api/v1/packages", pickerAuth.Token, map[string]any{
		"trip_id":           tripID,
		"sender_account_id": senderAuth.User.ID,
		"item_name":         "Direct Confirm Box",
		"pricing_method":    "fixed",
		"fixed_price":       "900",
		"currency":          "ETB",
		"collection_date":   "2026-05-03",
		"new_customer": map[string]string{
			"full_name":    "Hana Sender",
			"phone_number": "0911556677",
		},
	})
	if directPkgRes.Code != http.StatusCreated {
		t.Fatalf("directPkg create failed: %s", directPkgRes.Body.String())
	}
	var directOut struct {
		Package struct {
			ID string `json:"id"`
		} `json:"package"`
	}
	_ = json.Unmarshal(directPkgRes.Body.Bytes(), &directOut)
	directApp := doJSON(t, r, "POST", "/api/v1/packages/"+directOut.Package.ID+"/approve", senderAuth.Token, map[string]any{})
	if directApp.Code != http.StatusOK {
		t.Fatalf("direct sender approve/received failed: %s", directApp.Body.String())
	}
	_ = json.Unmarshal(directApp.Body.Bytes(), &appOut)
	if appOut.Package.Status != "Delivered" || appOut.Package.ApprovalStatus != "approved" {
		t.Fatalf("expected Delivered + approved on direct receipt confirmation, got %+v", appOut.Package)
	}
}

func TestPhase2_CustomerWebsiteUserCreationAndLinking(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	pickerReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "picker_cust",
		"email":        "picker_cust@example.com",
		"phone_number": "+971500001111",
		"full_name":    "Picker Cust",
		"password":     "Picker@123",
		"role":         "package_picker",
	})
	if pickerReg.Code != http.StatusCreated {
		t.Fatalf("picker register failed: %s", pickerReg.Body.String())
	}
	var picker struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(pickerReg.Body.Bytes(), &picker)

	existingReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "existing_cust_user",
		"email":        "existing_cust_user@example.com",
		"phone_number": "+251911001122",
		"full_name":    "Existing User Cust",
		"password":     "Sender@123",
		"role":         "package_sender",
	})
	if existingReg.Code != http.StatusCreated {
		t.Fatalf("existing user register failed: %s", existingReg.Body.String())
	}
	var existingSender struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(existingReg.Body.Bytes(), &existingSender)

	// 1. Add customer linked to an existing website user
	linkRes := doJSON(t, r, "POST", "/api/v1/customers", picker.Token, map[string]any{
		"full_name":         "Existing User Cust",
		"phone_number":      "+251911001122",
		"email":             "existing_cust_user@example.com",
		"sender_account_id": existingSender.User.ID,
		"location":          "Addis Ababa",
	})
	if linkRes.Code != http.StatusCreated {
		t.Fatalf("create linked customer failed: %s", linkRes.Body.String())
	}
	var linkOut struct {
		Customer struct {
			ID              string `json:"id"`
			SenderAccountID string `json:"sender_account_id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(linkRes.Body.Bytes(), &linkOut)
	if linkOut.Customer.SenderAccountID != existingSender.User.ID {
		t.Fatalf("expected customer linked to %s, got %+v", existingSender.User.ID, linkOut.Customer)
	}

	// 2. Add customer AND create a new website user account in one step
	createWithUserRes := doJSON(t, r, "POST", "/api/v1/customers", picker.Token, map[string]any{
		"full_name":    "Selam Website",
		"phone_number": "+251922334455",
		"email":        "selam.web@example.com",
		"location":     "Dubai",
		"website_user": map[string]string{
			"username": "selam_web",
			"email":    "selam.web@example.com",
			"password": "WebsiteUser@123",
			"role":     "package_sender",
		},
	})
	if createWithUserRes.Code != http.StatusCreated {
		t.Fatalf("create customer with new website user failed: %s", createWithUserRes.Body.String())
	}
	var createOut struct {
		Customer struct {
			ID              string `json:"id"`
			SenderAccountID string `json:"sender_account_id"`
		} `json:"customer"`
		WebsiteUser struct {
			ID       string `json:"id"`
			Username string `json:"username"`
			Role     string `json:"role"`
		} `json:"website_user"`
	}
	_ = json.Unmarshal(createWithUserRes.Body.Bytes(), &createOut)
	if createOut.WebsiteUser.ID == "" || createOut.Customer.SenderAccountID != createOut.WebsiteUser.ID {
		t.Fatalf("expected new website_user linked to customer, got %+v", createOut)
	}
	if createOut.WebsiteUser.Role != "package_sender" {
		t.Fatalf("expected package_sender role, got %s", createOut.WebsiteUser.Role)
	}

	// 3. New website user can log in with phone number
	loginRes := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "+251922334455",
		"password": "WebsiteUser@123",
	})
	if loginRes.Code != http.StatusOK {
		t.Fatalf("new website user phone login failed: %s", loginRes.Body.String())
	}
}

func TestPhase2_PackageSenderPortalEndToEnd(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Register a Picker and create an Ongoing trip with an existing package + expense
	pickerReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "picker_portal",
		"email":        "picker_portal@example.com",
		"phone_number": "+971501234567",
		"full_name":    "Portal Picker",
		"password":     "PickerPass123!",
		"role":         "package_picker",
	})
	if pickerReg.Code != http.StatusCreated {
		t.Fatalf("picker register failed: %s", pickerReg.Body.String())
	}
	var pickerAuth struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(pickerReg.Body.Bytes(), &pickerAuth)

	tripRes := doJSON(t, r, "POST", "/api/v1/trips", pickerAuth.Token, map[string]any{
		"name":                      "May Dubai Express",
		"departure_date":            "2026-06-01",
		"status":                    "Ongoing",
		"starting_bank_balance_etb": "50000",
		"flight_ticket_expense_etb": "12000",
	})
	if tripRes.Code != http.StatusCreated {
		t.Fatalf("create trip failed: %s", tripRes.Body.String())
	}
	var tripOut struct {
		Trip struct {
			Trip struct {
				ID string `json:"id"`
			} `json:"trip"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(tripRes.Body.Bytes(), &tripOut)
	tripID := tripOut.Trip.Trip.ID

	// Picker creates an existing package for a customer (before linking sender)
	existingPkgRes := doJSON(t, r, "POST", "/api/v1/packages", pickerAuth.Token, map[string]any{
		"trip_id":         tripID,
		"item_name":       "Existing Walkin Box",
		"pricing_method":  "fixed",
		"fixed_price":     "1500",
		"currency":        "ETB",
		"collection_date": "2026-06-02",
		"new_customer": map[string]string{
			"full_name":    "Delayed Link Sender",
			"phone_number": "+251933445566",
		},
	})
	if existingPkgRes.Code != http.StatusCreated {
		t.Fatalf("existing pkg create failed: %s", existingPkgRes.Body.String())
	}
	var existingPkgOut struct {
		Customer struct {
			ID string `json:"id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(existingPkgRes.Body.Bytes(), &existingPkgOut)

	// 2. Register a Package Sender (starts with 0.00 cash wallets)
	senderReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":     "sender_portal",
		"email":        "sender_portal@example.com",
		"phone_number": "+251933445566",
		"full_name":    "Delayed Link Sender",
		"password":     "SenderPass123!",
		"role":         "package_sender",
	})
	if senderReg.Code != http.StatusCreated {
		t.Fatalf("sender register failed: %s", senderReg.Body.String())
	}
	var senderAuth struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(senderReg.Body.Bytes(), &senderAuth)

	// 2b. Picker links the existing customer to the newly registered sender -> existing packages become visible to sender
	linkCustRes := doJSON(t, r, "PUT", "/api/v1/customers/"+existingPkgOut.Customer.ID, pickerAuth.Token, map[string]any{
		"full_name":         "Delayed Link Sender",
		"phone_number":      "+251933445566",
		"sender_account_id": senderAuth.User.ID,
	})
	if linkCustRes.Code != http.StatusOK {
		t.Fatalf("link existing customer failed: %s", linkCustRes.Body.String())
	}

	// 3. Sender lists trips -> sees picker's Ongoing trip with zeroed private financials
	senderTripsRes := doJSON(t, r, "GET", "/api/v1/trips", senderAuth.Token, nil)
	if senderTripsRes.Code != http.StatusOK {
		t.Fatalf("sender list trips failed: %s", senderTripsRes.Body.String())
	}
	var senderTripsOut struct {
		Trips []struct {
			Trip struct {
				ID                     string `json:"id"`
				Name                   string `json:"name"`
				StartingBankBalanceETB string `json:"starting_bank_balance_etb"`
				FlightTicketExpenseETB string `json:"flight_ticket_expense_etb"`
			} `json:"trip"`
			TotalTripExpensesETB string `json:"total_trip_expenses_etb"`
		} `json:"trips"`
	}
	_ = json.Unmarshal(senderTripsRes.Body.Bytes(), &senderTripsOut)
	if len(senderTripsOut.Trips) != 1 || senderTripsOut.Trips[0].Trip.ID != tripID {
		t.Fatalf("expected sender to see 1 ongoing trip (%s), got %+v", tripID, senderTripsOut.Trips)
	}
	if senderTripsOut.Trips[0].Trip.StartingBankBalanceETB != "0.00" || senderTripsOut.Trips[0].TotalTripExpensesETB != "0.00" {
		t.Fatalf("expected sanitized private financials for sender, got %+v", senderTripsOut.Trips[0])
	}

	// 4. Sender submits a pickup request on picker's trip without colliding on PKG-2026-0001
	pickupRes := doJSON(t, r, "POST", "/api/v1/packages", senderAuth.Token, map[string]any{
		"trip_id":                    tripID,
		"currency":                   "ETB",
		"record_collector_expense":   true,
		"collector_payment_method":   "Cash",
		"collection_location_dubai":  "Deira, Dubai",
		"delivery_location_ethiopia": "Addis Ababa",
		"collection_date":            "2026-06-03",
		"new_customer": map[string]string{
			"full_name":    "Delayed Link Sender",
			"phone_number": "+251933445566",
			"location":     "Addis Ababa",
		},
		"items": []map[string]any{
			{
				"item_name":      "Sender Requested Laptop",
				"pricing_method": "per_kg",
				"weight_kg":      "2",
				"price_per_kg":   "1000",
			},
		},
	})
	if pickupRes.Code != http.StatusCreated {
		t.Fatalf("sender pickup request failed (%d): %s", pickupRes.Code, pickupRes.Body.String())
	}
	var pickupOut struct {
		Package struct {
			ID              string `json:"id"`
			PackageCode     string `json:"package_code"`
			OwnerID         string `json:"owner_id"`
			SenderAccountID string `json:"sender_account_id"`
		} `json:"package"`
	}
	_ = json.Unmarshal(pickupRes.Body.Bytes(), &pickupOut)
	if pickupOut.Package.OwnerID != pickerAuth.User.ID || pickupOut.Package.SenderAccountID != senderAuth.User.ID {
		t.Fatalf("expected package owned by picker (%s) and linked to sender (%s), got %+v", pickerAuth.User.ID, senderAuth.User.ID, pickupOut.Package)
	}

	// Picker sees both the original package and the sender's requested pickup; picker's trip expense is still 12000 (not 14000)
	pickerPkgsRes := doJSON(t, r, "GET", "/api/v1/packages", pickerAuth.Token, nil)
	var pickerPkgsOut struct {
		Packages []struct {
			ID string `json:"id"`
		} `json:"packages"`
	}
	_ = json.Unmarshal(pickerPkgsRes.Body.Bytes(), &pickerPkgsOut)
	if len(pickerPkgsOut.Packages) != 2 {
		t.Fatalf("expected picker to see 2 packages (including sender pickup request), got %d", len(pickerPkgsOut.Packages))
	}

	pickerTripsRes := doJSON(t, r, "GET", "/api/v1/trips", pickerAuth.Token, nil)
	var pickerTripsOut struct {
		Trips []struct {
			TotalTripExpensesETB string `json:"total_trip_expenses_etb"`
		} `json:"trips"`
	}
	_ = json.Unmarshal(pickerTripsRes.Body.Bytes(), &pickerTripsOut)
	if len(pickerTripsOut.Trips) != 1 || pickerTripsOut.Trips[0].TotalTripExpensesETB != "12000.00" {
		t.Fatalf("expected picker trip expenses unaffected by sender expense (12000.00), got %+v", pickerTripsOut.Trips)
	}

	// 5. Picker records payment & delivers the sender's package
	delivRes := doJSON(t, r, "POST", "/api/v1/packages/deliver", pickerAuth.Token, map[string]any{
		"package_ids":     []string{pickupOut.Package.ID},
		"delivery_date":   "2026-06-08",
		"received_by":     "Delayed Link Sender",
		"amount_received": "1000.00",
		"currency":        "ETB",
		"payment_method":  "Cash",
	})
	if delivRes.Code != http.StatusOK {
		t.Fatalf("picker deliver sender package failed (%d): %s", delivRes.Code, delivRes.Body.String())
	}

	// 6. Sender lists payments -> sees the 1000.00 ETB payment recorded by picker
	senderPaysRes := doJSON(t, r, "GET", "/api/v1/payments", senderAuth.Token, nil)
	if senderPaysRes.Code != http.StatusOK {
		t.Fatalf("sender list payments failed: %s", senderPaysRes.Body.String())
	}
	var senderPaysOut struct {
		Payments []struct {
			AmountETB string `json:"amount_etb"`
		} `json:"payments"`
	}
	_ = json.Unmarshal(senderPaysRes.Body.Bytes(), &senderPaysOut)
	if len(senderPaysOut.Payments) != 1 || senderPaysOut.Payments[0].AmountETB != "1000.00" {
		t.Fatalf("expected sender to see 1000.00 payment, got %+v", senderPaysOut.Payments)
	}

	// 7. Sender searches for their package by package code
	searchRes := doJSON(t, r, "GET", "/api/v1/search?q="+pickupOut.Package.PackageCode, senderAuth.Token, nil)
	if searchRes.Code != http.StatusOK {
		t.Fatalf("sender search failed: %s", searchRes.Body.String())
	}
	var searchOut struct {
		Packages []struct {
			ID string `json:"id"`
		} `json:"packages"`
	}
	_ = json.Unmarshal(searchRes.Body.Bytes(), &searchOut)
	if len(searchOut.Packages) != 1 || searchOut.Packages[0].ID != pickupOut.Package.ID {
		t.Fatalf("expected sender search to find package %s, got %+v", pickupOut.Package.ID, searchOut.Packages)
	}

	// 8. Sender confirms receipt of the delivered package
	appRes := doJSON(t, r, "POST", "/api/v1/packages/"+pickupOut.Package.ID+"/approve", senderAuth.Token, map[string]any{})
	if appRes.Code != http.StatusOK {
		t.Fatalf("sender approve receipt failed: %s", appRes.Body.String())
	}

	// 9. Sender suggestions returns package_picker accounts and sender cannot create website_user on /customers
	pickerSugRes := doJSON(t, r, "GET", "/api/v1/packages/sender-suggestions?q=Portal", senderAuth.Token, nil)
	if pickerSugRes.Code != http.StatusOK {
		t.Fatalf("sender picker suggestions failed: %s", pickerSugRes.Body.String())
	}
	var pickerSugOut struct {
		Senders []struct {
			ID   string `json:"id"`
			Role string `json:"role"`
		} `json:"senders"`
	}
	_ = json.Unmarshal(pickerSugRes.Body.Bytes(), &pickerSugOut)
	if len(pickerSugOut.Senders) != 1 || pickerSugOut.Senders[0].ID != pickerAuth.User.ID || pickerSugOut.Senders[0].Role != "package_picker" {
		t.Fatalf("expected 1 package_picker suggestion (%s), got %+v", pickerAuth.User.ID, pickerSugOut.Senders)
	}

	forbiddenCreateUser := doJSON(t, r, "POST", "/api/v1/customers", senderAuth.Token, map[string]any{
		"full_name":    "Blocked Website User",
		"phone_number": "+251944556677",
		"website_user": map[string]string{
			"username": "blocked_user",
			"email":    "blocked@example.com",
			"password": "Password123!",
		},
	})
	if forbiddenCreateUser.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when sender tries to create website_user, got %d: %s", forbiddenCreateUser.Code, forbiddenCreateUser.Body.String())
	}

	senderCustRes := doJSON(t, r, "POST", "/api/v1/customers", senderAuth.Token, map[string]any{
		"full_name":         "Linked Picker Contact",
		"phone_number":      "+971501234567",
		"sender_account_id": pickerAuth.User.ID,
	})
	if senderCustRes.Code != http.StatusCreated {
		t.Fatalf("sender create customer linked to picker failed: %s", senderCustRes.Body.String())
	}
	var senderCustOut struct {
		Customer struct {
			SenderAccountID string `json:"sender_account_id"`
		} `json:"customer"`
	}
	_ = json.Unmarshal(senderCustRes.Body.Bytes(), &senderCustOut)
	if senderCustOut.Customer.SenderAccountID != pickerAuth.User.ID {
		t.Fatalf("expected customer linked to picker %s, got %+v", pickerAuth.User.ID, senderCustOut.Customer)
	}
}

func TestPhase2_OrderNotesForPickerAndSender(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	pickerReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":  "picker_notes",
		"email":     "pickernotes@example.com",
		"full_name": "Picker Notes",
		"password":  "PickerPass123!",
		"role":      "package_picker",
	})
	if pickerReg.Code != http.StatusCreated {
		t.Fatalf("picker register failed: %s", pickerReg.Body.String())
	}
	var pickerAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(pickerReg.Body.Bytes(), &pickerAuth)

	senderReg := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":  "sender_notes",
		"email":     "sendernotes@example.com",
		"full_name": "Sender Notes",
		"password":  "SenderPass123!",
		"role":      "package_sender",
	})
	if senderReg.Code != http.StatusCreated {
		t.Fatalf("sender register failed: %s", senderReg.Body.String())
	}
	var senderAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(senderReg.Body.Bytes(), &senderAuth)

	tripRes := doJSON(t, r, "POST", "/api/v1/trips", pickerAuth.Token, map[string]any{
		"name":           "Notes Trip",
		"departure_date": "2026-07-01",
		"status":         "Planning",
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

	// 1. Picker creates an order note WITHOUT prices yet (price unknown at order time)
	pNoteRes := doJSON(t, r, "POST", "/api/v1/notes", pickerAuth.Token, map[string]any{
		"title":          "iPhone 16 Pro",
		"content":        "256GB Natural Titanium, customer order",
		"quantity":       2,
		"customer_name":  "Abebe",
		"customer_phone": "+251911223344",
		"trip_id":        tripID,
		"is_pinned":      true,
	})
	if pNoteRes.Code != http.StatusCreated {
		t.Fatalf("picker create note failed: %s", pNoteRes.Body.String())
	}
	var pNoteOut struct {
		Note struct {
			ID              string `json:"id"`
			TripCode        string `json:"trip_code"`
			Quantity        int    `json:"quantity"`
			BuyPrice        string `json:"buy_price"`
			BuyCurrency     string `json:"buy_currency"`
			SellingPriceETB string `json:"selling_price_etb"`
			SupplierName    string `json:"supplier_name"`
			PurchaseDate    string `json:"purchase_date"`
			IsPinned        bool   `json:"is_pinned"`
			Status          string `json:"status"`
		} `json:"note"`
	}
	_ = json.Unmarshal(pNoteRes.Body.Bytes(), &pNoteOut)
	if pNoteOut.Note.TripCode == "" || !pNoteOut.Note.IsPinned || pNoteOut.Note.Status != "open" ||
		pNoteOut.Note.Quantity != 2 || pNoteOut.Note.BuyPrice != "0.00" || pNoteOut.Note.BuyCurrency != "AED" || pNoteOut.Note.SellingPriceETB != "0.00" {
		t.Fatalf("unexpected created picker note: %+v", pNoteOut.Note)
	}

	// 2. Sender creates their own order note (isolated from picker) & can record a Dubai product purchase
	sNoteRes := doJSON(t, r, "POST", "/api/v1/notes", senderAuth.Token, map[string]any{
		"title":             "Sender Laptop Order",
		"content":           "MacBook + charger",
		"quantity":          1,
		"buy_price":         "4000",
		"buy_currency":      "AED",
		"selling_price_etb": "210000",
		"trip_id":           tripID,
	})
	if sNoteRes.Code != http.StatusCreated {
		t.Fatalf("sender create note failed: %s", sNoteRes.Body.String())
	}
	sPurRes := doJSON(t, r, "POST", "/api/v1/purchases", senderAuth.Token, map[string]any{
		"trip_id":       tripID,
		"supplier_name": "Deira Electronics",
		"purchase_date": "2026-07-02",
		"currency":      "AED",
		"items": []map[string]any{
			{
				"product_name":        "Sender Laptop Order",
				"quantity":            1,
				"unit_price_original": "4000",
				"selling_price_etb":   "210000",
			},
		},
	})
	if sPurRes.Code != http.StatusCreated {
		t.Fatalf("sender Dubai purchase failed: %s", sPurRes.Body.String())
	}

	// Sender only sees their own note
	sListRes := doJSON(t, r, "GET", "/api/v1/notes", senderAuth.Token, nil)
	if sListRes.Code != http.StatusOK {
		t.Fatalf("sender list notes failed: %s", sListRes.Body.String())
	}
	var sListOut struct {
		Notes []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"notes"`
	}
	_ = json.Unmarshal(sListRes.Body.Bytes(), &sListOut)
	if len(sListOut.Notes) != 1 || sListOut.Notes[0].Title != "Sender Laptop Order" {
		t.Fatalf("expected only sender's note, got %+v", sListOut.Notes)
	}

	// 3. Picker completes the note with actual Dubai buy price, supplier & purchase date -> searches -> deletes
	purStatusRes := doJSON(t, r, "PATCH", "/api/v1/notes/"+pNoteOut.Note.ID, pickerAuth.Token, map[string]any{
		"title":             "iPhone 16 Pro",
		"content":           "Bought in Dubai at Deira",
		"quantity":          2,
		"buy_price":         "3800",
		"buy_currency":      "AED",
		"selling_price_etb": "185000",
		"supplier_name":     "Deira Apple Hub",
		"purchase_date":     "2026-07-02",
		"status":            "purchased",
	})
	if purStatusRes.Code != http.StatusOK {
		t.Fatalf("update note to purchased failed: %s", purStatusRes.Body.String())
	}
	updRes := doJSON(t, r, "PATCH", "/api/v1/notes/"+pNoteOut.Note.ID, pickerAuth.Token, map[string]any{
		"title":             "iPhone 16 Pro",
		"content":           "Sold in Ethiopia with profit",
		"quantity":          2,
		"buy_price":         "3800",
		"buy_currency":      "AED",
		"selling_price_etb": "185000",
		"supplier_name":     "Deira Apple Hub",
		"purchase_date":     "2026-07-02",
		"customer_name":     "Abebe",
		"status":            "completed",
		"is_pinned":         false,
	})
	if updRes.Code != http.StatusOK {
		t.Fatalf("update note failed: %s", updRes.Body.String())
	}
	var updOut struct {
		Note struct {
			BuyPrice     string `json:"buy_price"`
			SupplierName string `json:"supplier_name"`
			PurchaseDate string `json:"purchase_date"`
			Status       string `json:"status"`
		} `json:"note"`
	}
	_ = json.Unmarshal(updRes.Body.Bytes(), &updOut)
	if updOut.Note.BuyPrice != "3800.00" || updOut.Note.SupplierName != "Deira Apple Hub" || updOut.Note.PurchaseDate != "2026-07-02" || updOut.Note.Status != "completed" {
		t.Fatalf("unexpected completed note fields: %+v", updOut.Note)
	}
	searchRes := doJSON(t, r, "GET", "/api/v1/notes?status=completed&q=Deira", pickerAuth.Token, nil)
	var searchOut struct {
		Notes []struct {
			ID string `json:"id"`
		} `json:"notes"`
	}
	_ = json.Unmarshal(searchRes.Body.Bytes(), &searchOut)
	if len(searchOut.Notes) != 1 || searchOut.Notes[0].ID != pNoteOut.Note.ID {
		t.Fatalf("expected 1 completed note for Abebe, got %+v", searchOut.Notes)
	}

	// Sender cannot delete picker's note
	forbidDel := doJSON(t, r, "DELETE", "/api/v1/notes/"+pNoteOut.Note.ID, senderAuth.Token, nil)
	if forbidDel.Code != http.StatusNotFound {
		t.Fatalf("expected 404 when sender tries to delete picker's note, got %d", forbidDel.Code)
	}

	delRes := doJSON(t, r, "DELETE", "/api/v1/notes/"+pNoteOut.Note.ID, pickerAuth.Token, nil)
	if delRes.Code != http.StatusOK {
		t.Fatalf("delete note failed: %s", delRes.Body.String())
	}

	// 4. Picker can create a plain Note Only entry (note_type: "note") and filter it
	plainRes := doJSON(t, r, "POST", "/api/v1/notes", pickerAuth.Token, map[string]any{
		"note_type": "note",
		"content":   "Remember to check Terminal 3 baggage allowance before flight",
		"is_pinned": true,
	})
	if plainRes.Code != http.StatusCreated {
		t.Fatalf("create note-only failed: %s", plainRes.Body.String())
	}
	plainFilterRes := doJSON(t, r, "GET", "/api/v1/notes?note_type=note", pickerAuth.Token, nil)
	var plainListOut struct {
		Notes []struct {
			ID       string `json:"id"`
			NoteType string `json:"note_type"`
			Title    string `json:"title"`
		} `json:"notes"`
	}
	_ = json.Unmarshal(plainFilterRes.Body.Bytes(), &plainListOut)
	if len(plainListOut.Notes) != 1 || plainListOut.Notes[0].NoteType != "note" {
		t.Fatalf("expected 1 note-only item, got %+v", plainListOut.Notes)
	}
}

func TestSettings_DefaultSellingExchangeRates(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	regRes := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":  "seller_rates",
		"email":     "sellerrates@example.com",
		"full_name": "Seller Rates",
		"password":  "SellerPass123!",
		"role":      "package_picker",
	})
	if regRes.Code != http.StatusCreated {
		t.Fatalf("register failed: %s", regRes.Body.String())
	}
	var auth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(regRes.Body.Bytes(), &auth)

	// 1. Save optional default selling rates in Settings
	rateRes := doJSON(t, r, "PATCH", "/api/v1/auth/selling-rates", auth.Token, map[string]string{
		"usd_to_etb": "160",
		"aed_to_etb": "43.5",
		"usd_to_aed": "3.67",
	})
	if rateRes.Code != http.StatusOK {
		t.Fatalf("update selling rates failed: %s", rateRes.Body.String())
	}
	var rateOut struct {
		User struct {
			DefaultSellingRates *struct {
				USDToETB string `json:"usd_to_etb"`
				AEDToETB string `json:"aed_to_etb"`
				USDToAED string `json:"usd_to_aed"`
			} `json:"default_selling_rates"`
		} `json:"user"`
	}
	_ = json.Unmarshal(rateRes.Body.Bytes(), &rateOut)
	if rateOut.User.DefaultSellingRates == nil || rateOut.User.DefaultSellingRates.AEDToETB != "43.5" {
		t.Fatalf("expected default_selling_rates saved, got %+v", rateOut.User.DefaultSellingRates)
	}

	// 2. Create trip & purchase, then record sale in AED without explicit exchange_rate -> uses default selling rate (43.5)
	tripRes := doJSON(t, r, "POST", "/api/v1/trips", auth.Token, map[string]any{
		"name":           "Rate Sale Trip",
		"departure_date": "2026-08-01",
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

	purRes := doJSON(t, r, "POST", "/api/v1/purchases", auth.Token, map[string]any{
		"trip_id":       tripID,
		"supplier_name": "Dubai Mall",
		"purchase_date": "2026-08-02",
		"currency":      "ETB",
		"items": []map[string]any{
			{
				"product_name":        "Watch",
				"quantity":            2,
				"unit_price_original": "2000",
				"selling_price_etb":   "4350",
			},
		},
	})
	if purRes.Code != http.StatusCreated {
		t.Fatalf("purchase failed: %s", purRes.Body.String())
	}

	invRes := doJSON(t, r, "GET", "/api/v1/inventory", auth.Token, nil)
	var invOut struct {
		Inventory []struct {
			ID string `json:"id"`
		} `json:"inventory"`
	}
	_ = json.Unmarshal(invRes.Body.Bytes(), &invOut)
	invID := invOut.Inventory[0].ID

	saleRes := doJSON(t, r, "POST", "/api/v1/sales", auth.Token, map[string]any{
		"inventory_id":           invID,
		"quantity_sold":          1,
		"selling_price_per_unit": "100",
		"currency":               "AED",
		"sale_date":              "2026-08-03",
	})
	if saleRes.Code != http.StatusCreated {
		t.Fatalf("sale with default selling rate failed: %s", saleRes.Body.String())
	}
	var saleOut struct {
		Sale struct {
			ExchangeRate    string `json:"exchange_rate"`
			TotalRevenueETB string `json:"total_revenue_etb"`
		} `json:"sale"`
	}
	_ = json.Unmarshal(saleRes.Body.Bytes(), &saleOut)
	if saleOut.Sale.ExchangeRate != "43.5" || saleOut.Sale.TotalRevenueETB != "4350.00" {
		t.Fatalf("expected sale to use user default selling rate 43.5 (4350.00 ETB), got %+v", saleOut.Sale)
	}

	// 3. Clearing optional selling rates unsets default_selling_rates
	clearRes := doJSON(t, r, "PATCH", "/api/v1/auth/selling-rates", auth.Token, map[string]string{
		"usd_to_etb": "",
		"aed_to_etb": "",
		"usd_to_aed": "",
	})
	if clearRes.Code != http.StatusOK {
		t.Fatalf("clear selling rates failed: %s", clearRes.Body.String())
	}
	var clearOut struct {
		User struct {
			DefaultSellingRates any `json:"default_selling_rates"`
		} `json:"user"`
	}
	_ = json.Unmarshal(clearRes.Body.Bytes(), &clearOut)
	if clearOut.User.DefaultSellingRates != nil {
		t.Fatalf("expected default_selling_rates cleared, got %+v", clearOut.User.DefaultSellingRates)
	}
}
