export type Currency = 'ETB' | 'USD' | 'AED';

export interface SellingExchangeRates {
  usd_to_etb?: string;
  aed_to_etb?: string;
  usd_to_aed?: string;
}

export interface User {
  id: string;
  username: string;
  email: string;
  phone_number?: string;
  full_name: string;
  role: 'user' | 'staff' | 'admin' | 'package_picker' | 'package_sender';
  is_active: boolean;
  default_selling_rates?: SellingExchangeRates;
  created_at: string;
}

export type TripStatus = 'Planning' | 'Ongoing' | 'Completed';

export interface Trip {
  id: string;
  trip_code: string;
  name: string;
  departure_date: string;
  return_date?: string;
  status: TripStatus;
  starting_bank_balance_etb: string;
  initial_trip_capital_etb: string;
  flight_ticket_expense_etb: string;
  visa_expense_etb: string;
  notes: string;
  created_at: string;
}

export interface TripSummary {
  trip: Trip;
  total_trip_expenses_etb: string;
  package_expenses_etb: string;
  inventory_expenses_etb: string;
  exchange_fees_etb: string;
  currency_exchange_count: number;
  total_exchanged_to_usd: string;
  total_exchanged_to_aed: string;
  packages_collected: number;
  packages_delivered: number;
  package_revenue_earned_etb: string;
  personal_products_purchased: number;
  personal_purchase_cost_etb: string;
  personal_sales_revenue_etb: string;
  personal_cogs_etb: string;
  total_trip_revenue_etb: string;
  net_trip_profit_etb: string;
}

export interface BankAccount {
  id: string;
  account_name: string;
  bank_name: string;
  account_number: string;
  currency: Currency;
  starting_balance: string;
  current_balance: string;
  trip_id?: string;
  notes: string;
  is_active: boolean;
}

export interface CashAccount {
  id: string;
  name: string;
  currency: Currency;
  current_balance: string;
  notes: string;
  is_active: boolean;
}

export interface ExchangeRate {
  id: string;
  trip_id?: string;
  usd_to_etb: string;
  usd_to_aed: string;
  aed_to_etb: string;
  effective_date: string;
  notes: string;
}

export interface CurrencyExchangeTransaction {
  id: string;
  trip_id?: string;
  date: string;
  source_account_type: 'bank' | 'cash';
  source_account_id: string;
  source_account_name: string;
  source_currency: Currency;
  source_amount: string;
  target_account_type: 'bank' | 'cash';
  target_account_id: string;
  target_account_name: string;
  target_currency: Currency;
  target_amount: string;
  exchange_rate: string;
  effective_exchange_rate: string;
  fee_amount: string;
  fee_currency: Currency;
  fee_etb: string;
  notes: string;
}

export interface FinancialTransaction {
  id: string;
  transaction_type: string;
  business_activity: string;
  trip_id?: string;
  reference_type: string;
  reference_id: string;
  debit_account: string;
  credit_account: string;
  original_amount: string;
  original_currency: Currency;
  exchange_rate: string;
  amount_etb: string;
  description: string;
  occurred_at: string;
  is_reversed: boolean;
}

export interface DashboardData {
  top_kpis: {
    total_business_revenue_etb: string;
    total_business_expenses_etb: string;
    net_profit_etb: string;
    outstanding_customer_payments_etb: string;
    total_inventory_value_etb: string;
    cash_available_etb: string;
    active_trip?: Trip | null;
  };
  balances: {
    bank_etb: string;
    cash_etb: string;
    cash_usd: string;
    cash_aed: string;
    fx_rate: ExchangeRate;
  };
  package_delivery_business: {
    packages_collected: number;
    packages_delivered: number;
    total_service_charges_earned: string;
    total_customer_payments: string;
    outstanding_package_payments: string;
    package_related_expenses: string;
    package_service_profit: string;
  };
  personal_product_business: {
    total_purchase_investment: string;
    total_sales_revenue: string;
    cost_of_goods_sold: string;
    gross_profit: string;
    remaining_inventory_value: string;
    outstanding_sales_payments: string;
  };
  overall_business: {
    total_revenue: string;
    total_operating_expenses: string;
    total_gross_profit: string;
    net_business_profit: string;
    total_assets: string;
    total_liabilities: string;
  };
  charts: {
    expenses_by_category: Array<{ category: string; amount_etb: string }>;
    package_vs_product: Array<{ name: string; revenue_etb: string }>;
    monthly_series?: Array<{ month: string; revenue_etb: string; expense_etb: string; profit_etb: string }>;
    revenue_by_trip?: Array<{ trip_code: string; revenue_etb: string }>;
  };
}

export interface ExpenseCategory {
  id: string;
  group: string;
  name: string;
  is_custom: boolean;
}

export type ExpenseType =
  | 'trip_expense'
  | 'package_service_expense'
  | 'personal_inventory_expense'
  | 'general_business_expense';

export interface Expense {
  id: string;
  title: string;
  category_group: string;
  category: string;
  expense_type: ExpenseType;
  original_amount: string;
  original_currency: Currency;
  exchange_rate: string;
  amount_etb: string;
  allocated_amount_etb: string;
  date: string;
  nights?: number;
  trip_id?: string;
  payment_method: string;
  description: string;
  receipt_url: string;
}

export interface Customer {
  id: string;
  full_name: string;
  phone_number: string;
  alternative_phone_number: string;
  email?: string;
  sender_account_id?: string;
  delivery_address: string;
  location: string;
  notes: string;
  package_count?: number;
  delivered_count?: number;
  total_amount_owed_etb?: string;
  total_agreed_etb?: string;
  total_amount_paid_etb?: string;
  outstanding_balance_etb?: string;
  advance_deposit_etb?: string;
}

export type PackageStatus =
  | 'Pending Sender Approval'
  | 'Collected in Dubai'
  | 'In transit'
  | 'Arrived in Ethiopia'
  | 'Ready for delivery'
  | 'Delivered'
  | 'Cancelled';

export type ApprovalStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'not_required';

export interface PackageItem {
  id: string;
  package_code: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  trip_id: string;
  trip_code?: string;
  trip_name?: string;
  item_name: string;
  description: string;
  photos: string[];
  weight_kg: string;
  pricing_method: 'per_kg' | 'fixed';
  price_per_kg: string;
  fixed_price: string;
  currency: Currency;
  exchange_rate: string;
  agreed_total_original: string;
  agreed_total_etb: string;
  collection_location_dubai: string;
  delivery_location_ethiopia: string;
  collection_date: string;
  expected_delivery_date?: string;
  status: PackageStatus;
  sender_account_id?: string;
  approval_status?: ApprovalStatus;
  approved_at?: string;
  rejection_reason?: string;
  rejected_at?: string;
  delivery_info?: {
    delivery_date: string;
    received_by: string;
    confirmation_note: string;
    amount_charged_etb: string;
    amount_received: string;
    payment_method: string;
  };
  notes: string;
}

export interface CustomerPayment {
  id: string;
  customer_id: string;
  customer_name: string;
  trip_id?: string;
  package_ids: string[];
  original_amount: string;
  original_currency: Currency;
  exchange_rate: string;
  amount_etb: string;
  payment_date: string;
  payment_method: string;
  payment_timing: string;
  reference_number: string;
  notes: string;
}

export type InventoryStatus =
  | 'In Dubai'
  | 'In transit'
  | 'Available in Ethiopia'
  | 'Partially sold'
  | 'Sold out';

export interface InventoryItem {
  id: string;
  product_id: string;
  purchase_id: string;
  trip_id: string;
  sku: string;
  product_name: string;
  category: string;
  image_url: string;
  quantity_purchased: number;
  quantity_available: number;
  quantity_sold: number;
  weight_kg: string;
  purchase_cost_etb: string;
  allocated_cost_etb: string;
  landed_unit_cost_etb: string;
  selling_price_etb: string;
  expected_profit_per_unit_etb: string;
  total_inventory_value_etb: string;
  status: InventoryStatus;
}

export interface ProductPurchase {
  id: string;
  trip_id: string;
  supplier_name: string;
  purchase_date: string;
  original_currency: Currency;
  exchange_rate: string;
  total_original_amount: string;
  total_cost_etb: string;
  receipt_photo_url: string;
  notes?: string;
  items: Array<{
    item_id: string;
    product_name: string;
    quantity: number;
    unit_price_original: string;
    total_cost_etb: string;
  }>;
}

export interface Sale {
  id: string;
  sale_code: string;
  product_id: string;
  product_name: string;
  inventory_id: string;
  trip_id: string;
  quantity_sold: number;
  selling_price_per_unit_original: string;
  total_selling_price_original: string;
  original_currency: Currency;
  exchange_rate: string;
  total_revenue_etb: string;
  landed_unit_cost_etb: string;
  cogs_etb: string;
  gross_profit_etb: string;
  customer_name: string;
  customer_phone: string;
  sale_date: string;
  payment_method: string;
  payment_status: 'Paid' | 'Partial' | 'Unpaid';
  amount_paid_etb: string;
  outstanding_balance_etb: string;
  notes: string;
}

export interface AdminUserSummary extends User {
  has_recovery_password?: boolean;
  trips_count: number;
  expenses_count: number;
  total_expenses_etb: string;
  packages_count: number;
  sales_count: number;
  total_sales_etb: string;
}

export interface AdminOverviewResponse {
  stats: {
    total_users: number;
    active_users: number;
    total_trips: number;
    total_packages: number;
    total_expenses_etb: string;
    total_sales_etb: string;
  };
  user_summaries: AdminUserSummary[];
}

export interface AdminExpenseRow {
  id: string;
  owner_id: string;
  owner_username: string;
  owner_full_name: string;
  title: string;
  category_group: string;
  category: string;
  expense_type: string;
  original_amount: string;
  original_currency: Currency;
  amount_etb: string;
  date: string;
  nights?: number;
  payment_method: string;
  description?: string;
  receipt_url: string;
}

export interface AdminTripRow {
  trip: {
    id: string;
    owner_id?: string;
    trip_code: string;
    name: string;
    departure_date: string;
    return_date?: string;
    status: TripStatus;
    notes?: string;
  };
  owner_username: string;
  owner_full_name: string;
  total_trip_expenses_etb: string;
  packages_collected: number;
  packages_delivered: number;
  total_trip_revenue_etb: string;
  net_trip_profit_etb: string;
}

export interface AuditLog {
  id: string;
  user_id: string;
  username: string;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  ip_address: string;
  created_at: string;
}

export interface BackupFile {
  filename: string;
  size_bytes: number;
  created_at: string;
}

export type OrderNoteType = 'order' | 'note';
export type OrderNoteStatus = 'open' | 'purchased' | 'completed';

export interface OrderNote {
  id: string;
  owner_id: string;
  note_type?: OrderNoteType;
  title: string;
  content: string;
  quantity: number;
  buy_price: string;
  buy_currency: Currency;
  selling_price_etb: string;
  supplier_name?: string;
  purchase_date?: string;
  customer_name: string;
  customer_phone: string;
  trip_id?: string;
  trip_code?: string;
  trip_name?: string;
  status: OrderNoteStatus;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}
