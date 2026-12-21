import type {
  BillingCharge,
  BillingInstallment,
  BillingNotificationKind,
  BillingPriority,
  BillingReminder,
  BillingReminderKind,
} from '@/types';

const DATE_TIMEZONE = 'America/Sao_Paulo';
const DAY_MS = 86_400_000;

export function nextMonthlyDate(from: string, day: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(from);
  if (!match || !Number.isInteger(day) || day < 1 || day > 31) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const lastDay = new Date(nextYear, nextMonth, 0).getDate();

  const paddedMonth = String(nextMonth).padStart(2, '0');
  const paddedDay = String(Math.min(day, lastDay)).padStart(2, '0');
  return `${nextYear}-${paddedMonth}-${paddedDay}`;
}

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const ALLOWED_RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const REMINDER_KIND_META: Record<
  BillingReminderKind,
  { label: string; short: string; description: string }
> = {
  invoice: {
    label: 'NF a emitir',
    short: 'NF',
    description: 'Nota fiscal pendente de emissão.',
  },
  boleto: {
    label: 'Boleto a emitir',
    short: 'Boleto',
    description: 'Boleto pendente de emissão.',
  },
  collect: {
    label: 'Cliente para cobrar',
    short: 'Cobrança',
    description: 'Cliente que precisa ser contatado para pagamento.',
  },
  other: {
    label: 'Outro',
    short: 'Outro',
    description: 'Outro tipo de aviso financeiro.',
  },
};

export const PRIORITY_META: Record<
  BillingPriority,
  { label: string; className: string; dot: string }
> = {
  high: {
    label: 'Alta',
    className:
      'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300',
    dot: 'bg-danger-500',
  },
  medium: {
    label: 'Média',
    className:
      'bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300',
    dot: 'bg-expense-500',
  },
  low: {
    label: 'Baixa',
    className:
      'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300',
    dot: 'bg-info-500',
  },
};

export type DisplayInstallmentStatus = 'paid' | 'overdue' | 'pending';

export const INSTALLMENT_STATUS_META: Record<
  DisplayInstallmentStatus,
  { label: string; className: string; dot: string }
> = {
  paid: {
    label: 'Paga',
    className:
      'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300',
    dot: 'bg-positive-500',
  },
  pending: {
    label: 'Pendente',
    className:
      'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
    dot: 'bg-ink-400',
  },
  overdue: {
    label: 'Vencida',
    className:
      'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300',
    dot: 'bg-danger-500',
  },
};

export type ChargeDisplayStatus = 'paid' | 'overdue' | 'partial' | 'pending' | 'empty';

export const CHARGE_STATUS_META: Record<
  ChargeDisplayStatus,
  { label: string; className: string; dot: string }
> = {
  paid: {
    label: 'Quitada',
    className:
      'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300',
    dot: 'bg-positive-500',
  },
  overdue: {
    label: 'Em atraso',
    className:
      'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300',
    dot: 'bg-danger-500',
  },
  partial: {
    label: 'Parcial',
    className:
      'bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300',
    dot: 'bg-expense-500',
  },
  pending: {
    label: 'Pendente',
    className:
      'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300',
    dot: 'bg-info-500',
  },
  empty: {
    label: 'Sem parcelas',
    className:
      'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
    dot: 'bg-ink-400',
  },
};

export const NOTIFICATION_KIND_META: Record<
  BillingNotificationKind,
  { label: string; className: string }
> = {
  reminder_due_soon: {
    label: 'Aviso próximo',
    className:
      'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300',
  },
  reminder_today: {
    label: 'Aviso para hoje',
    className:
      'bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300',
  },
  reminder_overdue: {
    label: 'Aviso vencido',
    className:
      'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300',
  },
  installment_due_soon: {
    label: 'Parcela próxima',
    className:
      'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300',
  },
  installment_today: {
    label: 'Parcela para hoje',
    className:
      'bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300',
  },
  installment_overdue: {
    label: 'Parcela vencida',
    className:
      'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300',
  },
};

export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DATE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function dateToUtc(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return Number.NaN;
  return Date.UTC(year, month - 1, day);
}

export function addDays(date: string, days: number): string {
  const base = dateToUtc(date);
  if (Number.isNaN(base)) return date;
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;

  const targetMonth = month - 1 + months;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const safeDay = Math.min(day, lastDay);
  return `${targetYear}-${String(normalizedMonth + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function daysBetween(from: string, to: string): number {
  const start = dateToUtc(from);
  const end = dateToUtc(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / DAY_MS);
}

export function isReminderOverdue(reminder: BillingReminder): boolean {
  return (
    reminder.status === 'pending' &&
    !!reminder.due_date &&
    reminder.due_date < todayISO()
  );
}

export function displayInstallmentStatus(
  installment: BillingInstallment,
): DisplayInstallmentStatus {
  if (installment.status === 'paid') return 'paid';
  if (installment.due_date < todayISO()) return 'overdue';
  return 'pending';
}

export function getChargeStatus(charge: BillingCharge): ChargeDisplayStatus {
  const installments = charge.installments ?? [];
  if (installments.length === 0) return 'empty';
  if (installments.every((item) => item.status === 'paid')) return 'paid';
  if (installments.some((item) => displayInstallmentStatus(item) === 'overdue')) {
    return 'overdue';
  }
  if (installments.some((item) => item.status === 'paid')) return 'partial';
  return 'pending';
}

export interface ChargeTotals {
  total: number;
  received: number;
  balance: number;
  count: number;
  paidCount: number;
  overdueCount: number;
  progress: number;
  nextDueDate: string | null;
}

export function getChargeTotals(charge: BillingCharge): ChargeTotals {
  const installments = charge.installments ?? [];
  const total = installments.length
    ? installments.reduce((sum, item) => sum + Number(item.amount), 0)
    : Number(charge.total_amount) || 0;
  const received = installments
    .filter((item) => item.status === 'paid')
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const balance = Math.max(0, total - received);
  const paidCount = installments.filter((item) => item.status === 'paid').length;
  const overdueCount = installments.filter(
    (item) => displayInstallmentStatus(item) === 'overdue',
  ).length;
  const pending = installments
    .filter((item) => item.status === 'pending' && item.due_date)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  return {
    total,
    received,
    balance,
    count: installments.length,
    paidCount,
    overdueCount,
    progress: total > 0 ? Math.min(1, received / total) : 0,
    nextDueDate: pending[0]?.due_date ?? null,
  };
}

export function dueDateHint(dueDate: string | null): string {
  if (!dueDate) return 'Sem vencimento';
  const today = todayISO();
  if (dueDate === today) return 'Vence hoje';
  const diff = daysBetween(today, dueDate);
  if (diff < 0) {
    const late = Math.abs(diff);
    return `Atrasado há ${late} ${late === 1 ? 'dia' : 'dias'}`;
  }
  return `Em ${diff} ${diff === 1 ? 'dia' : 'dias'}`;
}

export function nextSequence(installments: BillingInstallment[]): number {
  return installments.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;
}

export function parseAmountInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let normalized = trimmed.replace(/\s/g, '');
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  }
  normalized = normalized.replace(/[^\d.-]/g, '');

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 100) / 100;
}

export function amountInputValue(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return Number(value).toFixed(2).replace('.', ',');
}

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Tamanho não informado';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isAllowedReceipt(file: File): boolean {
  return (ALLOWED_RECEIPT_TYPES as readonly string[]).includes(file.type);
}

export function storageSafeName(name: string): string {
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return (normalized || 'comprovante').slice(-90);
}

export function errorMessage(error: unknown, fallback: string): string {
  const raw =
    typeof error === 'string'
      ? error
      : (error as { message?: string; details?: string } | null)?.message ??
        (error as { details?: string } | null)?.details ??
        '';

  if (/row-level security|permission denied/i.test(raw)) {
    return 'Você não tem permissão para esta operação.';
  }
  if (/comprovante/i.test(raw)) return raw;
  if (/duplicate key/i.test(raw)) {
    return 'Já existe um registro com estes dados.';
  }
  return fallback;
}

export function countOverdueChargeItems(charges: BillingCharge[]): number {
  return charges.reduce(
    (sum, charge) =>
      sum +
      (charge.installments ?? []).filter(
        (item) => displayInstallmentStatus(item) === 'overdue',
      ).length,
    0,
  );
}

export function sumOverdueCharges(charges: BillingCharge[]): number {
  return charges.reduce(
    (sum, charge) =>
      sum +
      (charge.installments ?? [])
        .filter((item) => displayInstallmentStatus(item) === 'overdue')
        .reduce((partial, item) => partial + Number(item.amount), 0),
    0,
  );
}
