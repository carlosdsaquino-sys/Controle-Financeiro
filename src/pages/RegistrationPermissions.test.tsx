import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CategoriesPage from './CategoriesPage';
import TeamsPage from './TeamsPage';
import type { Profile, UserRole } from '@/types';

const mocks = vi.hoisted(() => ({
  auth: {
    session: null as unknown,
    profile: null as Profile | null,
    isAdmin: false,
    canManageFinances: false,
  },
  inserts: [] as Array<{ table: string; payload: Record<string, unknown> }>,
  updates: [] as Array<{ table: string; payload: Record<string, unknown> }>,
}));

vi.mock('@/context/auth', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const rows =
        table === 'teams'
          ? [
              {
                id: 't1',
                name: 'Operações',
                description: 'Equipe principal',
                active: true,
                created_at: '2026-12-01T00:00:00Z',
                updated_at: '2026-12-01T00:00:00Z',
              },
            ]
          : table === 'categories'
            ? [
                {
                  id: 'c1',
                  name: 'Combustível',
                  active: true,
                  created_at: '2026-12-01T00:00:00Z',
                  updated_at: '2026-12-01T00:00:00Z',
                },
              ]
            : [{ team_id: 't1', amount: 100, deleted_at: null }];
      const result = { data: rows, error: null };
      return {
        select: vi.fn(() =>
          Object.assign(Promise.resolve(result), {
            order: vi.fn(async () => result),
          }),
        ),
        insert: vi.fn(async (payload: Record<string, unknown>) => {
          mocks.inserts.push({ table, payload });
          return { error: null };
        }),
        update: vi.fn((payload: Record<string, unknown>) => ({
          eq: vi.fn(async () => {
            mocks.updates.push({ table, payload });
            return { error: null };
          }),
        })),
      };
    },
  },
}));

function setRole(role: UserRole | null, active = true) {
  const profile: Profile | null = role
    ? {
        id: 'u1',
        email: 'user@zuno.local',
        full_name: 'Usuário',
        role,
        active,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      }
    : null;

  mocks.auth = {
    session: role ? { user: { id: 'u1' } } : null,
    profile,
    isAdmin: role === 'admin' && active,
    canManageFinances: (role === 'admin' || role === 'financeiro') && active,
  };
}

beforeEach(() => {
  mocks.inserts = [];
  mocks.updates = [];
  setRole(null);
});

describe('Cadastro de equipes — permissões de interface', () => {
  it('administrador cadastra e continua editando/ativando equipes', async () => {
    setRole('admin');
    const user = userEvent.setup();
    render(<TeamsPage />);

    expect(await screen.findByText('Operações')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nova equipe/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Editar/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Desativar/i })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /Nova equipe/i }));
    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: 'Logística' } });
    fireEvent.change(screen.getByLabelText(/Descrição/i), { target: { value: 'Entregas' } });
    await user.click(screen.getByRole('button', { name: /Salvar equipe/i }));

    await waitFor(() => {
      expect(mocks.inserts).toEqual([
        { table: 'teams', payload: { name: 'Logística', description: 'Entregas' } },
      ]);
    });
    expect(screen.getByText('Equipe criada com sucesso.')).toBeInTheDocument();
  });

  it('financeiro cadastra equipe sem ganhar edição ou ativação', async () => {
    setRole('financeiro');
    const user = userEvent.setup();
    render(<TeamsPage />);

    expect(await screen.findByText('Operações')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nova equipe/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Desativar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ativar/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Nova equipe/i }));
    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: 'Logística' } });
    await user.click(screen.getByRole('button', { name: /Salvar equipe/i }));

    await waitFor(() => {
      expect(mocks.inserts).toEqual([
        { table: 'teams', payload: { name: 'Logística', description: null } },
      ]);
    });
    expect(mocks.updates).toHaveLength(0);
  });

  it('consulta e usuários sem autenticação não têm opção de cadastro', async () => {
    setRole('consulta');
    const { unmount } = render(<TeamsPage />);
    expect(await screen.findByText('Operações')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nova equipe/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/i })).not.toBeInTheDocument();
    unmount();

    setRole('admin', false);
    render(<TeamsPage />);
    expect(await screen.findByText('Operações')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nova equipe/i })).not.toBeInTheDocument();
  });
});

describe('Cadastro de categorias — permissões de interface', () => {
  it('administrador cadastra e continua editando/ativando categorias', async () => {
    setRole('admin');
    const user = userEvent.setup();
    render(<CategoriesPage />);

    expect(await screen.findByText('Combustível')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nova categoria/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Editar/i })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Desativar/i })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /Nova categoria/i }));
    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: 'Pedágio' } });
    await user.click(screen.getByRole('button', { name: /Salvar categoria/i }));

    await waitFor(() => {
      expect(mocks.inserts).toEqual([{ table: 'categories', payload: { name: 'Pedágio' } }]);
    });
    expect(screen.getByText('Categoria criada com sucesso.')).toBeInTheDocument();
  });

  it('financeiro cadastra categoria sem ganhar edição ou ativação', async () => {
    setRole('financeiro');
    const user = userEvent.setup();
    render(<CategoriesPage />);

    expect(await screen.findByText('Combustível')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nova categoria/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Desativar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ativar/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Nova categoria/i }));
    fireEvent.change(screen.getByLabelText(/Nome \*/i), { target: { value: 'Pedágio' } });
    await user.click(screen.getByRole('button', { name: /Salvar categoria/i }));

    await waitFor(() => {
      expect(mocks.inserts).toEqual([{ table: 'categories', payload: { name: 'Pedágio' } }]);
    });
    expect(mocks.updates).toHaveLength(0);
  });

  it('consulta e usuários sem autenticação não têm opção de cadastro', async () => {
    setRole('consulta');
    const { unmount } = render(<CategoriesPage />);
    expect(await screen.findByText('Combustível')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nova categoria/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar/i })).not.toBeInTheDocument();
    unmount();

    setRole(null);
    render(<CategoriesPage />);
    expect(await screen.findByText('Combustível')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nova categoria/i })).not.toBeInTheDocument();
  });
});
