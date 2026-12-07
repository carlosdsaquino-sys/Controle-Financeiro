import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CalendarClock,
  CalendarRange,
  CheckCheck,
  Receipt,
  X,
} from 'lucide-react';
import { useNotifications } from '@/context/NotificationsContext';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { dueDateHint, NOTIFICATION_KIND_META } from '@/lib/billing';
import type { BillingNotification, BillingNotificationKind } from '@/types';

function NotificationIcon({ kind }: { kind: BillingNotificationKind }) {
  if (kind.endsWith('overdue')) return <AlertTriangle className="h-4 w-4" />;
  if (kind.endsWith('today')) return <CalendarClock className="h-4 w-4" />;
  return <CalendarRange className="h-4 w-4" />;
}

function toneFor(kind: BillingNotificationKind): string {
  if (kind.endsWith('overdue')) {
    return 'bg-danger-100 text-danger-700 dark:bg-danger-500/15 dark:text-danger-300';
  }
  if (kind.endsWith('today')) {
    return 'bg-expense-100 text-expense-700 dark:bg-expense-500/15 dark:text-expense-300';
  }
  return 'bg-info-100 text-info-700 dark:bg-info-500/15 dark:text-info-300';
}

export default function NotificationsBell() {
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    visualEnabled,
    loading,
    markRead,
    markAllRead,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (!visualEnabled) return null;

  async function handleNotificationClick(notification: BillingNotification) {
    if (openingId) return;
    setOpeningId(notification.id);
    try {
      if (!notification.read_at) await markRead(notification.id);

      if (notification.reminder_id) {
        navigate(`/avisos?reminder=${notification.reminder_id}`);
      } else if (notification.installment_id) {
        const { data } = await supabase
          .from('billing_installments')
          .select('charge_id')
          .eq('id', notification.installment_id)
          .maybeSingle();
        const chargeId = (data as { charge_id?: string } | null)?.charge_id;
        navigate(
          chargeId
            ? `/avisos?charge=${chargeId}&installment=${notification.installment_id}`
            : '/avisos',
        );
      } else {
        navigate('/avisos');
      }
      setOpen(false);
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={
          unreadCount > 0
            ? `${unreadCount} notificação(ões) não lida(s)`
            : 'Central de notificações'
        }
        aria-label={
          unreadCount > 0
            ? `Central de notificações, ${unreadCount} não lidas`
            : 'Central de notificações'
        }
        aria-expanded={open}
        className="icon-btn relative"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-danger-500 px-1 text-[10px] font-bold leading-none text-white shadow-sm ring-2 ring-white dark:ring-ink-950">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[76px] z-50 overflow-hidden rounded-2xl border border-ink-200/80 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-ink-900 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[390px]">
          <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3 dark:border-white/[0.06]">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-100 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
              <Bell className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-bold text-ink-900 dark:text-white">
                Notificações
              </p>
              <p className="text-[11px] text-ink-400 dark:text-ink-500">
                {unreadCount > 0
                  ? `${unreadCount} não lida(s) · atualização automática`
                  : 'Tudo em dia · atualização automática'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void markAllRead()}
              disabled={unreadCount === 0}
              className="btn-secondary px-2.5 py-1.5 text-[11px] disabled:opacity-40"
              title="Marcar todas como lidas"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Ler todas
            </button>
            <button
              type="button"
              className="icon-btn h-8 w-8 shrink-0 sm:hidden"
              onClick={() => setOpen(false)}
              title="Fechar"
              aria-label="Fechar notificações"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="scroll-thin max-h-[min(70vh,440px)] overflow-y-auto">
            {loading && notifications.length === 0 ? (
              <div className="space-y-3 p-4">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <span className="skeleton h-9 w-9 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <span className="skeleton block h-3 w-3/4" />
                      <span className="skeleton block h-3 w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center px-5 py-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-positive-100 text-positive-700 dark:bg-positive-500/15 dark:text-positive-300">
                  <BellOff className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-semibold text-ink-800 dark:text-ink-100">
                  Nenhuma notificação pendente
                </p>
                <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-ink-400 dark:text-ink-500">
                  Avisos e parcelas próximos, de hoje ou vencidos aparecerão aqui
                  conforme suas preferências.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
                {notifications.map((notification) => {
                  const meta = NOTIFICATION_KIND_META[notification.kind];
                  const unread = !notification.read_at;
                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => void handleNotificationClick(notification)}
                        disabled={openingId === notification.id}
                        className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-primary-50/50 disabled:opacity-60 dark:hover:bg-white/[0.04] ${
                          unread ? 'bg-primary-50/30 dark:bg-primary-500/[0.06]' : ''
                        }`}
                      >
                        <span
                          className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${toneFor(notification.kind)}`}
                        >
                          {notification.reminder_id ? (
                            <NotificationIcon kind={notification.kind} />
                          ) : (
                            <Receipt className="h-4 w-4" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start gap-2">
                            <span
                              className={`min-w-0 flex-1 text-[13px] leading-snug ${
                                unread
                                  ? 'font-semibold text-ink-900 dark:text-white'
                                  : 'font-medium text-ink-700 dark:text-ink-200'
                              }`}
                            >
                              {notification.title}
                            </span>
                            {unread && (
                              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary-500" />
                            )}
                          </span>
                          {notification.detail && (
                            <span className="mt-0.5 block truncate text-[11px] text-ink-400 dark:text-ink-500">
                              {notification.detail}
                            </span>
                          )}
                          <span className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className={`tag px-2 py-0.5 text-[10px] ${meta.className}`}>
                              {meta.label}
                            </span>
                            <span className="text-[10.5px] font-medium text-ink-400 dark:text-ink-500">
                              {formatDate(notification.due_date)} · {dueDateHint(notification.due_date)}
                            </span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate('/avisos');
            }}
            className="flex w-full items-center justify-center gap-2 border-t border-ink-100 px-4 py-3 text-xs font-semibold text-primary-600 transition-colors hover:bg-primary-50/60 dark:border-white/[0.06] dark:text-primary-300 dark:hover:bg-white/[0.04]"
          >
            Abrir Avisos e Cobranças
          </button>
        </div>
      )}
    </div>
  );
}
