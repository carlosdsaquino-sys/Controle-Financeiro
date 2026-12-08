import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Paperclip,
  ReceiptText,
  Trash2,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import {
  errorMessage,
  formatBytes,
  isAllowedReceipt,
  MAX_RECEIPT_BYTES,
  storageSafeName,
  todayISO,
} from '@/lib/billing';
import type { BillingInstallment } from '@/types';

interface PaymentModalProps {
  open: boolean;
  installment: BillingInstallment | null;
  userId: string | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function PaymentModal({
  open,
  installment,
  userId,
  onClose,
  onSaved,
}: PaymentModalProps) {
  const [paidAt, setPaidAt] = useState(todayISO());
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const existingReceipts = installment?.receipts?.length ?? 0;

  useEffect(() => {
    if (!open) return;
    setPaidAt(todayISO());
    setFiles([]);
    setError(null);
    setSaving(false);
    if (inputRef.current) inputRef.current.value = '';
  }, [open, installment?.id]);

  function handleFiles(selected: FileList | null) {
    if (!selected) return;
    setError(null);
    const next: File[] = [];
    for (const file of Array.from(selected)) {
      if (!isAllowedReceipt(file)) {
        setError('Anexe apenas arquivos PDF, JPG ou PNG.');
        continue;
      }
      if (file.size > MAX_RECEIPT_BYTES) {
        setError(`O arquivo ${file.name} excede o limite de 10 MB.`);
        continue;
      }
      next.push(file);
    }
    setFiles((current) => [...current, ...next]);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!installment) return;
    setError(null);

    if (existingReceipts === 0 && files.length === 0) {
      setError('Anexe ao menos um comprovante para registrar o pagamento.');
      return;
    }
    if (!paidAt) {
      setError('Informe a data do pagamento.');
      return;
    }

    setSaving(true);
    // Controla arquivos/registros criados NESTA tentativa para desfazer em caso de falha.
    const createdReceiptIds: string[] = [];
    const createdStoragePaths: string[] = [];
    let installmentUpdated = false;
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const path = `${userId ?? 'usuario'}/${installment.id}/${Date.now()}-${index}-${storageSafeName(file.name)}`;
        const { error: uploadError } = await supabase.storage
          .from('billing-receipts')
          .upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) throw uploadError;
        createdStoragePaths.push(path);

        const { data: insertedReceipt, error: insertError } = await supabase
          .from('billing_receipts')
          .insert({
            installment_id: installment.id,
            storage_path: path,
            file_name: file.name,
            file_size: file.size,
            mime_type: file.type,
            uploaded_by: userId,
          })
          .select('id')
          .single();
        if (insertError) {
          await supabase.storage.from('billing-receipts').remove([path]);
          createdStoragePaths.pop();
          throw insertError;
        }
        if (insertedReceipt?.id) createdReceiptIds.push(insertedReceipt.id);
      }

      const { error: updateError } = await supabase
        .from('billing_installments')
        .update({ status: 'paid', paid_at: paidAt, paid_by: userId })
        .eq('id', installment.id);
      if (updateError) throw updateError;
      installmentUpdated = true;

      onSaved(`Pagamento da parcela ${installment.sequence} registrado.`);
      onClose();
    } catch (err) {
      // Rollback somente do que ESTA tentativa criou; comprovantes anteriores
      // permanecem intactos. Se a parcela já foi atualizada, o pagamento é
      // válido e não desfazemos os comprovantes para não deixá-la paga sem anexo.
      let rollbackFailed = false;
      if (!installmentUpdated) {
        if (createdReceiptIds.length > 0) {
          try {
            const { error: rollbackReceiptsError } = await supabase
              .from('billing_receipts')
              .delete()
              .in('id', createdReceiptIds);
            if (rollbackReceiptsError) rollbackFailed = true;
          } catch {
            rollbackFailed = true;
          }
        }
        if (createdStoragePaths.length > 0) {
          try {
            const { error: rollbackStorageError } = await supabase.storage
              .from('billing-receipts')
              .remove(createdStoragePaths);
            if (rollbackStorageError) rollbackFailed = true;
          } catch {
            rollbackFailed = true;
          }
        }
      }
      const baseMessage = errorMessage(err, 'Não foi possível registrar o pagamento.');
      setError(
        rollbackFailed
          ? `${baseMessage} Não foi possível remover todos os comprovantes desta tentativa; verifique os anexos da parcela antes de tentar novamente.`
          : baseMessage,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      closable={!saving}
      title={installment ? `Registrar pagamento — parcela ${installment.sequence}` : 'Registrar pagamento'}
      description="A parcela só pode ser marcada como paga com ao menos um comprovante anexado."
      icon={ReceiptText}
      accent="green"
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="payment-form" className="btn-primary" disabled={saving}>
            {saving ? 'Registrando...' : 'Registrar pagamento'}
          </button>
        </>
      }
    >
      <form id="payment-form" onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="paymentDate">Data do pagamento *</label>
            <div className="relative">
              <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
              <input
                id="paymentDate"
                type="date"
                className="input pl-9"
                value={paidAt}
                onChange={(event) => setPaidAt(event.target.value)}
              />
            </div>
          </div>
          <div className="flex items-end">
            <div className="w-full rounded-xl border border-ink-200/70 bg-ink-50/60 px-3.5 py-2.5 text-xs text-ink-500 dark:border-line dark:bg-ink-800 dark:text-ink-400">
              <p className="font-semibold text-ink-700 dark:text-ink-200">
                {existingReceipts > 0
                  ? `${existingReceipts} comprovante(s) já anexado(s)`
                  : 'Nenhum comprovante anexado'}
              </p>
              <p>O usuário responsável será registrado automaticamente.</p>
            </div>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="paymentFiles">
            Comprovantes {existingReceipts === 0 ? '*' : '(adicionais)'}
          </label>
          <div className="rounded-xl border-2 border-dashed border-ink-200 bg-ink-50/60 p-3 transition hover:border-primary-300 dark:border-line dark:bg-ink-800">
            <input
              id="paymentFiles"
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,image/jpeg,image/png"
              className="input border-0 bg-transparent shadow-none file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-primary-700 hover:file:bg-primary-100 dark:file:bg-primary-500/15 dark:file:text-primary-300"
              onChange={(event) => handleFiles(event.target.files)}
            />
            <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-400">
              <Paperclip className="h-3.5 w-3.5" /> PDF, JPG ou PNG — até 10 MB por arquivo.
            </p>
          </div>

          {files.length > 0 && (
            <ul className="mt-3 space-y-2">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${file.lastModified}-${index}`}
                  className="flex items-center gap-2 rounded-lg border border-ink-200/70 px-3 py-2 text-xs dark:border-line"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-positive-600" />
                  <span className="min-w-0 flex-1 truncate font-medium text-ink-700 dark:text-ink-200">
                    {file.name}
                  </span>
                  <span className="shrink-0 text-ink-400">{formatBytes(file.size)}</span>
                  <button
                    type="button"
                    className="icon-btn h-7 w-7 shrink-0 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10"
                    onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                    title="Remover da seleção"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-positive-200/70 bg-positive-50/60 px-3.5 py-3 text-xs leading-relaxed text-positive-700 dark:border-positive-500/20 dark:bg-positive-500/10 dark:text-positive-300">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {installment
            ? `Parcela com vencimento em ${formatDate(installment.due_date)}. Após o pagamento, a cobrança e o saldo são recalculados automaticamente.`
            : 'Após o pagamento, a cobrança e o saldo são recalculados automaticamente.'}
        </div>
      </form>
    </Modal>
  );
}
