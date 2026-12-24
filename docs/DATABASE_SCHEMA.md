# Shanta Sira — MongoDB Database Schema

All monetary values, weights, quantities (fractional where applicable), and exchange rates are stored as `Decimal128` (`primitive.Decimal128`) and manipulated via `shopspring/decimal` in Go. All timestamps are stored as UTC `ISODate` (`time.Time`). Financial entities support soft deletion (`is_deleted`, `deleted_at`, `deleted_by`) and reversal ledger entries.

---

## Collections (17 Required + Custom Categories)

### 1. `users`
- `_id`: ObjectId
- `username`: string (unique)
- `email`: string (unique)
- `full_name`: string
- `password_hash`: string (bcrypt)
- `role`: string (`"admin"` | `"staff"`)
- `is_active`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `username` (unique), `email` (unique)

### 2. `trips`
- `_id`: ObjectId
- `trip_code`: string (unique, e.g. `"TRIP-2026-001"`)
- `name`: string
- `departure_date`: Date
- `return_date`: Date (nullable)
- `status`: string (`"Planning"` | `"Ongoing"` | `"Completed"`)
- `starting_bank_balance_etb`: Decimal128
- `initial_trip_capital_etb`: Decimal128
- `flight_ticket_expense_etb`: Decimal128 (reference/summary synced with linked expense)
- `visa_expense_etb`: Decimal128 (reference/summary synced with linked expense)
- `notes`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`, `updated_at`: Date
- **Indexes**: `trip_code` (unique), `status`, `departure_date`

### 3. `bank_accounts`
- `_id`: ObjectId
- `account_name`: string
- `bank_name`: string
- `account_number`: string
- `currency`: string (`"ETB"`)
- `starting_balance`: Decimal128
- `current_balance`: Decimal128
- `trip_id`: ObjectId (nullable -> `trips`, if dedicated or primary link)
- `is_active`: bool
- `is_deleted`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `account_name`, `is_active`

### 4. `cash_accounts`
- `_id`: ObjectId
- `name`: string (e.g. `"ETB Cash Wallet"`, `"USD Travel Cash"`, `"AED Travel Cash"`)
- `currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `current_balance`: Decimal128
- `is_active`: bool
- `is_deleted`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `currency` (unique for primary wallets or indexed)

### 5. `exchange_rates`
- `_id`: ObjectId
- `trip_id`: ObjectId (nullable -> `trips`; `null` = global default)
- `usd_to_etb`: Decimal128 (e.g. `150.00`)
- `usd_to_aed`: Decimal128 (e.g. `3.67`)
- `aed_to_etb`: Decimal128 (computed or explicit, e.g. `usd_to_etb / usd_to_aed`)
- `effective_date`: Date
- `notes`: string
- `updated_by`: ObjectId -> `users`
- `created_at`, `updated_at`: Date
- **Indexes**: `{ trip_id: 1, effective_date: -1 }`

### 6. `currency_exchange_transactions`
- `_id`: ObjectId
- `trip_id`: ObjectId (nullable -> `trips`)
- `date`: Date
- `source_account_type`: string (`"bank"` | `"cash"`)
- `source_account_id`: ObjectId
- `source_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `source_amount`: Decimal128
- `target_account_type`: string (`"bank"` | `"cash"`)
- `target_account_id`: ObjectId
- `target_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `target_amount`: Decimal128
- `exchange_rate`: Decimal128
- `effective_exchange_rate`: Decimal128
- `fee_amount`: Decimal128
- `fee_currency`: string
- `fee_etb`: Decimal128
- `fee_expense_id`: ObjectId (nullable -> `expenses`)
- `notes`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`: Date
- **Indexes**: `trip_id`, `date`

### 7. `customers`
- `_id`: ObjectId
- `full_name`: string
- `phone_number`: string
- `alternative_phone_number`: string
- `delivery_address`: string
- `location`: string
- `notes`: string
- `is_deleted`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `full_name`, `phone_number`, `alternative_phone_number`

### 8. `packages`
- `_id`: ObjectId
- `package_code`: string (unique, e.g. `"PKG-2026-0001"`)
- `customer_id`: ObjectId -> `customers`
- `trip_id`: ObjectId -> `trips`
- `item_name`: string
- `description`: string
- `photos`: `[]string` (validated local file URLs)
- `weight_kg`: Decimal128
- `pricing_method`: string (`"per_kg"` | `"fixed"`)
- `price_per_kg`: Decimal128
- `fixed_price`: Decimal128
- `currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `exchange_rate`: Decimal128
- `agreed_total_original`: Decimal128
- `agreed_total_etb`: Decimal128
- `collection_location_dubai`: string
- `delivery_location_ethiopia`: string
- `collection_date`: Date
- `expected_delivery_date`: Date (nullable)
- `status`: string (`"Collected in Dubai"` | `"In transit"` | `"Arrived in Ethiopia"` | `"Ready for delivery"` | `"Delivered"` | `"Cancelled"`)
- `delivery_info`: object (nullable):
  - `delivery_date`: Date
  - `received_by`: string
  - `confirmation_note`: string
  - `amount_charged_etb`: Decimal128
  - `amount_received_etb`: Decimal128
  - `payment_method`: string
  - `payment_id`: ObjectId (nullable -> `payments`)
- `notes`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`, `updated_at`: Date
- **Indexes**: `package_code` (unique), `customer_id`, `trip_id`, `status`, `collection_date`

### 9. `payments`
- `_id`: ObjectId
- `customer_id`: ObjectId -> `customers`
- `trip_id`: ObjectId (nullable -> `trips`)
- `package_ids`: `[]ObjectId` -> `packages`
- `original_amount`: Decimal128
- `original_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `exchange_rate`: Decimal128
- `amount_etb`: Decimal128
- `payment_date`: Date
- `payment_method`: string (`"Cash"` | `"Bank Transfer"` | `"Telebirr"` | `"Other"`)
- `account_type`: string (`"cash"` | `"bank"`)
- `account_id`: ObjectId
- `payment_timing`: string (`"before_delivery"` | `"during_delivery"` | `"after_delivery"`)
- `reference_number`: string
- `notes`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`: Date
- **Indexes**: `customer_id`, `trip_id`, `package_ids`, `payment_date`

### 10. `expenses` (+ `expense_categories` for custom categories)
- `_id`: ObjectId
- `title`: string
- `category_group`: string (`"Travel"` | `"Accommodation"` | `"Daily"` | `"Business"` | `"Custom"`)
- `category`: string (e.g. `"Flight ticket"`, `"Visa"`, custom name)
- `expense_type`: string (`"trip_expense"` | `"package_service_expense"` | `"personal_inventory_expense"` | `"general_business_expense"`)
- `original_amount`: Decimal128
- `original_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `exchange_rate`: Decimal128
- `amount_etb`: Decimal128
- `allocated_amount_etb`: Decimal128 (capitalized into inventory via `expense_allocations`; must never exceed `amount_etb`)
- `date`: Date
- `trip_id`: ObjectId (nullable -> `trips`)
- `payment_method`: string (`"Cash"` | `"Bank Transfer"` | `"Telebirr"` | `"Other"`)
- `account_type`: string (`"cash"` | `"bank"`)
- `account_id`: ObjectId
- `description`: string
- `receipt_url`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`, `updated_at`: Date
- **Indexes**: `trip_id`, `category`, `expense_type`, `original_currency`, `date`

### 11. `products`
- `_id`: ObjectId
- `sku`: string (unique)
- `name`: string
- `category`: string
- `image_url`: string
- `default_selling_price_etb`: Decimal128
- `notes`: string
- `is_deleted`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `sku` (unique), `name`, `category`

### 12. `product_purchases`
- `_id`: ObjectId
- `trip_id`: ObjectId -> `trips`
- `supplier_name`: string
- `purchase_date`: Date
- `original_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `exchange_rate`: Decimal128
- `total_original_amount`: Decimal128
- `total_cost_etb`: Decimal128
- `payment_method`: string
- `account_type`: string (`"cash"` | `"bank"`)
- `account_id`: ObjectId
- `receipt_photo_url`: string
- `notes`: string
- `items`: `[]PurchaseItem`:
  - `item_id`: ObjectId
  - `product_id`: ObjectId -> `products`
  - `product_name`: string
  - `category`: string
  - `image_url`: string
  - `quantity`: int
  - `weight_kg`: Decimal128
  - `unit_price_original`: Decimal128
  - `total_price_original`: Decimal128
  - `total_cost_etb`: Decimal128
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`: Date
- **Indexes**: `trip_id`, `purchase_date`, `supplier_name`

### 13. `inventory`
- `_id`: ObjectId
- `product_id`: ObjectId -> `products`
- `purchase_id`: ObjectId -> `product_purchases`
- `purchase_item_id`: ObjectId
- `trip_id`: ObjectId -> `trips`
- `sku`: string
- `product_name`: string
- `category`: string
- `image_url`: string
- `quantity_purchased`: int
- `quantity_available`: int
- `quantity_sold`: int
- `weight_kg`: Decimal128
- `purchase_cost_etb`: Decimal128
- `allocated_cost_etb`: Decimal128
- `landed_unit_cost_etb`: Decimal128 (`(purchase_cost_etb + allocated_cost_etb) / quantity_purchased`)
- `selling_price_etb`: Decimal128
- `status`: string (`"In Dubai"` | `"In transit"` | `"Available in Ethiopia"` | `"Partially sold"` | `"Sold out"`)
- `is_deleted`: bool
- `created_at`, `updated_at`: Date
- **Indexes**: `product_id`, `trip_id`, `status`, `sku`

### 14. `expense_allocations`
- `_id`: ObjectId
- `expense_id`: ObjectId -> `expenses`
- `trip_id`: ObjectId -> `trips`
- `method`: string (`"equal"` | `"by_value"` | `"by_weight"` | `"manual"`)
- `total_allocated_etb`: Decimal128
- `allocations`: `[]AllocationTarget`:
  - `inventory_id`: ObjectId -> `inventory`
  - `allocated_etb`: Decimal128
- `notes`: string
- `is_reversed`: bool
- `created_by`: ObjectId -> `users`
- `created_at`: Date
- **Indexes**: `expense_id`, `trip_id`, `allocations.inventory_id`

### 15. `sales`
- `_id`: ObjectId
- `sale_code`: string (unique)
- `product_id`: ObjectId -> `products`
- `inventory_id`: ObjectId -> `inventory`
- `trip_id`: ObjectId -> `trips`
- `quantity_sold`: int
- `selling_price_per_unit_original`: Decimal128
- `total_selling_price_original`: Decimal128
- `original_currency`: string (`"ETB"` | `"USD"` | `"AED"`)
- `exchange_rate`: Decimal128
- `total_revenue_etb`: Decimal128
- `landed_unit_cost_etb`: Decimal128 (snapshot at sale)
- `cogs_etb`: Decimal128 (`quantity_sold * landed_unit_cost_etb`)
- `gross_profit_etb`: Decimal128 (`total_revenue_etb - cogs_etb`)
- `customer_name`: string (optional)
- `customer_phone`: string (optional)
- `sale_date`: Date
- `payment_method`: string
- `account_type`: string (`"cash"` | `"bank"`)
- `account_id`: ObjectId (nullable if unpaid)
- `payment_status`: string (`"Paid"` | `"Partial"` | `"Unpaid"`)
- `amount_paid_etb`: Decimal128
- `outstanding_balance_etb`: Decimal128
- `payment_history`: `[]SalePayment`
- `notes`: string
- `is_deleted`: bool
- `created_by`: ObjectId -> `users`
- `created_at`, `updated_at`: Date
- **Indexes**: `sale_code` (unique), `product_id`, `inventory_id`, `trip_id`, `sale_date`, `payment_status`

### 16. `financial_transactions`
- `_id`: ObjectId
- `transaction_type`: string (`"exchange"` | `"exchange_fee"` | `"expense"` | `"expense_capitalization"` | `"customer_payment"` | `"package_revenue"` | `"inventory_purchase"` | `"product_sale"` | `"sale_cogs"` | `"sale_payment"` | `"account_adjustment"` | `"reversal"`)
- `business_activity`: string (`"package_service"` | `"personal_product"` | `"general"` | `"transfer"`)
- `trip_id`: ObjectId (nullable -> `trips`)
- `reference_type`: string
- `reference_id`: ObjectId
- `debit_account`: string
- `credit_account`: string
- `original_amount`: Decimal128
- `original_currency`: string
- `exchange_rate`: Decimal128
- `amount_etb`: Decimal128
- `description`: string
- `occurred_at`: Date
- `is_reversed`: bool
- `reversal_of_id`: ObjectId (nullable)
- `created_by`: ObjectId -> `users`
- `created_at`: Date
- **Indexes**: `trip_id`, `business_activity`, `transaction_type`, `{ reference_type: 1, reference_id: 1 }`, `occurred_at`

### 17. `audit_logs`
- `_id`: ObjectId
- `user_id`: ObjectId -> `users`
- `username`: string
- `action`: string (`"CREATE"` | `"UPDATE"` | `"DELETE"` | `"REVERSE"` | `"LOGIN"` | `"BACKUP"`)
- `entity_type`: string
- `entity_id`: string
- `summary`: string
- `before_data`: object (nullable)
- `after_data`: object (nullable)
- `ip_address`: string
- `created_at`: Date
- **Indexes**: `entity_type`, `entity_id`, `user_id`, `created_at`
