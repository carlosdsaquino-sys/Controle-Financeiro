import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  Download,
  Eye,
  FileText,
  Layers,
  Paperclip,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import ConfirmDialog from '@/components/billing/ConfirmDialog';
import InstallmentFormModal from '@/components/billing/InstallmentFormModal';
import PaymentModal from '@/components/billing/PaymentModal';
import {
  ChargeStatusBadge,
  InstallmentStatusBadge,
  PriorityBadge,
} from '@/components/billing/BillingBadges';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import {
  displayInstallmentStatus,
  dueDateHint,
  errorMessage,
  formatBytes,
  getChargeStatus,
  getChargeTotals,
  isAllowedReceipt,
  MAX_RECEIPT_BYTES,
  nextSequence,
  storageSafeName,
} from '@/lib/billing';
import type { BillingCharge, BillingInstallment, BillingReceipt } from '@/types';

interface ChargeDetailsModalProps {
  open: boolean;
  charge: BillingCharge | null;
  profileNames: Record<string, string>;
  canManage: boolean;
  userId: string | null;
  highlightInstallmentId?: string | null;
  onClose: () => void;
  onChanged: (message: string) => Promise<void> | void;
  onEditCharge: () => void;
  onDeleteCharge: () => void;
}

type ConfirmState =
  | { kind: 'receipt'; receipt: BillingReceipt }
  | { kind: 'installment'; installment: BillingInstallment }
  | { kind: 'reopen'; installment: BillingInstallment };

type FileAction =
  | { type: 'attach'; installmentId: string }
  | { type: 'replace'; installmentId: string; receipt: BillingReceipt };

export default function ChargeDetailsModal({
  open,
  charge,
  profileNames,
  canManage,
  userId,
  highlightInstallmentId,
  onClose,
  onChanged,
  onEditCharge,
  onDeleteCharge,
}: ChargeDetailsModalProps) {
  const [installmentEditor, setInstallmentEditor] = useState<{
    open: boolean;
    installment: BillingInstallment | null;
  }>({ open: false, installment: null });
  const [paymentInstallment, setPaymentInstallment] = useState<BillingInstallment | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [fileAction, setFileAction] = useState<FileAction | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
      setConfirm(null);
      setFileAction(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !highlightInstallmentId) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById(`billing-installment-${highlightInstallmentId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 240);
    return () => window.clearTimeout(timer);
  }, [open, highlightInstallmentId, charge?.id]);

  if (!charge) return null;

  const installments = [...(charge.installments ?? [])].sort(
    (a, b) => a.sequence - b.sequence,
  );
  const totals = getChargeTotals(charge);
  const status = getChargeStatus(charge);
  const creator = charge.created_by ? profileNames[charge.created_by] : null;

  function requestFileInput(action: FileAction) {
    setError(null);
    setFileAction(action);
    window.setTimeout(() => fileInputRef.current?.click(), 20);
  }

  async function uploadReceipt(installmentId: string, file: File) {
    const path = `${userId ?? 'usuario'}/${installmentId}/${Date.now()}-${storageSafeName(file.name)}`;
    const { error: uploadError } = await supabase.storage
      .from('billing-receipts')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;

    const { error: insertError } = await supabase.from('billing_receipts').insert({
      installment_id: installmentId,
      storage_path: path,
      file_name: file.name,
      file_size: file.size,
      mime_type: file.type,
      uploaded_by: userId,
    });

    if (insertError) {
      await supabase.storage.from('billing-receipts').remove([path]);
      throw insertError;
    }
  }

  async function handleSelectedFiles(selected: FileList | null) {
    if (!selected || selected.length === 0 || !fileAction) return;
    const files = Array.from(selected);
    if (fileInputRef.current) fileInputRef.current.value = '';

    for (const file of files) {
      if (!isAllowedReceipt(file)) {
        setError('Anexe apenas arquivos PDF, JPG ou PNG.');
        setFileAction(null);
        return;
      }
      if (file.size > MAX_RECEIPT_BYTES) {
        setError(`O arquivo ${file.name} excede o limite de 10 MB.`);
        setFileAction(null);
        return;
      }
    }

    setBusyKey('upload');
    setError(null);
    try {
      if (fileAction.type === 'replace') {
        await uploadReceipt(fileAction.installmentId, files[0]);
        const { error: deleteError } = await supabase
          .from('billing_receipts')
          .delete()
          .eq('id', fileAction.receipt.id);
        if (deleteError) throw deleteError;
        await supabase.storage
          .from('billing-receipts')
          .remove([fileAction.receipt.storage_path]);
        await onChanged('Comprovante substituído.');
      } else {
        for (const file of files) {
          await uploadReceipt(fileAction.installmentId, file);
        }
        await onChanged(`${files.length} comprovante(s) anexado(s).`);
      }
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível enviar o comprovante.'));
    } finally {
      setBusyKey(null);
      setFileAction(null);
    }
  }

  async function openReceipt(receipt: BillingReceipt, download = false) {
    setError(null);
    setBusyKey(`view-${receipt.id}`);
    try {
      const { data, error: urlError } = await supabase.storage
        .from('billing-receipts')
        .createSignedUrl(
          receipt.storage_path,
          3600,
          download ? { download: receipt.file_name } : undefined,
        );
      if (urlError || !data?.signedUrl) throw urlError ?? new Error('URL indisponível.');
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível abrir o comprovante.'));
    } finally {
      setBusyKey(null);
    }
  }

  async function performConfirm() {
    if (!confirm) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (confirm.kind === 'receipt') {
        const { error: deleteError } = await supabase
          .from('billing_receipts')
          .delete()
          .eq('id', confirm.receipt.id);
        if (deleteError) throw deleteError;
        await supabase.storage
          .from('billing-receipts')
          .remove([confirm.receipt.storage_path]);
        await onChanged('Comprovante removido.');
      } else if (confirm.kind === 'installment') {
        const { data: receiptRows } = await supabase
          .from('billing_receipts')
          .select('storage_path')
          .eq('installment_id', confirm.installment.id);

        const { error: deleteError } = await supabase
          .from('billing_installments')
          .delete()
          .eq('id', confirm.installment.id);
        if (deleteError) throw deleteError;

        const paths = (receiptRows ?? [])
          .map((row) => (row as { storage_path?: string }).storage_path)
          .filter((path): path is string => Boolean(path));
        if (paths.length > 0) {
          await supabase.storage.from('billing-receipts').remove(paths);
        }
        await onChanged(`Parcela ${confirm.installment.sequence} excluída.`);
      } else {
        const { error: updateError } = await supabase
          .from('billing_installments')
          .update({ status: 'pending', paid_at: null, paid_by: null })
          .eq('id', confirm.installment.id);
        if (updateError) throw updateError;
        await onChanged(`Parcela ${confirm.installment.sequence} reaberta.`);
      }
      setConfirm(null);
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível concluir a operação.'));
    } finally {
      setConfirmBusy(false);
    }
  }

  const confirmContent = (() => {
    if (!confirm) return null;
    if (confirm.kind === 'receipt') {
      return {
        title: 'Remover comprovante',
        description: (
          <>
            Remover <strong className="text-ink-700 dark:text-ink-200">{confirm.receipt.file_name}</strong>?
            O arquivo será apagado do armazenamento privado. Parcelas pagas exigem ao menos
            um comprovante.
          </>
        ),
        confirmLabel: 'Remover',
      };
    }
    if (confirm.kind === 'installment') {
      return {
        title: `Excluir parcela ${confirm.installment.sequence}`,
        description: (
          <>
            A parcela, seus comprovantes e os arquivos vinculados serão removidos. As
            demais parcelas e seus comprovantes não serão alterados.
          </>
        ),
        confirmLabel: 'Excluir parcela',
      };
    }
    return {
      title: `Reabrir parcela ${confirm.installment.sequence}`,
      description:
        'A parcela voltará para pendente e deixará de contar como valor recebido. Os comprovantes serão preservados.',
      confirmLabel: 'Reabrir parcela',
    };
  })();

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={charge.client_name}
        description={charge.description}
        icon={ReceiptText}
        accent={status === 'overdue' ? 'red' : status === 'paid' ? 'green' : 'purple'}
        size="xl"
        footer={
          <>
            {canManage && (
              <button type="button" className="btn-danger mr-auto" onClick={onDeleteCharge}>
                <Trash2 className="h-4 w-4" /> Excluir cobrança
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onClose}>
              Fechar
            </button>
            {canManage && (
              <button type="button" className="btn-primary" onClick={onEditCharge}>
                <Pencil className="h-4 w-4" /> Editar dados
              </button>
            )}
          </>
        }
      >
        <div className="space-y-6">
          {error && (
            <div className="alert-error" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <ChargeStatusBadge status={status} />
            <PriorityBadge priority={charge.priority} />
            <span className="tag bg-ink-100 text-ink-600 dark:bg-white/[0.06] dark:text-ink-300">
              <Layers className="h-3.5 w-3.5" />
              {totals.count} parcela(s)
            </span>
            {totals.overdueCount > 0 && (
              <span className="tag bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {totals.overdueCount} vencida(s)
              </span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryTile
              label="Total"
              value={formatCurrency(totals.total)}
              icon={CircleDollarSign}
              tone="neutral"
            />
            <SummaryTile
              label="Recebido"
              value={formatCurrency(totals.received)}
              icon={CheckCircle2}
              tone="positive"
            />
            <SummaryTile
              label="Saldo"
              value={formatCurrency(totals.balance)}
              icon={ReceiptText}
              tone={totals.balance > 0 ? 'expense' : 'positive'}
            />
            <SummaryTile
              label="Parcelas pagas"
              value={`${totals.paidCount} de ${totals.count}`}
              icon={Layers}
              tone="report"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-ink-400 dark:text-ink-500">
              <span>Progresso do recebimento</span>
              <span className="tabular-nums">{Math.round(totals.progress * 100)}%</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-ink-100 dark:bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-positive-500 to-positive-400 transition-[width] duration-500"
                style={{ width: `${Math.round(totals.progress * 100)}%` }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <InfoLine
              icon={UserRound}
              label="Cliente"
              value={charge.client_name}
              hint={charge.client_document || undefined}
            />
            <InfoLine
              icon={Paperclip}
              label="Contato"
              value={charge.client_contact || 'Não informado'}
            />
            <InfoLine
              icon={CalendarDays}
              label="Próximo vencimento"
              value={totals.nextDueDate ? formatDate(totals.nextDueDate) : 'Nenhum em aberto'}
              hint={totals.nextDueDate ? dueDateHint(totals.nextDueDate) : undefined}
            />
            <InfoLine
              icon={FileText}
              label="Criada em"
              value={formatDateTime(charge.created_at)}
              hint={creator ? `por ${creator}` : undefined}
            />
          </div>

          {charge.notes && (
            <div>
              <p className="label mb-2">Observações da cobrança</p>
              <p className="whitespace-pre-wrap rounded-xl border border-ink-200/70 bg-ink-50/60 px-4 py-3 text-sm leading-relaxed text-ink-600 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-ink-300">
                {charge.notes}
              </p>
            </div>
          )}

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="section-label">
                  <Layers className="h-3.5 w-3.5" /> Parcelas e comprovantes
                </p>
                <p className="mt-1 text-xs text-ink-400 dark:text-ink-500">
                  Valores e vencimentos individuais. O comprovante é obrigatório para pagar.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="btn-secondary px-3 py-2 text-xs"
                  onClick={() => setInstallmentEditor({ open: true, installment: null })}
                >
                  <Plus className="h-4 w-4" /> Adicionar parcela
                </button>
              )}
            </div>

            <div className="space-y-3">
              {installments.map((installment) => {
                const displayStatus = displayInstallmentStatus(installment);
                const receipts = installment.receipts ?? [];
                const paidBy = installment.paid_by
                  ? profileNames[installment.paid_by]
                  : null;
                const highlighted = highlightInstallmentId === installment.id;

                return (
                  <article
                    key={installment.id}
                    id={`billing-installment-${installment.id}`}
                    className={`rounded-2xl border p-4 transition ${
                      highlighted
                        ? 'border-primary-300 bg-primary-50/40 ring-2 ring-primary-500/20 dark:border-primary-500/30 dark:bg-primary-500/[0.06]'
                        : 'border-ink-200/70 bg-white dark:border-white/[0.08] dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-report-100 text-xs font-bold text-report-700 dark:bg-report-500/15 dark:text-report-300">
                          {installment.sequence}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display text-sm font-bold text-ink-900 dark:text-white">
                              Parcela {installment.sequence}
                            </p>
                            <InstallmentStatusBadge status={displayStatus} />
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-500 dark:text-ink-400">
                            <span className="inline-flex items-center gap-1">
                              <CalendarDays className="h-3.5 w-3.5" />
                              {formatDate(installment.due_date)}
                            </span>
                            <span className="text-ink-300 dark:text-ink-600">·</span>
                            <span
                              className={
                                displayStatus === 'overdue'
                                  ? 'font-semibold text-danger-600 dark:text-danger-300'
                                  : ''
                              }
                            >
                              {dueDateHint(installment.due_date)}
                            </span>
                          </p>
                          {installment.status === 'paid' && installment.paid_at && (
                            <p className="mt-1 text-[11px] text-positive-700 dark:text-positive-300">
                              Pago em {formatDate(installment.paid_at)}
                              {paidBy ? ` por ${paidBy}` : ''}
                            </p>
                          )}
                          {installment.notes && (
                            <p className="mt-1 text-[11px] text-ink-400 dark:text-ink-500">
                              {installment.notes}
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="font-display text-lg font-bold text-ink-900 tabular-nums dark:text-white">
                        {formatCurrency(Number(installment.amount))}
                      </p>
                    </div>

                    <div className="mt-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3 dark:border-white/[0.06] dark:bg-white/[0.02]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
                          <Paperclip className="h-3.5 w-3.5" /> Comprovantes ({receipts.length})
                        </p>
                        {canManage && (
                          <button
                            type="button"
                            className="btn-secondary px-2.5 py-1.5 text-[11px]"
                            onClick={() =>
                              requestFileInput({
                                type: 'attach',
                                installmentId: installment.id,
                              })
                            }
                            disabled={busyKey === 'upload'}
                          >
                            <Upload className="h-3.5 w-3.5" /> Anexar
                          </button>
                        )}
                      </div>

                      {receipts.length === 0 ? (
                        <p className="mt-2 text-xs text-ink-400 dark:text-ink-500">
                          Nenhum comprovante anexado.
                          {installment.status === 'pending' && canManage
                            ? ' Anexe ao menos um para registrar o pagamento.'
                            : ''}
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {receipts.map((receipt) => (
                            <li
                              key={receipt.id}
                              className="flex flex-col gap-2 rounded-lg border border-ink-200/60 bg-white px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.03] sm:flex-row sm:items-center"
                            >
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-info-100 text-info-700 dark:bg-info-500/15 dark:text-info-300">
                                <FileText className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-ink-800 dark:text-ink-100">
                                  {receipt.file_name}
                                </p>
                                <p className="truncate text-[10.5px] text-ink-400 dark:text-ink-500">
                                  {formatBytes(receipt.file_size)}
                                  {receipt.uploaded_by
                                    ? ` · ${profileNames[receipt.uploaded_by] ?? 'Usuário'}`
                                    : ''}
                                  {` · ${formatDateTime(receipt.created_at)}`}
                                </p>
                              </div>
                              <div className="flex shrink-0 flex-wrap gap-1">
                                <button
                                  type="button"
                                  className="icon-btn h-8 w-8 hover:bg-info-50 hover:text-info-700 dark:hover:bg-info-500/10"
                                  title="Visualizar"
                                  onClick={() => void openReceipt(receipt)}
                                  disabled={busyKey === `view-${receipt.id}`}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn h-8 w-8 hover:bg-info-50 hover:text-info-700 dark:hover:bg-info-500/10"
                                  title="Baixar"
                                  onClick={() => void openReceipt(receipt, true)}
                                  disabled={busyKey === `view-${receipt.id}`}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                                {canManage && (
                                  <>
                                    <button
                                      type="button"
                                      className="icon-btn h-8 w-8 hover:bg-primary-50 hover:text-primary-600 dark:hover:bg-primary-500/10"
                                      title="Substituir"
                                      onClick={() =>
                                        requestFileInput({
                                          type: 'replace',
                                          installmentId: installment.id,
                                          receipt,
                                        })
                                      }
                                      disabled={busyKey === 'upload'}
                                    >
                                      <Upload className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn h-8 w-8 hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10"
                                      title="Remover"
                                      onClick={() => setConfirm({ kind: 'receipt', receipt })}
                                      disabled={busyKey === 'upload'}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {canManage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {installment.status === 'pending' ? (
                          <button
                            type="button"
                            className="btn-primary px-3 py-2 text-xs"
                            onClick={() => setPaymentInstallment(installment)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Registrar pagamento
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-secondary px-3 py-2 text-xs"
                            onClick={() => setConfirm({ kind: 'reopen', installment })}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-secondary px-3 py-2 text-xs"
                          onClick={() =>
                            setInstallmentEditor({ open: true, installment })
                          }
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar parcela
                        </button>
                        <button
                          type="button"
                          className="btn-secondary px-3 py-2 text-xs text-danger-600 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-700 dark:text-danger-300 dark:hover:bg-danger-500/10"
                          onClick={() => setConfirm({ kind: 'installment', installment })}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Excluir parcela
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          <p className="flex items-center gap-1.5 text-xs text-ink-400 dark:text-ink-500">
            <Paperclip className="h-3.5 w-3.5" /> Arquivos no bucket privado
            <span className="font-mono text-[11px]">billing-receipts</span>. Links de
            visualização são temporários.
          </p>
        </div>
      </Modal>

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        accept=".pdf,image/jpeg,image/png"
        multiple={fileAction?.type === 'attach'}
        onChange={(event) => void handleSelectedFiles(event.target.files)}
      />

      <InstallmentFormModal
        open={installmentEditor.open}
        chargeId={charge.id}
        installment={installmentEditor.installment}
        nextSequenceNumber={nextSequence(installments)}
        onClose={() => setInstallmentEditor({ open: false, installment: null })}
        onSaved={(message) => void onChanged(message)}
      />

      <PaymentModal
        open={Boolean(paymentInstallment)}
        installment={paymentInstallment}
        userId={userId}
        onClose={() => setPaymentInstallment(null)}
        onSaved={(message) => void onChanged(message)}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirmContent?.title ?? ''}
        description={confirmContent?.description}
        confirmLabel={confirmContent?.confirmLabel}
        busy={confirmBusy}
        onClose={() => {
          if (!confirmBusy) setConfirm(null);
        }}
        onConfirm={performConfirm}
      />
    </>
  );
}

interface SummaryTileProps {
  label: string;
  value: string;
  icon: typeof CircleDollarSign;
  tone: 'neutral' | 'positive' | 'expense' | 'report';
}

function SummaryTile({ label, value, icon: Icon, tone }: SummaryTileProps) {
  const toneClasses = {
    neutral: 'bg-ink-100 text-ink-600 dark:bg-white/[0.06] dark:text-ink-300',
    positive:
      'bg-positive-100 text-positive-700 dark:bg-positive-500/15 dark:text-positive-300',
    expense:
      'bg-expense-100 text-expense-700 dark:bg-expense-500/15 dark:text-expense-300',
    report:
      'bg-report-100 text-report-700 dark:bg-report-500/15 dark:text-report-300',
  } as const;

  return (
    <div className="rounded-xl border border-ink-200/70 bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
      <div className="flex items-center gap-2">
        <span className={`grid h-7 w-7 place-items-center rounded-lg ${toneClasses[tone]}`}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
          {label}
        </p>
      </div>
      <p className="mt-2 font-display text-lg font-bold text-ink-900 tabular-nums dark:text-white">
        {value}
      </p>
    </div>
  );
}

interface InfoLineProps {
  icon: typeof UserRound;
  label: string;
  value: string;
  hint?: string;
}

function InfoLine({ icon: Icon, label, value, hint }: InfoLineProps) {
  return (
    <div className="rounded-xl border border-ink-200/70 bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </p>
      <p className="mt-1 truncate text-sm font-semibold text-ink-800 dark:text-ink-100">
        {value}
      </p>
      {hint && (
        <p className="mt-0.5 truncate text-[11px] text-ink-400 dark:text-ink-500">
          {hint}
        </p>
      )}
    </div>
  );
}
