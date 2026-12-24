package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"shanta-sira/backend/internal/config"
	"shanta-sira/backend/internal/db"

	"github.com/gin-gonic/gin"
)

func setupTestServer(t *testing.T) (*gin.Engine, func()) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	cfg := &config.Config{
		Port:           "0",
		MongoURI:       "mongodb://127.0.0.1:27017",
		MongoDB:        "shanta_sira_test_phase1",
		JWTSecret:      "test-secret-key",
		JWTExpiryHours: 24,
		AdminUsername:  "admin",
		AdminEmail:     "admin@shantasira.com",
		AdminPassword:  "TestPass123!",
		AdminFullName:  "Test Admin",
		UploadDir:      t.TempDir(),
		BackupDir:      t.TempDir(),
		AllowedOrigins: []string{"http://localhost:5173"},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	client, database, err := db.Connect(ctx, cfg)
	if err != nil {
		t.Fatalf("failed to connect test mongo: %v", err)
	}
	// Reset collections cleanly before test
	_ = database.Drop(ctx)
	client2, database2, err := db.Connect(ctx, cfg)
	if err != nil {
		t.Fatalf("failed to re-seed test mongo: %v", err)
	}
	_ = client.Disconnect(ctx)

	router := NewRouter(cfg, database2)
	cleanup := func() {
		cctx, ccancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer ccancel()
		_ = database2.Drop(cctx)
		_ = client2.Disconnect(cctx)
	}
	return router, cleanup
}

func doJSON(t *testing.T, r *gin.Engine, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestPhase1_AuthTripAndCurrencyExchangeRules(t *testing.T) {
	r, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. Protected route rejects unauthenticated calls
	unauth := doJSON(t, r, "GET", "/api/v1/trips", "", nil)
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauth.Code)
	}

	// 2. Login as seeded admin
	loginRes := doJSON(t, r, "POST", "/api/v1/auth/login", "", map[string]string{
		"username": "admin",
		"password": "TestPass123!",
	})
	if loginRes.Code != http.StatusOK {
		t.Fatalf("login failed (%d): %s", loginRes.Code, loginRes.Body.String())
	}
	var loginData struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(loginRes.Body.Bytes(), &loginData)
	if loginData.Token == "" {
		t.Fatal("expected non-empty JWT token")
	}

	// 3. Create a trip with flight ticket (45,000 ETB) and visa (15,000 ETB)
	tripRes := doJSON(t, r, "POST", "/api/v1/trips", loginData.Token, map[string]any{
		"name":                      "Dubai Trip Feb",
		"departure_date":            "2026-02-01",
		"status":                    "Ongoing",
		"starting_bank_balance_etb": "500000.00",
		"initial_trip_capital_etb":  "500000.00",
		"flight_ticket_expense_etb": "45000.00",
		"visa_expense_etb":          "15000.00",
	})
	if tripRes.Code != http.StatusCreated {
		t.Fatalf("create trip failed (%d): %s", tripRes.Code, tripRes.Body.String())
	}
	var tripOut struct {
		Trip struct {
			Trip struct {
				ID string `json:"id"`
			} `json:"trip"`
			TotalTripExpensesETB string `json:"total_trip_expenses_etb"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(tripRes.Body.Bytes(), &tripOut)
	if tripOut.Trip.TotalTripExpensesETB != "60000.00" {
		t.Fatalf("expected 60000.00 trip expenses, got %s", tripOut.Trip.TotalTripExpensesETB)
	}
	tripID := tripOut.Trip.Trip.ID

	// 4. Create bank account with 500,000 ETB
	bankRes := doJSON(t, r, "POST", "/api/v1/bank-accounts", loginData.Token, map[string]any{
		"account_name":     "CBE Main",
		"bank_name":        "Commercial Bank of Ethiopia",
		"starting_balance": "500000.00",
	})
	if bankRes.Code != http.StatusCreated {
		t.Fatalf("create bank failed (%d): %s", bankRes.Code, bankRes.Body.String())
	}
	var bankOut struct {
		BankAccount struct {
			ID string `json:"id"`
		} `json:"bank_account"`
	}
	_ = json.Unmarshal(bankRes.Body.Bytes(), &bankOut)

	// Find USD cash account
	cashRes := doJSON(t, r, "GET", "/api/v1/cash-accounts", loginData.Token, nil)
	var cashOut struct {
		CashAccounts []struct {
			ID       string `json:"id"`
			Currency string `json:"currency"`
		} `json:"cash_accounts"`
	}
	_ = json.Unmarshal(cashRes.Body.Bytes(), &cashOut)
	var usdCashID string
	for _, ca := range cashOut.CashAccounts {
		if ca.Currency == "USD" {
			usdCashID = ca.ID
		}
	}
	if usdCashID == "" {
		t.Fatal("missing USD cash account")
	}

	// 5. Exchange 300,000 ETB + 2,500 ETB fee -> 2,000 USD cash
	exRes := doJSON(t, r, "POST", "/api/v1/currency-exchanges", loginData.Token, map[string]any{
		"trip_id":             tripID,
		"source_account_type": "bank",
		"source_account_id":   bankOut.BankAccount.ID,
		"source_amount":       "300000.00",
		"target_account_type": "cash",
		"target_account_id":   usdCashID,
		"target_amount":       "2000.00",
		"fee_amount":          "2500.00",
		"notes":               "USD cash for Dubai trip",
	})
	if exRes.Code != http.StatusCreated {
		t.Fatalf("currency exchange failed (%d): %s", exRes.Code, exRes.Body.String())
	}

	// Verify bank balance = 197,500.00 ETB, USD cash = 2,000.00 USD, and trip expenses = 62,500.00 (60k + 2.5k fee only!)
	dashRes := doJSON(t, r, "GET", "/api/v1/dashboard", loginData.Token, nil)
	if dashRes.Code != http.StatusOK {
		t.Fatalf("dashboard failed: %s", dashRes.Body.String())
	}
	var dash struct {
		TopKPIs struct {
			TotalBusinessExpensesETB string `json:"total_business_expenses_etb"`
		} `json:"top_kpis"`
		Balances struct {
			BankETB string `json:"bank_etb"`
			CashUSD string `json:"cash_usd"`
		} `json:"balances"`
	}
	_ = json.Unmarshal(dashRes.Body.Bytes(), &dash)
	if dash.Balances.BankETB != "197500.00" {
		t.Fatalf("expected bank balance 197500.00, got %s", dash.Balances.BankETB)
	}
	if dash.Balances.CashUSD != "2000.00" {
		t.Fatalf("expected USD cash 2000.00, got %s", dash.Balances.CashUSD)
	}
	if dash.TopKPIs.TotalBusinessExpensesETB != "62500.00" {
		t.Fatalf("expected expenses 62500.00 (principal NOT counted as expense), got %s", dash.TopKPIs.TotalBusinessExpensesETB)
	}

	// 6. Reject same-account currency exchange
	sameEx := doJSON(t, r, "POST", "/api/v1/currency-exchanges", loginData.Token, map[string]any{
		"source_account_type": "cash",
		"source_account_id":   usdCashID,
		"source_amount":       "100.00",
		"target_account_type": "cash",
		"target_account_id":   usdCashID,
		"target_amount":       "100.00",
	})
	if sameEx.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for same-account transfer, got %d", sameEx.Code)
	}

	// 7. Create linked trip deducting flight+visa (10,000 ETB) directly from CBE Main (197,500 -> 187,500)
	linkedTrip := doJSON(t, r, "POST", "/api/v1/trips", loginData.Token, map[string]any{
		"name":                      "Linked Trip",
		"departure_date":            "2026-03-01",
		"bank_account_id":           bankOut.BankAccount.ID,
		"deduct_initial_expenses":   true,
		"flight_ticket_expense_etb": "7000.00",
		"visa_expense_etb":          "3000.00",
	})
	if linkedTrip.Code != http.StatusCreated {
		t.Fatalf("linked trip failed (%d): %s", linkedTrip.Code, linkedTrip.Body.String())
	}
	var linkedOut struct {
		Trip struct {
			Trip struct {
				ID                     string `json:"id"`
				StartingBankBalanceETB string `json:"starting_bank_balance_etb"`
			} `json:"trip"`
		} `json:"trip"`
	}
	_ = json.Unmarshal(linkedTrip.Body.Bytes(), &linkedOut)
	if linkedOut.Trip.Trip.StartingBankBalanceETB != "197500.00" {
		t.Fatalf("expected inherited bank starting balance 197500.00, got %s", linkedOut.Trip.Trip.StartingBankBalanceETB)
	}

	detailRes := doJSON(t, r, "GET", "/api/v1/trips/"+linkedOut.Trip.Trip.ID, loginData.Token, nil)
	if detailRes.Code != http.StatusOK {
		t.Fatalf("get trip workspace failed: %s", detailRes.Body.String())
	}
	var detail struct {
		Expenses []any `json:"expenses"`
	}
	_ = json.Unmarshal(detailRes.Body.Bytes(), &detail)
	if len(detail.Expenses) != 2 {
		t.Fatalf("expected 2 initial expenses in trip workspace, got %d", len(detail.Expenses))
	}

	dashAfter := doJSON(t, r, "GET", "/api/v1/dashboard", loginData.Token, nil)
	var dash2 struct {
		Balances struct {
			BankETB string `json:"bank_etb"`
		} `json:"balances"`
	}
	_ = json.Unmarshal(dashAfter.Body.Bytes(), &dash2)
	if dash2.Balances.BankETB != "187500.00" {
		t.Fatalf("expected bank balance 187500.00 after deducted trip expenses, got %s", dash2.Balances.BankETB)
	}
	// Create, edit, and delete an unused Ethiopian bank account
	tempBank := doJSON(t, r, "POST", "/api/v1/bank-accounts", loginData.Token, map[string]any{
		"account_name":     "Dashen Temp",
		"bank_name":        "Dashen Bank",
		"starting_balance": "10000.00",
	})
	if tempBank.Code != http.StatusCreated {
		t.Fatalf("create temp bank failed: %s", tempBank.Body.String())
	}
	var tempBankOut struct {
		BankAccount struct {
			ID string `json:"id"`
		} `json:"bank_account"`
	}
	_ = json.Unmarshal(tempBank.Body.Bytes(), &tempBankOut)
	updBank := doJSON(t, r, "PATCH", "/api/v1/bank-accounts/"+tempBankOut.BankAccount.ID, loginData.Token, map[string]any{
		"account_name":     "Dashen Updated",
		"bank_name":        "Dashen Bank ET",
		"starting_balance": "12500.00",
	})
	if updBank.Code != http.StatusOK || !bytes.Contains(updBank.Body.Bytes(), []byte("12500.00")) {
		t.Fatalf("update bank failed (%d): %s", updBank.Code, updBank.Body.String())
	}
	delTempBank := doJSON(t, r, "DELETE", "/api/v1/bank-accounts/"+tempBankOut.BankAccount.ID, loginData.Token, nil)
	if delTempBank.Code != http.StatusOK {
		t.Fatalf("delete unused bank failed (%d): %s", delTempBank.Code, delTempBank.Body.String())
	}
	// Deleting bank linked to existing exchange must be rejected
	delUsedBank := doJSON(t, r, "DELETE", "/api/v1/bank-accounts/"+bankOut.BankAccount.ID, loginData.Token, nil)
	if delUsedBank.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when deleting bank with linked transactions, got %d", delUsedBank.Code)
	}
}
