import { addDays, todayISO } from '@/lib/billing';
import { supabase } from '@/lib/supabase';

export type BillingSummaryCategory = 'boleto' | 'invoice' | 'charges' | 'other';

export interface BillingSummary {
  /** Avisos pendentes e parcelas não pagas com vencimento anterior a hoje. */
  overdue: number;
  /** Avisos pendentes e parcelas não pagas dentro da antecedência do usuário. */
  upcoming: number;
  /** Pendências por categoria, incluindo as sem data de vencimento. */
  categories: Record<BillingSummaryCategory, number>;
}

/**
 * Conta as pendências reais do módulo usando as mesmas regras da tela:
 * avisos `pending` e parcelas `pending` são considerados individualmente.
 * A cobrança principal nunca é contabilizada — apenas suas parcelas.
 * As consultas respeitam o RLS e a sessão do usuário autenticado.
 */
export async function loadBillingSummary(
  advanceDays: number,
): Promise<BillingSummary | null> {
  const today = todayISO();
  const limit = addDays(today, Math.max(1, advanceDays));

  const [remindersRes, installmentsRes] = await Promise.all([
    supabase
      .from('billing_reminders')
      .select('kind, due_date')
      .eq('status', 'pending'),
    supabase
      .from('billing_installments')
      .select('due_date')
      .eq('status', 'pending'),
  ]);

  if (remindersRes.error || installmentsRes.error) return null;

  const summary: BillingSummary = {
    overdue: 0,
    upcoming: 0,
    categories: { boleto: 0, invoice: 0, charges: 0, other: 0 },
  };

  const countDueDate = (dueDate: string | null) => {
    if (!dueDate) return;
    if (dueDate < today) {
      summary.overdue += 1;
    } else if (dueDate <= limit) {
      summary.upcoming += 1;
    }
  };

  for (const reminder of remindersRes.data ?? []) {
    switch (reminder.kind) {
      case 'boleto':
        summary.categories.boleto += 1;
        break;
      case 'invoice':
        summary.categories.invoice += 1;
        break;
      case 'collect':
        // Avisos "Cliente para cobrar" pertencem à categoria Cobranças.
        summary.categories.charges += 1;
        break;
      default:
        summary.categories.other += 1;
        break;
    }
    countDueDate(reminder.due_date);
  }

  for (const installment of installmentsRes.data ?? []) {
    summary.categories.charges += 1;
    countDueDate(installment.due_date);
  }

  return summary;
}
