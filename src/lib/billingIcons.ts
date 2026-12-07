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
    'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300',
  boleto:
    'bg-report-50 text-report-700 dark:bg-report-500/10 dark:text-report-300',
  collect:
    'bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300',
  other:
    'bg-ink-100 text-ink-600 dark:bg-white/[0.06] dark:text-ink-300',
};
