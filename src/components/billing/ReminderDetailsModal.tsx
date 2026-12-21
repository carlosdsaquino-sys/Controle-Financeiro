import { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  CircleDollarSign,
  Pencil,
  Repeat2,
  RotateCcw,
  Trash2,
  UserRound,
  CheckCircle2,
  type LucideIcon,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import {
  dueDateHint,
  errorMessage,
  nextMonthlyDate,
  REMINDER_KIND_META,
  todayISO,
} from '@/lib/billing';
import {
  PriorityBadge,
  RecurrenceBadge,
  ReminderKindBadge,
} from '@/components/billing/BillingBadges';
import type { BillingReminder } from '@/types';

interface ReminderDetailsModalProps {
  open: boolean;
  reminder: BillingReminder | null;
  profileNames: Record<string, string>;
  canManage: boolean;
  userId: string | null;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: (message: string) => void;
}

export default function ReminderDetailsModal({
  open,
  reminder,
  profileNames,
  canManage,
  userId,
  onClose,
  onEdit,
  onDelete,
  onChanged,
}: ReminderDetailsModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!reminder) return null;

  const isDone = reminder.status === 'done';
  const overdue =
    !isDone && !!reminder.due_date && reminder.due_date < todayISO();
  const creator = reminder.created_by ? profileNames[reminder.created_by] : null;
  const completedBy = reminder.completed_by ? profileNames[reminder.completed_by] : null;
  const kind = REMINDER_KIND_META[reminder.kind];
  const nextDueDate =
    reminder.recurrence_enabled && reminder.due_date && reminder.recurrence_day
      ? nextMonthlyDate(reminder.due_date, reminder.recurrence_day)
      : null;

  async function handleToggleStatus() {
    if (!reminder) return;
    setBusy(true);
    setError(null);
    try {
      const nextStatus = isDone ? 'pending' : 'done';

      if (nextStatus === 'done' && reminder.recurrence_enabled) {
        const { error: rpcError } = await supabase.rpc('billing_set_reminder_status', {
          p_reminder_id: reminder.id,
          p_status: nextStatus,
        });
        if (rpcError) throw rpcError;
        onChanged('Aviso concluído. A próxima ocorrência mensal foi criada.');
        return;
      }

      const { error: updateError } = await supabase
        .from('billing_reminders')
        .update({ status: nextStatus, updated_by: userId })
        .eq('id', reminder.id);
      if (updateError) throw updateError;
      onChanged(isDone ? 'Aviso reaberto.' : 'Aviso concluído. Ele não gerará mais alertas.');
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível atualizar o aviso.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!busy}
      title={reminder.title}
      description={kind.description}
      icon={BellRing}
      accent={overdue ? 'red' : 'blue'}
      size="lg"
      footer={
        <>
          {canManage && (
            <button
              type="button"
              className="btn-danger mr-auto"
              onClick={onDelete}
              disabled={busy}
            >
              <Trash2 className="h-4 w-4" /> Excluir
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Fechar
          </button>
          {canManage && (
            <>
              <button type="button" className="btn-secondary" onClick={onEdit} disabled={busy}>
                <Pencil className="h-4 w-4" /> Editar
              </button>
              <button
                type="button"
                className={isDone ? 'btn-secondary' : 'btn-primary'}
                onClick={() => void handleToggleStatus()}
                disabled={busy}
              >
                {isDone ? (
                  <>
                    <RotateCcw className="h-4 w-4" /> Reabrir
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Concluir
                  </>
                )}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <ReminderKindBadge kind={reminder.kind} />
          <PriorityBadge priority={reminder.priority} />
          {reminder.recurrence_enabled && (
            <RecurrenceBadge day={reminder.recurrence_day} />
          )}
          <span
            className={`tag ${
              isDone
                ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                : overdue
                  ? 'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300'
                  : 'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300'
            }`}
          >
            {isDone ? 'Concluído' : overdue ? 'Vencido' : 'Pendente'}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <InfoTile
            icon={UserRound}
            label="Cliente"
            value={reminder.client_name || 'Não informado'}
          />
          <InfoTile
            icon={CircleDollarSign}
            label="Valor"
            value={reminder.amount !== null ? formatCurrency(Number(reminder.amount)) : 'Não informado'}
          />
          <InfoTile
            icon={CalendarDays}
            label="Vencimento / ação"
            value={reminder.due_date ? formatDate(reminder.due_date) : 'Sem data'}
            hint={reminder.due_date ? dueDateHint(reminder.due_date) : undefined}
            tone={overdue ? 'danger' : undefined}
          />
          <InfoTile
            icon={CheckCircle2}
            label="Situação"
            value={isDone ? 'Concluído' : overdue ? 'Em atraso' : 'Pendente'}
            hint={
              isDone && reminder.completed_at
                ? `Concluído em ${formatDateTime(reminder.completed_at)}`
                : undefined
            }
          />
          {reminder.recurrence_enabled && (
            <InfoTile
              icon={Repeat2}
              label="Recorrência"
              value={`Todo dia ${reminder.recurrence_day ?? '—'}`}
              hint={
                nextDueDate
                  ? `Próxima ocorrência: ${formatDate(nextDueDate)}`
                  : undefined
              }
            />
          )}
        </div>

        {reminder.notes && (
          <div>
            <p className="label mb-2">Observações</p>
            <p className="whitespace-pre-wrap rounded-xl border border-ink-200/70 bg-ink-50/60 px-4 py-3 text-sm leading-relaxed text-ink-600 dark:border-line dark:bg-ink-800 dark:text-ink-300">
              {reminder.notes}
            </p>
          </div>
        )}

        <div className="rounded-xl border border-ink-200/70 px-4 py-3 text-xs text-ink-500 dark:border-line dark:text-ink-400">
          <div className="flex flex-wrap gap-x-6 gap-y-1.5">
            <span>Criado em {formatDateTime(reminder.created_at)}</span>
            {creator && <span>por {creator}</span>}
            {isDone && reminder.completed_at && (
              <span>Concluído em {formatDateTime(reminder.completed_at)}</span>
            )}
            {isDone && completedBy && <span>por {completedBy}</span>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

interface InfoTileProps {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: 'danger';
}

function InfoTile({ icon: Icon, label, value, hint, tone }: InfoTileProps) {
  return (
    <div className="rounded-xl border border-ink-200/70 bg-white px-4 py-3 dark:border-line dark:bg-ink-800">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1.5 truncate text-sm font-semibold text-ink-800 dark:text-ink-100">
        {value}
      </p>
      {hint && (
        <p
          className={`mt-0.5 text-[11px] ${
            tone === 'danger'
              ? 'font-semibold text-danger-600 dark:text-danger-300'
              : 'text-ink-400 dark:text-ink-500'
          }`}
        >
          {hint}
        </p>
      )}
    </div>
  );
}
