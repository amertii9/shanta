package pgstore

import (
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/shopspring/decimal"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
)

func toBsonM(v any) (bson.M, error) {
	if v == nil {
		return bson.M{}, nil
	}
	if m, ok := v.(bson.M); ok {
		return m, nil
	}
	raw, err := bson.Marshal(v)
	if err != nil {
		return nil, err
	}
	var m bson.M
	if err := bson.Unmarshal(raw, &m); err != nil {
		return nil, err
	}
	if m == nil {
		m = bson.M{}
	}
	return m, nil
}

func toBsonD(v any) (bson.D, error) {
	if v == nil {
		return bson.D{}, nil
	}
	if d, ok := v.(bson.D); ok {
		return d, nil
	}
	raw, err := bson.Marshal(v)
	if err != nil {
		return nil, err
	}
	var d bson.D
	if err := bson.Unmarshal(raw, &d); err != nil {
		return nil, err
	}
	return d, nil
}

func getPath(doc bson.M, path string) (any, bool) {
	parts := strings.Split(path, ".")
	var cur any = doc
	for _, p := range parts {
		switch m := cur.(type) {
		case bson.M:
			val, ok := m[p]
			if !ok {
				return nil, false
			}
			cur = val
		case map[string]any:
			val, ok := m[p]
			if !ok {
				return nil, false
			}
			cur = val
		case bson.D:
			found := false
			for _, e := range m {
				if e.Key == p {
					cur = e.Value
					found = true
					break
				}
			}
			if !found {
				return nil, false
			}
		default:
			return nil, false
		}
	}
	return cur, true
}

func setPath(doc bson.M, path string, val any) {
	parts := strings.Split(path, ".")
	cur := doc
	for i := 0; i < len(parts)-1; i++ {
		p := parts[i]
		next, ok := cur[p]
		if !ok {
			child := bson.M{}
			cur[p] = child
			cur = child
			continue
		}
		if m, ok := next.(bson.M); ok {
			cur = m
		} else if d, ok := next.(bson.D); ok {
			m := d.Map()
			cur[p] = m
			cur = m
		} else {
			child := bson.M{}
			cur[p] = child
			cur = child
		}
	}
	cur[parts[len(parts)-1]] = val
}

func unsetPath(doc bson.M, path string) {
	parts := strings.Split(path, ".")
	cur := doc
	for i := 0; i < len(parts)-1; i++ {
		next, ok := cur[parts[i]]
		if !ok {
			return
		}
		if m, ok := next.(bson.M); ok {
			cur = m
		} else {
			return
		}
	}
	delete(cur, parts[len(parts)-1])
}

func matchesFilter(doc bson.M, filter bson.M) bool {
	if len(filter) == 0 {
		return true
	}
	for k, cond := range filter {
		switch k {
		case "$and":
			items, ok := toSlice(cond)
			if !ok {
				return false
			}
			for _, item := range items {
				sub, err := toBsonM(item)
				if err != nil || !matchesFilter(doc, sub) {
					return false
				}
			}
		case "$or":
			items, ok := toSlice(cond)
			if !ok {
				return false
			}
			matched := false
			for _, item := range items {
				sub, err := toBsonM(item)
				if err == nil && matchesFilter(doc, sub) {
					matched = true
					break
				}
			}
			if !matched {
				return false
			}
		default:
			val, exists := getPath(doc, k)
			if !matchesCondition(val, exists, cond) {
				return false
			}
		}
	}
	return true
}

func matchesCondition(val any, exists bool, cond any) bool {
	if cond == nil {
		return !exists || val == nil
	}
	// Check if cond is an operator map ($eq, $ne, $in, $nin, $gte, $lte, $gt, $lt, $regex, $exists)
	if cm, ok := asOperatorMap(cond); ok {
		for op, arg := range cm {
			switch op {
			case "$options":
				// handled alongside $regex
				continue
			case "$exists":
				want, _ := arg.(bool)
				if exists != want {
					return false
				}
			case "$eq":
				if !valuesEqualOrContains(val, exists, arg) {
					return false
				}
			case "$ne":
				if valuesEqualOrContains(val, exists, arg) {
					return false
				}
			case "$in":
				items, ok := toSlice(arg)
				if !ok {
					return false
				}
				found := false
				for _, item := range items {
					if valuesEqualOrContains(val, exists, item) {
						found = true
						break
					}
				}
				if !found {
					return false
				}
			case "$nin":
				items, ok := toSlice(arg)
				if !ok {
					return false
				}
				for _, item := range items {
					if valuesEqualOrContains(val, exists, item) {
						return false
					}
				}
			case "$gte":
				if !exists || val == nil || compareValues(val, arg) < 0 {
					return false
				}
			case "$gt":
				if !exists || val == nil || compareValues(val, arg) <= 0 {
					return false
				}
			case "$lte":
				if !exists || val == nil || compareValues(val, arg) > 0 {
					return false
				}
			case "$lt":
				if !exists || val == nil || compareValues(val, arg) >= 0 {
					return false
				}
			case "$regex":
				if !exists || val == nil {
					return false
				}
				opts := ""
				if o, ok := cm["$options"].(string); ok {
					opts = o
				}
				pattern := fmt.Sprint(arg)
				if pr, ok := arg.(primitive.Regex); ok {
					pattern = pr.Pattern
					opts = pr.Options
				}
				if !matchRegex(val, pattern, opts) {
					return false
				}
			default:
				// Unknown operator: fail closed
				return false
			}
		}
		return true
	}

	if pr, ok := cond.(primitive.Regex); ok {
		if !exists || val == nil {
			return false
		}
		return matchRegex(val, pr.Pattern, pr.Options)
	}

	return valuesEqualOrContains(val, exists, cond)
}

func asOperatorMap(v any) (bson.M, bool) {
	switch m := v.(type) {
	case bson.M:
		if len(m) == 0 {
			return nil, false
		}
		for k := range m {
			if strings.HasPrefix(k, "$") {
				return m, true
			}
		}
	case bson.D:
		if len(m) == 0 {
			return nil, false
		}
		hasOp := false
		for _, e := range m {
			if strings.HasPrefix(e.Key, "$") {
				hasOp = true
				break
			}
		}
		if hasOp {
			return m.Map(), true
		}
	case map[string]any:
		if len(m) == 0 {
			return nil, false
		}
		for k := range m {
			if strings.HasPrefix(k, "$") {
				return bson.M(m), true
			}
		}
	}
	return nil, false
}

func matchRegex(val any, pattern, opts string) bool {
	flags := ""
	for _, ch := range opts {
		switch ch {
		case 'i', 'm', 's':
			flags += string(ch)
		}
	}
	full := pattern
	if flags != "" {
		full = "(?" + flags + ")" + pattern
	}
	re, err := regexp.Compile(full)
	if err != nil {
		return false
	}
	if s, ok := val.(string); ok {
		return re.MatchString(s)
	}
	if arr, ok := toSlice(val); ok {
		for _, item := range arr {
			if s, ok := item.(string); ok && re.MatchString(s) {
				return true
			}
		}
	}
	return false
}

func valuesEqualOrContains(val any, exists bool, target any) bool {
	if target == nil {
		return !exists || val == nil
	}
	if !exists || val == nil {
		return false
	}
	if valuesEqual(val, target) {
		return true
	}
	// MongoDB matches array fields when any element equals target
	if arr, ok := toSlice(val); ok {
		for _, item := range arr {
			if valuesEqual(item, target) {
				return true
			}
		}
	}
	return false
}

func valuesEqual(a, b any) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	// Fast exact matches
	if oa, ok := a.(primitive.ObjectID); ok {
		if ob, ok := b.(primitive.ObjectID); ok {
			return oa == ob
		}
		return false
	}
	if ba, ok := a.(bool); ok {
		if bb, ok := b.(bool); ok {
			return ba == bb
		}
		return false
	}
	if sa, ok := a.(string); ok {
		if sb, ok := b.(string); ok {
			return sa == sb
		}
		return false
	}
	if ta, ok := asTime(a); ok {
		if tb, ok := asTime(b); ok {
			return ta.Equal(tb)
		}
		return false
	}
	if da, ok := asDecimal(a); ok {
		if db, ok := asDecimal(b); ok {
			return da.Equal(db)
		}
		return false
	}
	return fmt.Sprint(a) == fmt.Sprint(b)
}

func compareValues(a, b any) int {
	if a == nil && b == nil {
		return 0
	}
	if a == nil {
		return -1
	}
	if b == nil {
		return 1
	}
	if ba, ok := a.(bool); ok {
		if bb, ok := b.(bool); ok {
			if ba == bb {
				return 0
			}
			if !ba && bb {
				return -1
			}
			return 1
		}
	}
	if ta, ok := asTime(a); ok {
		if tb, ok := asTime(b); ok {
			if ta.Before(tb) {
				return -1
			}
			if ta.After(tb) {
				return 1
			}
			return 0
		}
	}
	if da, ok := asDecimal(a); ok {
		if db, ok := asDecimal(b); ok {
			return da.Cmp(db)
		}
	}
	if oa, ok := a.(primitive.ObjectID); ok {
		if ob, ok := b.(primitive.ObjectID); ok {
			return strings.Compare(oa.Hex(), ob.Hex())
		}
	}
	return strings.Compare(fmt.Sprint(a), fmt.Sprint(b))
}

func asTime(v any) (time.Time, bool) {
	switch t := v.(type) {
	case time.Time:
		return t, true
	case *time.Time:
		if t == nil {
			return time.Time{}, false
		}
		return *t, true
	case primitive.DateTime:
		return t.Time(), true
	default:
		return time.Time{}, false
	}
}

func asDecimal(v any) (decimal.Decimal, bool) {
	switch n := v.(type) {
	case decimal.Decimal:
		return n, true
	case primitive.Decimal128:
		d, err := decimal.NewFromString(n.String())
		if err != nil {
			return decimal.Zero, false
		}
		return d, true
	case int:
		return decimal.NewFromInt(int64(n)), true
	case int32:
		return decimal.NewFromInt32(n), true
	case int64:
		return decimal.NewFromInt(n), true
	case float32:
		if math.IsNaN(float64(n)) || math.IsInf(float64(n), 0) {
			return decimal.Zero, false
		}
		return decimal.NewFromFloat32(n), true
	case float64:
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return decimal.Zero, false
		}
		return decimal.NewFromFloat(n), true
	case uint:
		return decimal.NewFromUint64(uint64(n)), true
	case uint32:
		return decimal.NewFromUint64(uint64(n)), true
	case uint64:
		return decimal.NewFromUint64(n), true
	default:
		return decimal.Zero, false
	}
}

func toSlice(v any) ([]any, bool) {
	switch s := v.(type) {
	case bson.A:
		return []any(s), true
	case []any:
		return s, true
	case []bson.M:
		out := make([]any, len(s))
		for i, x := range s {
			out[i] = x
		}
		return out, true
	case []primitive.ObjectID:
		out := make([]any, len(s))
		for i, x := range s {
			out[i] = x
		}
		return out, true
	case []string:
		out := make([]any, len(s))
		for i, x := range s {
			out[i] = x
		}
		return out, true
	case []int:
		out := make([]any, len(s))
		for i, x := range s {
			out[i] = x
		}
		return out, true
	case []int64:
		out := make([]any, len(s))
		for i, x := range s {
			out[i] = x
		}
		return out, true
	default:
		return nil, false
	}
}

func applyUpdate(doc bson.M, update bson.M) error {
	// Marshal values through BSON so custom types (models.Money, structs, etc.) normalize identically to MongoDB.
	raw, err := bson.Marshal(update)
	if err != nil {
		return err
	}
	var norm bson.M
	if err := bson.Unmarshal(raw, &norm); err != nil {
		return err
	}
	for op, payload := range norm {
		fields, err := toBsonM(payload)
		if err != nil {
			return err
		}
		switch op {
		case "$set":
			for k, v := range fields {
				setPath(doc, k, v)
			}
		case "$unset":
			for k := range fields {
				unsetPath(doc, k)
			}
		case "$push":
			for k, v := range fields {
				cur, exists := getPath(doc, k)
				var arr bson.A
				if exists && cur != nil {
					if existing, ok := toSlice(cur); ok {
						arr = bson.A(existing)
					}
				}
				arr = append(arr, v)
				setPath(doc, k, arr)
			}
		default:
			return fmt.Errorf("unsupported update operator %q", op)
		}
	}
	return nil
}

func sortDocs(docs []bson.M, sortSpec bson.D) {
	if len(sortSpec) == 0 || len(docs) <= 1 {
		return
	}
	sort.SliceStable(docs, func(i, j int) bool {
		for _, spec := range sortSpec {
			dir := 1
			if n, ok := asDecimal(spec.Value); ok && n.IsNegative() {
				dir = -1
			}
			va, _ := getPath(docs[i], spec.Key)
			vb, _ := getPath(docs[j], spec.Key)
			cmp := compareValues(va, vb)
			if cmp != 0 {
				if dir < 0 {
					return cmp > 0
				}
				return cmp < 0
			}
		}
		return false
	})
}
