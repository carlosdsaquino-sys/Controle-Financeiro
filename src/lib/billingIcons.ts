import {
  BellRing,
  FileText,
  Receipt,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { BillingReminderKind } from '@/types';

export const REMINDER_KIND_ICON: Record<BillingReminderKind, LucideIcon> = {
  invoice: FileText,
  boleto: Receipt,
  collect: Users,
  other: BellRing,
};

export const REMINDER_KIND_TONE: Record<BillingReminderKind, string> = {
  invoice:
    'bg-info-50 text-info-700 dark:bg-primary-500/10 dark:text-ink-200',
  boleto:
    'bg-report-50 text-report-700 dark:bg-primary-500/15 dark:text-ink-200',
  collect:
    'bg-expense-50 text-expense-700 dark:bg-primary-500/10 dark:text-ink-200',
  other:
    'bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300',
};
