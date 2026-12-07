import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import type {
  BillingNotification,
  BillingNotificationPreferences,
  BillingOverdueFrequency,
} from '@/types';

interface NotificationPreferencePatch {
  advance_days?: 1 | 3 | 5 | 7;
  overdue_frequency?: BillingOverdueFrequency;
  due_today_enabled?: boolean;
  visual_enabled?: boolean;
  sound_enabled?: boolean;
  notify_time?: string;
}

interface NotificationsContextValue {
  notifications: BillingNotification[];
  unreadCount: number;
  preferences: BillingNotificationPreferences | null;
  visualEnabled: boolean;
  soundEnabled: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  savePreferences: (patch: NotificationPreferencePatch) => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | undefined>(undefined);

const POLL_INTERVAL_MS = 60_000;

function defaultPreferences(userId: string): BillingNotificationPreferences {
  return {
    user_id: userId,
    advance_days: 3,
    overdue_frequency: 'daily',
    due_today_enabled: true,
    visual_enabled: true,
    sound_enabled: false,
    notify_time: '09:00',
    created_at: '',
    updated_at: '',
  };
}

function playChime() {
  try {
    const AudioContextClass =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.38);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.4);
    window.setTimeout(() => {
      void context.close().catch(() => undefined);
    }, 700);
  } catch {
    // Áudio é opcional; alguns navegadores bloqueiam antes de uma interação.
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const userId = profile?.id ?? session?.user?.id ?? null;
  const [notifications, setNotifications] = useState<BillingNotification[]>([]);
  const [preferences, setPreferences] = useState<BillingNotificationPreferences | null>(null);
  const [loading, setLoading] = useState(false);
  const lastUnread = useRef(0);
  const initialized = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) {
      if (mounted.current) {
        setNotifications([]);
        setPreferences(null);
      }
      lastUnread.current = 0;
      initialized.current = false;
      return;
    }

    if (mounted.current && !initialized.current) setLoading(true);

    const { data, error } = await supabase.rpc('billing_sync_notifications');
    if (error) {
      if (mounted.current) setLoading(false);
      return;
    }

    const list = ((data ?? []) as BillingNotification[]).sort((a, b) => {
      if (!!a.read_at !== !!b.read_at) return a.read_at ? 1 : -1;
      return a.due_date.localeCompare(b.due_date) || b.created_at.localeCompare(a.created_at);
    });

    const { data: preferenceData } = await supabase
      .from('billing_notification_preferences')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!mounted.current) return;

    const nextPreferences =
      (preferenceData as BillingNotificationPreferences | null) ?? defaultPreferences(userId);
    const unread = list.filter((item) => !item.read_at).length;

    if (initialized.current && unread > lastUnread.current && nextPreferences.sound_enabled) {
      playChime();
    }

    setNotifications(list);
    setPreferences(nextPreferences);
    setLoading(false);
    lastUnread.current = unread;
    initialized.current = true;
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setNotifications([]);
      setPreferences(null);
      lastUnread.current = 0;
      initialized.current = false;
      return;
    }

    void refresh();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_INTERVAL_MS);

    const handleFocus = () => void refresh();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [userId, refresh]);

  const markRead = useCallback(async (id: string) => {
    const readAt = new Date().toISOString();
    setNotifications((current) =>
      current.map((item) => (item.id === id ? { ...item, read_at: readAt } : item)),
    );

    const { error } = await supabase
      .from('billing_notifications')
      .update({ read_at: readAt })
      .eq('id', id);

    if (error) void refresh();
  }, [refresh]);

  const markAllRead = useCallback(async () => {
    const unreadIds = notifications.filter((item) => !item.read_at).map((item) => item.id);
    if (unreadIds.length === 0) return;

    const readAt = new Date().toISOString();
    setNotifications((current) =>
      current.map((item) => (item.read_at ? item : { ...item, read_at: readAt })),
    );

    const { error } = await supabase
      .from('billing_notifications')
      .update({ read_at: readAt })
      .in('id', unreadIds);

    if (error) void refresh();
  }, [notifications, refresh]);

  const savePreferences = useCallback(
    async (patch: NotificationPreferencePatch) => {
      if (!userId) throw new Error('Usuário não autenticado.');

      const base = preferences ?? defaultPreferences(userId);
      const payload = {
        user_id: userId,
        advance_days: patch.advance_days ?? base.advance_days,
        overdue_frequency: patch.overdue_frequency ?? base.overdue_frequency,
        due_today_enabled: patch.due_today_enabled ?? base.due_today_enabled,
        visual_enabled: patch.visual_enabled ?? base.visual_enabled,
        sound_enabled: patch.sound_enabled ?? base.sound_enabled,
        notify_time: patch.notify_time ?? base.notify_time,
      };

      const { data, error } = await supabase
        .from('billing_notification_preferences')
        .upsert(payload, { onConflict: 'user_id' })
        .select('*')
        .single();

      if (error) throw error;
      setPreferences(data as BillingNotificationPreferences);
      await refresh();
    },
    [preferences, refresh, userId],
  );

  const value = useMemo<NotificationsContextValue>(
    () => ({
      notifications,
      unreadCount: notifications.filter((item) => !item.read_at).length,
      preferences,
      visualEnabled: preferences?.visual_enabled ?? true,
      soundEnabled: preferences?.sound_enabled ?? false,
      loading,
      refresh,
      markRead,
      markAllRead,
      savePreferences,
    }),
    [
      notifications,
      preferences,
      loading,
      refresh,
      markRead,
      markAllRead,
      savePreferences,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationsProvider');
  }
  return context;
}
