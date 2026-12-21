export type UserRole = 'admin' | 'financeiro' | 'consulta';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Location {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
}

export interface LocationExpenseCategorySummary {
  category_id: string | null;
  name: string;
  total: number;
  count: number;
}

export interface LocationExpenseSummary {
  total: number;
  count: number;
  by_category: LocationExpenseCategorySummary[];
}

export interface Expense {
  id: string;
  expense_date: string;
  category_id: string;
  team_id: string;
  location_id: string | null;
  description: string;
  amount: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
  deleted_at: string | null;
  category?: Pick<Category, 'id' | 'name'>;
  team?: Pick<Team, 'id' | 'name'>;
  location?: Pick<Location, 'id' | 'name' | 'active'> | null;
  profiles?: Pick<Profile, 'id' | 'full_name'> | null;
  creator?: Pick<Profile, 'id' | 'full_name'> | null;
}

export interface ExpenseAttachment {
  id: string;
  expense_id: string;
  storage_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  uploaded_by: string;
  created_at: string;
}

export interface AuditLog {
  id: string;
  user_id: string | null;
  action: 'insert' | 'update' | 'delete';
  entity: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export type BillingReminderKind = 'invoice' | 'boleto' | 'collect' | 'other';
export type BillingPriority = 'high' | 'medium' | 'low';
export type BillingReminderStatus = 'pending' | 'done';
export type BillingRecurrence = 'none' | 'monthly';
export type BillingInstallmentStatus = 'pending' | 'paid';
export type BillingOverdueFrequency = 'once' | 'daily' | 'weekly';
export type BillingViewMode = 'cards' | 'list';

export type BillingNotificationKind =
  | 'reminder_due_soon'
  | 'reminder_today'
  | 'reminder_overdue'
  | 'installment_due_soon'
  | 'installment_today'
  | 'installment_overdue';

export interface BillingReminder {
  id: string;
  kind: BillingReminderKind;
  title: string;
  client_name: string | null;
  amount: number | null;
  due_date: string | null;
  notes: string | null;
  priority: BillingPriority;
  status: BillingReminderStatus;
  recurrence_enabled: boolean;
  recurrence_day: number | null;
  recurrence_source_id: string | null;
  occurrence_key: string | null;
  completed_at: string | null;
  completed_by: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BillingReceipt {
  id: string;
  installment_id: string;
  storage_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface BillingInstallment {
  id: string;
  charge_id: string;
  sequence: number;
  amount: number;
  due_date: string;
  status: BillingInstallmentStatus;
  paid_at: string | null;
  paid_by: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  receipts?: BillingReceipt[];
}

export interface BillingCharge {
  id: string;
  client_name: string;
  client_document: string | null;
  client_contact: string | null;
  description: string;
  total_amount: number;
  notes: string | null;
  priority: BillingPriority;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  installments?: BillingInstallment[];
}

export interface BillingNotification {
  id: string;
  user_id: string;
  notification_key: string;
  reminder_id: string | null;
  installment_id: string | null;
  kind: BillingNotificationKind;
  title: string;
  detail: string | null;
  due_date: string;
  read_at: string | null;
  created_at: string;
}

export interface BillingNotificationPreferences {
  user_id: string;
  advance_days: 1 | 3 | 5 | 7;
  overdue_frequency: BillingOverdueFrequency;
  due_today_enabled: boolean;
  visual_enabled: boolean;
  sound_enabled: boolean;
  notify_time: string;
  created_at: string;
  updated_at: string;
}

export interface BillingViewPreferences {
  user_id: string;
  view_mode: BillingViewMode;
  updated_at: string;
}

