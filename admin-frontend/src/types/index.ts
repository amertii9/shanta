export interface User {
  id: string;
  username: string;
  email: string;
  phone_number?: string;
  full_name: string;
  role: 'admin' | 'staff' | 'user' | 'package_picker' | 'package_sender';
  is_active: boolean;
  created_at: string;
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
  original_currency: string;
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
    trip_code: string;
    name: string;
    departure_date: string;
    return_date?: string;
    status: string;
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
