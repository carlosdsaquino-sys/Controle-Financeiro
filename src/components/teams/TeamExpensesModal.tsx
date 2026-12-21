import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDollarSign,
  MapPin,
  Paperclip,
  Receipt,
  Search,
  Tags,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { themedColorForName } from '@/lib/accents';
import DatePicker from '@/components/ui/DatePicker';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import type { Team } from '@/types';
import {
  chunkValues,
  emptyTeamExpenseFilters,
  filterTeamExpenses,
  getCategoryOptions,
  getLocationOptions,
  hasActiveFilters,
  sumTeamExpenses,
  type TeamDetailExpense,
  type TeamExpenseFilters,
} from './teamExpenses';

interface TeamExpensesModalProps {
  team: Team;
  open: boolean;
  onClose: () => void;
}

interface ReceiptAttachment {
  id: string;
  expense_id: string;
  storage_path: string;
  file_name: string;
}

interface ProfileNameRow {
  id: string;
  full_name: string | null;
  email: string | null;
}

const QUERY_CHUNK_SIZE = 100;

export default function TeamExpensesModal({ team, open, onClose }: TeamExpensesModalProps) {
  const [expenses, setExpenses] = useState<TeamDetailExpense[]>([]);
  const [attachments, setAttachments] = useState<Record<string, ReceiptAttachment[]>>({});
  const [profileNames, setProfileNames] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<TeamExpenseFilters>(emptyTeamExpenseFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auxError, setAuxError] = useState<string | null>(null);
  const [openingReceipt, setOpeningReceipt] = useState<string | null>(null);
  const requestRef = useRef(0);
  const mountedRef = useRef(true);

  const teamId = team.id;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
  }, []);

  const loadExpenses = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    setAuxError(null);

    const { data, error: fetchError } = await supabase
      .from('expenses')
      .select(
        'id, expense_date, description, amount, category_id, location_id, created_by, deleted_at, category:categories(id, name), location:locations(id, name, active)',
      )
      .eq('team_id', teamId)
      .is('deleted_at', null)
      .order('expense_date', { ascending: false })
      .order('id', { ascending: false });

    if (requestId !== requestRef.current || !mountedRef.current) return;

    if (fetchError) {
      setError('Não foi possível carregar as despesas desta equipe.');
      setExpenses([]);
      setAttachments({});
      setProfileNames({});
      setLoading(false);
      return;
    }

    const list = (data ?? []) as unknown as TeamDetailExpense[];
    setExpenses(list);
    setLoading(false);

    const ids = list.map((expense) => expense.id);
    if (ids.length === 0) {
      setAttachments({});
      setProfileNames({});
      return;
    }

    const creatorIds = Array.from(new Set(list.map((expense) => expense.created_by).filter(Boolean)));

    const [attachmentResults, profileResults] = await Promise.all([
      Promise.all(
        chunkValues(ids, QUERY_CHUNK_SIZE).map((chunk) =>
          supabase
            .from('expense_attachments')
            .select('id, expense_id, storage_path, file_name')
            .in('expense_id', chunk),
        ),
      ),
      Promise.all(
        chunkValues(creatorIds, QUERY_CHUNK_SIZE).map((chunk) =>
          supabase.from('profiles').select('id, full_name, email').in('id', chunk),
        ),
      ),
    ]);

    if (requestId !== requestRef.current || !mountedRef.current) return;

    const grouped: Record<string, ReceiptAttachment[]> = {};
    let attachmentsFailed = false;
    for (const result of attachmentResults) {
      if (result.error) {
        attachmentsFailed = true;
        continue;
      }
      for (const row of (result.data ?? []) as ReceiptAttachment[]) {
        grouped[row.expense_id] = [...(grouped[row.expense_id] ?? []), row];
      }
    }
    setAttachments(grouped);

    const names: Record<string, string> = {};
    let profilesFailed = false;
    for (const result of profileResults) {
      if (result.error) {
        profilesFailed = true;
        continue;
      }
      for (const row of (result.data ?? []) as ProfileNameRow[]) {
        names[row.id] = row.full_name?.trim() || row.email || 'Usuário';
      }
    }
    setProfileNames(names);

    if (attachmentsFailed) setAuxError('Alguns comprovantes não puderam ser carregados.');
    else if (profilesFailed) setAuxError('Alguns responsáveis não puderam ser carregados.');
  }, [teamId]);

  useEffect(() => {
    if (!open) return;
    setFilters(emptyTeamExpenseFilters);
    void loadExpenses();
  }, [open, loadExpenses]);

  const filteredExpenses = useMemo(
    () => filterTeamExpenses(expenses, filters),
    [expenses, filters],
  );
  const categoryOptions = useMemo(() => getCategoryOptions(expenses), [expenses]);
  const locationOptions = useMemo(() => getLocationOptions(expenses), [expenses]);
  const total = useMemo(() => sumTeamExpenses(filteredExpenses), [filteredExpenses]);
  const filtersActive = hasActiveFilters(filters);

  function changeFilter<K extends keyof TeamExpenseFilters>(
    field: K,
    value: TeamExpenseFilters[K],
  ) {
    setFilters((current) => ({ ...current, [field]: value }));
  }

  const openReceipt = useCallback(
    async (expense: TeamDetailExpense) => {
      const files = attachments[expense.id] ?? [];
      if (files.length === 0) return;

      setAuxError(null);
      setOpeningReceipt(expense.id);
      const { data, error: urlError } = await supabase.storage
        .from('receipts')
        .createSignedUrls(files.map((file) => file.storage_path), 3600);
      setOpeningReceipt(null);

      if (urlError) {
        setAuxError('Não foi possível abrir os comprovantes.');
        return;
      }

      let opened = 0;
      for (const file of files) {
        const match = data?.find((entry) => entry.path === file.storage_path);
        if (!match?.signedUrl || match.error) continue;
        // Com `noopener`, window.open retorna null mesmo quando a aba é aberta.
        window.open(match.signedUrl, '_blank', 'noopener,noreferrer');
        opened += 1;
      }
      if (opened === 0) setAuxError('Não foi possível abrir os comprovantes.');
    },
    [attachments],
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Despesas de ${team.name}`}
      description={team.description?.trim() || 'Equipe sem descrição cadastrada.'}
      icon={Receipt}
      accent="cyan"
      size="xl"
      footer={
        <button type="button" className="btn-secondary" onClick={onClose}>
          Fechar
        </button>
      }
    >
      <div className="space-y-5">
        {error && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" className="font-semibold underline" onClick={() => void loadExpenses()}>
              Tentar novamente
            </button>
          </div>
        )}
        {auxError && (
          <div className="alert-error" role="alert">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {auxError}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-ink-100 bg-ink-50/70 p-3.5 dark:border-line dark:bg-ink-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Status da equipe</p>
            <span
              className={`tag mt-2 ${
                team.active
                  ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                  : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
              }`}
            >
              {team.active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
              {team.active ? 'Ativa' : 'Inativa'}
            </span>
          </div>
          <div className="rounded-xl border border-ink-100 bg-ink-50/70 p-3.5 dark:border-line dark:bg-ink-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Despesas exibidas</p>
            <p className="mt-2 flex items-center gap-2 font-display text-xl font-bold text-ink-900 tabular-nums dark:text-white">
              <Receipt className="h-4 w-4 text-info-500" /> {filteredExpenses.length}
            </p>
          </div>
          <div className="rounded-xl border border-ink-100 bg-ink-50/70 p-3.5 dark:border-line dark:bg-ink-800">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400">Total gasto</p>
            <p className="mt-2 flex items-center gap-2 font-display text-xl font-bold text-expense-600 tabular-nums dark:text-expense-300">
              <CircleDollarSign className="h-4 w-4" /> {formatCurrency(total)}
            </p>
          </div>
        </section>

        {!loading && expenses.length > 0 && (
          <section className="card p-4">
            <p className="section-label mb-4">
              <Search className="h-3.5 w-3.5" /> Filtros do detalhamento
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  className="input pl-9"
                  placeholder="Pesquisar descrição..."
                  aria-label="Pesquisar por descrição"
                  value={filters.search}
                  onChange={(event) => changeFilter('search', event.target.value)}
                />
              </div>
              <div className="relative">
                <Tags className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
                <Select
                  className="input appearance-none pl-9"
                  aria-label="Filtrar por categoria"
                  value={filters.categoryId}
                  onChange={(event) => changeFilter('categoryId', event.target.value)}
                >
                  <option value="">Todas as categorias</option>
                  {categoryOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </Select>
              </div>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
                <Select
                  className="input appearance-none pl-9"
                  aria-label="Filtrar por local"
                  value={filters.locationId}
                  onChange={(event) => changeFilter('locationId', event.target.value)}
                >
                  <option value="">Todos os locais</option>
                  {locationOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.name}</option>
                  ))}
                </Select>
              </div>
              <DatePicker
                className="pl-9"
                title="Data inicial"
                aria-label="Data inicial"
                iconClassName="text-report-500"
                value={filters.from}
                onChange={(event) => changeFilter('from', event.target.value)}
              />
              <DatePicker
                className="pl-9"
                title="Data final"
                aria-label="Data final"
                iconClassName="text-expense-500"
                value={filters.to}
                onChange={(event) => changeFilter('to', event.target.value)}
              />
            </div>
            {filtersActive && (
              <button
                type="button"
                className="mt-3 text-xs font-semibold text-primary-600 hover:underline dark:text-primary-300"
                onClick={() => setFilters(emptyTeamExpenseFilters)}
              >
                Limpar filtros
              </button>
            )}
          </section>
        )}

        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex items-center gap-3">
                <Skeleton className="h-9 w-9" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-8 w-24" />
              </div>
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="Nenhuma despesa para esta equipe"
            description="Os lançamentos vinculados a esta equipe aparecerão aqui."
            accent="cyan"
            compact
          />
        ) : filteredExpenses.length === 0 ? (
          <EmptyState
            icon={Search}
            title="Nenhuma despesa encontrada"
            description="Ajuste os filtros para visualizar outros lançamentos."
            accent="cyan"
            compact
            action={
              <button type="button" className="btn-secondary" onClick={() => setFilters(emptyTeamExpenseFilters)}>
                Limpar filtros
              </button>
            }
          />
        ) : (
          <>
            <div className="scroll-thin overflow-x-auto">
              <table className="table-modern min-w-[860px]">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Categoria</th>
                    <th>Local</th>
                    <th>Responsável</th>
                    <th className="text-right">Comprovante</th>
                    <th className="text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.map((expense) => {
                    const files = attachments[expense.id] ?? [];
                    return (
                      <tr key={expense.id}>
                        <td className="whitespace-nowrap text-xs font-medium text-ink-500 tabular-nums dark:text-ink-400">
                          {formatDate(expense.expense_date)}
                        </td>
                        <td className="max-w-[260px]">
                          <div className="flex items-center gap-2.5">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-50 text-primary-600 dark:bg-primary-500/10 dark:text-ink-200">
                              <Receipt className="h-4 w-4" />
                            </span>
                            <span className="truncate font-semibold text-ink-800 dark:text-ink-100">
                              {expense.description}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="tag whitespace-nowrap bg-ink-100/80 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: themedColorForName(expense.category?.name ?? 'Outros') }}
                            />
                            {expense.category?.name ?? 'Outros'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          {expense.location ? (
                            <span className="inline-flex items-center gap-1.5 text-ink-600 dark:text-ink-300">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-info-500" />
                              {expense.location.name}
                              {!expense.location.active && (
                                <span className="tag bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">Inativo</span>
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-ink-400 dark:text-ink-500">Sem local</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs text-ink-600 dark:text-ink-300">
                            <User className="h-3.5 w-3.5 shrink-0 text-ink-400" />
                            {profileNames[expense.created_by] ?? 'Não informado'}
                          </span>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="icon-btn relative ml-auto disabled:opacity-40"
                            onClick={() => void openReceipt(expense)}
                            disabled={files.length === 0 || openingReceipt === expense.id}
                            title={files.length === 0 ? 'Sem comprovantes' : `Ver ${files.length} comprovante(s)`}
                          >
                            <Paperclip className="h-4 w-4" />
                            {files.length > 0 && (
                              <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-info-600 px-1 text-[9px] font-bold text-white">
                                {files.length}
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="whitespace-nowrap text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">
                          {formatCurrency(Number(expense.amount))}
                        </td>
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
                      {formatCurrency(total)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="flex items-center justify-end gap-1.5 text-xs text-ink-400 dark:text-ink-500">
              <Users className="h-3.5 w-3.5" />
              {filteredExpenses.length} despesa(s) considerada(s) no total acima.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
