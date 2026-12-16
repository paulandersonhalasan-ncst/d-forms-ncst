// app/components/notifications/NotificationProvider.tsx
"use client";

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import useSWR from 'swr';
import { useRouter } from 'next/navigation';
import { notifications as mantineNotifications } from '@mantine/notifications';
import { IconFileText, IconAlertTriangle, IconCircleCheck, IconClock } from '@tabler/icons-react';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt?: string;
  recipientId?: string;
  senderId?: string;
  linkUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
}

interface NotificationsResponse {
  notifications: NotificationItem[];
  count: number;
}

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  error: Error | null;
  mutate: () => void;
  refresh: () => void;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  clearAll: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const err = new Error('Unauthorized or failed to fetch notifications') as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
};

// 🆕 Extract route logic (also lives in NotificationPopover — kept in sync)
function resolveToastRoute(notif: NotificationItem): string | null {
  if (notif.linkUrl) return notif.linkUrl;

  if (notif.entityType === 'FRF' && notif.entityId) {
    return `/dashboard/forms/frf?focus=${notif.entityId}`;
  }
  if ((notif.entityType === 'IOM' || notif.entityType === 'MEMO') && notif.entityId) {
    return `/dashboard/forms/iom?focus=${notif.entityId}`;
  }

  const refMatch = notif.message.match(/(?:DRAFT-)?[A-Z]+-\d{4}-\d+(?:-\d+)?/);
  if (refMatch) return '/dashboard/forms/iom';
  return null;
}

// 🆕 Color + icon per notification title (parity with NotificationPopover)
function getToastDecor(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes('denied') || lower.includes('disapproved')) {
    return { color: 'red', icon: <IconAlertTriangle size={18} /> };
  }
  if (lower.includes('approved') || lower.includes('acknowledged')) {
    return { color: 'green', icon: <IconCircleCheck size={18} /> };
  }
  if (lower.includes('draft') || lower.includes('review')) {
    return { color: 'orange', icon: <IconClock size={18} /> };
  }
  return { color: 'blue', icon: <IconFileText size={18} /> };
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [isLoading] = useState(false);
  const [stopped, setStopped] = useState(false);

  const router = useRouter();
  const seenIdsRef = useRef<Set<string>>(new Set());
  const isInitialLoadRef = useRef(true);
  const markAsReadRef = useRef<((id: string) => Promise<void>) | null>(null);

  const { data, mutate, error } = useSWR<NotificationsResponse>(
    stopped ? null : '/api/notifications',
    fetcher,
    {
      refreshInterval: stopped ? 0 : 15000,
      revalidateOnFocus: !stopped,
      shouldRetryOnError: false,
      onError: (err: Error & { status?: number }) => {
        if (err?.status === 401 || err?.status === 403) {
          setStopped(true);
        }
      },
    }
  );

  const notifications = data?.notifications || [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (stopped) return;
    const handleRefresh = () => mutate();
    window.addEventListener('refresh-notifications', handleRefresh);
    return () => window.removeEventListener('refresh-notifications', handleRefresh);
  }, [mutate, stopped]);

  // 🆕 Toast newly arrived unread notifications
  useEffect(() => {
    if (stopped || !data?.notifications) return;

    // First successful load — seed "seen" so we don't toast a backlog
    if (isInitialLoadRef.current) {
      data.notifications.forEach((n) => seenIdsRef.current.add(n.id));
      isInitialLoadRef.current = false;
      return;
    }

    // Subsequent polls — toast new arrivals only
    data.notifications.forEach((n) => {
      if (n.isRead) return;
      if (seenIdsRef.current.has(n.id)) return;

      seenIdsRef.current.add(n.id);

      const route = resolveToastRoute(n);
      const { color, icon } = getToastDecor(n.title);
      const toastId = `notif-${n.id}`;

      mantineNotifications.show({
        id: toastId,
        title: n.title,
        message: n.message,
        color,
        icon,
        autoClose: 8000,
        withCloseButton: true,
        onClick: route
          ? () => {
              mantineNotifications.hide(toastId);
              markAsReadRef.current?.(n.id).catch(() => {});
              router.push(route);
            }
          : undefined,
        styles: {
          root: { cursor: route ? 'pointer' : 'default' },
          title: { fontWeight: 700 },
        },
      });
    });
  }, [data, stopped, router]);


  const markAsRead = useCallback(async (id: string) => {
    try {
      mutate(
        {
          ...data,
          notifications: notifications.map((n) =>
            n.id === id ? { ...n, isRead: true } : n
          ),
          count: Math.max(0, (data?.count || 0) - 1),
        },
        false
      );

      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId: id }),
      });

      mutate();
    } catch (err) {
      console.error('Failed to mark as read:', err);
      mutate();
    }
  }, [data, notifications, mutate]);

  // Keep a fresh ref to markAsRead to avoid stale closure in toast onClick
  useEffect(() => {
    markAsReadRef.current = markAsRead;
  }, [markAsRead]);

  // 🆕 Toast newly arrived unread notifications
  useEffect(() => {
    if (stopped || !data?.notifications) return;

    if (isInitialLoadRef.current) {
      data.notifications.forEach((n) => seenIdsRef.current.add(n.id));
      isInitialLoadRef.current = false;
      return;
    }

    data.notifications.forEach((n) => {
      if (n.isRead) return;
      if (seenIdsRef.current.has(n.id)) return;

      seenIdsRef.current.add(n.id);

      const route = resolveToastRoute(n);
      const { color, icon } = getToastDecor(n.title);
      const toastId = `notif-${n.id}`;

      mantineNotifications.show({
        id: toastId,
        title: n.title,
        message: n.message,
        color,
        icon,
        autoClose: 8000,
        withCloseButton: true,
        onClick: route
          ? () => {
              mantineNotifications.hide(toastId);
              markAsReadRef.current?.(n.id).catch(() => {});
              router.push(route);
            }
          : undefined,
        styles: {
          root: { cursor: route ? 'pointer' : 'default' },
          title: { fontWeight: 700 },
        },
      });
    });
  }, [data, stopped, router]);

  const markAllAsRead = useCallback(async () => {
    try {
      mutate(
        {
          ...data,
          notifications: notifications.map((n) => ({ ...n, isRead: true })),
          count: 0,
        },
        false
      );

      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markAll: true }),
      });

      mutate();
    } catch (err) {
      console.error('Failed to mark all as read:', err);
      mutate();
    }
  }, [data, notifications, mutate]);

  const clearAll = useCallback(async () => {
    const confirmClear = window.confirm('Are you sure you want to clear your notifications?');
    if (!confirmClear) return;

    try {
      mutate({ ...data, notifications: [], count: 0 }, false);

      await fetch('/api/notifications', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
      });

      mutate();
    } catch (err) {
      console.error('Failed to clear notifications:', err);
      mutate();
    }
  }, [data, mutate]);

  const refresh = useCallback(() => {
    if (!stopped) mutate();
  }, [mutate, stopped]);

  const value: NotificationContextType = {
    notifications,
    unreadCount,
    isLoading,
    error: error || null,
    mutate,
    refresh,
    markAsRead,
    markAllAsRead,
    clearAll,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
}