import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CalendarDays,
  CheckCircle2,
  FileSearch,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Tags,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency, formatDate } from '@/lib/format';
import { colorForName } from '@/lib/accents';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Skeleton from '@/components/ui/Skeleton';
import type { Category, Expense, Team } from '@/types';

interface Filters {
  search: string;
  teamId: string;
  categoryId: string;
  from: string;
  to: string;
}

const emptyFilters: Filters = { search: '', teamId: '', categoryId: '', from: '', to: '' };

interface FormState {
  expense_date: string;
  category_id: string;
  team_id: string;
  description: string;
  amount: string;
}

interface Attachment {
  id: string;
  expense_id: string;
  storage_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Tamanho não informado';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ExpensesPage() {
  const { canManageFinances } = useAuth();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [teams, setTeams] = useState<Pick<Team, 'id' | 'name'>[]>([]);
  const [categories, setCategories] = useState<Pick<Category, 'id' | 'name'>[]>([]);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({
    expense_date: new Date().toISOString().slice(0, 10),
    category_id: '',
    team_id: '',
    description: '',
    amount: '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Expense | null>(null);
  const [attachments, setAttachments] = useState<Record<string, Attachment[]>>({});
  const [receiptViewer, setReceiptViewer] = useState<Expense | null>(null);
  const [receiptUrls, setReceiptUrls] = useState<Record<string, string>>({});
  const [loadingReceipts, setLoadingReceipts] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const [teamsRes, catsRes] = await Promise.all([
        supabase.from('teams').select('id, name').order('name'),
        supabase.from('categories').select('id, name').order('name'),
      ]);
      if (teamsRes.data) setTeams(teamsRes.data);
      if (catsRes.data) setCategories(catsRes.data);
    })();
  }, []);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 3500);
    return () => window.clearTimeout(timer);
  }, [success]);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from('expenses')
      .select(
        'id, expense_date, description, amount, team_id, category_id, created_at, updated_at, deleted_at, team:teams(id, name), category:categories(id, name)',
      )
      .is('deleted_at', null)
      .order('expense_date', { ascending: false })
      .limit(300);

    if (filters.teamId) query = query.eq('team_id', filters.teamId);
    if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
    if (filters.from) query = query.gte('expense_date', filters.from);
    if (filters.to) query = query.lte('expense_date', filters.to);
    if (filters.search) query = query.ilike('description', `%${filters.search}%`);

    const { data, error: err } = await query;
    if (err) {
      setError('Não foi possível carregar os lançamentos.');
      setAttachments({});
    } else {
      const list = (data as unknown as Expense[]) ?? [];
      setExpenses(list);
      setError(null);

      const ids = list.map((expense) => expense.id);
      if (ids.length === 0) {
        setAttachments({});
      } else {
        const { data: files, error: filesError } = await supabase
          .from('expense_attachments')
          .select('id, expense_id, storage_path, file_name, file_size, mime_type')
          .in('expense_id', ids);

        if (filesError) {
          setAttachments({});
        } else {
          const grouped: Record<string, Attachment[]> = {};
          (files ?? []).forEach((item) => {
            const attachment = item as Attachment;
            grouped[attachment.expense_id] = [...(grouped[attachment.expense_id] ?? []), attachment];
          });
          setAttachments(grouped);
        }
      }
    }
    setLoading(false);
  }, [filters]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  function startCreate() {
    setEditingId(null);
    setForm({
      expense_date: new Date().toISOString().slice(0, 10),
      category_id: categories[0]?.id ?? '',
      team_id: teams[0]?.id ?? '',
      description: '',
      amount: '',
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowForm(true);
  }

  function startEdit(expense: Expense) {
    setEditingId(expense.id);
    setForm({
      expense_date: expense.expense_date,
      category_id: expense.category_id,
      team_id: expense.team_id,
      description: expense.description,
      amount: String(expense.amount),
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowForm(true);
  }

  async function uploadAttachment(expenseId: string, attachedFile: File) {
    const path = `${expenseId}/${Date.now()}_${attachedFile.name}`;
    const { error: uploadError } = await supabase.storage
      .from('receipts')
      .upload(path, attachedFile);
    if (uploadError) throw uploadError;

    await supabase.from('expense_attachments').insert({
      expense_id: expenseId,
      storage_path: path,
      file_name: attachedFile.name,
      file_size: attachedFile.size,
      mime_type: attachedFile.type,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const amountValue = Number(form.amount.replace(',', '.'));
    if (!Number.isFinite(amountValue) || amountValue < 0) {
      setError('Informe um valor válido.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        expense_date: form.expense_date,
        category_id: form.category_id,
        team_id: form.team_id,
        description: form.description.trim(),
        amount: amountValue,
        updated_by: (await supabase.auth.getUser()).data.user?.id,
      };

      let expenseId = editingId;
      if (editingId) {
        const { error: err } = await supabase
          .from('expenses')
          .update(payload)
          .eq('id', editingId);
        if (err) throw err;
      } else {
        const { data: userData } = await supabase.auth.getUser();
        const { data: inserted, error: err } = await supabase
          .from('expenses')
          .insert({ ...payload, created_by: userData.user?.id })
          .select('id')
          .single();
        if (err) throw err;
        expenseId = inserted?.id ?? null;
      }

      if (file && expenseId) {
        await uploadAttachment(expenseId, file);
      }

      setShowForm(false);
      setSuccess(editingId ? 'Lançamento atualizado com sucesso.' : 'Lançamento registrado com sucesso.');
      await loadExpenses();
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes('row-level security')
          ? 'Você não tem permissão para esta operação.'
          : 'Não foi possível salvar o lançamento.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setError(null);
    setSuccess(null);
    const { data: userData } = await supabase.auth.getUser();
    const { error: err } = await supabase
      .from('expenses')
      .update({ deleted_at: new Date().toISOString(), updated_by: userData.user?.id })
      .eq('id', confirmDelete.id);
    if (err) setError('Não foi possível excluir o lançamento.');
    else setSuccess('Lançamento excluído. O histórico foi preservado.');
    setConfirmDelete(null);
    await loadExpenses();
  }

  async function openReceipts(expense: Expense) {
    setError(null);
    setReceiptViewer(expense);
    setReceiptUrls({});
    setLoadingReceipts(true);

    const files = attachments[expense.id] ?? [];
    const entries = await Promise.all(
      files.map(async (attachment) => {
        const { data, error: urlError } = await supabase.storage
          .from('receipts')
          .createSignedUrl(attachment.storage_path, 3600);
        return { attachment, url: data?.signedUrl ?? '', urlError };
      }),
    );

    const failed = entries.some((entry) => entry.urlError || !entry.url);
    if (failed) setError('Não foi possível abrir um ou mais comprovantes.');
    setReceiptUrls(
      Object.fromEntries(entries.filter((entry) => entry.url).map((entry) => [entry.attachment.id, entry.url])),
    );
    setLoadingReceipts(false);
  }

  async function removeAttachment(attachment: Attachment) {
    setError(null);
    setSuccess(null);
    const { error: dbError } = await supabase
      .from('expense_attachments')
      .delete()
      .eq('id', attachment.id);
    if (dbError) {
      setError('Não foi possível remover o comprovante.');
      return;
    }

    const { error: storageError } = await supabase.storage
      .from('receipts')
      .remove([attachment.storage_path]);
    setReceiptUrls((prev) => {
      const next = { ...prev };
      delete next[attachment.id];
      return next;
    });

    if (storageError) setError('Comprovante removido do histórico, mas o arquivo não pôde ser excluído.');
    else setSuccess('Comprovante removido com sucesso.');
    await loadExpenses();
  }

  const total = expenses.reduce((sum, e) => sum + Number(e.amount), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lançamentos"
        description="Registro e consulta de despesas."
        icon={BookOpenCheck}
        accent="orange"
        eyebrow="Movimentações"
        actions={
          canManageFinances && (
            <button className="btn-primary" onClick={startCreate}>
              <Plus className="h-4 w-4" /> Novo lançamento
            </button>
          )
        }
      />

      {error && !showForm && (
        <div className="alert-error" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {success && (
        <div className="alert-success">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {success}
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <p className="section-label mb-4">
          <Search className="h-3.5 w-3.5" /> Filtros
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-9"
              placeholder="Pesquisar por descrição..."
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            />
          </div>
          <div className="relative">
            <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
            <select
              className="input appearance-none pl-9"
              value={filters.teamId}
              onChange={(e) => setFilters({ ...filters, teamId: e.target.value })}
            >
              <option value="">Todas as equipes</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Tags className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
            <select
              className="input appearance-none pl-9"
              value={filters.categoryId}
              onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
            >
              <option value="">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-report-500" />
            <input
              type="date"
              className="input pl-9"
              title="Data inicial"
              value={filters.from}
              onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            />
          </div>
          <div className="relative">
            <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-expense-500" />
            <input
              type="date"
              className="input pl-9"
              title="Data final"
              value={filters.to}
              onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            />
          </div>
        </div>
      </section>

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        closable={!saving}
        title={editingId ? 'Editar lançamento' : 'Novo lançamento'}
        description="Preencha os dados da despesa. Campos com * são obrigatórios."
        icon={FileText}
        accent="orange"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" form="expense-form" className="btn-primary" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar lançamento'}
            </button>
          </>
        }
      >
        <form id="expense-form" onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="alert-error" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="expDate">Data da despesa *</label>
              <input
                id="expDate"
                type="date"
                className="input"
                required
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="expAmount">Valor (R$) *</label>
              <input
                id="expAmount"
                className="input font-semibold tabular-nums"
                required
                inputMode="decimal"
                placeholder="0,00"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="expCat">Categoria *</label>
              <select
                id="expCat"
                className="input"
                required
                value={form.category_id}
                onChange={(e) => setForm({ ...form, category_id: e.target.value })}
              >
                <option value="" disabled>Selecione</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="expTeam">Equipe responsável *</label>
              <select
                id="expTeam"
                className="input"
                required
                value={form.team_id}
                onChange={(e) => setForm({ ...form, team_id: e.target.value })}
              >
                <option value="" disabled>Selecione</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="expDesc">Descrição *</label>
              <input
                id="expDesc"
                className="input"
                required
                maxLength={200}
                placeholder="Ex.: Abastecimento da equipe"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="expFile">Comprovante (opcional)</label>
              <div className="rounded-xl border-2 border-dashed border-ink-200 bg-ink-50/60 p-3 transition hover:border-primary-300 dark:border-white/10 dark:bg-white/[0.02]">
                <input
                  id="expFile"
                  ref={fileInputRef}
                  type="file"
                  className="input border-0 bg-transparent shadow-none file:mr-3 file:rounded-lg file:border-0 file:bg-primary-50 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-primary-700 hover:file:bg-primary-100 dark:file:bg-primary-500/15 dark:file:text-primary-300"
                  accept="image/*,.pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-400">
                  <Paperclip className="h-3.5 w-3.5" /> Imagem ou PDF — armazenado de forma privada.
                </p>
              </div>
            </div>
          </div>
        </form>
      </Modal>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-white/[0.06]">
          <div>
            <p className="section-label">Histórico</p>
            <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Lista de lançamentos</h2>
          </div>
          <span className="tag bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300">
            Total filtrado: {formatCurrency(total)}
          </span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-10 w-10" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="hidden h-4 w-24 sm:block" />
                <Skeleton className="h-4 w-28" />
              </div>
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState
            icon={FileSearch}
            title="Nenhum lançamento encontrado"
            description="Ajuste os filtros ou registre um novo lançamento para começar."
            accent="orange"
            compact
            action={
              canManageFinances && (
                <button className="btn-secondary" onClick={startCreate}>
                  <Plus className="h-4 w-4" /> Novo lançamento
                </button>
              )
            }
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern min-w-[860px]">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Equipe</th>
                  <th>Categoria</th>
                  <th className="text-right">Comprovantes</th>
                  <th className="text-right">Valor</th>
                  {canManageFinances && <th className="text-right">Ações</th>}
                </tr>
              </thead>
              <tbody>
                {expenses.map((exp) => {
                  const [day, month, year] = formatDate(exp.expense_date).split('/');
                  return (
                    <tr key={exp.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600 dark:bg-white/[0.06] dark:text-ink-300">
                            {day}
                          </span>
                          <span className="whitespace-nowrap text-xs font-medium text-ink-500 tabular-nums dark:text-ink-400">
                            {month}/{year.slice(2)}
                          </span>
                        </div>
                      </td>
                      <td className="max-w-[280px]">
                        <div className="flex items-center gap-2.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary-600 dark:bg-primary-500/10 dark:text-primary-300">
                            <FileText className="h-4 w-4" />
                          </span>
                          <span className="truncate font-semibold text-ink-800 dark:text-ink-100">{exp.description}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 text-ink-600 dark:text-ink-300">
                          <span className="grid h-7 w-7 place-items-center rounded-full bg-info-100 text-[10px] font-bold text-info-700 dark:bg-info-500/15 dark:text-info-300">
                            {(exp.team?.name ?? '?').slice(0, 2).toUpperCase()}
                          </span>
                          {exp.team?.name ?? '—'}
                        </span>
                      </td>
                      <td>
                        <span className="tag whitespace-nowrap bg-ink-100/80 text-ink-600 dark:bg-white/[0.06] dark:text-ink-300">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colorForName(exp.category?.name ?? 'Outros') }} />
                          {exp.category?.name ?? 'Outros'}
                        </span>
                      </td>
                      <td className="text-right">
                        <button
                          className="icon-btn relative ml-auto disabled:opacity-40"
                          onClick={() => openReceipts(exp)}
                          disabled={(attachments[exp.id] ?? []).length === 0}
                          title={
                            (attachments[exp.id] ?? []).length === 0
                              ? 'Sem comprovantes'
                              : `Ver ${(attachments[exp.id] ?? []).length} comprovante(s)`
                          }
                        >
                          <Paperclip className="h-4 w-4" />
                          {(attachments[exp.id] ?? []).length > 0 && (
                            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-info-600 px-1 text-[9px] font-bold text-white">
                              {(attachments[exp.id] ?? []).length}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="whitespace-nowrap text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">
                        {formatCurrency(Number(exp.amount))}
                      </td>
                      {canManageFinances && (
                        <td className="text-right">
                          <div className="flex justify-end gap-1">
                            <button className="icon-btn hover:bg-primary-50 hover:text-primary-600 dark:hover:bg-primary-500/10" onClick={() => startEdit(exp)} title="Editar">
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button className="icon-btn hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10" onClick={() => setConfirmDelete(exp)} title="Excluir">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink-200 dark:border-white/10">
                  <td colSpan={5} className="px-4 py-4 text-right text-xs font-bold uppercase tracking-wider text-ink-400">
                    Total dos registros exibidos
                  </td>
                  <td className="px-4 py-4 text-right font-display text-lg font-bold text-ink-900 tabular-nums dark:text-white">
                    {formatCurrency(total)}
                  </td>
                  {canManageFinances && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="flex items-center gap-1.5 border-t border-ink-100 px-5 py-3 text-xs text-ink-400 dark:border-white/[0.06] dark:text-ink-500">
          <Paperclip className="h-3.5 w-3.5" /> Comprovantes ficam armazenados de forma privada e anexados ao lançamento.
        </p>
      </section>

      {receiptViewer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/60 p-4 backdrop-blur-sm"
          onClick={() => setReceiptViewer(null)}
        >
          <div
            className="card max-h-[85vh] w-full max-w-2xl animate-fade-up overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3 border-b border-info-200/60 bg-gradient-to-r from-info-500/10 via-white/0 to-transparent px-5 py-4 dark:border-white/10 dark:from-info-500/10">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-info-500/15 dark:text-info-300">
                <Paperclip className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-base font-bold text-ink-900 dark:text-white">Comprovantes</h3>
                <p className="truncate text-xs text-ink-500 dark:text-ink-400">{receiptViewer.description}</p>
              </div>
              <button className="icon-btn" onClick={() => setReceiptViewer(null)} title="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="scroll-thin max-h-[55vh] overflow-y-auto">
              {loadingReceipts ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 2 }, (_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="h-10 w-10" />
                      <Skeleton className="h-4 flex-1" />
                      <Skeleton className="h-8 w-20" />
                    </div>
                  ))}
                </div>
              ) : (attachments[receiptViewer.id] ?? []).length === 0 ? (
                <EmptyState
                  icon={Paperclip}
                  title="Nenhum comprovante anexado"
                  description="Anexe um arquivo ao editar este lançamento para visualizá-lo aqui."
                  accent="cyan"
                  compact
                />
              ) : (
                <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
                  {(attachments[receiptViewer.id] ?? []).map((attachment) => (
                    <li key={attachment.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-info-500/15 dark:text-info-300">
                          <FileText className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink-800 dark:text-ink-100">{attachment.file_name}</p>
                          <p className="truncate text-xs text-ink-400 dark:text-ink-500">
                            {formatBytes(attachment.file_size)}
                            {attachment.mime_type && ` · ${attachment.mime_type}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {receiptUrls[attachment.id] && (
                          <a
                            className="btn-secondary py-2 text-xs"
                            href={receiptUrls[attachment.id]}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Abrir
                          </a>
                        )}
                        {canManageFinances && (
                          <button className="btn-danger py-2 text-xs" onClick={() => removeAttachment(attachment)}>
                            <Trash2 className="h-3.5 w-3.5" /> Remover
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <p className="border-t border-ink-100 px-5 py-3 text-xs text-ink-400 dark:border-white/[0.06] dark:text-ink-500">
              Links de acesso válidos por 1 hora. Os arquivos permanecem no bucket privado.
            </p>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/60 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md animate-fade-up p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-danger-100 text-danger-600 dark:bg-danger-500/15 dark:text-danger-300">
                <Trash2 className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-display text-lg font-bold text-ink-900 dark:text-white">Excluir lançamento</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-500 dark:text-ink-400">
                  Tem certeza que deseja excluir “{confirmDelete.description}”? O histórico será preservado.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setConfirmDelete(null)}>
                <X className="h-4 w-4" /> Cancelar
              </button>
              <button className="btn-danger" onClick={handleDelete}>
                <Trash2 className="h-4 w-4" /> Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
