package pgstore

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"sync"

	"shanta-sira/backend/internal/pgstore/options"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
)

// ErrNoDocuments is returned when a query finds no matching document.
var ErrNoDocuments = errors.New("pgstore: no documents in result")

var safeIdentRe = regexp.MustCompile(`^[a-z0-9_]+$`)

func sanitizeIdent(name string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	if !safeIdentRe.MatchString(s) {
		panic(fmt.Sprintf("pgstore: unsafe identifier %q", name))
	}
	return s
}

func quoteIdent(name string) string {
	return `"` + sanitizeIdent(name) + `"`
}

// IsDuplicateKeyError checks whether err is a Postgres unique violation (SQLSTATE 23505).
func IsDuplicateKeyError(err error) bool {
	if err == nil {
		return false
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.Code == "23505"
	}
	return false
}

// Client wraps a pgxpool.Pool targeting Neon/PostgreSQL.
type Client struct {
	pool *pgxpool.Pool
}

// Connect opens a PostgreSQL pool configured for serverless/PgBouncer compatibility.
func Connect(ctx context.Context, connString string) (*Client, error) {
	cfg, err := pgxpool.ParseConfig(connString)
	if err != nil {
		return nil, fmt.Errorf("pgstore parse config: %w", err)
	}
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("pgstore connect: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("pgstore ping: %w", err)
	}
	return &Client{pool: pool}, nil
}

// Disconnect closes the underlying PostgreSQL pool.
func (c *Client) Disconnect(ctx context.Context) error {
	if c.pool != nil {
		c.pool.Close()
	}
	return nil
}

// Pool exposes the underlying pgxpool.Pool for auxiliary tables (uploads, backups).
func (c *Client) Pool() *pgxpool.Pool {
	return c.pool
}

// Database returns a logical database handle backed by the Postgres schema.
func (c *Client) Database(name string) *Database {
	return &Database{
		client:      c,
		name:        name,
		ensuredCols: make(map[string]bool),
	}
}

// Database manages collections stored as JSONB + raw BSON tables in PostgreSQL.
type Database struct {
	client      *Client
	name        string
	mu          sync.RWMutex
	ensuredCols map[string]bool
}

func (d *Database) Name() string { return d.name }

// Pool exposes the underlying Postgres pool.
func (d *Database) Pool() *pgxpool.Pool { return d.client.pool }

// WithAdvisoryLock acquires a PostgreSQL transaction-scoped advisory lock, runs fn, and releases the lock.
func (d *Database) WithAdvisoryLock(ctx context.Context, lockID int64, fn func() error) error {
	conn, err := d.client.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, fmt.Sprintf("SELECT pg_advisory_lock(%d);", lockID)); err != nil {
		return err
	}
	defer func() {
		_, _ = conn.Exec(context.Background(), fmt.Sprintf("SELECT pg_advisory_unlock(%d);", lockID))
	}()
	return fn()
}

// MarkEnsured marks pre-existing collection tables as created to skip redundant DDL on cold starts.
func (d *Database) MarkEnsured(cols ...string) {
	d.mu.Lock()
	for _, col := range cols {
		d.ensuredCols[sanitizeIdent(col)] = true
	}
	d.mu.Unlock()
}

// Collection returns a handle to a named collection table.
func (d *Database) Collection(name string) *Collection {
	return &Collection{db: d, name: sanitizeIdent(name)}
}

func (d *Database) ensureTable(ctx context.Context, col string) error {
	col = sanitizeIdent(col)
	d.mu.RLock()
	ok := d.ensuredCols[col]
	d.mu.RUnlock()
	if ok {
		return nil
	}
	tbl := quoteIdent(col)
	ddl := fmt.Sprintf(`
CREATE TABLE IF NOT EXISTS %s (
	id TEXT PRIMARY KEY,
	owner_id TEXT,
	doc JSONB NOT NULL,
	raw_bson BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS %s ON %s (owner_id);`,
		tbl, quoteIdent("idx_"+col+"_owner"), tbl,
	)
	if _, err := d.client.pool.Exec(ctx, ddl); err != nil {
		return fmt.Errorf("ensure table %s: %w", col, err)
	}
	d.mu.Lock()
	d.ensuredCols[col] = true
	d.mu.Unlock()
	return nil
}

// UploadStorage helpers backed by PostgreSQL so uploads persist on Vercel serverless.
func (d *Database) EnsureUploadsTable(ctx context.Context) error {
	_, err := d.client.pool.Exec(ctx, `
CREATE TABLE IF NOT EXISTS shanta_uploads (
	path TEXT PRIMARY KEY,
	content_type TEXT NOT NULL,
	data BYTEA NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`)
	return err
}

func (d *Database) SaveUpload(ctx context.Context, relPath, contentType string, data []byte) error {
	if err := d.EnsureUploadsTable(ctx); err != nil {
		return err
	}
	_, err := d.client.pool.Exec(ctx, `
INSERT INTO shanta_uploads (path, content_type, data)
VALUES ($1, $2, $3)
ON CONFLICT (path) DO UPDATE SET content_type = EXCLUDED.content_type, data = EXCLUDED.data`,
		relPath, contentType, data,
	)
	return err
}

func (d *Database) GetUpload(ctx context.Context, relPath string) (string, []byte, error) {
	if err := d.EnsureUploadsTable(ctx); err != nil {
		return "", nil, err
	}
	var contentType string
	var data []byte
	err := d.client.pool.QueryRow(ctx, `SELECT content_type, data FROM shanta_uploads WHERE path = $1`, relPath).Scan(&contentType, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, ErrNoDocuments
	}
	return contentType, data, err
}

// Collection implements the MongoDB collection surface used across Shanta.
type Collection struct {
	db   *Database
	name string
}

type IndexModel struct {
	Keys    bson.D
	Options *options.IndexOptions
}

type IndexView struct {
	col *Collection
}

func (c *Collection) Indexes() *IndexView { return &IndexView{col: c} }

func (iv *IndexView) DropOne(ctx context.Context, name string) (bson.Raw, error) {
	return nil, nil
}

func (iv *IndexView) CreateMany(ctx context.Context, models []IndexModel) ([]string, error) {
	if err := iv.col.db.ensureTable(ctx, iv.col.name); err != nil {
		return nil, err
	}
	tbl := quoteIdent(iv.col.name)
	var names []string
	for _, m := range models {
		if m.Options == nil || !m.Options.Unique {
			continue
		}
		var exprs []string
		var keyParts []string
		for _, k := range m.Keys {
			keyParts = append(keyParts, sanitizeIdent(k.Key))
			if k.Key == "owner_id" {
				exprs = append(exprs, "COALESCE(owner_id, '')")
			} else {
				exprs = append(exprs, fmt.Sprintf("COALESCE(doc->>'%s', '')", sanitizeIdent(k.Key)))
			}
		}
		if len(exprs) == 0 {
			continue
		}
		idxName := sanitizeIdent("uq_" + iv.col.name + "_" + strings.Join(keyParts, "_"))
		sql := fmt.Sprintf(`CREATE UNIQUE INDEX IF NOT EXISTS %s ON %s (%s);`,
			quoteIdent(idxName), tbl, strings.Join(exprs, ", "),
		)
		if _, err := iv.col.db.client.pool.Exec(ctx, sql); err != nil {
			return nil, fmt.Errorf("create unique index %s: %w", idxName, err)
		}
		names = append(names, idxName)
	}
	return names, nil
}

func (c *Collection) Drop(ctx context.Context) error {
	tbl := quoteIdent(c.name)
	_, err := c.db.client.pool.Exec(ctx, fmt.Sprintf(`DROP TABLE IF EXISTS %s;`, tbl))
	c.db.mu.Lock()
	delete(c.db.ensuredCols, c.name)
	c.db.mu.Unlock()
	return err
}

func encodeDoc(doc any) (id string, ownerID *string, extJSON []byte, rawBSON []byte, m bson.M, err error) {
	rawBSON, err = bson.Marshal(doc)
	if err != nil {
		return "", nil, nil, nil, nil, err
	}
	if err = bson.Unmarshal(rawBSON, &m); err != nil {
		return "", nil, nil, nil, nil, err
	}
	if v, ok := m["_id"]; ok && v != nil {
		if oid, ok := v.(primitive.ObjectID); ok {
			id = oid.Hex()
		} else {
			id = fmt.Sprint(v)
		}
	} else {
		oid := primitive.NewObjectID()
		m["_id"] = oid
		id = oid.Hex()
		rawBSON, err = bson.Marshal(m)
		if err != nil {
			return "", nil, nil, nil, nil, err
		}
	}
	if ov, ok := m["owner_id"]; ok && ov != nil {
		var s string
		if oid, ok := ov.(primitive.ObjectID); ok {
			s = oid.Hex()
		} else {
			s = fmt.Sprint(ov)
		}
		ownerID = &s
	}
	// Relaxed Extended JSON for readable JSONB indexing (strings stay plain strings!)
	extJSON, err = bson.MarshalExtJSON(rawBSON, false, false)
	if err != nil {
		// Fallback to standard JSON if any exotic type appears
		extJSON, err = json.Marshal(m)
		if err != nil {
			return "", nil, nil, nil, nil, err
		}
	}
	return id, ownerID, extJSON, rawBSON, m, nil
}

type InsertOneResult struct{ InsertedID any }
type InsertManyResult struct{ InsertedIDs []any }
type UpdateResult struct {
	MatchedCount  int64
	ModifiedCount int64
}
type DeleteResult struct {
	DeletedCount int64
}

func (c *Collection) InsertOne(ctx context.Context, document any) (*InsertOneResult, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return nil, err
	}
	id, ownerID, extJSON, rawBSON, m, err := encodeDoc(document)
	if err != nil {
		return nil, err
	}
	sql := fmt.Sprintf(`INSERT INTO %s (id, owner_id, doc, raw_bson) VALUES ($1, $2, $3::jsonb, $4);`, quoteIdent(c.name))
	if _, err := c.db.client.pool.Exec(ctx, sql, id, ownerID, string(extJSON), rawBSON); err != nil {
		return nil, err
	}
	return &InsertOneResult{InsertedID: m["_id"]}, nil
}

func (c *Collection) InsertMany(ctx context.Context, documents []any) (*InsertManyResult, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return nil, err
	}
	if len(documents) == 0 {
		return &InsertManyResult{}, nil
	}
	tx, err := c.db.client.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	sql := fmt.Sprintf(`INSERT INTO %s (id, owner_id, doc, raw_bson) VALUES ($1, $2, $3::jsonb, $4);`, quoteIdent(c.name))
	ids := make([]any, 0, len(documents))
	for _, doc := range documents {
		id, ownerID, extJSON, rawBSON, m, err := encodeDoc(doc)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, sql, id, ownerID, string(extJSON), rawBSON); err != nil {
			return nil, err
		}
		ids = append(ids, m["_id"])
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &InsertManyResult{InsertedIDs: ids}, nil
}

func extractFastPredicates(filter bson.M) (whereSQL string, args []any) {
	var parts []string
	if v, ok := filter["_id"]; ok {
		if oid, ok := v.(primitive.ObjectID); ok {
			args = append(args, oid.Hex())
			parts = append(parts, fmt.Sprintf("id = $%d", len(args)))
		} else if s, ok := v.(string); ok {
			args = append(args, s)
			parts = append(parts, fmt.Sprintf("id = $%d", len(args)))
		}
	}
	if v, ok := filter["owner_id"]; ok {
		if oid, ok := v.(primitive.ObjectID); ok {
			args = append(args, oid.Hex())
			parts = append(parts, fmt.Sprintf("owner_id = $%d", len(args)))
		} else if s, ok := v.(string); ok {
			args = append(args, s)
			parts = append(parts, fmt.Sprintf("owner_id = $%d", len(args)))
		}
	}
	if len(parts) == 0 {
		return "", nil
	}
	return " WHERE " + strings.Join(parts, " AND "), args
}

func (c *Collection) loadCandidates(ctx context.Context, filter bson.M, forUpdate bool, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}) ([]bson.M, error) {
	where, args := extractFastPredicates(filter)
	sql := fmt.Sprintf(`SELECT raw_bson FROM %s%s`, quoteIdent(c.name), where)
	if forUpdate {
		sql += " FOR UPDATE"
	}
	rows, err := q.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var docs []bson.M
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var m bson.M
		if err := bson.Unmarshal(raw, &m); err != nil {
			return nil, err
		}
		if matchesFilter(m, filter) {
			docs = append(docs, m)
		}
	}
	return docs, rows.Err()
}

// SingleResult holds the outcome of a FindOne query.
type SingleResult struct {
	doc bson.M
	err error
}

func (sr *SingleResult) Err() error { return sr.err }

func (sr *SingleResult) Decode(v any) error {
	if sr.err != nil {
		return sr.err
	}
	raw, err := bson.Marshal(sr.doc)
	if err != nil {
		return err
	}
	return bson.Unmarshal(raw, v)
}

func (c *Collection) FindOne(ctx context.Context, filter any, opts ...*options.FindOneOptions) *SingleResult {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return &SingleResult{err: err}
	}
	fm, err := toBsonM(filter)
	if err != nil {
		return &SingleResult{err: err}
	}
	docs, err := c.loadCandidates(ctx, fm, false, c.db.client.pool)
	if err != nil {
		return &SingleResult{err: err}
	}
	if len(docs) == 0 {
		return &SingleResult{err: ErrNoDocuments}
	}
	for _, o := range opts {
		if o != nil && len(o.Sort) > 0 {
			sortDocs(docs, o.Sort)
		}
	}
	return &SingleResult{doc: docs[0]}
}

// Cursor iterates matched documents returned by Find.
type Cursor struct {
	docs []bson.M
	idx  int
	err  error
}

func (cur *Cursor) Next(ctx context.Context) bool {
	if cur.err != nil {
		return false
	}
	if cur.idx < len(cur.docs) {
		cur.idx++
		return true
	}
	return false
}

func (cur *Cursor) Decode(v any) error {
	if cur.err != nil {
		return cur.err
	}
	if cur.idx <= 0 || cur.idx > len(cur.docs) {
		return ErrNoDocuments
	}
	raw, err := bson.Marshal(cur.docs[cur.idx-1])
	if err != nil {
		return err
	}
	return bson.Unmarshal(raw, v)
}

func (cur *Cursor) All(ctx context.Context, results any) error {
	if cur.err != nil {
		return cur.err
	}
	arr := make(bson.A, len(cur.docs))
	for i, d := range cur.docs {
		arr[i] = d
	}
	raw, err := bson.Marshal(bson.M{"items": arr})
	if err != nil {
		return err
	}
	// Wrap-decode via temporary struct is awkward for arbitrary slice pointers; unmarshal directly per value type.
	// Use reflection-free trick: marshal each element directly into a JSON-like slice? No: bson supports decoding a slice field inside bson.M, so marshal doc wrapper into struct pointer via reflect.
	return decodeBsonSlice(arr, results, raw)
}

func (cur *Cursor) Err() error { return cur.err }

func (cur *Cursor) Close(ctx context.Context) error { return nil }

func (c *Collection) Find(ctx context.Context, filter any, opts ...*options.FindOptions) (*Cursor, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return nil, err
	}
	fm, err := toBsonM(filter)
	if err != nil {
		return nil, err
	}
	docs, err := c.loadCandidates(ctx, fm, false, c.db.client.pool)
	if err != nil {
		return nil, err
	}
	var sortSpec bson.D
	var skip, limit int64
	for _, o := range opts {
		if o == nil {
			continue
		}
		if len(o.Sort) > 0 {
			sortSpec = o.Sort
		}
		if o.Skip > 0 {
			skip = o.Skip
		}
		if o.Limit > 0 {
			limit = o.Limit
		}
	}
	if len(sortSpec) > 0 {
		sortDocs(docs, sortSpec)
	}
	if skip > 0 {
		if int(skip) >= len(docs) {
			docs = nil
		} else {
			docs = docs[skip:]
		}
	}
	if limit > 0 && int(limit) < len(docs) {
		docs = docs[:limit]
	}
	return &Cursor{docs: docs}, nil
}

func (c *Collection) CountDocuments(ctx context.Context, filter any) (int64, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return 0, err
	}
	fm, err := toBsonM(filter)
	if err != nil {
		return 0, err
	}
	if len(fm) == 0 {
		var count int64
		err := c.db.client.pool.QueryRow(ctx, fmt.Sprintf(`SELECT COUNT(*) FROM %s`, quoteIdent(c.name))).Scan(&count)
		return count, err
	}
	docs, err := c.loadCandidates(ctx, fm, false, c.db.client.pool)
	if err != nil {
		return 0, err
	}
	return int64(len(docs)), nil
}

func (c *Collection) updateDocs(ctx context.Context, filter any, update any, many bool) (*UpdateResult, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return nil, err
	}
	fm, err := toBsonM(filter)
	if err != nil {
		return nil, err
	}
	um, err := toBsonM(update)
	if err != nil {
		return nil, err
	}
	tx, err := c.db.client.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	docs, err := c.loadCandidates(ctx, fm, true, tx)
	if err != nil {
		return nil, err
	}
	if len(docs) == 0 {
		return &UpdateResult{}, tx.Commit(ctx)
	}
	if !many {
		docs = docs[:1]
	}
	updSQL := fmt.Sprintf(`UPDATE %s SET owner_id = $2, doc = $3::jsonb, raw_bson = $4 WHERE id = $1;`, quoteIdent(c.name))
	for _, d := range docs {
		if err := applyUpdate(d, um); err != nil {
			return nil, err
		}
		id, ownerID, extJSON, rawBSON, _, err := encodeDoc(d)
		if err != nil {
			return nil, err
		}
		if _, err := tx.Exec(ctx, updSQL, id, ownerID, string(extJSON), rawBSON); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	n := int64(len(docs))
	return &UpdateResult{MatchedCount: n, ModifiedCount: n}, nil
}

func (c *Collection) UpdateOne(ctx context.Context, filter any, update any) (*UpdateResult, error) {
	return c.updateDocs(ctx, filter, update, false)
}

func (c *Collection) UpdateMany(ctx context.Context, filter any, update any) (*UpdateResult, error) {
	return c.updateDocs(ctx, filter, update, true)
}

func (c *Collection) deleteDocs(ctx context.Context, filter any, many bool) (*DeleteResult, error) {
	if err := c.db.ensureTable(ctx, c.name); err != nil {
		return nil, err
	}
	fm, err := toBsonM(filter)
	if err != nil {
		return nil, err
	}
	tx, err := c.db.client.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	docs, err := c.loadCandidates(ctx, fm, true, tx)
	if err != nil {
		return nil, err
	}
	if len(docs) == 0 {
		return &DeleteResult{}, tx.Commit(ctx)
	}
	if !many {
		docs = docs[:1]
	}
	delSQL := fmt.Sprintf(`DELETE FROM %s WHERE id = $1;`, quoteIdent(c.name))
	for _, d := range docs {
		id := fmt.Sprint(d["_id"])
		if oid, ok := d["_id"].(primitive.ObjectID); ok {
			id = oid.Hex()
		}
		if _, err := tx.Exec(ctx, delSQL, id); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &DeleteResult{DeletedCount: int64(len(docs))}, nil
}

func (c *Collection) DeleteOne(ctx context.Context, filter any) (*DeleteResult, error) {
	return c.deleteDocs(ctx, filter, false)
}

func (c *Collection) DeleteMany(ctx context.Context, filter any) (*DeleteResult, error) {
	return c.deleteDocs(ctx, filter, true)
}
