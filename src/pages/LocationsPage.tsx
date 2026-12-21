import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import { formatDateTime } from '@/lib/format';
import {
  deleteLocation,
  isDuplicateLocationError,
  setLocationActive,
} from '@/lib/locations';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Skeleton from '@/components/ui/Skeleton';
import LocationFormModal from '@/components/locations/LocationFormModal';
import type { Location } from '@/types';

type StatusFilter = 'all' | 'active' | 'inactive';

const SEARCH_DEBOUNCE_MS = 300;

const statusOptions: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'active', label: 'Ativos' },
  { id: 'inactive', label: 'Inativos' },
];

export default function LocationsPage() {
  const { canManageFinances, profile, session } = useAuth();
  const userId = session?.user?.id ?? profile?.id ?? null;
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Location | null>(null);
  const [deleting, setDeleting] = useState(false);
  const requestRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchApplied(searchInput), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 3500);
    return () => window.clearTimeout(timer);
  }, [success]);

  const loadLocations = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);

    let query = supabase
      .from('locations')
      .select('id, name, description, active, created_by, created_at, updated_at, updated_by')
      .order('active', { ascending: false })
      .order('name');

    if (status === 'active') query = query.eq('active', true);
    if (status === 'inactive') query = query.eq('active', false);
    if (searchApplied) query = query.ilike('name', `%${searchApplied}%`);

    const { data, error: err } = await query;

    if (requestId !== requestRef.current || !mountedRef.current) return;

    if (err) {
      setError('Não foi possível carregar os locais.');
      setLocations([]);
    } else {
      setLocations((data as Location[]) ?? []);
      setError(null);
    }
    setLoading(false);
  }, [searchApplied, status]);

  useEffect(() => {
    void loadLocations();
  }, [loadLocations]);

  const totals = useMemo(
    () => ({
      found: locations.length,
      active: locations.filter((location) => location.active).length,
      inactive: locations.filter((location) => !location.active).length,
    }),
    [locations],
  );

  function startCreate() {
    setEditing(null);
    setFormOpen(true);
  }

  function startEdit(location: Location) {
    setEditing(location);
    setFormOpen(true);
  }

  const handleSaved = useCallback(
    (saved: Location) => {
      setSuccess(editing ? 'Local atualizado com sucesso.' : 'Local cadastrado com sucesso.');
      setEditing(null);
      void loadLocations();
      // Keep the saved location in the local list immediately for the quick actions.
      setLocations((current) => {
        const exists = current.some((location) => location.id === saved.id);
        if (!exists) return current;
        return current.map((location) => (location.id === saved.id ? saved : location));
      });
    },
    [editing, loadLocations],
  );

  async function handleToggleActive(location: Location) {
    if (!userId) return;
    setError(null);
    setSuccess(null);
    try {
      await setLocationActive(location.id, !location.active, userId);
      setSuccess(location.active ? 'Local inativado.' : 'Local reativado.');
      await loadLocations();
    } catch {
      setError('Não foi possível atualizar o status do local.');
    }
  }

  async function requestDelete(location: Location) {
    setError(null);
    setSuccess(null);
    const { count, error: countError } = await supabase
      .from('expenses')
      .select('id', { count: 'exact', head: true })
      .eq('location_id', location.id);

    if (countError) {
      setError('Não foi possível verificar as despesas vinculadas a este local.');
      return;
    }
    if ((count ?? 0) > 0) {
      setError('Este local possui despesas vinculadas e não pode ser excluído. Inative-o para preservar o histórico.');
      return;
    }
    setDeleteTarget(location);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteLocation(deleteTarget.id);
      setSuccess('Local excluído com sucesso.');
      setDeleteTarget(null);
      await loadLocations();
    } catch (err) {
      if (isDuplicateLocationError(err as { code?: string; message?: string })) {
        setError('Não foi possível excluir o local.');
      } else {
        setError('Não foi possível excluir o local. Verifique se existem despesas vinculadas.');
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Locais"
        description="Cadastre locais e acompanhe os gastos de cada um."
        icon={MapPin}
        accent="cyan"
        eyebrow="Estrutura"
        actions={
          canManageFinances && (
            <button className="btn-primary" onClick={startCreate}>
              <Plus className="h-4 w-4" /> Novo local
            </button>
          )
        }
      />

      {error && (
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
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="section-label">
            <Search className="h-3.5 w-3.5" /> Busca e status
          </p>
          <span className="tag bg-info-50 text-info-700 dark:bg-primary-500/10 dark:text-ink-200">
            {totals.found} local(is) · {totals.active} ativo(s) · {totals.inactive} inativo(s)
          </span>
        </div>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              className="input pl-9"
              placeholder="Pesquisar local pelo nome..."
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {statusOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setStatus(option.id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-all duration-200 ${
                  status === option.id
                    ? 'bg-gradient-to-r from-info-500 to-info-600 text-white shadow-soft'
                    : 'border border-ink-200 bg-white text-ink-500 hover:border-info-300 hover:text-info-700 dark:border-line dark:bg-ink-800 dark:text-ink-400 dark:hover:text-info-300'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="card p-5">
              <Skeleton className="h-10 w-10" />
              <Skeleton className="mt-4 h-5 w-32" />
              <Skeleton className="mt-3 h-3 w-full" />
              <Skeleton className="mt-2 h-3 w-2/3" />
              <Skeleton className="mt-5 h-9 w-full" />
            </div>
          ))}
        </div>
      ) : locations.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={MapPin}
            title="Nenhum local encontrado"
            description="Ajuste a busca ou o status, ou cadastre um novo local para associar aos lançamentos."
            accent="cyan"
            action={
              canManageFinances && (
                <button className="btn-primary" onClick={startCreate}>
                  <Plus className="h-4 w-4" /> Novo local
                </button>
              )
            }
          />
        </section>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {locations.map((location) => (
            <article
              key={location.id}
              className="card group relative flex h-full min-w-0 flex-col overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lg"
            >
              <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-gradient-to-br from-info-500/20 to-transparent blur-2xl" />
              <div className="relative flex items-start justify-between gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-info-100 text-info-700 ring-1 ring-inset ring-white/60 transition-transform duration-300 group-hover:scale-105 dark:bg-primary-500/15 dark:text-ink-200 dark:ring-white/10">
                  <MapPin className="h-5 w-5" />
                </span>
                <span
                  className={`tag shrink-0 ${
                    location.active
                      ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                      : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                  }`}
                >
                  {location.active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {location.active ? 'Ativo' : 'Inativo'}
                </span>
              </div>

              <h2 className="relative mt-4 min-w-0 break-words font-display text-base font-bold leading-snug text-ink-900 [overflow-wrap:anywhere] dark:text-white">
                {location.name}
              </h2>
              <p className="relative mt-1 min-h-[2.5rem] text-xs leading-relaxed text-ink-500 dark:text-ink-400">
                {location.description || 'Sem descrição.'}
              </p>
              <p className="relative mt-2 flex items-center gap-1.5 text-[11px] text-ink-400 dark:text-ink-500">
                <CalendarDays className="h-3.5 w-3.5" /> Cadastrado em {formatDateTime(location.created_at)}
              </p>

              {canManageFinances && (
                <div className="relative mt-auto border-t border-ink-100 pt-4 dark:border-line">
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="btn-secondary min-w-0 w-full justify-center gap-1.5 px-2 py-2 text-xs"
                      onClick={() => startEdit(location)}
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0" /> Editar
                    </button>
                    <button
                      type="button"
                      className={`min-w-0 w-full justify-center gap-1.5 px-2 py-2 text-xs ${
                        location.active ? 'btn-secondary' : 'btn-primary'
                      }`}
                      onClick={() => void handleToggleActive(location)}
                    >
                      {location.active ? (
                        <XCircle className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{location.active ? 'Inativar' : 'Reativar'}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-danger-600 transition hover:bg-danger-50 dark:text-danger-300 dark:hover:bg-danger-500/10"
                    onClick={() => void requestDelete(location)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Excluir local
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <p className="text-xs text-ink-400 dark:text-ink-500">
        Locais inativos permanecem no histórico e nos relatórios, mas não aparecem como opção em novos lançamentos.
        Locais com despesas vinculadas não podem ser excluídos.
      </p>

      <LocationFormModal
        open={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
        location={editing}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        closable={!deleting}
        title="Excluir local"
        description="Esta ação remove definitivamente o local. Locais com despesas vinculadas não podem ser excluídos."
        icon={Trash2}
        accent="red"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancelar
            </button>
            <button type="button" className="btn-danger" onClick={() => void confirmDelete()} disabled={deleting}>
              <Trash2 className="h-4 w-4" /> {deleting ? 'Excluindo...' : 'Excluir'}
            </button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink-600 dark:text-ink-300">
          Tem certeza que deseja excluir “{deleteTarget?.name}”? Se houver despesas vinculadas, a exclusão será bloqueada.
        </p>
      </Modal>
    </div>
  );
}
