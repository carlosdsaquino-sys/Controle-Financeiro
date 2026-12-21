import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/auth';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import type { Profile, UserRole } from '@/types';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  financeiro: 'Financeiro',
  consulta: 'Consulta',
};

interface FormState {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
}

const emptyForm: FormState = { fullName: '', email: '', password: '', role: 'consulta' };

async function extractFunctionError(error: unknown, fallback: string): Promise<string> {
  const ctx = (error as { context?: { json?: () => Promise<unknown> } }).context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = (await ctx.json()) as { error?: string; message?: string };
      if (typeof body?.error === 'string' && body.error) return body.error;
      if (typeof body?.message === 'string' && body.message) return body.message;
    } catch {
      // ignore
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export default function UsersPage() {
  const { profile: currentProfile } = useAuth();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: true });
    if (err) {
      setError('Não foi possível carregar os usuários.');
      setUsers([]);
    } else {
      setUsers(data ?? []);
      setError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke<{ error?: string }>('admin-create-user', {
        body: {
          full_name: form.fullName.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role,
        },
      });

      if (error) {
        throw new Error(await extractFunctionError(error, 'Não foi possível criar o usuário. Verifique os dados e tente novamente.'));
      }
      if (data && typeof data === 'object' && typeof data.error === 'string' && data.error) {
        throw new Error(data.error);
      }

      setForm(emptyForm);
      setShowForm(false);
      await loadUsers();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao criar usuário.';
      setFormError(
        message.includes('Já existe um usuário')
          ? 'Já existe um usuário com este e-mail.'
          : message.includes('senha')
            ? 'A senha deve ter pelo menos 6 caracteres.'
            : 'Não foi possível criar o usuário. Verifique os dados e tente novamente.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleChangeRole(user: Profile, role: UserRole) {
    setError(null);
    const { error: rpcError } = await supabase.rpc('admin_set_user_role', {
      p_user: user.id,
      p_role: role,
    });
    if (rpcError) {
      setError(
        rpcError.message.includes('último administrador')
          ? 'Não é possível remover o último administrador ativo.'
          : 'Não foi possível alterar o perfil.',
      );
      return;
    }
    await loadUsers();
  }

  async function handleToggleActive(user: Profile) {
    setError(null);
    const { error: rpcError } = await supabase.rpc('admin_set_user_active', {
      p_user: user.id,
      p_active: !user.active,
    });
    if (rpcError) {
      setError('Não foi possível atualizar o status do usuário.');
      return;
    }
    await loadUsers();
  }

  const canManage = currentProfile?.role === 'admin';

  if (!canManage) {
    return (
      <div>
        <PageHeader
          title="Usuários"
          description="Apenas administradores podem gerenciar usuários."
          icon={ShieldCheck}
          accent="green"
          eyebrow="Acesso"
        />
        <div className="card mt-6">
          <EmptyState
            icon={ShieldCheck}
            title="Acesso restrito"
            description="Somente administradores podem visualizar e alterar os usuários do sistema."
            accent="green"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usuários"
        description="Gerencie quem tem acesso ao sistema e suas permissões."
        icon={ShieldCheck}
        accent="green"
        eyebrow="Acesso"
        actions={
          <button
            className="btn-primary"
            onClick={() => {
              setFormError(null);
              setShowForm(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Novo usuário
          </button>
        }
      />

      {error && !showForm && (
        <div className="alert-error" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        closable={!submitting}
        title="Criar novo usuário"
        description="Defina credenciais iniciais e o perfil de acesso."
        icon={UserPlus}
        accent="green"
        size="md"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setShowForm(false)} disabled={submitting}>
              Cancelar
            </button>
            <button type="submit" form="user-form" className="btn-primary" disabled={submitting}>
              {submitting ? 'Criando...' : 'Criar usuário'}
            </button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleCreateUser} className="space-y-5">
          {formError && (
            <div className="alert-error" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="fullName">Nome completo *</label>
              <input id="fullName" className="input" required maxLength={120} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="email">E-mail *</label>
              <input id="email" type="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="password">Senha inicial *</label>
              <input id="password" type="password" className="input" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="role">Perfil de acesso</label>
              <Select id="role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}>
                <option value="admin">Administrador</option>
                <option value="financeiro">Financeiro</option>
                <option value="consulta">Consulta</option>
              </Select>
            </div>
          </div>
        </form>
      </Modal>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-3 border-b border-ink-100 px-5 py-4 dark:border-line">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-positive-100 text-positive-700 dark:bg-positive-500/15 dark:text-positive-300">
            <Users className="h-4 w-4" />
          </span>
          <h2 className="font-display text-base font-bold text-ink-900 dark:text-white">Equipe de acesso</h2>
          <span className="ml-auto tag bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400">
            {users.length} {users.length === 1 ? 'usuário' : 'usuários'}
          </span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-10 w-10 rounded-full" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyState icon={Users} title="Nenhum usuário encontrado" description="Crie o primeiro usuário para liberar o acesso ao sistema." accent="green" compact />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="table-modern min-w-[680px]">
              <thead>
                <tr>
                  <th>Usuário</th>
                  <th>Perfil</th>
                  <th>Status</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-report-500 to-primary-500 dark:from-primary-600 dark:to-primary-500 text-[11px] font-bold text-white">
                          {(user.full_name || '?').slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink-800 dark:text-ink-100">{user.full_name || 'Sem nome'}</p>
                          <p className="truncate text-xs text-ink-400 dark:text-ink-500">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <Select
                        className="input min-w-[150px] py-1.5 text-sm sm:max-w-[180px]"
                        value={user.role}
                        disabled={user.id === currentProfile?.id}
                        aria-label={`Perfil de acesso de ${user.full_name || user.email}`}
                        onChange={(e) => handleChangeRole(user, e.target.value as UserRole)}
                      >
                        <option value="admin">Administrador</option>
                        <option value="financeiro">Financeiro</option>
                        <option value="consulta">Consulta</option>
                      </Select>
                    </td>
                    <td>
                      <span
                        className={`tag ${
                          user.active
                            ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                            : 'bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                        }`}
                      >
                        {user.active ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                        {user.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>
                    <td className="text-right">
                      <button
                        className="btn-secondary py-1.5 text-xs"
                        disabled={user.id === currentProfile?.id}
                        onClick={() => handleToggleActive(user)}
                      >
                        {user.active ? 'Desativar' : 'Ativar'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-xs text-ink-400 dark:text-ink-500">
        {ROLE_LABELS.admin}: acesso total. {ROLE_LABELS.financeiro}: registra e edita despesas.{' '}
        {ROLE_LABELS.consulta}: somente visualização.
      </p>
    </div>
  );
}
