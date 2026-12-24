package finance

import (
	"errors"
	"fmt"
	"strings"

	"github.com/shopspring/decimal"
)

// RoundMoney rounds monetary amounts to 2 decimal places (standard currency precision).
func RoundMoney(d decimal.Decimal) decimal.Decimal {
	return d.Round(2)
}

// ConvertToETB converts an amount in ETB, USD, or AED to ETB using the given rate (ETB per 1 unit of currency).
// For ETB, the effective rate is always 1.
func ConvertToETB(amount decimal.Decimal, currency string, rateToETB decimal.Decimal) (convertedETB decimal.Decimal, usedRate decimal.Decimal, err error) {
	cur := strings.ToUpper(strings.TrimSpace(currency))
	if amount.IsNegative() {
		return decimal.Zero, decimal.Zero, errors.New("amount cannot be negative")
	}
	switch cur {
	case "ETB":
		return RoundMoney(amount), decimal.NewFromInt(1), nil
	case "USD", "AED":
		if !rateToETB.IsPositive() {
			return decimal.Zero, decimal.Zero, fmt.Errorf("exchange rate to ETB must be positive for %s", cur)
		}
		return RoundMoney(amount.Mul(rateToETB)), rateToETB, nil
	default:
		return decimal.Zero, decimal.Zero, fmt.Errorf("unsupported currency %q", currency)
	}
}

// DeriveAEDToETB computes 1 AED in ETB from USD->ETB and USD->AED rates.
func DeriveAEDToETB(usdToETB, usdToAED decimal.Decimal) (decimal.Decimal, error) {
	if !usdToETB.IsPositive() || !usdToAED.IsPositive() {
		return decimal.Zero, errors.New("exchange rates must be positive")
	}
	return usdToETB.Div(usdToAED).Round(6), nil
}

// CalculateEffectiveExchangeRate returns sourceAmount / targetAmount (e.g. 300,000 ETB / 2,000 USD = 150 ETB/USD).
func CalculateEffectiveExchangeRate(sourceAmount, targetAmount decimal.Decimal) (decimal.Decimal, error) {
	if !sourceAmount.IsPositive() || !targetAmount.IsPositive() {
		return decimal.Zero, errors.New("source and target amounts must be positive")
	}
	return sourceAmount.Div(targetAmount).Round(6), nil
}

// CalculatePackageTotal computes the agreed total package price from either "per_kg" or "fixed" pricing.
func CalculatePackageTotal(method string, weightKg, pricePerKg, fixedPrice decimal.Decimal) (decimal.Decimal, error) {
	switch strings.ToLower(strings.TrimSpace(method)) {
	case "per_kg":
		if !weightKg.IsPositive() {
			return decimal.Zero, errors.New("package weight must be positive for per_kg pricing")
		}
		if pricePerKg.IsNegative() {
			return decimal.Zero, errors.New("price per kg cannot be negative")
		}
		return RoundMoney(weightKg.Mul(pricePerKg)), nil
	case "fixed":
		if fixedPrice.IsNegative() {
			return decimal.Zero, errors.New("fixed price cannot be negative")
		}
		return RoundMoney(fixedPrice), nil
	default:
		return decimal.Zero, fmt.Errorf("invalid pricing method %q (expected per_kg or fixed)", method)
	}
}

// AllocationItemInput provides the basis values needed to allocate an expense across inventory batches.
type AllocationItemInput struct {
	ID              string
	PurchaseCostETB decimal.Decimal
	WeightKg        decimal.Decimal
}

// AllocateExpense distributes totalETB across items using equal, by_value, by_weight, or manual allocation.
// Guarantees the sum of allocated shares equals RoundMoney(totalETB) without penny loss or over-allocation.
func AllocateExpense(totalETB decimal.Decimal, method string, items []AllocationItemInput, manualAmounts map[string]decimal.Decimal) (map[string]decimal.Decimal, error) {
	if !totalETB.IsPositive() {
		return nil, errors.New("allocation amount must be positive")
	}
	if len(items) == 0 {
		return nil, errors.New("at least one inventory item is required for allocation")
	}

	target := RoundMoney(totalETB)
	result := make(map[string]decimal.Decimal, len(items))

	switch strings.ToLower(strings.TrimSpace(method)) {
	case "equal":
		count := decimal.NewFromInt(int64(len(items)))
		running := decimal.Zero
		for i, item := range items {
			if i == len(items)-1 {
				result[item.ID] = target.Sub(running)
			} else {
				share := RoundMoney(target.Div(count))
				result[item.ID] = share
				running = running.Add(share)
			}
		}
		return result, nil

	case "by_value":
		totalBasis := decimal.Zero
		for _, item := range items {
			if item.PurchaseCostETB.IsNegative() {
				return nil, errors.New("purchase cost cannot be negative")
			}
			totalBasis = totalBasis.Add(item.PurchaseCostETB)
		}
		if !totalBasis.IsPositive() {
			return nil, errors.New("total purchase value must be positive for by_value allocation")
		}
		return allocateProportional(target, items, func(it AllocationItemInput) decimal.Decimal {
			return it.PurchaseCostETB
		}, totalBasis), nil

	case "by_weight":
		totalBasis := decimal.Zero
		for _, item := range items {
			if item.WeightKg.IsNegative() {
				return nil, errors.New("weight cannot be negative")
			}
			totalBasis = totalBasis.Add(item.WeightKg)
		}
		if !totalBasis.IsPositive() {
			return nil, errors.New("total weight must be positive for by_weight allocation")
		}
		return allocateProportional(target, items, func(it AllocationItemInput) decimal.Decimal {
			return it.WeightKg
		}, totalBasis), nil

	case "manual":
		sum := decimal.Zero
		for _, item := range items {
			amt, ok := manualAmounts[item.ID]
			if !ok {
				amt = decimal.Zero
			}
			if amt.IsNegative() {
				return nil, errors.New("manual allocation amount cannot be negative")
			}
			rounded := RoundMoney(amt)
			result[item.ID] = rounded
			sum = sum.Add(rounded)
		}
		if !sum.Equal(target) {
			return nil, fmt.Errorf("manual allocation sum (%s) must equal total allocated amount (%s)", sum.StringFixed(2), target.StringFixed(2))
		}
		return result, nil

	default:
		return nil, fmt.Errorf("unsupported allocation method %q", method)
	}
}

func allocateProportional(target decimal.Decimal, items []AllocationItemInput, basisFn func(AllocationItemInput) decimal.Decimal, totalBasis decimal.Decimal) map[string]decimal.Decimal {
	result := make(map[string]decimal.Decimal, len(items))
	running := decimal.Zero
	for i, item := range items {
		if i == len(items)-1 {
			result[item.ID] = target.Sub(running)
		} else {
			share := RoundMoney(target.Mul(basisFn(item)).Div(totalBasis))
			result[item.ID] = share
			running = running.Add(share)
		}
	}
	return result
}

// CalculateLandedUnitCost computes (purchaseCostETB + allocatedCostETB) / quantity.
func CalculateLandedUnitCost(purchaseCostETB, allocatedCostETB decimal.Decimal, quantity int) (decimal.Decimal, error) {
	if quantity <= 0 {
		return decimal.Zero, errors.New("quantity must be greater than zero")
	}
	if purchaseCostETB.IsNegative() || allocatedCostETB.IsNegative() {
		return decimal.Zero, errors.New("costs cannot be negative")
	}
	total := purchaseCostETB.Add(allocatedCostETB)
	return total.Div(decimal.NewFromInt(int64(quantity))).Round(4), nil
}

// CalculateSaleMetrics returns (revenueETB, cogsETB, grossProfitETB) for a product sale.
func CalculateSaleMetrics(quantitySold int, sellingPricePerUnitETB, landedUnitCostETB decimal.Decimal) (revenue, cogs, grossProfit decimal.Decimal, err error) {
	if quantitySold <= 0 {
		return decimal.Zero, decimal.Zero, decimal.Zero, errors.New("quantity sold must be positive")
	}
	if sellingPricePerUnitETB.IsNegative() || landedUnitCostETB.IsNegative() {
		return decimal.Zero, decimal.Zero, decimal.Zero, errors.New("prices and costs cannot be negative")
	}
	qty := decimal.NewFromInt(int64(quantitySold))
	revenue = RoundMoney(qty.Mul(sellingPricePerUnitETB))
	cogs = RoundMoney(qty.Mul(landedUnitCostETB))
	grossProfit = RoundMoney(revenue.Sub(cogs))
	return revenue, cogs, grossProfit, nil
}
