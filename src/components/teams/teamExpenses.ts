import type { Category, Location } from '@/types';

export const NO_LOCATION_FILTER = '__no_location__';

export interface TeamDetailExpense {
  id: string;
  expense_date: string;
  description: string;
  amount: number;
  category_id: string;
  location_id: string | null;
  created_by: string;
  category?: Pick<Category, 'id' | 'name'> | null;
  location?: Pick<Location, 'id' | 'name' | 'active'> | null;
}

export interface TeamExpenseFilters {
  search: string;
  categoryId: string;
  locationId: string;
  from: string;
  to: string;
}

export const emptyTeamExpenseFilters: TeamExpenseFilters = {
  search: '',
  categoryId: '',
  locationId: '',
  from: '',
  to: '',
};

export interface FilterOption {
  id: string;
  name: string;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();
}

export function getCategoryOptions(expenses: TeamDetailExpense[]): FilterOption[] {
  const options = new Map<string, FilterOption>();
  for (const expense of expenses) {
    if (!expense.category_id) continue;
    if (!options.has(expense.category_id)) {
      options.set(expense.category_id, {
        id: expense.category_id,
        name: expense.category?.name ?? 'Sem categoria',
      });
    }
  }
  return Array.from(options.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export function getLocationOptions(expenses: TeamDetailExpense[]): FilterOption[] {
  const options = new Map<string, FilterOption>();
  for (const expense of expenses) {
    const id = expense.location_id ?? NO_LOCATION_FILTER;
    if (!options.has(id)) {
      options.set(id, {
        id,
        name: expense.location?.name ?? 'Sem local',
      });
    }
  }
  return Array.from(options.values()).sort((a, b) => {
    if (a.id === NO_LOCATION_FILTER) return 1;
    if (b.id === NO_LOCATION_FILTER) return -1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export function filterTeamExpenses(
  expenses: TeamDetailExpense[],
  filters: TeamExpenseFilters,
): TeamDetailExpense[] {
  const search = normalize(filters.search);

  return expenses.filter((expense) => {
    if (search && !normalize(expense.description).includes(search)) return false;
    if (filters.categoryId && expense.category_id !== filters.categoryId) return false;
    if (filters.locationId) {
      const expenseLocationId = expense.location_id ?? NO_LOCATION_FILTER;
      if (expenseLocationId !== filters.locationId) return false;
    }
    if (filters.from && expense.expense_date < filters.from) return false;
    if (filters.to && expense.expense_date > filters.to) return false;
    return true;
  });
}

export function sumTeamExpenses(expenses: TeamDetailExpense[]): number {
  return expenses.reduce((total, expense) => total + Number(expense.amount), 0);
}

export function hasActiveFilters(filters: TeamExpenseFilters): boolean {
  return Boolean(
    filters.search.trim() ||
      filters.categoryId ||
      filters.locationId ||
      filters.from ||
      filters.to,
  );
}

export function chunkValues<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}
