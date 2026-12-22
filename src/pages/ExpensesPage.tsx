import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  FileSearch,
  FileText,
  MapPin,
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
import { useAuth } from '@/context/auth';
import { formatCurrency, formatDate } from '@/lib/format';
import { themedColorForName } from '@/lib/accents';
import DatePicker from '@/components/ui/DatePicker';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import LocationFormModal from '@/components/locations/LocationFormModal';
import LocationSelect from '@/components/locations/LocationSelect';
import type { Category, Expense, Location, Team } from '@/types';

interface Filters {
  teamId: string;
  categoryId: string;
  from: string;
  to: string;
}

const emptyFilters: Filters = { teamId: '', categoryId: '', from: '', to: '' };

interface FormState {
  expense_date: string;
  category_id: string;
  team_id: string;
  location_id: string;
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

const PAGE_SIZE = 50;
const SEARCH_DEBOUNCE_MS = 300;

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return 'Tamanho não informado';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FiltersBarProps {
  searchInput: string;
  filters: Filters;
  teams: Pick<Team, 'id' | 'name'>[];
  categories: Pick<Category, 'id' | 'name'>[];
  onSearchInputChange: (value: string) => void;
  onFilterChange: (field: keyof Filters, value: string) => void;
}

const FiltersBar = memo(function FiltersBar({
  searchInput,
  filters,
  teams,
  categories,
  onSearchInputChange,
  onFilterChange,
}: FiltersBarProps) {
  return (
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
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
          />
        </div>
        <div className="relative">
          <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
          <Select
            className="input appearance-none pl-9"
            value={filters.teamId}
            onChange={(e) => onFilterChange('teamId', e.target.value)}
            aria-label="Filtrar por equipe"
          >
            <option value="">Todas as equipes</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </div>
        <div className="relative">
          <Tags className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
          <Select
            className="input appearance-none pl-9"
            value={filters.categoryId}
            onChange={(e) => onFilterChange('categoryId', e.target.value)}
            aria-label="Filtrar por categoria"
          >
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        </div>
        <DatePicker
          className="pl-9"
          title="Data inicial"
          iconClassName="text-report-500"
          value={filters.from}
          onChange={(e) => onFilterChange('from', e.target.value)}
        />
        <DatePicker
          className="pl-9"
          title="Data final"
          iconClassName="text-expense-500"
          value={filters.to}
          onChange={(e) => onFilterChange('to', e.target.value)}
        />
      </div>
    </section>
  );
});

interface ExpensesListProps {
  expenses: Expense[];
  attachments: Record<string, Attachment[]>;
  canManageFinances: boolean;
  pageSum: number;
  onOpenReceipts: (expense: Expense) => void | Promise<void>;
  onStartEdit: (expense: Expense) => void;
  onRequestDelete: (expense: Expense) => void;
}

// Coluna de ações fixa à direita: fundo sólido (tema claro/escuro) para não
// deixar as colunas rolarem por trás, com largura fixa para alinhar th/td/tfoot.
const STICKY_ACTIONS_CELL =
  'sticky right-0 w-[108px] min-w-[108px] whitespace-nowrap bg-white dark:bg-ink-900 ' +
  'shadow-[-10px_0_12px_-10px_rgba(15,23,42,0.28)] dark:shadow-[-10px_0_12px_-10px_rgba(0,0,0,0.9)]';
const STICKY_ACTIONS_BODY =
  `${STICKY_ACTIONS_CELL} z-10 transition-colors duration-200 ` +
  'group-hover:bg-[rgb(248_250_255)] dark:group-hover:bg-ink-800';

const ExpensesList = memo(function ExpensesList({
  expenses,
  attachments,
  canManageFinances,
  pageSum,
  onOpenReceipts,
  onStartEdit,
  onRequestDelete,
}: ExpensesListProps) {
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="table-modern min-w-[1000px]">
        <thead>
          <tr>
            <th>Data</th>
            <th>Descrição</th>
            <th>Equipe</th>
            <th>Categoria</th>
            <th>Local</th>
            <th className="text-right">Comprovantes</th>
            <th className="text-right">Valor</th>
            {canManageFinances && <th className={`${STICKY_ACTIONS_CELL} z-20 text-right`}>Ações</th>}
          </tr>
        </thead>
        <tbody>
          {expenses.map((exp) => {
            const [day, month, year] = formatDate(exp.expense_date).split('/');
            const receiptCount = (attachments[exp.id] ?? []).length;
            return (
              <tr key={exp.id} className="group">
                <td>
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                      {day}
                    </span>
                    <span className="whitespace-nowrap text-xs font-medium text-ink-500 tabular-nums dark:text-ink-400">
                      {month}/{year.slice(2)}
                    </span>
                  </div>
                </td>
                <td className="max-w-[280px]">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary-600 dark:bg-primary-500/10 dark:text-ink-200">
                      <FileText className="h-4 w-4" />
                    </span>
                    <span className="truncate font-semibold text-ink-800 dark:text-ink-100">{exp.description}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap">
                  <span className="inline-flex items-center gap-2 text-ink-600 dark:text-ink-300">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-info-100 text-[10px] font-bold text-info-700 dark:bg-ink-800 dark:text-ink-200">
                      {(exp.team?.name ?? '?').slice(0, 2).toUpperCase()}
                    </span>
                    {exp.team?.name ?? '—'}
                  </span>
                </td>
                <td>
                  <span className="tag whitespace-nowrap bg-ink-100/80 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: themedColorForName(exp.category?.name ?? 'Outros') }} />
                    {exp.category?.name ?? 'Outros'}
                  </span>
                </td>
                <td className="whitespace-nowrap">
                  {exp.location ? (
                    <span className="inline-flex items-center gap-1.5 text-ink-600 dark:text-ink-300">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-info-500" />
                      {exp.location.name}
                      {!exp.location.active && (
                        <span className="tag bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">Inativo</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-xs text-ink-400 dark:text-ink-500">Sem local</span>
                  )}
                </td>
                <td className="text-right">
                  <button
                    className="icon-btn relative ml-auto disabled:opacity-40"
                    onClick={() => void onOpenReceipts(exp)}
                    disabled={receiptCount === 0}
                    title={receiptCount === 0 ? 'Sem comprovantes' : `Ver ${receiptCount} comprovante(s)`}
                  >
                    <Paperclip className="h-4 w-4" />
                    {receiptCount > 0 && (
                      <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-info-600 px-1 text-[9px] font-bold text-white">
                        {receiptCount}
                      </span>
                    )}
                  </button>
                </td>
                <td className="whitespace-nowrap text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">
                  {formatCurrency(Number(exp.amount))}
                </td>
                {canManageFinances && (
                  <td className={`${STICKY_ACTIONS_BODY} text-right`}>
                    <div className="flex justify-end gap-1">
                      <button className="icon-btn hover:bg-primary-50 hover:text-primary-600 dark:hover:bg-primary-500/10" onClick={() => onStartEdit(exp)} title="Editar">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button className="icon-btn hover:bg-danger-50 hover:text-danger-600 dark:hover:bg-danger-500/10" onClick={() => onRequestDelete(exp)} title="Excluir">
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
          <tr className="border-t-2 border-ink-200 dark:border-line">
            <td colSpan={6} className="px-4 py-4 text-right text-xs font-bold uppercase tracking-wider text-ink-400">
              Total dos registros exibidos
            </td>
            <td className="px-4 py-4 text-right font-display text-lg font-bold text-ink-900 tabular-nums dark:text-white">
              {formatCurrency(pageSum)}
            </td>
            {canManageFinances && <td className={`${STICKY_ACTIONS_CELL} z-10`} />}
          </tr>
        </tfoot>
      </table>
    </div>
  );
});

interface ReceiptViewerProps {
  expense: Expense | null;
  attachments: Record<string, Attachment[]>;
  receiptUrls: Record<string, string>;
  loading: boolean;
  canManageFinances: boolean;
  onClose: () => void;
  onRemoveAttachment: (attachment: Attachment) => void | Promise<void>;
}

const ReceiptViewer = memo(function ReceiptViewer({
  expense,
  attachments,
  receiptUrls,
  loading,
  canManageFinances,
  onClose,
  onRemoveAttachment,
}: ReceiptViewerProps) {
  if (!expense) return null;

  const files = attachments[expense.id] ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card max-h-[85vh] w-full max-w-2xl animate-fade-up overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-info-200/60 bg-gradient-to-r from-info-500/10 via-white/0 to-transparent px-5 py-4 dark:border-line dark:from-primary-500/10">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-ink-800 dark:text-ink-200">
            <Paperclip className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base font-bold text-ink-900 dark:text-white">Comprovantes</h3>
            <p className="truncate text-xs text-ink-500 dark:text-ink-400">{expense.description}</p>
          </div>
          <button className="icon-btn" onClick={onClose} title="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="scroll-thin max-h-[55vh] overflow-y-auto">
          {loading ? (
            <div className="space-y-3 p-5">
              {Array.from({ length: 2 }, (_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10" />
                  <Skeleton className="h-4 flex-1" />
                  <Skeleton className="h-8 w-20" />
                </div>
              ))}
            </div>
          ) : files.length === 0 ? (
            <EmptyState
              icon={Paperclip}
              title="Nenhum comprovante anexado"
              description="Anexe um arquivo ao editar este lançamento para visualizá-lo aqui."
              accent="cyan"
              compact
            />
          ) : (
            <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
              {files.map((attachment) => (
                <li key={attachment.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-ink-800 dark:text-ink-200">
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
                      <button className="btn-danger py-2 text-xs" onClick={() => void onRemoveAttachment(attachment)}>
                        <Trash2 className="h-3.5 w-3.5" /> Remover
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="border-t border-ink-100 px-5 py-3 text-xs text-ink-400 dark:border-line dark:text-ink-500">
          Links de acesso válidos por 1 hora. Os arquivos permanecem no bucket privado.
        </p>
      </div>
    </div>
  );
});

interface ConfirmDeleteProps {
  expense: Expense | null;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

const ConfirmDelete = memo(function ConfirmDelete({ expense, onCancel, onConfirm }: ConfirmDeleteProps) {
  if (!expense) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/60 p-4 backdrop-blur-sm">
      <div className="card w-full max-w-md animate-fade-up p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-danger-100 text-danger-600 dark:bg-danger-500/15 dark:text-danger-300">
            <Trash2 className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-display text-lg font-bold text-ink-900 dark:text-white">Excluir lançamento</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-500 dark:text-ink-400">
              Tem certeza que deseja excluir “{expense.description}”? O histórico será preservado.
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-secondary" onClick={onCancel}>
            <X className="h-4 w-4" /> Cancelar
          </button>
          <button className="btn-danger" onClick={() => void onConfirm()}>
            <Trash2 className="h-4 w-4" /> Excluir
          </button>
        </div>
      </div>
    </div>
  );
});

export default function ExpensesPage() {
  const { canManageFinances, profile, session } = useAuth();
  const userId = profile?.id ?? session?.user?.id ?? null;
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [teams, setTeams] = useState<Pick<Team, 'id' | 'name'>[]>([]);
  const [categories, setCategories] = useState<Pick<Category, 'id' | 'name'>[]>([]);
  const [locations, setLocations] = useState<Pick<Location, 'id' | 'name' | 'active'>[]>([]);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [searchInput, setSearchInput] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [locationFormOpen, setLocationFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>({
    expense_date: new Date().toISOString().slice(0, 10),
    category_id: '',
    team_id: '',
    location_id: '',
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
  const requestRef = useRef(0);
  const receiptRequestRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    (async () => {
      const [teamsRes, catsRes, locationsRes] = await Promise.all([
        supabase.from('teams').select('id, name').order('name'),
        supabase.from('categories').select('id, name').order('name'),
        supabase.from('locations').select('id, name, active').order('name'),
      ]);
      if (teamsRes.data) setTeams(teamsRes.data);
      if (catsRes.data) setCategories(catsRes.data);
      if (locationsRes.data) setLocations(locationsRes.data as Pick<Location, 'id' | 'name' | 'active'>[]);
    })();
  }, []);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 3500);
    return () => window.clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchApplied(searchInput);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadExpenses = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);

    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    let query = supabase
      .from('expenses')
      .select(
        'id, expense_date, description, amount, team_id, category_id, location_id, created_at, updated_at, deleted_at, team:teams(id, name), category:categories(id, name), location:locations(id, name, active)',
        { count: 'exact' },
      )
      .is('deleted_at', null)
      .order('expense_date', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (filters.teamId) query = query.eq('team_id', filters.teamId);
    if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
    if (filters.from) query = query.gte('expense_date', filters.from);
    if (filters.to) query = query.lte('expense_date', filters.to);
    if (searchApplied) query = query.ilike('description', `%${searchApplied}%`);

    const { data, error: err, count } = await query;

    if (requestId !== requestRef.current || !mountedRef.current) return;

    if (err) {
      setError('Não foi possível carregar os lançamentos.');
      setExpenses([]);
      setAttachments({});
      setTotalCount(0);
    } else {
      const list = (data as unknown as Expense[]) ?? [];
      const total = count ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      if (page > totalPages) {
        setPage(totalPages);
        return;
      }

      setExpenses(list);
      setTotalCount(total);
      setError(null);

      const ids = list.map((expense) => expense.id);
      if (ids.length === 0) {
        setAttachments({});
      } else {
        const { data: files, error: filesError } = await supabase
          .from('expense_attachments')
          .select('id, expense_id, storage_path, file_name, file_size, mime_type')
          .in('expense_id', ids);

        if (requestId !== requestRef.current || !mountedRef.current) return;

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

    if (requestId === requestRef.current && mountedRef.current) setLoading(false);
  }, [filters, page, searchApplied]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageSum = useMemo(
    () => expenses.reduce((sum, e) => sum + Number(e.amount), 0),
    [expenses],
  );

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const onSearchInputChange = useCallback((value: string) => setSearchInput(value), []);
  const onFilterChange = useCallback((field: keyof Filters, value: string) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  }, []);

  function startCreate() {
    setEditingId(null);
    setForm({
      expense_date: new Date().toISOString().slice(0, 10),
      category_id: categories[0]?.id ?? '',
      team_id: teams[0]?.id ?? '',
      location_id: '',
      description: '',
      amount: '',
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowForm(true);
  }

  const startEdit = useCallback((expense: Expense) => {
    setEditingId(expense.id);
    setForm({
      expense_date: expense.expense_date,
      category_id: expense.category_id,
      team_id: expense.team_id,
      location_id: expense.location_id ?? '',
      description: expense.description,
      amount: String(expense.amount),
    });
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowForm(true);
  }, []);

  function handleLocationSaved(saved: Location) {
    setLocations((current) => {
      const next = current.filter((location) => location.id !== saved.id);
      return [...next, { id: saved.id, name: saved.name, active: saved.active }].sort((a, b) =>
        a.name.localeCompare(b.name, 'pt-BR'),
      );
    });
    setForm((current) => ({ ...current, location_id: saved.id }));
  }

  const locationOptions = useMemo(
    () => locations.filter((location) => location.active || location.id === form.location_id),
    [locations, form.location_id],
  );

  const requestDelete = useCallback((expense: Expense) => setConfirmDelete(expense), []);
  const cancelDelete = useCallback(() => setConfirmDelete(null), []);
  const closeReceiptViewer = useCallback(() => {
    receiptRequestRef.current += 1;
    setReceiptViewer(null);
    setReceiptUrls({});
  }, []);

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
        location_id: form.location_id || null,
        description: form.description.trim(),
        amount: amountValue,
        updated_by: userId,
      };

      let expenseId = editingId;
      if (editingId) {
        const { error: err } = await supabase
          .from('expenses')
          .update(payload)
          .eq('id', editingId);
        if (err) throw err;
      } else {
        const { data: inserted, error: err } = await supabase
          .from('expenses')
          .insert({ ...payload, created_by: userId })
          .select('id')
          .single();
        if (err) throw err;
        expenseId = inserted?.id ?? null;
      }

      if (file && expenseId) {
        await uploadAttachment(expenseId, file);
      }

      setShowForm(false);
      setEditingId(null);
      setSuccess(editingId ? 'Lançamento atualizado com sucesso.' : 'Lançamento registrado com sucesso.');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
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

  const handleDelete = useCallback(async () => {
    if (!confirmDelete) return;
    setError(null);
    setSuccess(null);
    const { error: err } = await supabase
      .from('expenses')
      .update({ deleted_at: new Date().toISOString(), updated_by: userId })
      .eq('id', confirmDelete.id);
    if (err) setError('Não foi possível excluir o lançamento.');
    else setSuccess('Lançamento excluído. O histórico foi preservado.');
    setConfirmDelete(null);
    await loadExpenses();
  }, [confirmDelete, loadExpenses, userId]);

  const openReceipts = useCallback(async (expense: Expense) => {
    const requestId = ++receiptRequestRef.current;
    setError(null);
    setReceiptViewer(expense);
    setReceiptUrls({});
    setLoadingReceipts(true);

    const files = attachments[expense.id] ?? [];
    if (files.length === 0) {
      setLoadingReceipts(false);
      return;
    }

    const paths = files.map((attachment) => attachment.storage_path);
    const { data, error: urlError } = await supabase.storage
      .from('receipts')
      .createSignedUrls(paths, 3600);

    if (requestId !== receiptRequestRef.current || !mountedRef.current) return;

    const signedUrls = data ?? [];
    const result: Record<string, string> = {};
    let failed = Boolean(urlError);

    for (const attachment of files) {
      const match = signedUrls.find((entry) => entry.path === attachment.storage_path);
      if (match?.signedUrl && !match.error) result[attachment.id] = match.signedUrl;
      else failed = true;
    }
    if (signedUrls.length < files.length) failed = true;

    if (failed) setError('Não foi possível abrir um ou mais comprovantes.');
    setReceiptUrls(result);
    setLoadingReceipts(false);
  }, [attachments]);

  const removeAttachment = useCallback(async (attachment: Attachment) => {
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
  }, [loadExpenses]);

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

      <FiltersBar
        searchInput={searchInput}
        filters={filters}
        teams={teams}
        categories={categories}
        onSearchInputChange={onSearchInputChange}
        onFilterChange={onFilterChange}
      />

      <Modal
        open={showForm}
        onClose={() => {
          setShowForm(false);
          setEditingId(null);
          setLocationFormOpen(false);
        }}
        closable={!saving && !locationFormOpen}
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
              <DatePicker
                id="expDate"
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
              <Select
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
              </Select>
            </div>
            <div>
              <label className="label" htmlFor="expTeam">Equipe responsável *</label>
              <Select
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
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="expLocation">Local (opcional)</label>
              <div id="expLocation">
                <LocationSelect
                  locations={locationOptions}
                  value={form.location_id}
                  onChange={(value) => setForm({ ...form, location_id: value })}
                  onCreate={() => setLocationFormOpen(true)}
                  disabled={saving}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-ink-400 dark:text-ink-500">
                Apenas locais ativos aparecem na lista. Locais inativos continuam no histórico.
              </p>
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
              <div className="rounded-xl border-2 border-dashed border-ink-200 bg-ink-50/60 p-3 transition hover:border-primary-300 dark:border-line dark:bg-ink-800">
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <div>
            <p className="section-label">Histórico</p>
            <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Lista de lançamentos</h2>
          </div>
          <span className="tag bg-expense-50 text-expense-700 dark:bg-expense-500/10 dark:text-expense-300">
            Registros encontrados: {totalCount} · Total da página atual: {formatCurrency(pageSum)}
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
          <ExpensesList
            expenses={expenses}
            attachments={attachments}
            canManageFinances={canManageFinances}
            pageSum={pageSum}
            onOpenReceipts={openReceipts}
            onStartEdit={startEdit}
            onRequestDelete={requestDelete}
          />
        )}

        {!loading && expenses.length > 0 && (
          <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 px-5 py-4 dark:border-line" aria-label="Paginação">
            <p className="text-xs font-semibold text-ink-400 dark:text-ink-500">
              Página {currentPage} de {totalPages} · {PAGE_SIZE} registros por página
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button className="btn-secondary py-1.5 text-xs" onClick={() => setPage(1)} disabled={currentPage <= 1}>
                Primeira
              </button>
              <button className="btn-secondary py-1.5 text-xs" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={currentPage <= 1}>
                Anterior
              </button>
              <button className="btn-secondary py-1.5 text-xs" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages}>
                Próxima
              </button>
              <button className="btn-secondary py-1.5 text-xs" onClick={() => setPage(totalPages)} disabled={currentPage >= totalPages}>
                Última
              </button>
            </div>
          </nav>
        )}

        <p className="flex items-center gap-1.5 border-t border-ink-100 px-5 py-3 text-xs text-ink-400 dark:border-line dark:text-ink-500">
          <Paperclip className="h-3.5 w-3.5" /> Comprovantes ficam armazenados de forma privada e anexados ao lançamento.
        </p>
      </section>

      <ReceiptViewer
        expense={receiptViewer}
        attachments={attachments}
        receiptUrls={receiptUrls}
        loading={loadingReceipts}
        canManageFinances={canManageFinances}
        onClose={closeReceiptViewer}
        onRemoveAttachment={removeAttachment}
      />

      <ConfirmDelete expense={confirmDelete} onCancel={cancelDelete} onConfirm={handleDelete} />

      <LocationFormModal
        open={locationFormOpen}
        onClose={() => setLocationFormOpen(false)}
        onSaved={handleLocationSaved}
      />
    </div>
  );
}
