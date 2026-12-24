package backup

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"time"

	"shanta-sira/backend/internal/db"

	"go.mongodb.org/mongo-driver/bson"
	mongo "shanta-sira/backend/internal/pgstore"
)

var allCollections = []string{
	db.ColUsers,
	db.ColTrips,
	db.ColCustomers,
	db.ColPackages,
	db.ColPayments,
	db.ColExpenses,
	db.ColExpenseCategories,
	db.ColBankAccounts,
	db.ColCashAccounts,
	db.ColCurrencyExchanges,
	db.ColExchangeRates,
	db.ColProducts,
	db.ColProductPurchases,
	db.ColInventory,
	db.ColSales,
	db.ColExpenseAllocations,
	db.ColFinancialTx,
	db.ColAuditLogs,
}

// FileInfo describes a saved backup snapshot.
type FileInfo struct {
	Filename  string    `json:"filename"`
	SizeBytes int64     `json:"size_bytes"`
	CreatedAt time.Time `json:"created_at"`
}

// CreateSnapshot exports all collections into a timestamped JSON snapshot inside backupDir.
func CreateSnapshot(ctx context.Context, database *mongo.Database, backupDir string) (FileInfo, error) {
	if err := os.MkdirAll(backupDir, 0o755); err != nil {
		return FileInfo{}, err
	}

	snapshot := map[string]any{
		"exported_at": time.Now().UTC(),
		"database":    database.Name(),
		"collections": map[string]any{},
	}
	colsMap := snapshot["collections"].(map[string]any)

	for _, colName := range allCollections {
		cur, err := database.Collection(colName).Find(ctx, bson.M{})
		if err != nil {
			return FileInfo{}, fmt.Errorf("backup %s: %w", colName, err)
		}
		var docs []bson.M
		if err := cur.All(ctx, &docs); err != nil {
			cur.Close(ctx)
			return FileInfo{}, fmt.Errorf("decode %s: %w", colName, err)
		}
		cur.Close(ctx)
		if docs == nil {
			docs = []bson.M{}
		}
		colsMap[colName] = docs
	}

	payload, err := json.MarshalIndent(snapshot, "", "  ")
	if err != nil {
		return FileInfo{}, err
	}

	now := time.Now().UTC()
	filename := fmt.Sprintf("shanta_sira_backup_%s.json", now.Format("20060102_150405"))
	fullPath := filepath.Join(backupDir, filename)
	if err := os.WriteFile(fullPath, payload, 0o600); err != nil {
		return FileInfo{}, err
	}

	return FileInfo{
		Filename:  filename,
		SizeBytes: int64(len(payload)),
		CreatedAt: now,
	}, nil
}

// ListSnapshots lists existing JSON backups sorted newest first.
func ListSnapshots(backupDir string) ([]FileInfo, error) {
	entries, err := os.ReadDir(backupDir)
	if err != nil {
		if os.IsNotExist(err) {
			return []FileInfo{}, nil
		}
		return nil, err
	}
	var out []FileInfo
	for _, e := range entries {
		if e.IsDir() || filepath.Ext(e.Name()) != ".json" {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		out = append(out, FileInfo{
			Filename:  e.Name(),
			SizeBytes: info.Size(),
			CreatedAt: info.ModTime().UTC(),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	if out == nil {
		out = []FileInfo{}
	}
	return out, nil
}
