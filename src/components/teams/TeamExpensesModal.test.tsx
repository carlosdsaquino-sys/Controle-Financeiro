import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeamExpensesModal from './TeamExpensesModal';
import {
  emptyTeamExpenseFilters,
  filterTeamExpenses,
  NO_LOCATION_FILTER,
  sumTeamExpenses,
  type TeamDetailExpense,
} from './teamExpenses';
import type { Team } from '@/types';

interface QueryResult {
  data: unknown[] | null;
  error: unknown | null;
}

const { from, storageFrom, createSignedUrls } = vi.hoisted(() => ({
  from: vi.fn(),
  storageFrom: vi.fn(),
  createSignedUrls: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from,
    storage: { from: storageFrom },
  },
}));

function createQuery(result: QueryResult) {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'is', 'order', 'in']) {
    query[method] = vi.fn(() => query);
  }
  query.then = (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);
  return query;
}

const team: Team = {
  id: 'team-1',
  name: 'Operações',
  description: 'Equipe de campo',
  active: true,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const expenses: TeamDetailExpense[] = [
  {
    id: 'e1',
    expense_date: '2026-12-20',
    description: 'Combustível da van',
    amount: 100,
    category_id: 'c1',
    location_id: 'l1',
    created_by: 'u1',
    category: { id: 'c1', name: 'Combustível' },
    location: { id: 'l1', name: 'Sede', active: true },
  },
  {
    id: 'e2',
    expense_date: '2026-12-18',
    description: 'Refeição em viagem',
    amount: 50.5,
    category_id: 'c2',
    location_id: null,
    created_by: 'u2',
    category: { id: 'c2', name: 'Refeição' },
    location: null,
  },
  {
    id: 'e3',
    expense_date: '2026-11-10',
    description: 'Material de limpeza',
    amount: 25,
    category_id: 'c3',
    location_id: 'l1',
    created_by: 'u1',
    category: { id: 'c3', name: 'Material de consumo' },
    location: { id: 'l1', name: 'Sede', active: true },
  },
];

const attachments = [
  { id: 'a1', expense_id: 'e1', storage_path: 'team-1/e1/nota.pdf', file_name: 'nota.pdf' },
];

const profiles = [
  { id: 'u1', full_name: 'Ana Silva', email: 'ana@zuno.local' },
  { id: 'u2', full_name: '', email: 'bruno@zuno.local' },
];

describe('TeamExpensesModal', () => {
  beforeEach(() => {
    from.mockReset();
    storageFrom.mockReset();
    createSignedUrls.mockReset();
    storageFrom.mockReturnValue({ createSignedUrls });

    const expensesQuery = createQuery({ data: expenses, error: null });
    const attachmentsQuery = createQuery({ data: attachments, error: null });
    const profilesQuery = createQuery({ data: profiles, error: null });

    from.mockImplementation((table: string) => {
      if (table === 'expenses') return expensesQuery;
      if (table === 'expense_attachments') return attachmentsQuery;
      if (table === 'profiles') return profilesQuery;
      throw new Error(`Tabela inesperada: ${table}`);
    });
  });

  it('mostra quantidade e total exatamente das despesas da equipe', async () => {
    render(<TeamExpensesModal team={team} open onClose={vi.fn()} />);

    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.getAllByText(/175,50/).length).toBeGreaterThan(0);
    expect(within(screen.getByRole('table')).getByText('Combustível da van')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Refeição em viagem')).toBeInTheDocument();
  });

  it('atualiza quantidade e total ao filtrar por descrição', async () => {
    const user = userEvent.setup();
    render(<TeamExpensesModal team={team} open onClose={vi.fn()} />);

    await screen.findByText('3');
    await user.type(screen.getByLabelText('Pesquisar por descrição'), 'refei');

    await waitFor(() => {
      expect(screen.getByText('1')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/50,50/).length).toBeGreaterThan(0);
    const table = within(screen.getByRole('table'));
    expect(table.queryByText('Combustível da van')).not.toBeInTheDocument();
    expect(table.getByText('Refeição em viagem')).toBeInTheDocument();
  });

  it('filtra despesas sem local e mantém o total coerente', async () => {
    const user = userEvent.setup();
    render(<TeamExpensesModal team={team} open onClose={vi.fn()} />);

    await screen.findByText('3');
    await user.click(screen.getByLabelText('Filtrar por local'));
    await user.click(await screen.findByRole('option', { name: 'Sem local' }));

    await waitFor(() => {
      expect(screen.getByText('1')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/50,50/).length).toBeGreaterThan(0);
    expect(within(screen.getByRole('table')).getByText('Sem local')).toBeInTheDocument();
  });

  it('exibe responsável e comprovante quando existem', async () => {
    render(<TeamExpensesModal team={team} open onClose={vi.fn()} />);

    expect((await screen.findAllByText('Ana Silva')).length).toBeGreaterThan(0);
    expect(screen.getByText('bruno@zuno.local')).toBeInTheDocument();
    expect(screen.getByTitle('Ver 1 comprovante(s)')).toBeInTheDocument();
    expect(screen.getAllByTitle('Sem comprovantes').length).toBe(2);
  });

  it('mostra estado vazio quando a equipe não possui despesas', async () => {
    from.mockImplementation((table: string) => {
      if (table === 'expenses') return createQuery({ data: [], error: null });
      throw new Error(`Tabela inesperada: ${table}`);
    });

    render(<TeamExpensesModal team={team} open onClose={vi.fn()} />);

    expect(await screen.findByText('Nenhuma despesa para esta equipe')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('helpers de detalhamento de despesas por equipe', () => {
  it('soma exatamente o valor das despesas exibidas', () => {
    expect(sumTeamExpenses(expenses)).toBe(175.5);
    expect(sumTeamExpenses([])).toBe(0);
  });

  it('ignora acentos e maiúsculas na busca por descrição', () => {
    const filtered = filterTeamExpenses(expenses, {
      ...emptyTeamExpenseFilters,
      search: 'refeicao',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('e2');
  });

  it('respeita categoria, período e a ausência de local', () => {
    expect(
      filterTeamExpenses(expenses, {
        ...emptyTeamExpenseFilters,
        categoryId: 'c1',
      }).map((expense) => expense.id),
    ).toEqual(['e1']);

    expect(
      filterTeamExpenses(expenses, {
        ...emptyTeamExpenseFilters,
        from: '2026-12-01',
        to: '2026-12-31',
      }).map((expense) => expense.id),
    ).toEqual(['e1', 'e2']);

    expect(
      filterTeamExpenses(expenses, {
        ...emptyTeamExpenseFilters,
        locationId: NO_LOCATION_FILTER,
      }).map((expense) => expense.id),
    ).toEqual(['e2']);
  });
});
