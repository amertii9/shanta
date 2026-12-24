package finance

import (
	"testing"

	"github.com/shopspring/decimal"
)

func d(s string) decimal.Decimal {
	return decimal.RequireFromString(s)
}

func TestConvertToETB_PreservesPrecision(t *testing.T) {
	etb, rate, err := ConvertToETB(d("1000"), "AED", d("40.871935"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !etb.Equal(d("40871.94")) {
		t.Fatalf("expected 40871.94, got %s", etb.String())
	}
	if !rate.Equal(d("40.871935")) {
		t.Fatalf("expected rate 40.871935, got %s", rate.String())
	}

	etbDirect, rateDirect, err := ConvertToETB(d("5000.50"), "ETB", d("999"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !etbDirect.Equal(d("5000.50")) || !rateDirect.Equal(d("1")) {
		t.Fatalf("expected ETB rate 1 and amount 5000.50, got %s @ %s", etbDirect, rateDirect)
	}
}

func TestCalculateEffectiveExchangeRate(t *testing.T) {
	rate, err := CalculateEffectiveExchangeRate(d("300000"), d("2000"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !rate.Equal(d("150")) {
		t.Fatalf("expected 150, got %s", rate.String())
	}
}

func TestCalculatePackageTotal(t *testing.T) {
	perKg, err := CalculatePackageTotal("per_kg", d("5"), d("1000"), decimal.Zero)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !perKg.Equal(d("5000.00")) {
		t.Fatalf("expected 5000.00, got %s", perKg.String())
	}

	fixed, err := CalculatePackageTotal("fixed", d("1.2"), decimal.Zero, d("3000"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !fixed.Equal(d("3000.00")) {
		t.Fatalf("expected 3000.00, got %s", fixed.String())
	}
}

func TestAllocateExpense_ExactSumAllMethods(t *testing.T) {
	items := []AllocationItemInput{
		{ID: "a", PurchaseCostETB: d("10000"), WeightKg: d("2")},
		{ID: "b", PurchaseCostETB: d("20000"), WeightKg: d("3")},
		{ID: "c", PurchaseCostETB: d("15000"), WeightKg: d("5")},
	}

	for _, method := range []string{"equal", "by_value", "by_weight"} {
		res, err := AllocateExpense(d("1000"), method, items, nil)
		if err != nil {
			t.Fatalf("%s failed: %v", method, err)
		}
		sum := res["a"].Add(res["b"]).Add(res["c"])
		if !sum.Equal(d("1000.00")) {
			t.Fatalf("%s sum mismatch: got %s", method, sum.String())
		}
	}

	// Verify by_weight exact shares for 2,3,5 out of 10 -> 200, 300, 500
	byWeight, _ := AllocateExpense(d("1000"), "by_weight", items, nil)
	if !byWeight["a"].Equal(d("200")) || !byWeight["b"].Equal(d("300")) || !byWeight["c"].Equal(d("500")) {
		t.Fatalf("unexpected by_weight split: %+v", byWeight)
	}

	// Manual validation rejects mismatch
	_, err := AllocateExpense(d("1000"), "manual", items, map[string]decimal.Decimal{
		"a": d("500"),
		"b": d("400"),
		"c": d("50"),
	})
	if err == nil {
		t.Fatal("expected error when manual allocation sum != total")
	}
}

func TestLandedCostAndSaleMetrics(t *testing.T) {
	landed, err := CalculateLandedUnitCost(d("40000"), d("5000"), 10)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !landed.Equal(d("4500")) {
		t.Fatalf("expected 4500, got %s", landed.String())
	}

	rev, cogs, profit, err := CalculateSaleMetrics(4, d("6000"), landed)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !rev.Equal(d("24000")) || !cogs.Equal(d("18000")) || !profit.Equal(d("6000")) {
		t.Fatalf("unexpected sale metrics: rev=%s cogs=%s profit=%s", rev, cogs, profit)
	}
}
