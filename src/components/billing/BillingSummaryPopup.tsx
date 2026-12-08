import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ReceiptText,
  type LucideIcon,
} from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import { useAuth } from '@/context/auth';
import { useNotifications } from '@/context/notifications';
import { REMINDER_KIND_ICON, REMINDER_KIND_TONE } from '@/lib/billingIcons';
import {
  loadBillingSummary,
  type BillingSummary,
  type BillingSummaryCategory,
} from '@/lib/billingSummary';
import { accentStyles, type Accent } from '@/lib/accents';

const SEEN_KEY = 'billing-summary-seen';

function seenUserId(): string | null {
  try {
    return sessionStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function markAsSeen(userId: string) {
  try {
    sessionStorage.setItem(SEEN_KEY, userId);
  } catch {
    // Sessão indisponível (modo privado restrito): o popup ainda funciona.
  }
}

function clearSeen() {
  try {
    sessionStorage.removeItem(SEEN_KEY);
  } catch {
    // Nada a limpar quando o storage não está disponível.
  }
}

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      hour12: false,
    }).format(new Date()),
  );
  if (hour < 12) return 'Bom dia!';
  if (hour < 18) return 'Boa tarde!';
  return 'Boa noite!';
}

interface CategoryRow {
  value: BillingSummaryCategory;
  label: string;
  icon: LucideIcon;
  tone: string;
  dot: string;
}

const CATEGORY_ROWS: CategoryRow[] = [
  {
    value: 'boleto',
    label: 'Boletos',
    icon: REMINDER_KIND_ICON.boleto,
    tone: REMINDER_KIND_TONE.boleto,
    dot: 'bg-report-500 dark:bg-primary-500',
  },
  {
    value: 'invoice',
    label: 'Notas fiscais',
    icon: REMINDER_KIND_ICON.invoice,
    tone: REMINDER_KIND_TONE.invoice,
    dot: 'bg-info-500 dark:bg-primary-500',
  },
  {
    value: 'charges',
    label: 'Cobranças',
    icon: ReceiptText,
    tone: REMINDER_KIND_TONE.collect,
    dot: 'bg-expense-500 dark:bg-primary-500',
  },
  {
    value: 'other',
    label: 'Outros avisos',
    icon: REMINDER_KIND_ICON.other,
    tone: REMINDER_KIND_TONE.other,
    dot: 'bg-ink-400 dark:bg-ink-500',
  },
];

function SummaryCard({
  label,
  value,
  hint,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  accent: Accent;
}) {
  const style = accentStyles[accent];

  return (
    <div className="rounded-2xl border border-ink-200/80 bg-white/80 p-4 shadow-sm dark:border-line dark:bg-ink-800">
      <div className="flex items-start gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${style.tile}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
            {label}
          </p>
          <p className="font-display text-2xl font-bold tabular-nums text-ink-900 dark:text-white">
            {value}
          </p>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-ink-500 dark:text-ink-400">{hint}</p>
    </div>
  );
}

export default function BillingSummaryPopup() {
  const { session, profile, loading: authLoading, canManageFinances } = useAuth();
  const { preferences, loading: notificationsLoading } = useNotifications();
  const navigate = useNavigate();
  const userId = session?.user.id ?? null;

  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const title = greeting();
  const advanceDays = preferences?.advance_days ?? 3;

  // Uma exibição por sessão autenticada: a flag é limpa no logout, de modo
  // que um novo login volta a mostrar o resumo. Recarregar a página ou navegar
  // entre telas não reabre o popup.
  useEffect(() => {
    if (authLoading || notificationsLoading) return;

    if (!userId) {
      clearSeen();
      setOpen(false);
      return;
    }

    if (!canManageFinances || profile?.id !== userId) {
      setOpen(false);
      return;
    }

    if (seenUserId() === userId) return;

    markAsSeen(userId);
    setOpen(true);
  }, [authLoading, notificationsLoading, userId, canManageFinances, profile?.id]);

  useEffect(() => {
    if (!open || !userId) return;

    let active = true;
    setLoadingSummary(true);

    loadBillingSummary(advanceDays)
      .then((result) => {
        if (!active) return;
        if (!result) {
          // Sem dados confiáveis, não exib números inventados.
          setOpen(false);
          return;
        }
        setSummary(result);
      })
      .catch(() => {
        if (active) setOpen(false);
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });

    return () => {
      active = false;
    };
  }, [open, userId, advanceDays]);

  function goTo(path: string) {
    setOpen(false);
    navigate(path);
  }

  const hasPendencies = Boolean(
    summary &&
      (summary.overdue > 0 ||
        summary.upcoming > 0 ||
        Object.values(summary.categories).some((count) => count > 0)),
  );

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={title}
      description="Confira o que precisa da sua atenção."
      icon={BellRing}
      accent="orange"
      size="md"
      footer={
        <button
          type="button"
          className="btn-primary w-full justify-center sm:w-auto"
          onClick={() => goTo('/avisos')}
        >
          Ver Avisos e Cobranças <ArrowRight className="h-4 w-4" />
        </button>
      }
    >
      {loadingSummary || !summary ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-44" />
            {[0, 1, 2, 3].map((item) => (
              <Skeleton key={item} className="h-12 rounded-xl" />
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <SummaryCard
              label="Vencidos"
              value={summary.overdue}
              hint="Avisos e parcelas com vencimento passado"
              icon={AlertTriangle}
              accent="red"
            />
            <SummaryCard
              label="Próximos"
              value={summary.upcoming}
              hint={`Dentro de ${advanceDays} dia${advanceDays === 1 ? '' : 's'}`}
              icon={CalendarClock}
              accent="orange"
            />
          </div>

          <section>
            <h3 className="section-label mb-2">Pendências por categoria</h3>
            {hasPendencies ? (
              <div className="grid gap-2">
                {CATEGORY_ROWS.map((row) => {
                  const Icon = row.icon;
                  const count = summary.categories[row.value];

                  return (
                    <button
                      key={row.value}
                      type="button"
                      onClick={() => goTo(`/avisos?category=${row.value}`)}
                      className="group flex w-full items-center gap-3 rounded-xl border border-ink-200/70 bg-white/60 px-3 py-2.5 text-left transition hover:border-primary-300 hover:bg-primary-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30 dark:border-line dark:bg-ink-800 dark:hover:border-primary-500/40 dark:hover:bg-primary-500/[0.06]"
                    >
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${row.tone}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-700 dark:text-ink-200">
                        {row.label}
                      </span>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${row.dot}`} aria-hidden="true" />
                      <span className="tag shrink-0 tabular-nums">{count}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-primary-500 dark:text-ink-600" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-positive-200/70 bg-positive-50/60 px-4 py-6 text-center dark:border-positive-500/20 dark:bg-positive-500/[0.06]">
                <CheckCircle2 className="h-8 w-8 text-positive-600 dark:text-positive-300" />
                <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">Tudo em dia!</p>
                <p className="text-xs text-ink-500 dark:text-ink-400">
                  Você não tem pendências no momento.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
