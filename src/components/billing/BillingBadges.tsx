import {
  CHARGE_STATUS_META,
  INSTALLMENT_STATUS_META,
  PRIORITY_META,
  REMINDER_KIND_META,
  type ChargeDisplayStatus,
  type DisplayInstallmentStatus,
} from '@/lib/billing';
import { REMINDER_KIND_ICON, REMINDER_KIND_TONE } from '@/lib/billingIcons';
import { Repeat2 } from 'lucide-react';
import type { BillingPriority, BillingReminderKind } from '@/types';

export function PriorityBadge({ priority }: { priority: BillingPriority }) {
  const meta = PRIORITY_META[priority];
  return (
    <span className={`tag ${meta.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function ReminderKindBadge({ kind }: { kind: BillingReminderKind }) {
  const meta = REMINDER_KIND_META[kind];
  const Icon = REMINDER_KIND_ICON[kind];
  return (
    <span className={`tag ${REMINDER_KIND_TONE[kind]}`}>
      <Icon className="h-3.5 w-3.5" />
      {meta.short}
    </span>
  );
}

export function RecurrenceBadge({
  day,
  compact = false,
}: {
  day: number | null;
  compact?: boolean;
}) {
  return (
    <span
      className="tag bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-primary-300"
      title="Aviso recorrente: gerado novamente todos os meses"
    >
      <Repeat2 className="h-3.5 w-3.5" />
      {compact ? 'Mensal' : `Mensal · dia ${day ?? '—'}`}
    </span>
  );
}

export function InstallmentStatusBadge({
  status,
}: {
  status: DisplayInstallmentStatus;
}) {
  const meta = INSTALLMENT_STATUS_META[status];
  return (
    <span className={`tag ${meta.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

export function ChargeStatusBadge({ status }: { status: ChargeDisplayStatus }) {
  const meta = CHARGE_STATUS_META[status];
  return (
    <span className={`tag ${meta.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}
