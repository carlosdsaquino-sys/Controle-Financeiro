import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  FileDown,
  FileSearch,
  FileSpreadsheet,
  Layers3,
  MapPin,
  Tags,
  Users,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { themedColorForName } from '@/lib/accents';
import DatePicker from '@/components/ui/DatePicker';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import StatCard from '@/components/ui/StatCard';
import type { Category, Expense, Location, Team } from '@/types';

interface Filters {
  from: string;
  to: string;
  teamId: string;
  categoryId: string;
  locationId: string;
}

type Preset = 'month' | 'quarter' | 'year' | 'all';

const emptyFilters: Filters = { from: '', to: '', teamId: '', categoryId: '', locationId: '' };

function toIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function presetRange(preset: Exclude<Preset, 'all'>): { from: string; to: string } {
  const now = new Date();
  const start =
    preset === 'month'
      ? new Date(now.getFullYear(), now.getMonth(), 1)
      : preset === 'quarter'
        ? new Date(now.getFullYear(), now.getMonth() - 2, 1)
        : new Date(now.getFullYear(), 0, 1);
  return { from: toIso(start), to: toIso(now) };
}

const presets: { id: Preset; label: string }[] = [
  { id: 'month', label: 'Este mês' },
  { id: 'quarter', label: '3 meses' },
  { id: 'year', label: 'Este ano' },
  { id: 'all', label: 'Todo o período' },
];

function describePeriod(from: string, to: string): string {
  if (from && to) return `${formatDate(from)} a ${formatDate(to)}`;
  if (from) return `A partir de ${formatDate(from)}`;
  if (to) return `Até ${formatDate(to)}`;
  return 'Todo o período';
}

export default function ReportsPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [teams, setTeams] = useState<Pick<Team, 'id' | 'name'>[]>([]);
  const [categories, setCategories] = useState<Pick<Category, 'id' | 'name'>[]>([]);
  const [locations, setLocations] = useState<Pick<Location, 'id' | 'name' | 'active'>[]>([]);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const loadReport = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from('expenses')
      .select(
        'id, expense_date, description, amount, team_id, category_id, location_id, created_at, updated_at, deleted_at, team:teams(id, name), category:categories(id, name), location:locations(id, name, active)',
      )
      .is('deleted_at', null)
      .order('expense_date', { ascending: false });

    if (filters.from) query = query.gte('expense_date', filters.from);
    if (filters.to) query = query.lte('expense_date', filters.to);
    if (filters.teamId) query = query.eq('team_id', filters.teamId);
    if (filters.categoryId) query = query.eq('category_id', filters.categoryId);
    if (filters.locationId) query = query.eq('location_id', filters.locationId);

    const { data, error: err } = await query;
    if (err) setError('Não foi possível carregar o relatório.');
    else {
      setExpenses((data as unknown as Expense[]) ?? []);
      setError(null);
    }
    setLoading(false);
  }, [filters]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const byTeam = useMemo(() => {
    const map = new Map<string, { name: string; total: number; count: number }>();
    expenses.forEach((e) => {
      const key = e.team_id;
      const entry = map.get(key) ?? { name: e.team?.name ?? 'Sem equipe', total: 0, count: 0 };
      entry.total += Number(e.amount);
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [expenses]);

  const byCategory = useMemo(() => {
    const map = new Map<string, { name: string; total: number; count: number }>();
    expenses.forEach((e) => {
      const key = e.category_id;
      const entry = map.get(key) ?? { name: e.category?.name ?? 'Outros', total: 0, count: 0 };
      entry.total += Number(e.amount);
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [expenses]);

  const byLocation = useMemo(() => {
    const map = new Map<string, { name: string; total: number; count: number }>();
    expenses.forEach((e) => {
      const key = e.location_id ?? 'none';
      const entry = map.get(key) ?? { name: e.location?.name ?? 'Sem local', total: 0, count: 0 };
      entry.total += Number(e.amount);
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [expenses]);

  const total = useMemo(() => expenses.reduce((s, e) => s + Number(e.amount), 0), [expenses]);

  const reportRows = useMemo(
    () =>
      expenses.map((e) => ({
        Data: e.expense_date.split('-').reverse().join('/'),
        Descrição: e.description,
        Equipe: e.team?.name ?? '',
        Local: e.location?.name ?? 'Sem local',
        Categoria: e.category?.name ?? '',
        Valor: Number(e.amount),
      })),
    [expenses],
  );

  function applyPreset(preset: Preset) {
    if (preset === 'all') {
      setFilters((prev) => ({ ...prev, from: '', to: '' }));
      return;
    }
    const range = presetRange(preset);
    setFilters((prev) => ({ ...prev, ...range }));
  }

  function activePreset(): Preset | null {
    if (!filters.from && !filters.to) return 'all';
    for (const preset of ['month', 'quarter', 'year'] as const) {
      const range = presetRange(preset);
      if (filters.from === range.from && filters.to === range.to) return preset;
    }
    return null;
  }

  async function exportExcel() {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.json_to_sheet(reportRows);
    sheet['!cols'] = [{ wch: 12 }, { wch: 40 }, { wch: 20 }, { wch: 22 }, { wch: 20 }, { wch: 14 }];
    const teamSummary = XLSX.utils.json_to_sheet(
      byTeam.map((t) => ({ Equipe: t.name, Lançamentos: t.count, Total: Number(t.total.toFixed(2)) })),
    );
    const locationSummary = XLSX.utils.json_to_sheet(
      byLocation.map((l) => ({ Local: l.name, Lançamentos: l.count, Total: Number(l.total.toFixed(2)) })),
    );
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Lançamentos');
    XLSX.utils.book_append_sheet(book, teamSummary, 'Resumo por equipe');
    XLSX.utils.book_append_sheet(book, locationSummary, 'Resumo por local');
    XLSX.writeFile(book, 'relatorio-despesas.xlsx');
  }

  async function exportPdf() {
    const { exportExpensesReportPdf } = await import('@/lib/pdfReport');
    const teamLabel = filters.teamId
      ? teams.find((team) => team.id === filters.teamId)?.name ?? 'Equipe selecionada'
      : 'Todas as equipes';
    const categoryLabel = filters.categoryId
      ? categories.find((category) => category.id === filters.categoryId)?.name ?? 'Categoria selecionada'
      : 'Todas as categorias';
    const locationLabel = filters.locationId
      ? locations.find((location) => location.id === filters.locationId)?.name ?? 'Local selecionado'
      : 'Todos os locais';

    exportExpensesReportPdf({
      expenses,
      byTeam,
      byCategory,
      byLocation,
      total,
      periodLabel: describePeriod(filters.from, filters.to),
      teamLabel,
      categoryLabel,
      locationLabel,
      includeLocationColumn: true,
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        description="Análise completa de despesas com exportação."
        icon={BarChart3}
        accent="purple"
        eyebrow="Análises"
        actions={
          <>
            <button className="btn-excel" onClick={exportExcel} disabled={expenses.length === 0}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </button>
            <button className="btn-pdf" onClick={exportPdf} disabled={expenses.length === 0}>
              <FileDown className="h-4 w-4" /> PDF
            </button>
          </>
        }
      />

      {error && (
        <div className="alert-error">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="section-label">
            <CalendarDays className="h-3.5 w-3.5 text-report-500" /> Período
          </p>
          <button className="btn-secondary py-1.5 text-xs" onClick={() => setFilters(emptyFilters)}>
            Limpar filtros
          </button>
        </div>
        <div className="mb-5 flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset.id}
              onClick={() => applyPreset(preset.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-all duration-200 ${
                activePreset() === preset.id
                  ? 'bg-gradient-to-r from-report-500 to-report-600 text-white shadow-soft'
                  : 'border border-ink-200 bg-white text-ink-500 hover:border-report-300 hover:text-report-700 dark:border-line dark:bg-ink-800 dark:text-ink-400 dark:hover:text-report-300'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <DatePicker
            className="pl-9"
            title="Data inicial"
            iconClassName="text-report-500"
            value={filters.from}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })}
          />
          <DatePicker
            className="pl-9"
            title="Data final"
            iconClassName="text-expense-500"
            value={filters.to}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })}
          />
          <div className="relative">
            <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
            <Select className="input appearance-none pl-9" value={filters.teamId} onChange={(e) => setFilters({ ...filters, teamId: e.target.value })} aria-label="Filtrar por equipe">
              <option value="">Todas as equipes</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </div>
          <div className="relative">
            <Tags className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-positive-600" />
            <Select className="input appearance-none pl-9" value={filters.categoryId} onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })} aria-label="Filtrar por categoria">
              <option value="">Todas as categorias</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-info-500" />
            <Select className="input appearance-none pl-9" value={filters.locationId} onChange={(e) => setFilters({ ...filters, locationId: e.target.value })} aria-label="Filtrar por local">
              <option value="">Todos os locais</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}{location.active ? '' : ' (inativo)'}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total do período" value={formatCurrency(total)} icon={Layers3} accent="purple" hint="Soma dos lançamentos filtrados" />
        <StatCard label="Lançamentos" value={String(expenses.length)} icon={FileSpreadsheet} accent="cyan" hint="Registros considerados" />
        <StatCard label="Equipes" value={String(byTeam.length)} icon={Users} accent="green" hint="Com lançamentos no filtro" />
        <StatCard label="Categorias" value={String(byCategory.length)} icon={Tags} accent="orange" hint="Presentes no filtro" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-primary-500/15 dark:text-ink-200">
              <Users className="h-4 w-4" />
            </span>
            <h2 className="font-display text-base font-bold text-ink-900 dark:text-white">Resumo por equipe</h2>
          </div>
          {byTeam.length === 0 ? (
            <EmptyState icon={Users} title="Sem equipes no filtro" description="Nenhum lançamento foi encontrado para este período." accent="cyan" compact />
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="table-modern">
                <thead>
                  <tr>
                    <th>Equipe</th>
                    <th className="text-right">Lançamentos</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {byTeam.map((t) => (
                    <tr key={t.name}>
                      <td className="font-semibold text-ink-800 dark:text-ink-100">{t.name}</td>
                      <td className="text-right text-ink-500 tabular-nums dark:text-ink-400">{t.count}</td>
                      <td className="text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">{formatCurrency(t.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-positive-100 text-positive-700 dark:bg-positive-500/15 dark:text-positive-300">
              <Tags className="h-4 w-4" />
            </span>
            <h2 className="font-display text-base font-bold text-ink-900 dark:text-white">Resumo por categoria</h2>
          </div>
          {byCategory.length === 0 ? (
            <EmptyState icon={Tags} title="Sem categorias no filtro" description="Nenhum lançamento foi encontrado para este período." accent="green" compact />
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="table-modern">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th className="text-right">Lançamentos</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {byCategory.map((c) => (
                    <tr key={c.name}>
                      <td>
                        <span className="inline-flex items-center gap-2 font-semibold text-ink-800 dark:text-ink-100">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: themedColorForName(c.name) }} />
                          {c.name}
                        </span>
                      </td>
                      <td className="text-right text-ink-500 tabular-nums dark:text-ink-400">{c.count}</td>
                      <td className="text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">{formatCurrency(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-primary-500/15 dark:text-ink-200">
              <MapPin className="h-4 w-4" />
            </span>
            <div>
              <p className="section-label">Locais</p>
              <h2 className="mt-1 font-display text-base font-bold text-ink-900 dark:text-white">Resumo por local</h2>
            </div>
          </div>
          <span className="tag bg-info-50 text-info-700 dark:bg-primary-500/10 dark:text-ink-200">
            {byLocation.length} local(is) no filtro
          </span>
        </div>
        {byLocation.length === 0 ? (
          <EmptyState icon={MapPin} title="Sem locais no filtro" description="Nenhum lançamento foi encontrado para este período." accent="cyan" compact />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern">
              <thead>
                <tr>
                  <th>Local</th>
                  <th className="text-right">Lançamentos</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Participação</th>
                </tr>
              </thead>
              <tbody>
                {byLocation.map((location) => (
                  <tr key={location.name}>
                    <td className="font-semibold text-ink-800 dark:text-ink-100">{location.name}</td>
                    <td className="text-right text-ink-500 tabular-nums dark:text-ink-400">{location.count}</td>
                    <td className="text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">{formatCurrency(location.total)}</td>
                    <td className="text-right text-ink-500 tabular-nums dark:text-ink-400">
                      {total > 0 ? `${((location.total / total) * 100).toFixed(1)}%` : '0%'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <div>
            <p className="section-label">Detalhamento</p>
            <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Comparativo entre equipes</h2>
          </div>
          <span className="tag bg-report-50 text-report-700 dark:bg-primary-500/10 dark:text-ink-200">
            {formatCurrency(total)}
          </span>
        </div>
        {byTeam.length === 0 ? (
          <EmptyState icon={BarChart3} title="Sem dados para o período" description="Ajuste o período ou os filtros para visualizar o comparativo." accent="purple" compact />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern">
              <thead>
                <tr>
                  <th>Equipe</th>
                  <th className="text-right">Participação</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {byTeam.map((t) => (
                  <tr key={t.name}>
                    <td className="font-medium text-ink-800 dark:text-ink-100">{t.name}</td>
                    <td className="text-right text-ink-500 tabular-nums dark:text-ink-400">
                      {total > 0 ? `${((t.total / total) * 100).toFixed(1)}%` : '0%'}
                    </td>
                    <td className="text-right font-display font-bold text-ink-900 tabular-nums dark:text-white">{formatCurrency(t.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <h2 className="font-display text-base font-bold text-ink-900 dark:text-white">Detalhamento dos lançamentos</h2>
          <span className="text-sm font-bold text-report-700 tabular-nums dark:text-ink-200">{formatCurrency(total)}</span>
        </div>
        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="hidden h-4 w-24 sm:block" />
                <Skeleton className="h-4 w-28" />
              </div>
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState icon={FileSearch} title="Nenhum lançamento nos filtros" description="Experimente ampliar o período ou remover algum filtro." accent="purple" compact />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern min-w-[880px]">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Equipe</th>
                  <th>Local</th>
                  <th>Categoria</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap text-xs font-semibold text-ink-500 tabular-nums dark:text-ink-400">
                      {e.expense_date.split('-').reverse().join('/')}
                    </td>
                    <td className="max-w-[280px] truncate font-medium text-ink-800 dark:text-ink-100">{e.description}</td>
                    <td className="whitespace-nowrap text-ink-500 dark:text-ink-400">{e.team?.name ?? '—'}</td>
                    <td className="whitespace-nowrap text-ink-500 dark:text-ink-400">
                      {e.location ? (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-info-500" />
                          {e.location.name}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-400 dark:text-ink-500">Sem local</span>
                      )}
                    </td>
                    <td>
                      <span className="inline-flex items-center gap-2 whitespace-nowrap text-ink-500 dark:text-ink-400">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: themedColorForName(e.category?.name ?? 'Outros') }} />
                        {e.category?.name ?? 'Outros'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">
                      {formatCurrency(Number(e.amount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
