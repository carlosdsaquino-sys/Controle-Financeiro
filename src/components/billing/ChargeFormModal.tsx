import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CircleDollarSign,
  Layers,
  Plus,
  ReceiptText,
  Trash2,
  Wand2,
} from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { supabase } from '@/lib/supabase';
import { formatCurrency } from '@/lib/format';
import {
  addMonths,
  amountInputValue,
  errorMessage,
  parseAmountInput,
  todayISO,
} from '@/lib/billing';
import type { BillingCharge, BillingPriority } from '@/types';

interface ChargeFormModalProps {
  open: boolean;
  charge: BillingCharge | null;
  userId: string | null;
  onClose: () => void;
  onSaved: (message: string, chargeId: string) => void;
}

interface ChargeMetadata {
  client_name: string;
  client_document: string;
  client_contact: string;
  description: string;
  priority: BillingPriority;
  notes: string;
}

interface DraftRow {
  key: string;
  amount: string;
  due_date: string;
}

function newKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function emptyMetadata(): ChargeMetadata {
  return {
    client_name: '',
    client_document: '',
    client_contact: '',
    description: '',
    priority: 'medium',
    notes: '',
  };
}

export default function ChargeFormModal({
  open,
  charge,
  userId,
  onClose,
  onSaved,
}: ChargeFormModalProps) {
  const [metadata, setMetadata] = useState<ChargeMetadata>(emptyMetadata);
  const [quantity, setQuantity] = useState(1);
  const [firstDue, setFirstDue] = useState(todayISO());
  const [referenceTotal, setReferenceTotal] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([
    { key: newKey(), amount: '', due_date: todayISO() },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);

    if (charge) {
      setMetadata({
        client_name: charge.client_name,
        client_document: charge.client_document ?? '',
        client_contact: charge.client_contact ?? '',
        description: charge.description,
        priority: charge.priority,
        notes: charge.notes ?? '',
      });
      setQuantity(charge.installments?.length ?? 0);
      setFirstDue(charge.installments?.[0]?.due_date ?? todayISO());
      setReferenceTotal('');
      setRows([]);
    } else {
      const today = todayISO();
      setMetadata(emptyMetadata());
      setQuantity(1);
      setFirstDue(today);
      setReferenceTotal('');
      setRows([{ key: newKey(), amount: '', due_date: today }]);
    }
  }, [open, charge]);

  function updateRow(index: number, patch: Partial<DraftRow>) {
    setRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  function changeQuantity(rawValue: string) {
    const parsed = Number(rawValue);
    const nextQuantity = Number.isFinite(parsed)
      ? Math.max(1, Math.min(120, Math.floor(parsed)))
      : 1;
    setQuantity(nextQuantity);
    setRows((current) => {
      const next = [...current];
      while (next.length < nextQuantity) {
        next.push({
          key: newKey(),
          amount: '',
          due_date: addMonths(firstDue, next.length),
        });
      }
      return next.slice(0, nextQuantity);
    });
  }

  function changeFirstDue(value: string) {
    setFirstDue(value);
    setRows((current) =>
      current.map((row, index) => ({
        ...row,
        due_date: addMonths(value, index),
      })),
    );
  }

  function addRow() {
    if (rows.length >= 120) return;
    const nextQuantity = rows.length + 1;
    setQuantity(nextQuantity);
    setRows((current) => [
      ...current,
      {
        key: newKey(),
        amount: '',
        due_date: addMonths(firstDue, current.length),
      },
    ]);
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
    setQuantity((current) => Math.max(1, current - 1));
  }

  function distributeTotal() {
    const total = parseAmountInput(referenceTotal);
    if (total === null || total <= 0) {
      setError('Informe um valor total maior que zero para distribuir.');
      return;
    }
    if (rows.length === 0) return;

    setError(null);
    const totalCents = Math.round(total * 100);
    const baseCents = Math.floor(totalCents / rows.length);
    const remainder = totalCents - baseCents * rows.length;

    setRows((current) =>
      current.map((row, index) => ({
        ...row,
        amount: amountInputValue(
          (baseCents + (index === current.length - 1 ? remainder : 0)) / 100,
        ),
      })),
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const clientName = metadata.client_name.trim();
    const description = metadata.description.trim();
    if (!clientName) {
      setError('Informe o cliente da cobrança.');
      return;
    }
    if (!description) {
      setError('Informe uma descrição para a cobrança.');
      return;
    }

    if (charge) {
      setSaving(true);
      try {
        const { error: updateError } = await supabase
          .from('billing_charges')
          .update({
            client_name: clientName,
            client_document: metadata.client_document.trim() || null,
            client_contact: metadata.client_contact.trim() || null,
            description,
            priority: metadata.priority,
            notes: metadata.notes.trim() || null,
            updated_by: userId,
          })
          .eq('id', charge.id);
        if (updateError) throw updateError;
        onSaved('Cobrança atualizada com sucesso.', charge.id);
        onClose();
      } catch (err) {
        setError(errorMessage(err, 'Não foi possível atualizar a cobrança.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (rows.length === 0) {
      setError('Adicione ao menos uma parcela.');
      return;
    }

    const installments: Array<{ amount: number; due_date: string }> = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const amount = parseAmountInput(row.amount);
      if (amount === null || amount <= 0) {
        setError(`Informe um valor maior que zero para a parcela ${index + 1}.`);
        return;
      }
      if (!row.due_date) {
        setError(`Informe o vencimento da parcela ${index + 1}.`);
        return;
      }
      installments.push({ amount, due_date: row.due_date });
    }

    setSaving(true);
    try {
      const { data, error: createError } = await supabase.rpc('billing_create_charge', {
        p_client_name: clientName,
        p_client_document: metadata.client_document.trim() || null,
        p_client_contact: metadata.client_contact.trim() || null,
        p_description: description,
        p_notes: metadata.notes.trim() || null,
        p_priority: metadata.priority,
        p_installments: installments,
      });
      if (createError) throw createError;

      const createdId = typeof data === 'string' ? data : '';
      onSaved('Cobrança criada com sucesso.', createdId);
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível criar a cobrança.'));
    } finally {
      setSaving(false);
    }
  }

  const rowsTotal = rows.reduce(
    (sum, row) => sum + (parseAmountInput(row.amount) ?? 0),
    0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title={charge ? 'Editar cobrança' : 'Nova cobrança'}
      description={
        charge
          ? 'Atualize os dados gerais. As parcelas são editadas nos detalhes da cobrança.'
          : 'Defina o cliente, a descrição e as parcelas com valores e vencimentos individuais.'
      }
      icon={ReceiptText}
      accent="purple"
      size="xl"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="charge-form" className="btn-primary" disabled={saving}>
            {saving ? 'Salvando...' : charge ? 'Salvar alterações' : 'Criar cobrança'}
          </button>
        </>
      }
    >
      <form id="charge-form" onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="chargeClient">Cliente *</label>
            <input
              id="chargeClient"
              className="input"
              required
              maxLength={160}
              placeholder="Nome do cliente"
              value={metadata.client_name}
              onChange={(event) =>
                setMetadata({ ...metadata, client_name: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="chargeDocument">CPF / CNPJ</label>
            <input
              id="chargeDocument"
              className="input"
              maxLength={40}
              placeholder="Documento (opcional)"
              value={metadata.client_document}
              onChange={(event) =>
                setMetadata({ ...metadata, client_document: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="chargeContact">Contato</label>
            <input
              id="chargeContact"
              className="input"
              maxLength={120}
              placeholder="Telefone, e-mail ou outro contato"
              value={metadata.client_contact}
              onChange={(event) =>
                setMetadata({ ...metadata, client_contact: event.target.value })
              }
            />
          </div>
          <div>
            <label className="label" htmlFor="chargePriority">Prioridade *</label>
            <Select
              id="chargePriority"
              className="input"
              value={metadata.priority}
              onChange={(event) =>
                setMetadata({
                  ...metadata,
                  priority: event.target.value as BillingPriority,
                })
              }
            >
              <option value="high">Alta</option>
              <option value="medium">Média</option>
              <option value="low">Baixa</option>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="chargeDescription">Descrição *</label>
            <input
              id="chargeDescription"
              className="input"
              required
              maxLength={300}
              placeholder="Ex.: Projeto de implantação — contrato 2026"
              value={metadata.description}
              onChange={(event) =>
                setMetadata({ ...metadata, description: event.target.value })
              }
            />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="chargeNotes">Observações</label>
            <textarea
              id="chargeNotes"
              className="input min-h-[80px] resize-y"
              maxLength={1200}
              placeholder="Condições, combinados ou informações de apoio."
              value={metadata.notes}
              onChange={(event) => setMetadata({ ...metadata, notes: event.target.value })}
            />
          </div>
        </div>

        {charge ? (
          <div className="flex items-start gap-2 rounded-xl border border-report-200/70 bg-report-50/60 px-3.5 py-3 text-xs leading-relaxed text-report-700 dark:border-primary-500/30 dark:bg-primary-500/10 dark:text-ink-200">
            <Layers className="mt-0.5 h-4 w-4 shrink-0" />
            Esta cobrança possui {charge.installments?.length ?? 0} parcela(s). Abra os
            detalhes para alterar valores, vencimentos, pagamentos e comprovantes.
          </div>
        ) : (
          <section className="rounded-2xl border border-ink-200/70 bg-ink-50/40 p-4 dark:border-line dark:bg-ink-800 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="section-label">
                  <Layers className="h-3.5 w-3.5" /> Parcelamento
                </p>
                <p className="mt-1 text-xs text-ink-400 dark:text-ink-500">
                  A quantidade é livre. Cada parcela pode ter valor e vencimento próprios.
                </p>
              </div>
              <span className="tag bg-report-50 text-report-700 dark:bg-primary-500/10 dark:text-ink-200">
                Total: {formatCurrency(rowsTotal)}
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label" htmlFor="chargeQuantity">Quantidade *</label>
                <input
                  id="chargeQuantity"
                  type="number"
                  min={1}
                  max={120}
                  className="input tabular-nums"
                  value={quantity}
                  onChange={(event) => changeQuantity(event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="chargeFirstDue">Primeiro vencimento</label>
                <DatePicker
                  id="chargeFirstDue"
                  value={firstDue}
                  onChange={(event) => changeFirstDue(event.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="chargeReference">Valor total (referência)</label>
                <input
                  id="chargeReference"
                  className="input font-semibold tabular-nums"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={referenceTotal}
                  onChange={(event) => setReferenceTotal(event.target.value)}
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  className="btn-secondary w-full"
                  onClick={distributeTotal}
                  disabled={rows.length === 0}
                >
                  <Wand2 className="h-4 w-4" /> Distribuir
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {rows.map((row, index) => (
                <div
                  key={row.key}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-ink-200/70 bg-white p-2.5 dark:border-line dark:bg-ink-800 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end"
                >
                  <div className="flex items-center justify-between gap-2 sm:block">
                    <span className="grid h-9 min-w-9 place-items-center rounded-lg bg-report-50 px-2 text-[11px] font-bold text-report-700 dark:bg-primary-500/10 dark:text-ink-200">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      className="icon-btn hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10 sm:hidden"
                      onClick={() => removeRow(index)}
                      disabled={rows.length <= 1}
                      title="Remover parcela"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div>
                    <label className="label mb-1 text-[10px]" htmlFor={`installmentAmount-${row.key}`}>
                      Valor *
                    </label>
                    <div className="relative">
                      <CircleDollarSign className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-positive-600" />
                      <input
                        id={`installmentAmount-${row.key}`}
                        className="input py-2 pl-8 text-sm font-semibold tabular-nums"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={row.amount}
                        onChange={(event) => updateRow(index, { amount: event.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label mb-1 text-[10px]" htmlFor={`installmentDue-${row.key}`}>
                      Vencimento *
                    </label>
                    <DatePicker
                      id={`installmentDue-${row.key}`}
                      className="py-2 text-sm"
                      iconClassName="text-report-500"
                      value={row.due_date}
                      onChange={(event) => updateRow(index, { due_date: event.target.value })}
                    />
                  </div>
                  <button
                    type="button"
                    className="icon-btn hidden hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10 sm:inline-flex"
                    onClick={() => removeRow(index)}
                    disabled={rows.length <= 1}
                    title="Remover parcela"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn-secondary mt-3 w-full justify-center"
              onClick={addRow}
              disabled={rows.length >= 120}
            >
              <Plus className="h-4 w-4" /> Adicionar parcela
            </button>
          </section>
        )}
      </form>
    </Modal>
  );
}
