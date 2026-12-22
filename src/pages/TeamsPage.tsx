import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDollarSign,
  Pencil,
  Plus,
  Receipt,
  Users,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import { formatCurrency } from '@/lib/format';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Skeleton from '@/components/ui/Skeleton';
import TeamExpensesModal from '@/components/teams/TeamExpensesModal';
import type { Team } from '@/types';

interface FormState {
  name: string;
  description: string;
}

interface TeamStat {
  total: number;
  count: number;
}

export default function TeamsPage() {
  // `canManageFinances` espelha `public.is_financeiro_or_admin()` no RLS:
  // admin e financeiro ativos cadastram; edição/ativação continuam só de admin.
  const { isAdmin, canManageFinances } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamStats, setTeamStats] = useState<Record<string, TeamStat>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editing, setEditing] = useState<Team | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<FormState>({ name: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [detailTeamId, setDetailTeamId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const detailTeam = teams.find((team) => team.id === detailTeamId) ?? null;

  const loadTeams = useCallback(async () => {
    setLoading(true);
    const [teamsRes, expensesRes] = await Promise.all([
      supabase.from('teams').select('*').order('name'),
      supabase.from('expenses').select('team_id, amount, deleted_at'),
    ]);

    const stats: Record<string, TeamStat> = {};
    (expensesRes.data ?? []).forEach((expense) => {
      if (expense.deleted_at) return;
      const current = stats[expense.team_id] ?? { total: 0, count: 0 };
      stats[expense.team_id] = {
        total: current.total + Number(expense.amount),
        count: current.count + 1,
      };
    });
    setTeamStats(stats);

    if (teamsRes.error) {
      setError('Não foi possível carregar as equipes.');
    } else {
      setTeams(teamsRes.data ?? []);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadTeams();
  }, [loadTeams]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 3500);
    return () => window.clearTimeout(timer);
  }, [success]);

  function startCreate() {
    setEditing(null);
    setForm({ name: '', description: '' });
    setShowForm(true);
  }

  function startEdit(team: Team) {
    setEditing(team);
    setForm({ name: team.name, description: team.description ?? '' });
    setShowForm(true);
  }

  function openDetails(team: Team) {
    setDetailTeamId(team.id);
    setDetailOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    const payload = { name: form.name.trim(), description: form.description.trim() || null };
    const result = editing
      ? await supabase.from('teams').update(payload).eq('id', editing.id)
      : await supabase.from('teams').insert(payload);
    if (result.error) {
      setError(
        result.error.message.includes('duplicate')
          ? 'Já existe uma equipe com este nome.'
          : 'Não foi possível salvar a equipe.',
      );
    } else {
      setSuccess(editing ? 'Equipe atualizada com sucesso.' : 'Equipe criada com sucesso.');
      setShowForm(false);
      await loadTeams();
    }
    setSaving(false);
  }

  async function handleToggleActive(team: Team) {
    setError(null);
    setSuccess(null);
    const { error: err } = await supabase
      .from('teams')
      .update({ active: !team.active })
      .eq('id', team.id);
    if (err) setError('Não foi possível atualizar a equipe.');
    else {
      setSuccess(team.active ? 'Equipe desativada.' : 'Equipe ativada.');
      await loadTeams();
    }
  }

  const maxTotal = Math.max(0, ...Object.values(teamStats).map((stat) => stat.total));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipes"
        description="Cadastre e acompanhe as equipes da organização."
        icon={Users}
        accent="cyan"
        eyebrow="Organização"
        actions={
          canManageFinances && (
            <button className="btn-primary" onClick={startCreate}>
              <Plus className="h-4 w-4" /> Nova equipe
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

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        closable={!saving}
        title={editing ? 'Editar equipe' : 'Nova equipe'}
        description="Identificação e descrição da equipe."
        icon={Users}
        accent="cyan"
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" form="team-form" className="btn-primary" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar equipe'}
            </button>
          </>
        }
      >
        <form id="team-form" onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="alert-error" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="teamName">Nome *</label>
              <input
                id="teamName"
                className="input"
                required
                maxLength={80}
                placeholder="Ex.: Operações"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="teamDescription">Descrição (opcional)</label>
              <input
                id="teamDescription"
                className="input"
                maxLength={200}
                placeholder="Responsabilidades da equipe"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
        </form>
      </Modal>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card p-5">
              <Skeleton className="h-10 w-10" />
              <Skeleton className="mt-5 h-5 w-32" />
              <Skeleton className="mt-4 h-8 w-24" />
              <Skeleton className="mt-5 h-1.5 w-full" />
            </div>
          ))}
        </div>
      ) : teams.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={Users}
            title="Nenhuma equipe cadastrada"
            description="Crie equipes para organizar os lançamentos e acompanhar os gastos por área."
            accent="cyan"
            action={
              canManageFinances && (
                <button className="btn-primary" onClick={startCreate}>
                  <Plus className="h-4 w-4" /> Nova equipe
                </button>
              )
            }
          />
        </section>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {teams.map((team) => {
            const stat = teamStats[team.id] ?? { total: 0, count: 0 };
            const progress = maxTotal > 0 ? Math.round((stat.total / maxTotal) * 100) : 0;
            return (
              <article key={team.id} className="card group relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lg">
                <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-gradient-to-br from-info-500/25 to-transparent blur-2xl" />
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Ver detalhamento das despesas da equipe ${team.name}`}
                  onClick={() => openDetails(team)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openDetails(team);
                    }
                  }}
                  className="relative cursor-pointer rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-info-500 dark:focus-visible:ring-info-400"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-info-100 text-info-700 ring-1 ring-inset ring-white/60 transition-transform duration-300 group-hover:scale-105 dark:bg-primary-500/15 dark:text-ink-200 dark:ring-white/10">
                      <Users className="h-5 w-5" />
                    </span>
                    <span
                      className={`tag ${
                        team.active
                          ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                          : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                      }`}
                    >
                      {team.active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                      {team.active ? 'Ativa' : 'Inativa'}
                    </span>
                  </div>

                  <h2 className="relative mt-4 font-display text-lg font-bold text-ink-900 dark:text-white">{team.name}</h2>
                  <p className="relative mt-1 min-h-[32px] text-sm text-ink-500 dark:text-ink-400">
                    {team.description || 'Sem descrição cadastrada.'}
                  </p>

                  <div className="relative mt-4 rounded-xl border border-ink-100 bg-ink-50/70 p-3.5 dark:border-line dark:bg-ink-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
                        <CircleDollarSign className="h-3.5 w-3.5 text-expense-500" /> Total de despesas
                      </span>
                      <span className="flex items-center gap-1 text-xs text-ink-400">
                        <Receipt className="h-3.5 w-3.5" /> {stat.count}
                      </span>
                    </div>
                    <p className="mt-2 font-display text-xl font-bold text-expense-600 tabular-nums dark:text-expense-300">
                      {formatCurrency(stat.total)}
                    </p>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-200/70 dark:bg-ink-800">
                      <div className="h-full rounded-full bg-gradient-to-r from-info-500 to-primary-500 transition-all duration-700" style={{ width: `${progress}%` }} />
                    </div>
                  </div>

                  <div className="relative mt-4 flex items-center justify-between gap-2 border-t border-dashed border-ink-100 pt-3 text-xs font-semibold text-info-600 dark:border-line dark:text-info-300">
                    <span>Ver detalhamento das despesas</span>
                    <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </div>
                </div>

                {isAdmin && (
                  <div
                    className="relative mt-4 flex gap-2 border-t border-ink-100 pt-4 dark:border-line"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button className="btn-secondary flex-1 py-2 text-xs" onClick={() => startEdit(team)}>
                      <Pencil className="h-3.5 w-3.5" /> Editar
                    </button>
                    <button
                      className={team.active ? 'btn-secondary flex-1 py-2 text-xs' : 'btn-primary flex-1 py-2 text-xs'}
                      onClick={() => handleToggleActive(team)}
                    >
                      {team.active ? <XCircle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {team.active ? 'Desativar' : 'Ativar'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {detailTeam && (
        <TeamExpensesModal
          team={detailTeam}
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
        />
      )}

      <p className="text-xs text-ink-400 dark:text-ink-500">
        Equipes desativadas permanecem nos registros antigos e continuam preservando seu histórico.
      </p>
    </div>
  );
}
