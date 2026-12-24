package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"
)

func TestMultiUserIsolationAndAdminControlCenter(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Register User A
	regA := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":  "trader_a",
		"email":     "tradera@example.com",
		"full_name": "Trader Alpha",
		"password":  "UserPass123!",
	})
	if regA.Code != http.StatusCreated {
		t.Fatalf("register A failed (%d): %s", regA.Code, regA.Body.String())
	}
	var authA struct {
		Token string `json:"token"`
		User  struct {
			ID   string `json:"id"`
			Role string `json:"role"`
		} `json:"user"`
	}
	_ = json.Unmarshal(regA.Body.Bytes(), &authA)
	if authA.Token == "" || authA.User.Role != "user" {
		t.Fatalf("unexpected register A payload: %s", regA.Body.String())
	}

	// User A creates a trip & expense
	tripA := doJSON(t, r, "POST", "/api/v1/trips", authA.Token, map[string]any{
		"name":           "Alpha Dubai Trip",
		"departure_date": "2026-08-01",
		"status":         "Ongoing",
	})
	if tripA.Code != http.StatusCreated {
		t.Fatalf("trip A failed: %s", tripA.Body.String())
	}
	expA := doJSON(t, r, "POST", "/api/v1/expenses", authA.Token, map[string]any{
		"title":          "Alpha Hotel Stay",
		"category_group": "Accommodation",
		"category":       "Hotel",
		"expense_type":   "trip_expense",
		"amount":         "1200.00",
		"currency":       "ETB",
		"date":           "2026-08-02",
		"nights":         3,
	})
	if expA.Code != http.StatusCreated {
		t.Fatalf("expense A failed: %s", expA.Body.String())
	}

	// 2. Register User B
	regB := doJSON(t, r, "POST", "/api/v1/auth/register", "", map[string]string{
		"username":  "trader_b",
		"email":     "traderb@example.com",
		"full_name": "Trader Beta",
		"password":  "UserPass123!",
	})
	if regB.Code != http.StatusCreated {
		t.Fatalf("register B failed (%d): %s", regB.Code, regB.Body.String())
	}
	var authB struct {
		Token string `json:"token"`
		User  struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(regB.Body.Bytes(), &authB)

	// User B must have its own 3 cash wallets & ZERO trips/expenses from User A
	cashB := doJSON(t, r, "GET", "/api/v1/cash-accounts", authB.Token, nil)
	if cashB.Code != http.StatusOK || !bytes.Contains(cashB.Body.Bytes(), []byte("ETB Cash Wallet")) {
		t.Fatalf("expected seeded cash wallets for User B: %s", cashB.Body.String())
	}

	tripsB := doJSON(t, r, "GET", "/api/v1/trips", authB.Token, nil)
	if bytes.Contains(tripsB.Body.Bytes(), []byte("Alpha Dubai Trip")) {
		t.Fatalf("User B should NOT see User A's trip: %s", tripsB.Body.String())
	}
	expsB := doJSON(t, r, "GET", "/api/v1/expenses", authB.Token, nil)
	if bytes.Contains(expsB.Body.Bytes(), []byte("Alpha Hotel Stay")) {
		t.Fatalf("User B should NOT see User A's expense: %s", expsB.Body.String())
	}

	// User B creates its own trip (should auto-generate TRIP-2026-001 without colliding with User A!)
	tripB := doJSON(t, r, "POST", "/api/v1/trips", authB.Token, map[string]any{
		"name":           "Beta Dubai Trip",
		"departure_date": "2026-08-05",
	})
	if tripB.Code != http.StatusCreated {
		t.Fatalf("trip B failed (%d): %s", tripB.Code, tripB.Body.String())
	}

	// User B is blocked from Admin endpoints
	if res := doJSON(t, r, "GET", "/api/v1/admin/overview", authB.Token, nil); res.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin on /admin/overview, got %d", res.Code)
	}
	if res := doJSON(t, r, "GET", "/api/v1/backups", authB.Token, nil); res.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin on /backups, got %d", res.Code)
	}

	// 3. Admin logs in and inspects platform overview + all users' expenses + suspends User B
	loginAdmin := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "admin",
		"password": "TestPass123!",
	})
	var adminAuth struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(loginAdmin.Body.Bytes(), &adminAuth)

	ovRes := doJSON(t, r, "GET", "/api/v1/admin/overview", adminAuth.Token, nil)
	if ovRes.Code != http.StatusOK || !bytes.Contains(ovRes.Body.Bytes(), []byte("trader_a")) || !bytes.Contains(ovRes.Body.Bytes(), []byte("trader_b")) {
		t.Fatalf("admin overview missing users: %s", ovRes.Body.String())
	}

	// Self-registered User A's password must also be viewable by Admin for account recovery
	recSelfA := doJSON(t, r, "GET", "/api/v1/admin/users/"+authA.User.ID+"/recovery-password", adminAuth.Token, nil)
	if recSelfA.Code != http.StatusOK || !bytes.Contains(recSelfA.Body.Bytes(), []byte("UserPass123!")) {
		t.Fatalf("expected self-registered User A recovery password reveal, got %d: %s", recSelfA.Code, recSelfA.Body.String())
	}

	allExp := doJSON(t, r, "GET", "/api/v1/admin/expenses?user_id="+authA.User.ID, adminAuth.Token, nil)
	if allExp.Code != http.StatusOK || !bytes.Contains(allExp.Body.Bytes(), []byte("Alpha Hotel Stay")) {
		t.Fatalf("admin expenses filter failed: %s", allExp.Body.String())
	}

	// Suspend User B — both new logins and existing active tokens must immediately fail
	suspRes := doJSON(t, r, "PATCH", "/api/v1/admin/users/"+authB.User.ID, adminAuth.Token, map[string]any{
		"is_active": false,
	})
	if suspRes.Code != http.StatusOK {
		t.Fatalf("suspend user B failed: %s", suspRes.Body.String())
	}
	if activeCheck := doJSON(t, r, "GET", "/api/v1/trips", authB.Token, nil); activeCheck.Code != http.StatusUnauthorized {
		t.Fatalf("expected suspended user B existing token to return 401, got %d", activeCheck.Code)
	}
	loginB := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "trader_b",
		"password": "UserPass123!",
	})
	if loginB.Code != http.StatusUnauthorized {
		t.Fatalf("expected suspended user B login to fail with 401, got %d", loginB.Code)
	}

	// User A updates their own profile via PATCH /auth/profile
	profRes := doJSON(t, r, "PATCH", "/api/v1/auth/profile", authA.Token, map[string]string{
		"full_name": "Trader Alpha Self Edited",
		"email":     "alpha_new@example.com",
	})
	if profRes.Code != http.StatusOK || !bytes.Contains(profRes.Body.Bytes(), []byte("Trader Alpha Self Edited")) {
		t.Fatalf("user A profile update failed: %s", profRes.Body.String())
	}

	// 4. Admin edits User A's username & full name, edits & deletes User A's expense, edits & deletes User A's trip
	editUserA := doJSON(t, r, "PATCH", "/api/v1/admin/users/"+authA.User.ID, adminAuth.Token, map[string]any{
		"username":  "trader_alpha_renamed",
		"full_name": "Trader Alpha Updated",
	})
	if editUserA.Code != http.StatusOK || !bytes.Contains(editUserA.Body.Bytes(), []byte("trader_alpha_renamed")) {
		t.Fatalf("admin edit user A failed: %s", editUserA.Body.String())
	}

	var expAOut struct {
		Expense struct {
			ID string `json:"id"`
		} `json:"expense"`
	}
	_ = json.Unmarshal(expA.Body.Bytes(), &expAOut)

	editExp := doJSON(t, r, "PATCH", "/api/v1/admin/expenses/"+expAOut.Expense.ID, adminAuth.Token, map[string]any{
		"title":          "Alpha Hotel Updated",
		"category_group": "Accommodation",
		"category":       "Hotel",
		"amount":         "1600.00",
		"currency":       "ETB",
		"date":           "2026-08-02",
		"nights":         4,
	})
	if editExp.Code != http.StatusOK || !bytes.Contains(editExp.Body.Bytes(), []byte("Alpha Hotel Updated")) {
		t.Fatalf("admin edit expense failed: %s", editExp.Body.String())
	}

	delExp := doJSON(t, r, "DELETE", "/api/v1/admin/expenses/"+expAOut.Expense.ID, adminAuth.Token, nil)
	if delExp.Code != http.StatusOK {
		t.Fatalf("admin delete expense failed: %s", delExp.Body.String())
	}

	var tripAOut struct {
		Trip struct {
			Trip struct {
				ID string `json:"id"`
			} `json:"trip"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(tripA.Body.Bytes(), &tripAOut)

	editTrip := doJSON(t, r, "PATCH", "/api/v1/admin/trips/"+tripAOut.Trip.Trip.ID, adminAuth.Token, map[string]any{
		"name":           "Alpha Trip Renamed",
		"departure_date": "2026-08-01",
		"status":         "Completed",
	})
	if editTrip.Code != http.StatusOK || !bytes.Contains(editTrip.Body.Bytes(), []byte("Alpha Trip Renamed")) {
		t.Fatalf("admin edit trip failed: %s", editTrip.Body.String())
	}

	delTrip := doJSON(t, r, "DELETE", "/api/v1/admin/trips/"+tripAOut.Trip.Trip.ID, adminAuth.Token, nil)
	if delTrip.Code != http.StatusOK {
		t.Fatalf("admin delete trip failed: %s", delTrip.Body.String())
	}

	// Admin creates a user with initial password, views its recovery password, generates a fresh one, and verifies login
	createdPicker := doJSON(t, r, "POST", "/api/v1/admin/users", adminAuth.Token, map[string]string{
		"username":  "picker_rec",
		"email":     "pickerrec@example.com",
		"full_name": "Recovery Picker",
		"password":  "InitPass123!",
		"role":      "package_picker",
	})
	if createdPicker.Code != http.StatusCreated {
		t.Fatalf("admin create picker failed: %s", createdPicker.Body.String())
	}
	var pickerOut struct {
		User struct {
			ID string `json:"id"`
		} `json:"user"`
	}
	_ = json.Unmarshal(createdPicker.Body.Bytes(), &pickerOut)

	recGet := doJSON(t, r, "GET", "/api/v1/admin/users/"+pickerOut.User.ID+"/recovery-password", adminAuth.Token, nil)
	if recGet.Code != http.StatusOK || !bytes.Contains(recGet.Body.Bytes(), []byte("InitPass123!")) {
		t.Fatalf("expected initial recovery password reveal, got %d: %s", recGet.Code, recGet.Body.String())
	}

	recGen := doJSON(t, r, "POST", "/api/v1/admin/users/"+pickerOut.User.ID+"/recovery-password", adminAuth.Token, nil)
	if recGen.Code != http.StatusOK {
		t.Fatalf("generate recovery password failed: %s", recGen.Body.String())
	}
	var genOut struct {
		RecoveryPassword string `json:"recovery_password"`
	}
	_ = json.Unmarshal(recGen.Body.Bytes(), &genOut)
	if genOut.RecoveryPassword == "" {
		t.Fatalf("expected non-empty recovery password")
	}
	pickerLogin := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "picker_rec",
		"password": genOut.RecoveryPassword,
	})
	if pickerLogin.Code != http.StatusOK {
		t.Fatalf("expected user login with generated recovery password to succeed, got %d: %s", pickerLogin.Code, pickerLogin.Body.String())
	}

	// 5. Admin permanently removes User B and verifies User B & its records are gone
	delUserB := doJSON(t, r, "DELETE", "/api/v1/admin/users/"+authB.User.ID, adminAuth.Token, nil)
	if delUserB.Code != http.StatusOK {
		t.Fatalf("admin delete user B failed: %s", delUserB.Body.String())
	}
	ovAfter := doJSON(t, r, "GET", "/api/v1/admin/overview", adminAuth.Token, nil)
	if bytes.Contains(ovAfter.Body.Bytes(), []byte("trader_b")) {
		t.Fatalf("expected trader_b to be removed from overview: %s", ovAfter.Body.String())
	}
}
