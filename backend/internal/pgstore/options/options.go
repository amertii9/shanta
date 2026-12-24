package options

import "go.mongodb.org/mongo-driver/bson"

// FindOptions mirrors the subset of mongo/options.FindOptions used by Shanta.
type FindOptions struct {
	Sort  bson.D
	Limit int64
	Skip  int64
}

func Find() *FindOptions {
	return &FindOptions{}
}

func (o *FindOptions) SetSort(sort any) *FindOptions {
	o.Sort = toBsonD(sort)
	return o
}

func (o *FindOptions) SetLimit(limit int64) *FindOptions {
	o.Limit = limit
	return o
}

func (o *FindOptions) SetSkip(skip int64) *FindOptions {
	o.Skip = skip
	return o
}

// FindOneOptions mirrors the subset of mongo/options.FindOneOptions used by Shanta.
type FindOneOptions struct {
	Sort bson.D
}

func FindOne() *FindOneOptions {
	return &FindOneOptions{}
}

func (o *FindOneOptions) SetSort(sort any) *FindOneOptions {
	o.Sort = toBsonD(sort)
	return o
}

// IndexOptions mirrors the subset of mongo/options.IndexOptions used by Shanta.
type IndexOptions struct {
	Unique bool
	Name   string
}

func Index() *IndexOptions {
	return &IndexOptions{}
}

func (o *IndexOptions) SetUnique(u bool) *IndexOptions {
	o.Unique = u
	return o
}

func (o *IndexOptions) SetName(name string) *IndexOptions {
	o.Name = name
	return o
}

// ClientOptions is a lightweight placeholder so existing call sites stay clean.
type ClientOptions struct {
	URI string
}

func Client() *ClientOptions {
	return &ClientOptions{}
}

func (o *ClientOptions) ApplyURI(uri string) *ClientOptions {
	o.URI = uri
	return o
}

func toBsonD(v any) bson.D {
	if v == nil {
		return nil
	}
	if d, ok := v.(bson.D); ok {
		return d
	}
	if m, ok := v.(bson.M); ok {
		d := make(bson.D, 0, len(m))
		for k, val := range m {
			d = append(d, bson.E{Key: k, Value: val})
		}
		return d
	}
	return nil
}
