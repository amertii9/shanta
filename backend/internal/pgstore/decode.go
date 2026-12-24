package pgstore

import (
	"fmt"
	"reflect"

	"go.mongodb.org/mongo-driver/bson"
)

func decodeBsonSlice(arr bson.A, results any, _ []byte) error {
	rv := reflect.ValueOf(results)
	if rv.Kind() != reflect.Ptr || rv.IsNil() {
		return fmt.Errorf("pgstore: results must be a non-nil pointer to a slice")
	}
	sliceVal := rv.Elem()
	if sliceVal.Kind() != reflect.Slice {
		return fmt.Errorf("pgstore: results must point to a slice, got %s", sliceVal.Kind())
	}
	elemType := sliceVal.Type().Elem()
	out := reflect.MakeSlice(sliceVal.Type(), 0, len(arr))
	for _, item := range arr {
		raw, err := bson.Marshal(item)
		if err != nil {
			return err
		}
		elemPtr := reflect.New(elemType)
		if err := bson.Unmarshal(raw, elemPtr.Interface()); err != nil {
			return err
		}
		out = reflect.Append(out, elemPtr.Elem())
	}
	sliceVal.Set(out)
	return nil
}
