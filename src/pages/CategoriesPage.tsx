import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Plus,
  Tags,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import { themedColorForName } from '@/lib/accents';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Skeleton from '@/components/ui/Skeleton';
import type { Category } from '@/types';

export default function CategoriesPage() {
  // `canManageFinances` espelha `public.is_financeiro_or_admin()` no RLS:
  // admin e financeiro ativos cadastram; edição/ativação continuam só de admin.
  const { isAdmin, canManageFinances } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('categories').select('*').order('name');
    if (err) {
      setError('Não foi possível carregar as categorias.');
    } else {
      setCategories(data ?? []);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(null), 3500);
    return () => window.clearTimeout(timer);
  }, [success]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    const payload = { name: name.trim() };
    const result = editing
      ? await supabase.from('categories').update(payload).eq('id', editing.id)
      : await supabase.from('categories').insert(payload);
    if (result.error) {
      setError(
        result.error.message.includes('duplicate')
          ? 'Já existe uma categoria com este nome.'
          : 'Não foi possível salvar a categoria.',
      );
    } else {
      setSuccess(editing ? 'Categoria atualizada com sucesso.' : 'Categoria criada com sucesso.');
      setShowForm(false);
      setName('');
      setEditing(null);
      await loadCategories();
    }
    setSaving(false);
  }

  async function handleToggleActive(category: Category) {
    setError(null);
    setSuccess(null);
    const { error: err } = await supabase
      .from('categories')
      .update({ active: !category.active })
      .eq('id', category.id);
    if (err) setError('Não foi possível atualizar a categoria.');
    else {
      setSuccess(category.active ? 'Categoria desativada.' : 'Categoria ativada.');
      await loadCategories();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categorias"
        description="Organize as despesas por tipo de gasto."
        icon={Tags}
        accent="green"
        eyebrow="Classificação"
        actions={
          canManageFinances && (
            <button
              className="btn-primary"
              onClick={() => {
                setEditing(null);
                setName('');
                setShowForm(true);
              }}
            >
              <Plus className="h-4 w-4" /> Nova categoria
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
        onClose={() => {
          setShowForm(false);
          setEditing(null);
        }}
        closable={!saving}
        title={editing ? 'Editar categoria' : 'Nova categoria'}
        description="Defina um nome claro e objetivo para classificar as despesas."
        icon={Tags}
        accent="green"
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setShowForm(false);
                setEditing(null);
              }}
              disabled={saving}
            >
              Cancelar
            </button>
            <button type="submit" form="category-form" className="btn-primary" disabled={saving}>
              {saving ? 'Salvando...' : 'Salvar categoria'}
            </button>
          </>
        }
      >
        <form id="category-form" onSubmit={handleSubmit} className="space-y-5">
          {error && (
            <div className="alert-error" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div>
            <label className="label" htmlFor="catName">Nome *</label>
            <input
              id="catName"
              className="input"
              required
              maxLength={80}
              placeholder="Ex.: Combustível"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="card p-5">
              <Skeleton className="h-10 w-10" />
              <Skeleton className="mt-4 h-5 w-28" />
              <Skeleton className="mt-4 h-3 w-20" />
            </div>
          ))}
        </div>
      ) : categories.length === 0 ? (
        <section className="card">
          <EmptyState
            icon={Tags}
            title="Nenhuma categoria cadastrada"
            description="Crie categorias para classificar os lançamentos e enriquecer os relatórios."
            accent="green"
            action={
              canManageFinances && (
                <button className="btn-primary" onClick={() => setShowForm(true)}>
                  <Plus className="h-4 w-4" /> Nova categoria
                </button>
              )
            }
          />
        </section>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5">
          {categories.map((cat) => {
            const color = themedColorForName(cat.name);
            return (
              <article
                key={cat.id}
                className="card group relative flex h-full min-w-0 flex-col overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lg"
              >
                <div
                  className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-gradient-to-br from-positive-500/20 to-transparent blur-2xl"
                />
                <div className="relative flex items-start justify-between gap-3">
                  <span
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl ring-1 ring-inset ring-white/60 transition-transform duration-300 group-hover:scale-105 dark:ring-white/10"
                    style={{ backgroundColor: `${color}1f`, color }}
                  >
                    <Tags className="h-5 w-5" />
                  </span>
                  <span
                    className={`tag shrink-0 ${
                      cat.active
                        ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                        : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                    }`}
                  >
                    {cat.active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    {cat.active ? 'Ativa' : 'Inativa'}
                  </span>
                </div>
                <h2 className="relative mt-4 min-w-0 break-words font-display text-base font-bold leading-snug text-ink-900 [overflow-wrap:anywhere] dark:text-white">
                  {cat.name}
                </h2>
                <p className="relative mt-1 text-xs leading-relaxed text-ink-400 dark:text-ink-500">Categoria de despesa</p>

                {isAdmin && (
                  <div className="relative mt-auto border-t border-ink-100 pt-4 dark:border-line">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className="btn-secondary min-w-0 w-full justify-center gap-1.5 px-2 py-2 text-xs"
                        onClick={() => {
                          setEditing(cat);
                          setName(cat.name);
                          setShowForm(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 shrink-0" /> Editar
                      </button>
                      <button
                        type="button"
                        className={`min-w-0 w-full justify-center gap-1.5 px-2 py-2 text-xs ${
                          cat.active ? 'btn-secondary' : 'btn-primary'
                        }`}
                        onClick={() => handleToggleActive(cat)}
                      >
                        {cat.active ? <XCircle className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                        <span>{cat.active ? 'Desativar' : 'Ativar'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="text-xs text-ink-400 dark:text-ink-500">
        Categorias desativadas permanecem nos registros antigos e não podem ser excluídas se houver lançamentos vinculados.
      </p>
    </div>
  );
}
