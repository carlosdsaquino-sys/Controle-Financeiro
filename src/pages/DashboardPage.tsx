import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar as BarShape,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  PieChart,
  Pie,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CalendarRange,
  LayoutDashboard,
  LineChart as LineIcon,
  PieChart as PieIcon,
  TrendingUp,
  Users,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/context/theme';
import { formatCurrency, monthLabel } from '@/lib/format';
import { chartColors, themedColorAlpha, themedColorForName } from '@/lib/accents';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import Skeleton from '@/components/ui/Skeleton';
import StatCard from '@/components/ui/StatCard';
import type { Expense } from '@/types';

interface DashboardData {
  expenses: Expense[];
  teamCount: number;
}

const tooltipStyle = {
  borderRadius: 14,
  border: `1px solid ${chartColors.tooltipBorder}`,
  boxShadow: chartColors.tooltipShadow,
  fontSize: 12,
  padding: '10px 12px',
};

const labelStyle = {
  color: chartColors.tick,
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.12em',
  textTransform: 'uppercase' as const,
};

export default function DashboardPage() {
  const { theme } = useTheme();
  const [data, setData] = useState<DashboardData>({ expenses: [], teamCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<'month' | 'year'>('month');

  useEffect(() => {
    (async () => {
      setLoading(true);
      const yearStart = new Date();
      yearStart.setMonth(0, 1);
      const yearStartStr = yearStart.toISOString().slice(0, 10);

      const [expRes, teamsRes] = await Promise.all([
        supabase
          .from('expenses')
          .select(
            'id, expense_date, description, amount, team_id, category_id, created_at, updated_at, deleted_at, team:teams(id, name), category:categories(id, name)',
          )
          .is('deleted_at', null)
          .gte('expense_date', yearStartStr)
          .order('expense_date', { ascending: false }),
        supabase.from('teams').select('id', { count: 'exact', head: true }),
      ]);

      if (expRes.error || teamsRes.error) {
        setError('Não foi possível carregar os dados do painel.');
      } else {
        setData({
          expenses: (expRes.data as unknown as Expense[]) ?? [],
          teamCount: teamsRes.count ?? 0,
        });
        setError(null);
      }
      setLoading(false);
    })();
  }, []);

  const filtered = useMemo(() => {
    if (period === 'month') {
      const now = new Date();
      const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      return data.expenses.filter((e) => e.expense_date.startsWith(prefix));
    }
    return data.expenses;
  }, [data.expenses, period]);

  const stats = useMemo(() => {
    const total = filtered.reduce((s, e) => s + Number(e.amount), 0);
    const yearTotal = data.expenses.reduce((s, e) => s + Number(e.amount), 0);
    return { total, yearTotal, count: filtered.length, teamCount: data.teamCount };
  }, [filtered, data.expenses, data.teamCount]);

  const byCategory = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((e) => {
      const key = e.category?.name ?? 'Outros';
      map.set(key, (map.get(key) ?? 0) + Number(e.amount));
    });
    return Array.from(map, ([name, value]) => ({ name, value: Number(value.toFixed(2)) }));
  }, [filtered]);

  const byTeam = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((e) => {
      const key = e.team?.name ?? 'Sem equipe';
      map.set(key, (map.get(key) ?? 0) + Number(e.amount));
    });
    return Array.from(map, ([name, value]) => ({ name, value: Number(value.toFixed(2)) }));
  }, [filtered]);

  const monthly = useMemo(() => {
    const map = new Map<string, number>();
    data.expenses.forEach((e) => {
      const key = e.expense_date.slice(0, 7);
      map.set(key, (map.get(key) ?? 0) + Number(e.amount));
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => {
        const [y, m] = key.split('-').map(Number);
        return { month: monthLabel(new Date(y, m - 1, 1)), total: Number(value.toFixed(2)) };
      });
  }, [data.expenses]);

  // Gráfico de Tendência — cores próprias deste componente, por tema.
  const isDark = theme === 'dark';

  const trend = isDark
    ? {
        accent: '#72021C',
        grid: '#303030',
        tick: '#A8A29E',
        areaTopOpacity: 0.38,
        dotFill: '#151515',
        activeDotStroke: '#FFFFFF',
        tooltipStyle: {
          borderRadius: 14,
          border: '1px solid #303030',
          backgroundColor: '#151515',
          color: '#FFFFFF',
          boxShadow: '0 16px 32px -20px rgba(0, 0, 0, 0.9)',
          fontSize: 12,
          padding: '10px 12px',
        },
        labelStyle: {
          color: '#ECD3B4',
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.12em',
          textTransform: 'uppercase' as const,
        },
        itemStyle: { color: '#FFFFFF', fontWeight: 600 },
      }
    : {
        accent: '#0231CC',
        grid: '#E5E7EB',
        tick: '#6B7280',
        areaTopOpacity: 0.22,
        dotFill: '#FFFFFF',
        activeDotStroke: '#FFFFFF',
        tooltipStyle: {
          borderRadius: 14,
          border: '1px solid #E5E7EB',
          backgroundColor: '#FFFFFF',
          color: '#171717',
          boxShadow: '0 16px 32px -20px rgba(15, 23, 42, 0.28)',
          fontSize: 12,
          padding: '10px 12px',
        },
        labelStyle: {
          color: '#6B7280',
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: '0.12em',
          textTransform: 'uppercase' as const,
        },
        itemStyle: { color: '#171717', fontWeight: 600 },
      };

  const header = (
    <PageHeader
      title="Dashboard"
      description="Visão geral das despesas da organização."
      icon={LayoutDashboard}
      accent="blue"
      eyebrow="Visão geral"
      actions={
        <div className="inline-flex rounded-xl border border-ink-200 bg-white/80 p-1 shadow-sm dark:border-line dark:bg-ink-800">
          {(['month', 'year'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all duration-200 ${
                period === p
                  ? 'bg-gradient-to-r from-primary-500 to-primary-600 text-white shadow-glow'
                  : 'text-ink-500 hover:bg-ink-50 hover:text-ink-800 dark:text-ink-400 dark:hover:bg-ink-700 dark:hover:text-white'
              }`}
            >
              {p === 'month' ? <CalendarDays className="h-4 w-4" /> : <CalendarRange className="h-4 w-4" />}
              {p === 'month' ? 'Este mês' : 'Este ano'}
            </button>
          ))}
        </div>
      }
    />
  );

  if (loading) {
    return (
      <div>
        {header}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="card p-5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="mt-5 h-9 w-36" />
              <Skeleton className="mt-4 h-3 w-24" />
            </div>
          ))}
        </div>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="card p-5"><Skeleton className="h-[300px] w-full" /></div>
          <div className="card p-5"><Skeleton className="h-[300px] w-full" /></div>
        </div>
        <div className="card mt-6 p-5"><Skeleton className="h-[260px] w-full" /></div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        {header}
        <div className="alert-error mt-8">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Despesas do mês" value={formatCurrency(stats.total)} icon={TrendingUp} accent="orange" hint="No mês atual" />
        <StatCard label="Despesas do ano" value={formatCurrency(stats.yearTotal)} icon={CalendarRange} accent="blue" hint="Acumulado do ano" />
        <StatCard label="Lançamentos" value={String(stats.count)} icon={BookOpenCheck} accent="cyan" hint="Registros no período" />
        <StatCard label="Equipes" value={String(stats.teamCount)} icon={Users} accent="green" hint="Equipes cadastradas" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card category-legend-chart overflow-hidden p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="section-label">Análise</p>
              <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Gastos por categoria</h2>
            </div>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-report-100 text-report-600 dark:bg-primary-500/15 dark:text-ink-200">
              <PieIcon className="h-4 w-4" />
            </span>
          </div>
          {byCategory.length === 0 ? (
            <EmptyState
              icon={PieIcon}
              title="Nenhuma categoria no período"
              description="Quando houver lançamentos, os gastos serão distribuídos por categoria aqui."
              accent="purple"
              compact
            />
          ) : (
            <div className="mt-4 h-[260px] sm:h-[290px] xl:h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byCategory}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="52%"
                    outerRadius="80%"
                    paddingAngle={3}
                    stroke="none"
                    animationDuration={700}
                    animationEasing="ease-out"
                  >
                    {byCategory.map((entry) => (
                      <Cell key={entry.name} fill={themedColorForName(entry.name)} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} labelStyle={labelStyle} />
                  <Legend iconType="circle" iconSize={10} wrapperStyle={{ paddingTop: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card overflow-hidden p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="section-label">Comparativo</p>
              <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Gastos por equipe</h2>
            </div>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-info-100 text-info-700 dark:bg-primary-500/15 dark:text-ink-200">
              <BarChart3 className="h-4 w-4" />
            </span>
          </div>
          {byTeam.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="Nenhuma equipe no período"
              description="Os gastos por equipe aparecerão assim que houver lançamentos registrados."
              accent="cyan"
              compact
            />
          ) : (
            <div className="mt-4 h-[260px] sm:h-[290px] xl:h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byTeam} barSize={38} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="4 4" vertical={false} stroke={chartColors.grid} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: chartColors.tick }} />
                  <YAxis axisLine={false} tickLine={false} width={62} tick={{ fontSize: 11, fill: chartColors.tick }} />
                  <Tooltip
                    cursor={{ fill: themedColorAlpha(4, 0.08) }}
                    formatter={(v: number) => formatCurrency(v)}
                    contentStyle={tooltipStyle}
                    labelStyle={labelStyle}
                  />
                  <BarShape dataKey="value" radius={[8, 8, 4, 4]} animationDuration={700} animationEasing="ease-out">
                    {byTeam.map((entry, i) => (
                      <Cell key={entry.name} fill={themedColorAlpha(i + 3, 1)} />
                    ))}
                  </BarShape>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="card overflow-hidden p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="section-label">Tendência</p>
            <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Evolução mensal</h2>
          </div>
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary-100 text-primary-600 dark:bg-primary-500/15 dark:text-ink-200">
            <LineIcon className="h-4 w-4" />
          </span>
        </div>
        {monthly.length === 0 ? (
          <EmptyState
            icon={LineIcon}
            title="Sem evolução para exibir"
            description="A linha do tempo será gerada com base nos lançamentos do ano."
            accent="blue"
            compact
          />
        ) : (
          <div className="mt-4 h-[260px] sm:h-[300px] xl:h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthly} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="trendAreaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={trend.accent} stopOpacity={trend.areaTopOpacity} />
                    <stop offset="100%" stopColor={trend.accent} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 4" vertical={false} stroke={trend.grid} />
                <XAxis
                  dataKey="month"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: trend.tick }}
                  tickMargin={8}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={62}
                  tick={{ fontSize: 11, fill: trend.tick }}
                />
                <Tooltip
                  formatter={(v: number) => [formatCurrency(v), 'Valor']}
                  labelFormatter={(label) => String(label)}
                  contentStyle={trend.tooltipStyle}
                  labelStyle={trend.labelStyle}
                  itemStyle={trend.itemStyle}
                  cursor={{ stroke: trend.accent, strokeOpacity: 0.25, strokeDasharray: '4 4' }}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke={trend.accent}
                  strokeWidth={3}
                  fill="url(#trendAreaGradient)"
                  fillOpacity={1}
                  dot={{ r: 4, fill: trend.dotFill, stroke: trend.accent, strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: trend.accent, stroke: trend.activeDotStroke, strokeWidth: 3 }}
                  animationDuration={800}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <div>
            <p className="section-label">Mais recentes</p>
            <h2 className="mt-1 font-display text-lg font-bold text-ink-900 dark:text-white">Últimos lançamentos</h2>
          </div>
          <span className="tag bg-primary-50 text-primary-700 dark:bg-primary-500/10 dark:text-ink-200">
            {data.expenses.length} no ano
          </span>
        </div>
        {data.expenses.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title="Nenhum lançamento registrado"
            description="Os lançamentos do ano aparecerão nesta lista."
            accent="orange"
            compact
          />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern min-w-[720px]">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Equipe</th>
                  <th>Categoria</th>
                  <th className="text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.slice(0, 8).map((exp) => (
                  <tr key={exp.id}>
                    <td className="whitespace-nowrap text-xs font-semibold text-ink-500 tabular-nums dark:text-ink-400">
                      {exp.expense_date.split('-').reverse().join('/')}
                    </td>
                    <td className="max-w-[260px] truncate font-medium text-ink-800 dark:text-ink-100">{exp.description}</td>
                    <td className="whitespace-nowrap text-ink-500 dark:text-ink-400">{exp.team?.name ?? '—'}</td>
                    <td>
                      <span className="inline-flex items-center gap-2 whitespace-nowrap text-ink-500 dark:text-ink-400">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: themedColorForName(exp.category?.name ?? 'Outros') }} />
                        {exp.category?.name ?? 'Outros'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-right font-display font-bold text-expense-600 tabular-nums dark:text-expense-300">
                      {formatCurrency(Number(exp.amount))}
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
