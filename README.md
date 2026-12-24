# Shanta Sira — Business Management System

Full-stack business management application for **Shanta Sira** operations between **Dubai, UAE** and **Ethiopia**, built with **React + TypeScript + Tailwind CSS**, **Go (Gin)**, and **MongoDB**.

## Features Implemented

- **Authentication & Security**: JWT auth, bcrypt password hashing, initial seeded admin account, extensible user creation (`admin`/`staff`), audit logging, and JSON database backups.
- **Trip Management**: Isolated trip financial summaries (capital, expenses, FX exchanges, packages, purchases, revenue, net profit).
- **Bank, Cash & Multi-Currency**: Ethiopian bank accounts (ETB), separate cash wallets (`ETB`, `USD`, `AED`), editable global & per-trip FX rates, historical FX preservation on every transaction, and principal-as-transfer currency exchanges (fees tracked separately as expenses).
- **Expenses & Custom Categories**: Built-in categories (Travel, Accommodation, Daily, Business) + custom categories, filters, receipt uploads, and reversal-based deletion.
- **Package Collection & Delivery**: Existing or inline customer creation, per-kg or fixed pricing, multiple photo uploads, status tracking, single or batch customer delivery, and delivery-triggered earned revenue recognition.
- **Customer Payments & Statements**: Partial/installment payments before, during, or after delivery; advance deposits separated from earned revenue; customer statements.
- **Personal Product Purchasing & Inventory**: Multi-item receipts, landed cost expense capitalization (`equal`, `by_value`, `by_weight`, `manual`) with duplicate-allocation protection, stock statuses, and oversell prevention.
- **Sales Management**: Revenue, COGS, and Gross Profit calculation with partial payment collection.
- **Dashboard & Reports**: Combined & separated KPIs, 6 Recharts visualizations, and PDF + Excel (`.xlsx`) downloads for all 10 reports.
- **Global Search**: Search across customers, phone numbers, package IDs, products, and trips.

## Architecture: Multi-User Service + Separate Admin Control Center

1. **Backend (Go + MongoDB)** — `http://127.0.0.1:8080`:
```powershell
cd D:\Shanta\backend
copy .env.example .env   # edit JWT_SECRET and ADMIN_PASSWORD as needed
go run ./cmd/server
```

2. **User Service Portal (React + Vite)** — `http://localhost:5173`:
   - Multi-user workspace for regular service users (`user` / `staff` roles) to register or sign in, track their own expenses, trips, finances, packages, customers, personal inventory, and sales in complete isolation.
```powershell
cd D:\Shanta\frontend
npm install
npm run dev
```

3. **Admin Control Center (React + Vite)** — `http://localhost:5174`:
   - Dedicated portal strictly for `admin` accounts to add, edit, suspend, reset passwords for, or remove users, inspect/edit/remove user expenses and trips, view audit logs, and manage backups.
```powershell
cd D:\Shanta\admin-frontend
npm install
npm run dev
```
