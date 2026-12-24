package models

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/bsontype"
	"go.mongodb.org/mongo-driver/bson/primitive"
)

// Money wraps shopspring/decimal to serialize safely as Decimal128 in MongoDB
// and exact decimal strings in JSON (avoiding IEEE-754 floating-point drift).
type Money struct {
	decimal.Decimal
}

// NewMoney constructs Money from a decimal.Decimal.
func NewMoney(d decimal.Decimal) Money {
	return Money{Decimal: d}
}

// MustMoney parses a decimal string (panics on invalid literal; use for constants/tests).
func MustMoney(s string) Money {
	return Money{Decimal: decimal.RequireFromString(s)}
}

// ParseMoney parses a string into Money.
func ParseMoney(s string) (Money, error) {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return Money{Decimal: decimal.Zero}, nil
	}
	d, err := decimal.NewFromString(trimmed)
	if err != nil {
		return Money{}, fmt.Errorf("invalid decimal value %q: %w", s, err)
	}
	return Money{Decimal: d}, nil
}

// ZeroMoney returns 0.00.
func ZeroMoney() Money {
	return Money{Decimal: decimal.Zero}
}

// MarshalBSONValue stores Money as MongoDB Decimal128.
func (m Money) MarshalBSONValue() (bsontype.Type, []byte, error) {
	d128, err := primitive.ParseDecimal128(m.Decimal.String())
	if err != nil {
		return bsontype.Null, nil, err
	}
	return bson.MarshalValue(d128)
}

// UnmarshalBSONValue reads MongoDB Decimal128 (or legacy numeric/string types) into Money.
func (m *Money) UnmarshalBSONValue(t bsontype.Type, data []byte) error {
	switch t {
	case bsontype.Null:
		m.Decimal = decimal.Zero
		return nil
	case bsontype.Decimal128:
		var d128 primitive.Decimal128
		if err := bson.UnmarshalValue(t, data, &d128); err != nil {
			return err
		}
		parsed, err := decimal.NewFromString(d128.String())
		if err != nil {
			return err
		}
		m.Decimal = parsed
		return nil
	case bsontype.String:
		var s string
		if err := bson.UnmarshalValue(t, data, &s); err != nil {
			return err
		}
		parsed, err := decimal.NewFromString(strings.TrimSpace(s))
		if err != nil {
			return err
		}
		m.Decimal = parsed
		return nil
	case bsontype.Int32:
		var v int32
		if err := bson.UnmarshalValue(t, data, &v); err != nil {
			return err
		}
		m.Decimal = decimal.NewFromInt32(v)
		return nil
	case bsontype.Int64:
		var v int64
		if err := bson.UnmarshalValue(t, data, &v); err != nil {
			return err
		}
		m.Decimal = decimal.NewFromInt(v)
		return nil
	case bsontype.Double:
		var v float64
		if err := bson.UnmarshalValue(t, data, &v); err != nil {
			return err
		}
		m.Decimal = decimal.NewFromFloat(v)
		return nil
	default:
		return fmt.Errorf("cannot unmarshal bson type %s into Money", t)
	}
}

// MarshalJSON encodes Money as an exact decimal string (e.g. "1500.00").
func (m Money) MarshalJSON() ([]byte, error) {
	return json.Marshal(m.Decimal.StringFixed(2))
}

// UnmarshalJSON accepts either a JSON string ("1500.50") or a JSON number (1500.5).
func (m *Money) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		m.Decimal = decimal.Zero
		return nil
	}
	if strings.HasPrefix(trimmed, "\"") && strings.HasSuffix(trimmed, "\"") {
		var s string
		if err := json.Unmarshal(data, &s); err != nil {
			return err
		}
		parsed, err := ParseMoney(s)
		if err != nil {
			return err
		}
		*m = parsed
		return nil
	}
	d, err := decimal.NewFromString(trimmed)
	if err != nil {
		return fmt.Errorf("invalid json decimal %s: %w", trimmed, err)
	}
	m.Decimal = d
	return nil
}

// ExactRate wraps shopspring/decimal with 6 decimal places in JSON (for FX rates & unit costs).
type ExactRate struct {
	decimal.Decimal
}

// NewExactRate constructs ExactRate from decimal.Decimal.
func NewExactRate(d decimal.Decimal) ExactRate {
	return ExactRate{Decimal: d}
}

// MarshalBSONValue stores ExactRate as MongoDB Decimal128.
func (r ExactRate) MarshalBSONValue() (bsontype.Type, []byte, error) {
	d128, err := primitive.ParseDecimal128(r.Decimal.String())
	if err != nil {
		return bsontype.Null, nil, err
	}
	return bson.MarshalValue(d128)
}

// UnmarshalBSONValue reads MongoDB Decimal128 into ExactRate.
func (r *ExactRate) UnmarshalBSONValue(t bsontype.Type, data []byte) error {
	var m Money
	if err := m.UnmarshalBSONValue(t, data); err != nil {
		return err
	}
	r.Decimal = m.Decimal
	return nil
}

// MarshalJSON encodes ExactRate with full significant precision (up to 6 decimals, trimmed or fixed 4+).
func (r ExactRate) MarshalJSON() ([]byte, error) {
	return json.Marshal(r.Decimal.String())
}

// UnmarshalJSON accepts string or number.
func (r *ExactRate) UnmarshalJSON(data []byte) error {
	var m Money
	if err := m.UnmarshalJSON(data); err != nil {
		return err
	}
	r.Decimal = m.Decimal
	return nil
}

// SupportedCurrency validates ETB, USD, AED.
func IsSupportedCurrency(c string) bool {
	switch strings.ToUpper(strings.TrimSpace(c)) {
	case "ETB", "USD", "AED":
		return true
	default:
		return false
	}
}
