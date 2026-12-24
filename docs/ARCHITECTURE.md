# Shanta Sira — Project Architecture

## 1. System Overview

**Shanta Sira** is a full-stack business management web application for operations between Dubai (UAE) and Ethiopia, strictly separating two business activities while providing unified financial reporting:

1. **Package Collection & Delivery Service** — Customer packages collected in Dubai and delivered in Ethiopia, priced per-kg or fixed-rate, with installment/partial payments and customer statements.
2. **Personal Product Purchasing & Resale** — Own-capital product purchases in Dubai, optional landed-cost allocation from eligible expenses, inventory tracking, and resale with COGS & gross profit tracking.

---

## 2. Technology Stack

| Layer | Choice | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React 18 + TypeScript + Vite | Fast, modular SPA |
| **Styling** | Tailwind CSS | Clean light theme, dark green (`#0F4C3A`) primary, subtle gold (`#C89B3C`) accents |
| **Charts & Icons** | Recharts + Lucide React | Financial visualizations & clean iconography |
| **Backend** | Go 1.27 + Gin (`github.com/gin-gonic/gin`) | High-performance REST API |
| **Database** | MongoDB (`go.mongodb.org/mongo-driver`) | Document store with indexed collections |
| **Decimals** | `shopspring/decimal` + BSON `Decimal128` | Exact financial math (no floating-point drift) |
| **Auth** | JWT (`golang-jwt/jwt/v5`) + `bcrypt` | Stateless API authentication, extensible multi-user RBAC |
| **Exports** | `go-pdf/fpdf` + `xuri/excelize/v2` | Native PDF and `.xlsx` report generation |

---

## 3. Repository Directory Structure

```text
D:\Shanta\
├── docs\
│   ├── ARCHITECTURE.md
│   └── DATABASE_SCHEMA.md
├── backend\
│   ├── cmd\server\main.go              # Entrypoint, wiring, graceful shutdown
│   ├── internal\
│   │   ├── config\                     # Env config loading & validation
│   │   ├── db\                         # MongoDB connection, index bootstrap, seed admin
│   │   ├── middleware\                 # JWT auth, CORS, request ID, recovery, audit context
│   │   ├── models\                     # BSON/JSON structs, Decimal128 helpers, enums
│   │   ├── finance\                    # Pure decimal calculators, FX engine, ledger writer, P&L
│   │   ├── handlers\                   # Thin HTTP handlers grouped by domain
│   │   ├── services\                   # Business logic (trips, packages, inventory, reports)
│   │   ├── reports\                    # PDF & Excel generators for all 10 reports
│   │   └── backup\                     # JSON snapshot export & restore utilities
│   ├── uploads\                        # Validated image uploads (packages, receipts, products)
│   ├── backups\                        # Timestamped database backups
│   ├── .env.example
│   └── go.mod
└── frontend\
    ├── src\
    │   ├── api\                        # Typed fetch/axios client & endpoint modules
    │   ├── components\
    │   │   ├── layout\                 # Sidebar, Topbar with Global Search, Mobile Nav
    │   │   ├── ui\                     # Reusable Card, Button, Modal, ConfirmDialog, Table, Badge
    │   │   └── forms\                  # Reusable currency/FX selector, image uploader
    │   ├── context\                    # AuthContext, ToastContext
    │   ├── pages\                      # 10 sidebar modules + Login + Customer Statement
    │   ├── types\                      # Shared TypeScript interfaces
    │   └── utils\                      # Formatters (ETB/USD/AED), date helpers
    ├── index.html
    └── package.json
```

---

## 4. Financial & Accounting Architecture

### 4.1 Safe Decimal Representation
- Every monetary amount, exchange rate, weight, and unit cost uses `shopspring/decimal` in Go business logic and is persisted as `primitive.Decimal128` in MongoDB.
- API JSON payloads transmit exact decimal strings (e.g., `"1500.00"`) so JavaScript never introduces IEEE-754 rounding errors.

### 4.2 Historical FX Immutability
- Each transaction stores: `original_amount`, `original_currency` (`ETB` | `USD` | `AED`), `exchange_rate_to_etb`, and `amount_etb`.
- Updating trip or default rates in `exchange_rates` only affects **new** transactions; existing documents retain their exact snapshot.

### 4.3 Double-Entry-Inspired Ledger (`financial_transactions`)
Every financial event writes immutable ledger entries (reversals create compensating entries rather than mutating history):
- **Currency Exchange**: Debits target cash/bank account, credits source cash/bank account (`business_activity: "transfer"`). Only `fee_amount` creates an expense entry.
- **Customer Advance Payment (pre-delivery)**: Debits Cash/Bank Asset, credits `Unearned Customer Deposits` Liability.
- **Package Delivery Completed**: Debits `Accounts Receivable` / `Unearned Customer Deposits`, credits `Package Service Revenue` (`business_activity: "package_service"`).
- **Personal Product Purchase**: Debits `Inventory Asset`, credits Cash/Bank (`business_activity: "personal_product"`). Not an immediate expense.
- **Expense Allocation (Capitalization)**: Reclassifies eligible `personal_inventory_expense` from unallocated expense into `Inventory Asset` (`allocated_amount_etb` tracked atomically to prevent double allocation).
- **Product Sale**:
  1. Debits Cash/Bank (paid portion) + `Sales Receivable` (unpaid portion), credits `Product Sales Revenue`.
  2. Debits `Cost of Goods Sold (COGS)`, credits `Inventory Asset` (`quantity * landed_unit_cost`).

### 4.4 Separation of Activities
- `package_service`: Package charges earned on delivery, package-related expenses, package net profit, customer receivables, unearned deposits.
- `personal_product`: Purchase investments, capitalized landed costs, sales revenue, COGS, gross profit, inventory asset value, sales receivables.
- `shared` / `general`: Unallocated trip & general operating expenses factored into overall net business profit.

---

## 5. API Surface Overview (`/api/v1`)

- **Auth & Users**: `POST /auth/login`, `GET /auth/me`, `POST /users` (admin-only future expansion)
- **Global Search**: `GET /search?q=...` (customers, phones, package IDs, products, trips)
- **Trips**: CRUD + `GET /trips/:id/summary` (isolated trip P&L, cash exchanges, packages, purchases)
- **Finances**: Bank accounts, Cash accounts (`ETB`, `USD`, `AED`), Exchange rates (global + per-trip), Currency exchange transfers, Financial ledger
- **Expenses & Categories**: CRUD + receipt upload + category summaries + custom categories
- **Customers & Packages**: Customer CRUD + statement, Package CRUD + multi-photo upload + status transitions + single/batch delivery + customer payments
- **Personal Inventory & Sales**: Product catalog, Multi-item purchases + receipt upload, Expense allocation (equal, value, weight, manual), Inventory stock status updates, Sales + partial payment collection
- **Dashboard & Reports**: Filtered KPIs & charts (`trip_id`, `month`, `year`, `activity`), plus PDF & Excel downloads for all 10 reports
- **Security & Ops**: Audit log viewer, JSON backup download/trigger, soft-delete / reversal confirmations

---

## 6. Phased Implementation Plan

1. **Phase 1**: Backend/Frontend scaffolding, MongoDB indexes & admin seed, JWT auth, Dashboard skeleton, Trip management, Bank/Cash/Multi-currency & Exchange management + unit tests.
2. **Phase 2**: Central expenses & custom categories, Customer database, Package collection (multi-photo, per-kg/fixed), Single/batch delivery, Customer payments & statements + tests.
3. **Phase 3**: Personal product purchases, Landed cost expense allocation (4 methods + no-double-allocation guard), Inventory tracking, Sales & COGS + tests.
4. **Phase 4**: Complete Dashboard KPIs & charts, Ledger reconciliation, Profit & Loss, Cash Flow, and all 10 PDF/Excel reports + tests.
5. **Phase 5**: Global search, Audit logs, Backup/restore, End-to-end verification, Responsive & UI polish.
