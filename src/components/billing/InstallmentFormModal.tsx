import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, CircleDollarSign, Layers } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { supabase } from '@/lib/supabase';
import {
  amountInputValue,
  errorMessage,
  parseAmountInput,
  todayISO,
} from '@/lib/billing';
import type { BillingInstallment } from '@/types';

interface InstallmentFormModalProps {
  open: boolean;
  chargeId: string;
  installment: BillingInstallment | null;
  nextSequenceNumber: number;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function InstallmentFormModal({
  open,
  chargeId,
  installment,
  nextSequenceNumber,
  onClose,
  onSaved,
}: InstallmentFormModalProps) {
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    if (installment) {
      setAmount(amountInputValue(installment.amount));
      setDueDate(installment.due_date);
      setNotes(installment.notes ?? '');
    } else {
      setAmount('');
      setDueDate(todayISO());
      setNotes('');
    }
  }, [open, installment]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const parsedAmount = parseAmountInput(amount);
    if (parsedAmount === null || parsedAmount <= 0) {
      setError('Informe um valor maior que zero para a parcela.');
      return;
    }
    if (!dueDate) {
      setError('Informe o vencimento da parcela.');
      return;
    }

    setSaving(true);
    try {
      if (installment) {
        const { error: updateError } = await supabase
          .from('billing_installments')
          .update({
            amount: parsedAmount,
            due_date: dueDate,
            notes: notes.trim() || null,
          })
          .eq('id', installment.id);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from('billing_installments').insert({
          charge_id: chargeId,
          sequence: nextSequenceNumber,
          amount: parsedAmount,
          due_date: dueDate,
          notes: notes.trim() || null,
          status: 'pending',
        });
        if (insertError) throw insertError;
      }

      onSaved(installment ? 'Parcela atualizada.' : 'Parcela adicionada.');
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível salvar a parcela.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title={installment ? `Editar parcela ${installment.sequence}` : 'Adicionar parcela'}
      description="O valor e o vencimento desta parcela são independentes das demais."
      icon={Layers}
      accent="purple"
      size="md"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="installment-form" className="btn-primary" disabled={saving}>
            {saving ? 'Salvando...' : 'Salvar parcela'}
          </button>
        </>
      }
    >
      <form id="installment-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="installmentAmount">Valor *</label>
            <div className="relative">
              <CircleDollarSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
              <input
                id="installmentAmount"
                className="input pl-9 font-semibold tabular-nums"
                inputMode="decimal"
                placeholder="0,00"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="installmentDue">Vencimento *</label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-report-500" />
              <input
                id="installmentDue"
                type="date"
                className="input pl-9"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="installmentNotes">Observações</label>
            <textarea
              id="installmentNotes"
              className="input min-h-[80px] resize-y"
              maxLength={600}
              placeholder="Informações específicas desta parcela."
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
        </div>
      </form>
    </Modal>
  );
}
