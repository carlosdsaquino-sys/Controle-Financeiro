import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  BellPlus,
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Layers,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Receipt,
  ReceiptText,
  RotateCcw,
  Search,
  Settings2,
  UserRound,
  X,
  type LucideIcon,
} from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Select from '@/components/ui/Select';
import StatCard from '@/components/ui/StatCard';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import {
  ChargeStatusBadge,
  PriorityBadge,
  RecurrenceBadge,
  ReminderKindBadge,
} from '@/components/billing/BillingBadges';
import ReminderFormModal from '@/components/billing/ReminderFormModal';
import ReminderDetailsModal from '@/components/billing/ReminderDetailsModal';
import ChargeFormModal from '@/components/billing/ChargeFormModal';
import ChargeDetailsModal from '@/components/billing/ChargeDetailsModal';
import NotificationPreferencesModal from '@/components/billing/NotificationPreferencesModal';
import ConfirmDialog from '@/components/billing/ConfirmDialog';
import { useAuth } from '@/context/auth';
import { useNotifications } from '@/context/notifications';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import {
  displayInstallmentStatus,
  dueDateHint,
  errorMessage,
  getChargeStatus,
  getChargeTotals,
  INSTALLMENT_STATUS_META,
  isReminderOverdue,
  sumOverdueCharges,
  todayISO,
} from '@/lib/billing';
import { REMINDER_KIND_ICON, REMINDER_KIND_TONE } from '@/lib/billingIcons';
import type {
  BillingCharge,
  BillingInstallment,
  BillingPriority,
  BillingReminder,
  BillingViewMode,
  BillingViewPreferences,
} from '@/types';

type SituationFilter = 'open' | 'done';
type ChargeFilter = 'all' | 'open' | 'overdue' | 'paid';
type CategoryFilter = 'all' | 'boleto' | 'invoice' | 'charges' | 'other';
type PriorityFilter = 'all' | BillingPriority;
type DeleteTarget = {
  type: 'reminder' | 'charge';
  id: string;
  title: string;
  description: string;
};

const CHARGE_FILTERS: Array<{ value: ChargeFilter; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'open', label: 'Em aberto' },
  { value: 'overdue', label: 'Em atraso' },
  { value: 'paid', label: 'Quitadas' },
];

const CATEGORY_FILTERS: Array<{
  value: CategoryFilter;
  label: string;
  icon: LucideIcon;
}> = [
  { value: 'all', label: 'Todos', icon: Layers },
  { value: 'boleto', label: 'Boletos', icon: Receipt },
  { value: 'invoice', label: 'Notas fiscais', icon: FileText },
  { value: 'charges', label: 'Cobranças', icon: ReceiptText },
  { value: 'other', label: 'Outros', icon: BellRing },
];

const PRIORITY_FILTERS: Array<{ value: PriorityFilter; label: string }> = [
  { value: 'all', label: 'Todas as prioridades' },
  { value: 'high', label: 'Alta' },
  { value: 'medium', label: 'Média' },
  { value: 'low', label: 'Baixa' },
];

function sortReminders(list: BillingReminder[]): BillingReminder[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    if (a.due_date && b.due_date && a.due_date !== b.due_date) {
      return a.due_date.localeCompare(b.due_date);
    }
    if (a.due_date && !b.due_date) return -1;
    if (!a.due_date && b.due_date) return 1;
    return b.created_at.localeCompare(a.created_at);
  });
}

function normalizeCharges(list: BillingCharge[]): BillingCharge[] {
  return list.map((charge) => ({
    ...charge,
    installments: [...(charge.installments ?? [])]
      .sort((a, b) => a.sequence - b.sequence)
      .map((installment) => ({
        ...installment,
        receipts: [...(installment.receipts ?? [])].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      })),
  }));
}

function InstallmentStatusDots({
  installments,
}: {
  installments: BillingInstallment[];
}) {
  if (installments.length === 0) return null;

  const description = installments
    .map((installment) => {
      const meta = INSTALLMENT_STATUS_META[displayInstallmentStatus(installment)];
      return `parcela ${installment.sequence} ${meta.label.toLowerCase()}`;
    })
    .join(', ');

  return (
    <div
      className="flex flex-wrap items-center gap-1"
      role="img"
      aria-label={`Status das parcelas: ${description}`}
    >
      {installments.map((installment) => {
        const meta = INSTALLMENT_STATUS_META[displayInstallmentStatus(installment)];
        return (
          <span
            key={installment.id}
            title={`Parcela ${installment.sequence} · ${meta.label}`}
            className={`h-1.5 w-4 rounded-full ${meta.dot}`}
          />
        );
      })}
    </div>
  );
}

function ExpandableActionButton({
  label,
  icon: Icon,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  // O grupo ao redor dos botões reserva a largura das duas expansões e mantém
  // os botões alinhados à direita com 8px entre eles: ao expandir, o crescimento
  // é absorvido pelo espaço interno do grupo, sem afastar os elementos externos.
  // Em telas sem hover (touch), os rótulos ficam visíveis por padrão.
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="btn-secondary group !h-10 !w-10 !shrink-0 !justify-center !gap-0 !overflow-hidden !px-0 !py-0 !transition-all !duration-300 !ease-out hover:!w-32 focus-visible:!w-32 [@media(hover:none)]:!w-32"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-semibold opacity-0 transition-all duration-300 ease-out group-hover:ml-2 group-hover:max-w-[96px] group-hover:opacity-100 group-focus-visible:ml-2 group-focus-visible:max-w-[96px] group-focus-visible:opacity-100 [@media(hover:none)]:ml-2 [@media(hover:none)]:max-w-[96px] [@media(hover:none)]:opacity-100">
        {label}
      </span>
    </button>
  );
}

export default function BillingPage() {
  const { profile, canManageFinances } = useAuth();
  const userId = profile?.id ?? null;
  const { refresh: refreshNotifications } = useNotifications();
  const [searchParams, setSearchParams] = useSearchParams();

  const [reminders, setReminders] = useState<BillingReminder[]>([]);
  const [charges, setCharges] = useState<BillingCharge[]>([]);
  const [profileNames, setProfileNames] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<BillingViewMode>('cards');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [situationFilter, setSituationFilter] = useState<SituationFilter>('open');
  const [chargeFilter, setChargeFilter] = useState<ChargeFilter>('all');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');

  const [reminderFormOpen, setReminderFormOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<BillingReminder | null>(null);
  const [selectedReminderId, setSelectedReminderId] = useState<string | null>(null);
  const [chargeFormOpen, setChargeFormOpen] = useState(false);
  const [editingCharge, setEditingCharge] = useState<BillingCharge | null>(null);
  const [selectedChargeId, setSelectedChargeId] = useState<string | null>(null);
  const [highlightInstallmentId, setHighlightInstallmentId] = useState<string | null>(null);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const today = todayISO();

  const loadData = useCallback(
    async (withSpinner = false) => {
      if (!userId) {
        setLoading(false);
        return;
      }
      if (withSpinner) setLoading(true);

      const [remindersRes, chargesRes, profilesRes, viewRes] = await Promise.all([
        supabase.from('billing_reminders').select('*'),
        supabase
          .from('billing_charges')
          .select(
            '*, installments:billing_installments(*, receipts:billing_receipts(*))',
          ),
        supabase.from('profiles').select('id, full_name'),
        supabase
          .from('billing_view_preferences')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      if (remindersRes.error || chargesRes.error) {
        setError('Não foi possível carregar os avisos e cobranças.');
      } else {
        setError(null);
        setReminders(sortReminders((remindersRes.data ?? []) as BillingReminder[]));
        setCharges(
          normalizeCharges((chargesRes.data ?? []) as unknown as BillingCharge[]),
        );
      }

      if (!profilesRes.error) {
        const names: Record<string, string> = {};
        for (const row of (profilesRes.data ?? []) as Array<{
          id: string;
          full_name: string | null;
        }>) {
          names[row.id] = row.full_name || 'Usuário';
        }
        setProfileNames(names);
      }

      if (!viewRes.error && viewRes.data) {
        setViewMode((viewRes.data as BillingViewPreferences).view_mode);
      }

      setLoading(false);
    },
    [userId],
  );

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (loading) return;

    // Categoria selecionada no resumo exibido após o login.
    const categoryParam = searchParams.get('category');
    if (categoryParam && CATEGORY_FILTERS.some((option) => option.value === categoryParam)) {
      selectCategory(categoryParam as CategoryFilter);
    }

    const reminderParam = searchParams.get('reminder');
    const chargeParam = searchParams.get('charge');
    if (!reminderParam && !chargeParam) {
      if (categoryParam) setSearchParams({}, { replace: true });
      return;
    }

    if (reminderParam && reminders.some((item) => item.id === reminderParam)) {
      setCategory('all');
      setSelectedReminderId(reminderParam);
    } else if (chargeParam && charges.some((item) => item.id === chargeParam)) {
      setCategory('charges');
      setSelectedChargeId(chargeParam);
      setHighlightInstallmentId(searchParams.get('installment'));
    }
    setSearchParams({}, { replace: true });
  }, [loading, searchParams, reminders, charges, setSearchParams]);

  const handleChanged = useCallback(
    async (message: string) => {
      setToast(message);
      await loadData(false);
      await refreshNotifications();
    },
    [loadData, refreshNotifications],
  );

  const selectedReminder = useMemo(
    () => reminders.find((item) => item.id === selectedReminderId) ?? null,
    [reminders, selectedReminderId],
  );
  const selectedCharge = useMemo(
    () => charges.find((item) => item.id === selectedChargeId) ?? null,
    [charges, selectedChargeId],
  );

  const openReminders = useMemo(
    () => reminders.filter((item) => item.status === 'pending'),
    [reminders],
  );
  const doneReminders = useMemo(
    () => reminders.filter((item) => item.status === 'done'),
    [reminders],
  );
  const allInstallments = useMemo(
    () => charges.flatMap((charge) => charge.installments ?? []),
    [charges],
  );
  const paidInstallments = useMemo(
    () => allInstallments.filter((item) => item.status === 'paid'),
    [allInstallments],
  );
  const paidCharges = useMemo(
    () =>
      charges.filter(
        (charge) =>
          (charge.installments?.length ?? 0) > 0 &&
          (charge.installments ?? []).every((item) => item.status === 'paid'),
      ),
    [charges],
  );

  const stats = useMemo(() => {
    const todayReminders = openReminders.filter((item) => item.due_date === today);
    const todayInstallments = allInstallments.filter(
      (item) => item.status === 'pending' && item.due_date === today,
    );
    const invoiceBoleto = openReminders.filter(
      (item) => item.kind === 'invoice' || item.kind === 'boleto',
    );
    const overdueReminders = openReminders.filter(
      (item) => !!item.due_date && item.due_date < today,
    );
    const overdueInstallments = allInstallments.filter(
      (item) => displayInstallmentStatus(item) === 'overdue',
    );
    const overdueAmount = sumOverdueCharges(charges);

    return {
      todayCount: todayReminders.length + todayInstallments.length,
      todayReminders: todayReminders.length,
      todayInstallments: todayInstallments.length,
      invoiceBoletoCount: invoiceBoleto.length,
      invoiceCount: invoiceBoleto.filter((item) => item.kind === 'invoice').length,
      boletoCount: invoiceBoleto.filter((item) => item.kind === 'boleto').length,
      overdueCount: overdueReminders.length + overdueInstallments.length,
      overdueReminders: overdueReminders.length,
      overdueInstallments: overdueInstallments.length,
      overdueAmount,
      settledCount: doneReminders.length + paidCharges.length,
      paidInstallments: paidInstallments.length,
    };
  }, [openReminders, allInstallments, today, charges, doneReminders, paidCharges, paidInstallments]);

  const categoryCounts = useMemo(() => {
    const countKind = (kind: BillingReminder['kind']) =>
      reminders.filter((item) => item.kind === kind).length;

    return {
      all: reminders.length + charges.length,
      boleto: countKind('boleto'),
      invoice: countKind('invoice'),
      // "Cobranças" reúne as cobranças parceladas e os avisos de cliente
      // para cobrar, que compartilham a mesma categoria na interface.
      charges: charges.length + countKind('collect'),
      other: countKind('other'),
    } satisfies Record<CategoryFilter, number>;
  }, [reminders, charges]);

  const filteredReminders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return reminders.filter((reminder) => {
      // Categoria "Todos" não aplica restrição por kind/categoria.
      if (category !== 'all') {
        if (category === 'boleto' && reminder.kind !== 'boleto') return false;
        if (category === 'invoice' && reminder.kind !== 'invoice') return false;
        if (category === 'other' && reminder.kind !== 'other') return false;
        if (category === 'charges' && reminder.kind !== 'collect') return false;
      }
      // Situação: Pendentes (pending) / Concluídos (done)
      if (situationFilter === 'open' && reminder.status !== 'pending') return false;
      if (situationFilter === 'done' && reminder.status !== 'done') return false;
      if (priorityFilter !== 'all' && reminder.priority !== priorityFilter) {
        return false;
      }
      if (!query) return true;
      return [reminder.title, reminder.client_name, reminder.notes].some((value) =>
        (value ?? '').toLowerCase().includes(query),
      );
    });
  }, [reminders, situationFilter, priorityFilter, category, search]);

  const filteredCharges = useMemo(() => {
    const query = search.trim().toLowerCase();
    return charges.filter((charge) => {
      // Categoria "Todos" não aplica restrição; "Cobranças" filtra só cobranças.
      if (category !== 'all' && category !== 'charges') return false;
      const status = getChargeStatus(charge);
      // Situação: Pendentes = não totalmente paga; Concluídos = todas as parcelas pagas.
      if (situationFilter === 'open' && status === 'paid') return false;
      if (situationFilter === 'done' && status !== 'paid') return false;
      if (chargeFilter === 'open' && status === 'paid') return false;
      if (chargeFilter === 'overdue' && status !== 'overdue') return false;
      if (chargeFilter === 'paid' && status !== 'paid') return false;
      if (priorityFilter !== 'all' && charge.priority !== priorityFilter) {
        return false;
      }
      if (!query) return true;
      return [charge.client_name, charge.description, charge.client_document, charge.client_contact].some(
        (value) => (value ?? '').toLowerCase().includes(query),
      );
    });
  }, [charges, chargeFilter, priorityFilter, search, category, situationFilter]);

  async function changeView(next: BillingViewMode) {
    if (next === viewMode) return;
    setViewMode(next);
    if (!userId) return;
    const { error: viewError } = await supabase
      .from('billing_view_preferences')
      .upsert({ user_id: userId, view_mode: next }, { onConflict: 'user_id' });
    if (viewError) {
      setToast('Não foi possível salvar a preferência de visualização.');
    }
  }

  async function toggleReminder(reminder: BillingReminder) {
    const nextStatus = reminder.status === 'done' ? 'pending' : 'done';

    if (nextStatus === 'done' && reminder.recurrence_enabled) {
      const { error: rpcError } = await supabase.rpc('billing_set_reminder_status', {
        p_reminder_id: reminder.id,
        p_status: nextStatus,
      });
      if (rpcError) {
        setToast(errorMessage(rpcError, 'Não foi possível concluir o aviso.'));
        return;
      }
      await handleChanged('Aviso concluído. A próxima ocorrência mensal foi criada.');
      return;
    }

    const { error: updateError } = await supabase
      .from('billing_reminders')
      .update({ status: nextStatus, updated_by: userId })
      .eq('id', reminder.id);

    if (updateError) {
      setToast(errorMessage(updateError, 'Não foi possível atualizar o aviso.'));
      return;
    }

    await handleChanged(
      nextStatus === 'done'
        ? 'Aviso concluído. Ele não gerará mais alertas.'
        : 'Aviso reaberto.',
    );
  }

  async function handleChargeSaved(message: string, chargeId: string) {
    setToast(message);
    await loadData(false);
    await refreshNotifications();
    if (chargeId) {
      setCategory('charges');
      setSelectedChargeId(chargeId);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      if (deleteTarget.type === 'reminder') {
        const { error: deleteError } = await supabase
          .from('billing_reminders')
          .delete()
          .eq('id', deleteTarget.id);
        if (deleteError) throw deleteError;
        if (selectedReminderId === deleteTarget.id) setSelectedReminderId(null);
        if (editingReminder?.id === deleteTarget.id) {
          setEditingReminder(null);
          setReminderFormOpen(false);
        }
        await handleChanged('Aviso excluído.');
      } else {
        const charge = charges.find((item) => item.id === deleteTarget.id);
        const paths = (charge?.installments ?? [])
          .flatMap((installment) => installment.receipts ?? [])
          .map((receipt) => receipt.storage_path);

        const { error: deleteError } = await supabase
          .from('billing_charges')
          .delete()
          .eq('id', deleteTarget.id);
        if (deleteError) throw deleteError;

        if (paths.length > 0) {
          await supabase.storage.from('billing-receipts').remove(paths);
        }
        if (selectedChargeId === deleteTarget.id) setSelectedChargeId(null);
        if (editingCharge?.id === deleteTarget.id) {
          setEditingCharge(null);
          setChargeFormOpen(false);
        }
        await handleChanged('Cobrança excluída.');
      }
      setDeleteTarget(null);
    } catch (err) {
      setToast(errorMessage(err, 'Não foi possível excluir o registro.'));
    } finally {
      setDeleteBusy(false);
    }
  }

  function resetFilters() {
    setSearch('');
    setSituationFilter('open');
    setChargeFilter('all');
    setPriorityFilter('all');
    setCategory('all');
  }

  function selectCategory(next: CategoryFilter) {
    setCategory(next);
  }

  // Categorias que exibem cobranças parceladas na mesma visão.
  const chargesCategoryVisible = category === 'all' || category === 'charges';
  // A seção de avisos aparece quando a categoria pode conter avisos. Em
  // "Cobranças" mostramos apenas os avisos de cliente (`collect`); em "Todos"
  // evitamos uma seção vazia quando só existem cobranças parceladas.
  const showRemindersSection =
    category === 'charges'
      ? filteredReminders.length > 0
      : category === 'all'
        ? filteredReminders.length > 0 || filteredCharges.length === 0
        : true;
  const showChargesSection = chargesCategoryVisible && filteredCharges.length > 0;
  const showBothSections = showRemindersSection && showChargesSection;
  const showCombinedEmpty = !showRemindersSection && !showChargesSection;

  const hasFilters =
    search.trim() !== '' ||
    category !== 'all' ||
    priorityFilter !== 'all' ||
    situationFilter !== 'open' ||
    (chargesCategoryVisible && chargeFilter !== 'all');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Avisos e Cobranças"
        description="Acompanhe notas fiscais, boletos, cobranças parceladas e comprovantes em um só lugar."
        icon={BellRing}
        accent="orange"
        actions={
          <>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <ExpandableActionButton
                label="Preferências"
                icon={Settings2}
                onClick={() => setPreferencesOpen(true)}
              />
              {canManageFinances && (
                <ExpandableActionButton
                  label="Novo aviso"
                  icon={BellPlus}
                  onClick={() => {
                    setEditingReminder(null);
                    setReminderFormOpen(true);
                  }}
                />
              )}
            </div>
            {canManageFinances && (
              <button
                type="button"
                className="btn-primary w-full justify-center sm:w-auto"
                onClick={() => {
                  setEditingCharge(null);
                  setChargeFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Nova cobrança
              </button>
            )}
          </>
        }
      />

      {toast && (
        <div className="alert-success" role="status">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            className="rounded p-0.5 opacity-70 transition hover:opacity-100"
            onClick={() => setToast(null)}
            aria-label="Fechar mensagem"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="alert-error" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            className="font-semibold underline underline-offset-2"
            onClick={() => void loadData(true)}
          >
            Tentar novamente
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Vence / ação hoje"
          value={String(stats.todayCount)}
          icon={CalendarClock}
          accent="blue"
          hint={`${stats.todayReminders} aviso(s) · ${stats.todayInstallments} parcela(s)`}
        />
        <StatCard
          label="NF & boletos a emitir"
          value={String(stats.invoiceBoletoCount)}
          icon={FileText}
          accent="purple"
          hint={`${stats.invoiceCount} NF · ${stats.boletoCount} boleto(s)`}
        />
        <StatCard
          label="Em atraso / cobrança"
          value={String(stats.overdueCount)}
          icon={AlertTriangle}
          accent="red"
          hint={
            stats.overdueAmount > 0
              ? `${formatCurrency(stats.overdueAmount)} em parcelas vencidas`
              : `${stats.overdueReminders} aviso(s) vencido(s)`
          }
        />
        <StatCard
          label="Quitados / concluídos"
          value={String(stats.settledCount)}
          icon={CheckCircle2}
          accent="green"
          hint={`${stats.paidInstallments} parcela(s) paga(s)`}
        />
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-ink-200/70 px-4 py-3 dark:border-line sm:px-5">
          {/* Navegação por situação: Pendentes / Concluídos (filtros abaixo permanecem intactos) */}
          <div
            className="mb-2.5 flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Situação"
          >
            <button
              type="button"
              role="tab"
              aria-selected={situationFilter === 'open'}
              onClick={() => setSituationFilter('open')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${
                situationFilter === 'open'
                  ? 'bg-primary-600 text-white shadow-sm shadow-primary-600/20 dark:bg-primary-500 dark:text-white dark:shadow-primary-500/20'
                  : 'bg-ink-100/80 text-ink-600 hover:bg-ink-200/70 hover:text-ink-800 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700 dark:hover:text-ink-100'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5" />
              Pendentes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={situationFilter === 'done'}
              onClick={() => setSituationFilter('done')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${
                situationFilter === 'done'
                  ? 'bg-primary-600 text-white shadow-sm shadow-primary-600/20 dark:bg-primary-500 dark:text-white dark:shadow-primary-500/20'
                  : 'bg-ink-100/80 text-ink-600 hover:bg-ink-200/70 hover:text-ink-800 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700 dark:hover:text-ink-100'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Concluídos
            </button>
          </div>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-400 dark:text-ink-500">
              Categoria
            </span>
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label="Filtrar por categoria"
            >
              {CATEGORY_FILTERS.map((option) => {
                const Icon = option.icon;
                const active = category === option.value;
                const count = categoryCounts[option.value];

                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => selectCategory(option.value)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40 ${
                      active
                        ? 'bg-primary-600 text-white shadow-sm shadow-primary-600/20 dark:bg-primary-500 dark:text-white dark:shadow-primary-500/20'
                        : 'bg-ink-100/80 text-ink-600 hover:bg-ink-200/70 hover:text-ink-800 dark:bg-ink-800 dark:text-ink-300 dark:hover:bg-ink-700 dark:hover:text-ink-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {option.label}
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-ink-200/80 text-ink-500 dark:bg-ink-800 dark:text-ink-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-ink-100/70 p-1 dark:bg-ink-800 sm:w-auto lg:ml-auto">
              <span className="px-2 text-[11px] font-medium text-ink-400 dark:text-ink-500">
                Visualização
              </span>
              <div className="flex rounded-lg">
                <button
                  type="button"
                  onClick={() => void changeView('cards')}
                  aria-pressed={viewMode === 'cards'}
                  title="Visualizar em cards"
                  className={`grid h-8 w-9 place-items-center rounded-lg transition ${
                    viewMode === 'cards'
                      ? 'bg-white text-primary-600 shadow-sm dark:bg-ink-900 dark:text-ink-200'
                      : 'text-ink-400 hover:text-ink-700 dark:hover:text-ink-200'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void changeView('list')}
                  aria-pressed={viewMode === 'list'}
                  title="Visualizar em lista"
                  className={`grid h-8 w-9 place-items-center rounded-lg transition ${
                    viewMode === 'list'
                      ? 'bg-white text-primary-600 shadow-sm dark:bg-ink-900 dark:text-ink-200'
                      : 'text-ink-400 hover:text-ink-700 dark:hover:text-ink-200'
                  }`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-b border-ink-200/70 px-4 py-3 dark:border-line sm:flex-row sm:items-center sm:px-5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400 dark:text-ink-500" />
            <input
              className="input pl-9"
              placeholder={
                category === 'charges'
                  ? 'Buscar por cliente, descrição ou contato...'
                  : 'Buscar por título, cliente, descrição ou observação...'
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar avisos e cobranças"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {chargesCategoryVisible ? (
              <Select
                className="input flex-1 sm:w-44 sm:flex-none"
                value={chargeFilter}
                onChange={(event) =>
                  setChargeFilter(event.target.value as ChargeFilter)
                }
                aria-label="Filtrar cobranças"
              >
                {CHARGE_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            ) : null}
            <Select
              className="input flex-1 sm:w-44 sm:flex-none"
              value={priorityFilter}
              onChange={(event) =>
                setPriorityFilter(event.target.value as PriorityFilter)
              }
              aria-label="Filtrar por prioridade"
            >
              {PRIORITY_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="space-y-3 rounded-2xl border border-ink-200/70 p-4 dark:border-line">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-1/2" />
                    </div>
                  </div>
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {showRemindersSection && (
                <section className="space-y-3">
                  {showBothSections && (
                    <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800 dark:text-ink-100">
                      <BellRing className="h-4 w-4" /> Avisos
                    </h2>
                  )}
                  {filteredReminders.length === 0 ? (
              <EmptyState
                icon={hasFilters ? Search : BellRing}
                title={hasFilters ? 'Nenhum aviso encontrado' : 'Nenhum aviso cadastrado'}
                description={
                  hasFilters
                    ? 'Ajuste a busca ou o filtro para encontrar o aviso desejado.'
                    : 'Cadastre notas fiscais, boletos ou clientes para cobrar e acompanhe os vencimentos no painel.'
                }
                accent={hasFilters ? 'cyan' : 'orange'}
                action={
                  hasFilters ? (
                    <button type="button" className="btn-secondary" onClick={resetFilters}>
                      <RotateCcw className="h-4 w-4" /> Limpar filtros
                    </button>
                  ) : canManageFinances ? (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        setEditingReminder(null);
                        setReminderFormOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" /> Criar primeiro aviso
                    </button>
                  ) : undefined
                }
                compact
              />
            ) : viewMode === 'cards' ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {filteredReminders.map((reminder) => {
                  const overdue = isReminderOverdue(reminder);
                  const isDone = reminder.status === 'done';
                  const KindIcon = REMINDER_KIND_ICON[reminder.kind];

                  return (
                    <article
                      key={reminder.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Abrir aviso ${reminder.title}`}
                      onClick={() => setSelectedReminderId(reminder.id)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedReminderId(reminder.id);
                        }
                      }}
                      className={`group card cursor-pointer p-4 transition duration-200 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30 dark:hover:border-ink-600 ${
                        isDone ? 'opacity-80' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${REMINDER_KIND_TONE[reminder.kind]}`}
                        >
                          <KindIcon className="h-[18px] w-[18px]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-sm font-bold text-ink-900 dark:text-white">
                            {reminder.title}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-500 dark:text-ink-400">
                            <UserRound className="h-3.5 w-3.5 shrink-0" />
                            {reminder.client_name || 'Cliente não informado'}
                          </p>
                        </div>
                        <PriorityBadge priority={reminder.priority} />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <ReminderKindBadge kind={reminder.kind} />
                        {reminder.recurrence_enabled && (
                          <RecurrenceBadge day={reminder.recurrence_day} compact />
                        )}
                        <span
                          className={`tag ${
                            isDone
                              ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                              : overdue
                                ? 'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300'
                                : 'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300'
                          }`}
                        >
                          {isDone ? 'Concluído' : overdue ? 'Vencido' : 'Pendente'}
                        </span>
                        {isDone && reminder.completed_at && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-400 dark:text-ink-500">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Concluído em {formatDateTime(reminder.completed_at)}
                          </span>
                        )}
                        {reminder.due_date && (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              overdue
                                ? 'text-danger-600 dark:text-danger-300'
                                : 'text-ink-400 dark:text-ink-500'
                            }`}
                          >
                            <CalendarDays className="h-3.5 w-3.5" />
                            {formatDate(reminder.due_date)} · {dueDateHint(reminder.due_date)}
                          </span>
                        )}
                      </div>

                      {reminder.notes && (
                        <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-ink-400 dark:text-ink-500">
                          {reminder.notes}
                        </p>
                      )}

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-ink-100 pt-3 dark:border-line">
                        <span className="text-sm font-bold text-ink-900 tabular-nums dark:text-white">
                          {reminder.amount !== null
                            ? formatCurrency(Number(reminder.amount))
                            : 'Sem valor'}
                        </span>
                        <div className="flex items-center gap-1">
                          {canManageFinances && (
                            <button
                              type="button"
                              className="btn-secondary px-2.5 py-1.5 text-[11px]"
                              onClick={(event) => {
                                event.stopPropagation();
                                void toggleReminder(reminder);
                              }}
                            >
                              {isDone ? (
                                <>
                                  <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Concluir
                                </>
                              )}
                            </button>
                          )}
                          <ChevronRight className="h-4 w-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-primary-500 dark:text-ink-600" />
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="table-modern min-w-[920px]">
                  <thead>
                    <tr>
                      <th>Aviso</th>
                      <th>Tipo</th>
                      <th>Vencimento</th>
                      <th>Valor</th>
                      <th>Prioridade</th>
                      <th>Status</th>
                      <th className="text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReminders.map((reminder) => {
                      const overdue = isReminderOverdue(reminder);
                      const isDone = reminder.status === 'done';
                      return (
                        <tr
                          key={reminder.id}
                          tabIndex={0}
                          aria-label={`Abrir aviso ${reminder.title}`}
                          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500/30"
                          onClick={() => setSelectedReminderId(reminder.id)}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedReminderId(reminder.id);
                            }
                          }}
                        >
                          <td>
                            <p className="max-w-[260px] truncate font-semibold text-ink-800 dark:text-ink-100">
                              {reminder.title}
                            </p>
                            <p className="truncate text-xs text-ink-400 dark:text-ink-500">
                              {reminder.client_name || 'Cliente não informado'}
                            </p>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ReminderKindBadge kind={reminder.kind} />
                              {reminder.recurrence_enabled && (
                                <RecurrenceBadge day={reminder.recurrence_day} compact />
                              )}
                            </div>
                          </td>
                          <td>
                            {reminder.due_date ? (
                              <div>
                                <p className="font-medium text-ink-700 dark:text-ink-200">
                                  {formatDate(reminder.due_date)}
                                </p>
                                <p
                                  className={`text-[11px] ${
                                    overdue
                                      ? 'font-semibold text-danger-600 dark:text-danger-300'
                                      : 'text-ink-400 dark:text-ink-500'
                                  }`}
                                >
                                  {dueDateHint(reminder.due_date)}
                                </p>
                              </div>
                            ) : (
                              <span className="text-ink-400">Sem data</span>
                            )}
                          </td>
                          <td className="font-semibold tabular-nums">
                            {reminder.amount !== null
                              ? formatCurrency(Number(reminder.amount))
                              : '—'}
                          </td>
                          <td>
                            <PriorityBadge priority={reminder.priority} />
                          </td>
                          <td>
                            <span
                              className={`tag ${
                                isDone
                                  ? 'bg-positive-50 text-positive-700 dark:bg-positive-500/10 dark:text-positive-300'
                                  : overdue
                                    ? 'bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300'
                                    : 'bg-info-50 text-info-700 dark:bg-info-500/10 dark:text-info-300'
                              }`}
                            >
                              {isDone ? 'Concluído' : overdue ? 'Vencido' : 'Pendente'}
                            </span>
                            {isDone && reminder.completed_at && (
                              <p className="mt-1 text-[10px] font-medium text-ink-400 dark:text-ink-500">
                                Concluído em {formatDateTime(reminder.completed_at)}
                              </p>
                            )}
                          </td>
                          <td className="text-right">
                            {canManageFinances && (
                              <button
                                type="button"
                                className="btn-secondary px-2.5 py-1.5 text-[11px]"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void toggleReminder(reminder);
                                }}
                              >
                                {isDone ? (
                                  <>
                                    <RotateCcw className="h-3.5 w-3.5" /> Reabrir
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Concluir
                                  </>
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
                </section>
              )}
              {showChargesSection && (
                <section className="space-y-3">
                  {showBothSections && (
                    <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800 dark:text-ink-100">
                      <ReceiptText className="h-4 w-4" /> Cobranças
                    </h2>
                  )}
                  {filteredCharges.length === 0 ? (
            <EmptyState
              icon={hasFilters ? Search : ReceiptText}
              title={
                hasFilters ? 'Nenhuma cobrança encontrada' : 'Nenhuma cobrança cadastrada'
              }
              description={
                hasFilters
                  ? 'Ajuste a busca ou o filtro para encontrar a cobrança desejada.'
                  : 'Crie uma cobrança, defina as parcelas e registre pagamentos com comprovantes.'
              }
              accent={hasFilters ? 'cyan' : 'purple'}
              action={
                hasFilters ? (
                  <button type="button" className="btn-secondary" onClick={resetFilters}>
                    <RotateCcw className="h-4 w-4" /> Limpar filtros
                  </button>
                ) : canManageFinances ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      setEditingCharge(null);
                      setChargeFormOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Criar primeira cobrança
                  </button>
                ) : undefined
              }
              compact
            />
          ) : viewMode === 'cards' ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {filteredCharges.map((charge) => {
                const totals = getChargeTotals(charge);
                const status = getChargeStatus(charge);

                return (
                  <article
                    key={charge.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Abrir cobrança de ${charge.client_name}`}
                    onClick={() => {
                      setHighlightInstallmentId(null);
                      setSelectedChargeId(charge.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setHighlightInstallmentId(null);
                        setSelectedChargeId(charge.id);
                      }
                    }}
                    className="group card cursor-pointer p-4 transition duration-200 hover:-translate-y-0.5 hover:border-primary-200 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30 dark:hover:border-ink-600"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-display text-sm font-bold text-ink-900 dark:text-white">
                          {charge.client_name}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-ink-500 dark:text-ink-400">
                          {charge.description}
                        </p>
                      </div>
                      <ChargeStatusBadge status={status} />
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-ink-200/70 bg-ink-50/50 p-2.5 dark:border-line dark:bg-ink-800">
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
                          Total
                        </p>
                        <p className="mt-0.5 truncate text-xs font-bold text-ink-900 tabular-nums dark:text-white">
                          {formatCurrency(totals.total)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
                          Recebido
                        </p>
                        <p className="mt-0.5 truncate text-xs font-bold text-positive-700 tabular-nums dark:text-positive-300">
                          {formatCurrency(totals.received)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase tracking-wider text-ink-400 dark:text-ink-500">
                          Saldo
                        </p>
                        <p
                          className={`mt-0.5 truncate text-xs font-bold tabular-nums ${
                            totals.balance > 0
                              ? 'text-expense-700 dark:text-expense-300'
                              : 'text-positive-700 dark:text-positive-300'
                          }`}
                        >
                          {formatCurrency(totals.balance)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold text-ink-400 dark:text-ink-500">
                        <span>
                          {totals.paidCount} de {totals.count} parcela(s) paga(s)
                        </span>
                        <span className="tabular-nums">
                          {Math.round(totals.progress * 100)}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-ink-100 dark:bg-ink-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-positive-500 to-positive-400 transition-[width] duration-500"
                          style={{ width: `${Math.round(totals.progress * 100)}%` }}
                        />
                      </div>
                    </div>

                    {charge.installments && charge.installments.length > 0 && (
                      <div className="mt-2">
                        <InstallmentStatusDots installments={charge.installments} />
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="tag bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
                        <Layers className="h-3.5 w-3.5" />
                        {totals.count} parcela(s)
                      </span>
                      {totals.nextDueDate && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-400 dark:text-ink-500">
                          <CalendarDays className="h-3.5 w-3.5" />
                          {formatDate(totals.nextDueDate)} · {dueDateHint(totals.nextDueDate)}
                        </span>
                      )}
                      {totals.overdueCount > 0 && (
                        <span className="tag bg-danger-50 text-danger-700 dark:bg-danger-500/10 dark:text-danger-300">
                          <AlertTriangle className="h-3 w-3" />
                          {totals.overdueCount} vencida(s)
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-ink-100 pt-3 dark:border-line">
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-400 dark:text-ink-500">
                        <CircleDollarSign className="h-3.5 w-3.5" />
                        {charge.client_contact || charge.client_document || 'Sem contato'}
                      </span>
                      <div className="flex items-center gap-1">
                        {canManageFinances && (
                          <button
                            type="button"
                            className="icon-btn h-7 w-7 hover:bg-primary-50 hover:text-primary-600 dark:hover:bg-primary-500/10"
                            title="Editar dados da cobrança"
                            onClick={(event) => {
                              event.stopPropagation();
                              setEditingCharge(charge);
                              setChargeFormOpen(true);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <ChevronRight className="h-4 w-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-primary-500 dark:text-ink-600" />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="table-modern min-w-[980px]">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Descrição</th>
                    <th>Parcelas</th>
                    <th>Total</th>
                    <th>Recebido</th>
                    <th>Saldo</th>
                    <th>Status</th>
                    <th>Próximo venc.</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCharges.map((charge) => {
                    const totals = getChargeTotals(charge);
                    const status = getChargeStatus(charge);
                    return (
                      <tr
                        key={charge.id}
                        tabIndex={0}
                        aria-label={`Abrir cobrança de ${charge.client_name}`}
                        className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500/30"
                        onClick={() => {
                          setHighlightInstallmentId(null);
                          setSelectedChargeId(charge.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return;
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setHighlightInstallmentId(null);
                            setSelectedChargeId(charge.id);
                          }
                        }}
                      >
                        <td>
                          <p className="max-w-[180px] truncate font-semibold text-ink-800 dark:text-ink-100">
                            {charge.client_name}
                          </p>
                          <p className="truncate text-xs text-ink-400 dark:text-ink-500">
                            {charge.client_document || charge.client_contact || '—'}
                          </p>
                        </td>
                        <td>
                          <p className="max-w-[220px] truncate text-ink-600 dark:text-ink-300">
                            {charge.description}
                          </p>
                        </td>
                        <td>
                          <span className="text-xs font-medium text-ink-600 dark:text-ink-300">
                            {totals.paidCount}/{totals.count}
                          </span>
                          {charge.installments && charge.installments.length > 0 && (
                            <div className="mt-1">
                              <InstallmentStatusDots installments={charge.installments} />
                            </div>
                          )}
                        </td>
                        <td className="font-semibold tabular-nums">
                          {formatCurrency(totals.total)}
                        </td>
                        <td className="font-semibold text-positive-700 tabular-nums dark:text-positive-300">
                          {formatCurrency(totals.received)}
                        </td>
                        <td className="font-semibold tabular-nums">
                          {formatCurrency(totals.balance)}
                        </td>
                        <td>
                          <ChargeStatusBadge status={status} />
                        </td>
                        <td>
                          {totals.nextDueDate ? (
                            <div>
                              <p className="font-medium text-ink-700 dark:text-ink-200">
                                {formatDate(totals.nextDueDate)}
                              </p>
                              <p className="text-[11px] text-ink-400 dark:text-ink-500">
                                {dueDateHint(totals.nextDueDate)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-ink-400">—</span>
                          )}
                        </td>
                        <td className="text-right">
                          {canManageFinances && (
                            <button
                              type="button"
                              className="btn-secondary px-2.5 py-1.5 text-[11px]"
                              onClick={(event) => {
                                event.stopPropagation();
                                setEditingCharge(charge);
                                setChargeFormOpen(true);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Editar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
                  )}
                </section>
              )}
              {showCombinedEmpty && (
                <EmptyState
                  icon={hasFilters ? Search : ReceiptText}
                  title={hasFilters ? 'Nenhum registro encontrado' : 'Nenhum registro cadastrado'}
                  description="Ajuste a busca, a categoria ou a situação para encontrar o que procura."
                  accent={hasFilters ? 'cyan' : 'orange'}
                  action={
                    hasFilters ? (
                      <button type="button" className="btn-secondary" onClick={resetFilters}>
                        <RotateCcw className="h-4 w-4" /> Limpar filtros
                      </button>
                    ) : undefined
                  }
                  compact
                />
              )}
            </div>
          )}
        </div>
      </section>

      <p className="flex items-center gap-1.5 text-xs text-ink-400 dark:text-ink-500">
        <ReceiptText className="h-3.5 w-3.5" />
        Parcelas vencidas são calculadas automaticamente pelo vencimento. Pagamentos
        são registrados parcela a parcela, sempre com comprovante.
      </p>

      <ReminderFormModal
        open={reminderFormOpen}
        reminder={editingReminder}
        userId={userId}
        onClose={() => {
          setReminderFormOpen(false);
          setEditingReminder(null);
        }}
        onSaved={(message) => void handleChanged(message)}
      />

      <ReminderDetailsModal
        open={Boolean(selectedReminder)}
        reminder={selectedReminder}
        profileNames={profileNames}
        canManage={canManageFinances}
        userId={userId}
        onClose={() => setSelectedReminderId(null)}
        onEdit={() => {
          if (!selectedReminder) return;
          setEditingReminder(selectedReminder);
          setReminderFormOpen(true);
          setSelectedReminderId(null);
        }}
        onDelete={() => {
          if (!selectedReminder) return;
          setDeleteTarget({
            type: 'reminder',
            id: selectedReminder.id,
            title: 'Excluir aviso',
            description: `Excluir “${selectedReminder.title}”? Esta ação não pode ser desfeita.`,
          });
        }}
        onChanged={(message) => void handleChanged(message)}
      />

      <ChargeFormModal
        open={chargeFormOpen}
        charge={editingCharge}
        userId={userId}
        onClose={() => {
          setChargeFormOpen(false);
          setEditingCharge(null);
        }}
        onSaved={(message, chargeId) => void handleChargeSaved(message, chargeId)}
      />

      <ChargeDetailsModal
        open={Boolean(selectedCharge)}
        charge={selectedCharge}
        profileNames={profileNames}
        canManage={canManageFinances}
        userId={userId}
        highlightInstallmentId={highlightInstallmentId}
        onClose={() => {
          setSelectedChargeId(null);
          setHighlightInstallmentId(null);
        }}
        onChanged={handleChanged}
        onEditCharge={() => {
          if (!selectedCharge) return;
          setEditingCharge(selectedCharge);
          setChargeFormOpen(true);
          setSelectedChargeId(null);
          setHighlightInstallmentId(null);
        }}
        onDeleteCharge={() => {
          if (!selectedCharge) return;
          setDeleteTarget({
            type: 'charge',
            id: selectedCharge.id,
            title: 'Excluir cobrança',
            description: `Excluir a cobrança de ${selectedCharge.client_name}? Parcelas, comprovantes e arquivos vinculados também serão removidos.`,
          });
        }}
      />

      <NotificationPreferencesModal
        open={preferencesOpen}
        onClose={() => setPreferencesOpen(false)}
        onSaved={(message) => setToast(message)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.title ?? ''}
        description={deleteTarget?.description}
        confirmLabel="Excluir"
        busy={deleteBusy}
        onClose={() => {
          if (!deleteBusy) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
