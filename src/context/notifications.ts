import { createContext, useContext } from 'react';
import type {
  BillingNotification,
  BillingNotificationPreferences,
  BillingOverdueFrequency,
} from '@/types';

export interface NotificationPreferencePatch {
  advance_days?: 1 | 3 | 5 | 7;
  overdue_frequency?: BillingOverdueFrequency;
  due_today_enabled?: boolean;
  visual_enabled?: boolean;
  sound_enabled?: boolean;
  notify_time?: string;
}

export interface NotificationsContextValue {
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

export const NotificationsContext = createContext<NotificationsContextValue | undefined>(
  undefined,
);

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationsProvider');
  }
  return context;
}
