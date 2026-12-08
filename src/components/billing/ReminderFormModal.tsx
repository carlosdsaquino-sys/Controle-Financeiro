import { useEffect, useState } from 'react';
import { AlertTriangle, BellRing, CalendarDays, CheckCircle2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { supabase } from '@/lib/supabase';
import {
  amountInputValue,
  errorMessage,
  parseAmountInput,
  REMINDER_KIND_META,
  todayISO,
} from '@/lib/billing';
import type { BillingPriority, BillingReminder, BillingReminderKind } from '@/types';

interface ReminderFormModalProps {
  open: boolean;
  reminder: BillingReminder | null;
  userId: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

interface FormState {
  kind: BillingReminderKind;
  title: string;
  client_name: string;
  amount: string;
  due_date: string;
  priority: BillingPriority;
  notes: string;
}

const emptyForm = (): FormState => ({
  kind: 'invoice',
  title: '',
  client_name: '',
  amount: '',
  due_date: todayISO(),
  priority: 'medium',
  notes: '',
});

export default function ReminderFormModal({
  open,
  reminder,
  userId,
  onClose,
  onSaved,
}: ReminderFormModalProps) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (reminder) {
      setForm({
        kind: reminder.kind,
        title: reminder.title,
        client_name: reminder.client_name ?? '',
        amount: amountInputValue(reminder.amount),
        due_date: reminder.due_date ?? '',
        priority: reminder.priority,
        notes: reminder.notes ?? '',
      });
    } else {
      setForm(emptyForm());
    }
  }, [open, reminder]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const title = form.title.trim();
    if (!title) {
      setError('Informe um título para o aviso.');
      return;
    }

    let amount: number | null = null;
    if (form.amount.trim()) {
      amount = parseAmountInput(form.amount);
      if (amount === null || amount < 0) {
        setError('Informe um valor válido ou deixe o campo vazio.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        kind: form.kind,
        title,
        client_name: form.client_name.trim() || null,
        amount,
        due_date: form.due_date || null,
        priority: form.priority,
        notes: form.notes.trim() || null,
        updated_by: userId,
      };

      if (reminder) {
        const { error: updateError } = await supabase
          .from('billing_reminders')
          .update(payload)
          .eq('id', reminder.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase
          .from('billing_reminders')
          .insert({ ...payload, status: 'pending' });
        if (insertError) throw insertError;
      }

      onSaved(reminder ? 'Aviso atualizado com sucesso.' : 'Aviso criado com sucesso.');
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível salvar o aviso.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title={reminder ? 'Editar aviso' : 'Novo aviso'}
      description="Registre uma pendência financeira para acompanhar no painel e nas notificações."
      icon={BellRing}
      accent="blue"
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="reminder-form" className="btn-primary" disabled={saving}>
            {saving ? 'Salvando...' : reminder ? 'Salvar alterações' : 'Criar aviso'}
          </button>
        </>
      }
    >
      <form id="reminder-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="reminderKind">Tipo *</label>
            <select
              id="reminderKind"
              className="input"
              value={form.kind}
              onChange={(event) =>
                setForm({ ...form, kind: event.target.value as BillingReminderKind })
              }
            >
              {Object.entries(REMINDER_KIND_META).map(([value, meta]) => (
                <option key={value} value={value}>{meta.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="reminderPriority">Prioridade *</label>
            <select
              id="reminderPriority"
              className="input"
              value={form.priority}
              onChange={(event) =>
                setForm({ ...form, priority: event.target.value as BillingPriority })
              }
            >
              <option value="high">Alta</option>
              <option value="medium">Média</option>
              <option value="low">Baixa</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="reminderTitle">Título *</label>
            <input
              id="reminderTitle"
              className="input"
              required
              maxLength={200}
              placeholder="Ex.: Emitir NF do cliente Alfa"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="reminderClient">Cliente</label>
            <input
              id="reminderClient"
              className="input"
              maxLength={160}
              placeholder="Nome do cliente"
              value={form.client_name}
              onChange={(event) => setForm({ ...form, client_name: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="reminderAmount">Valor (opcional)</label>
            <input
              id="reminderAmount"
              className="input font-semibold tabular-nums"
              inputMode="decimal"
              placeholder="0,00"
              value={form.amount}
              onChange={(event) => setForm({ ...form, amount: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="reminderDue">Vencimento / ação</label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-report-500" />
              <input
                id="reminderDue"
                type="date"
                className="input pl-9"
                value={form.due_date}
                onChange={(event) => setForm({ ...form, due_date: event.target.value })}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="reminderNotes">Observações</label>
            <textarea
              id="reminderNotes"
              className="input min-h-[96px] resize-y"
              maxLength={800}
              placeholder="Detalhes, combinados ou próximos passos."
              value={form.notes}
              onChange={(event) => setForm({ ...form, notes: event.target.value })}
            />
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-info-200/70 bg-info-50/60 px-3.5 py-3 text-xs leading-relaxed text-info-700 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-ink-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          O aviso concluído deixa de gerar alertas. O histórico permanece disponível.
        </div>
      </form>
    </Modal>
  );
}
