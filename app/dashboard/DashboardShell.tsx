'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useMediaQuery } from '@mantine/hooks';
import { Burger, Modal, Text, Button, Group, Stack } from '@mantine/core';
import { IconClock } from '@tabler/icons-react';
import Sidebar from '../components/navbar';
import { NotificationProvider } from '../components/notifications/NotificationProvider';

interface DashboardShellProps {
  role: "SuperUser" | "OIC" | "DepartmentHead" | "Staff" | "Admin" | "Faculty";
  email: string;
  fname: string;
  lname: string;
  oic_start?: string | null;
  oic_end?: string | null;
  idleTimeoutMinutes?: number;
  children: React.ReactNode;
}

const MINI_WIDTH = 72;
const LAST_ACTIVITY_KEY = 'ncst_last_activity_at';
const WARNING_SECONDS = 30;

export default function DashboardShell({
  role,
  email,
  fname,
  lname,
  oic_start,
  oic_end,
  idleTimeoutMinutes = 15,
  children,
}: DashboardShellProps) {
  const isMobile = useMediaQuery('(max-width: 768px)');
  const [mobileOpened, setMobileOpened] = useState(false);

  const [prevIsMobile, setPrevIsMobile] = useState(isMobile);
  if (isMobile !== prevIsMobile) {
    setPrevIsMobile(isMobile);
    if (!isMobile && mobileOpened) {
      setMobileOpened(false);
    }
  }

  // Idle timeout state (sync prop changes during render — React 19 compliant)
  const [timeoutMinutes, setTimeoutMinutes] = useState<number>(idleTimeoutMinutes);
  const [prevIdleProp, setPrevIdleProp] = useState<number>(idleTimeoutMinutes);
  if (idleTimeoutMinutes !== prevIdleProp) {
    setPrevIdleProp(idleTimeoutMinutes);
    setTimeoutMinutes(idleTimeoutMinutes);
  }

  const [warningOpened, setWarningOpened] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(WARNING_SECONDS);

  const warningOpenedRef = useRef<boolean>(false);
  const lastActivityRef = useRef<number>(0);
  const loggingOutRef = useRef<boolean>(false);

  const setWarningState = useCallback((open: boolean) => {
    warningOpenedRef.current = open;
    setWarningOpened(open);
  }, []);

  // Listen for immediate updates from Account Settings page
  useEffect(() => {
    const onTimeoutUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ minutes?: number }>;
      if (typeof custom.detail?.minutes === 'number') {
        setTimeoutMinutes(custom.detail.minutes);
        const now = Date.now();
        lastActivityRef.current = now;
        try {
          localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        } catch {}
        setWarningState(false);
      }
    };
    window.addEventListener('idle-timeout-updated', onTimeoutUpdated);
    return () => window.removeEventListener('idle-timeout-updated', onTimeoutUpdated);
  }, [setWarningState]);

  // Expose sidebar offset to modals
  useEffect(() => {
    const offset = isMobile ? 0 : MINI_WIDTH;
    document.documentElement.style.setProperty('--sidebar-offset', `${offset}px`);
    return () => {
      document.documentElement.style.removeProperty('--sidebar-offset');
    };
  }, [isMobile]);

  // Automatic forced logout when any /api/* call returns 401 (revoked/disabled/expired)
  useEffect(() => {
    let redirecting = false;
    const triggerLogoutRedirect = () => {
      if (redirecting) return;
      redirecting = true;
      window.location.href = '/api/auth/logout';
    };

    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const reqUrl = typeof args[0] === 'string'
        ? args[0]
        : args[0] instanceof Request
          ? args[0].url
          : '';

      if (response.status === 401 && reqUrl.includes('/api/') && !reqUrl.includes('/api/auth/login')) {
        triggerLogoutRedirect();
      }
      return response;
    };

    const verifySession = () => {
      if (redirecting) return;
      originalFetch('/api/auth/me', { cache: 'no-store' })
        .then((res) => {
          if (res.status === 401) triggerLogoutRedirect();
        })
        .catch(() => {});
    };

    const intervalId = window.setInterval(verifySession, 20000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') verifySession();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.fetch = originalFetch;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const performIdleLogout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      await fetch('/api/auth/logout', { method: 'DELETE' });
    } catch {}
    window.location.replace('/');
  }, []);

  const resetActivityTimer = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}
    setWarningState(false);
  }, [setWarningState]);

  // User Idle Timeout Watcher (0 = Off / Never)
  useEffect(() => {
    if (!timeoutMinutes || timeoutMinutes <= 0) {
      return;
    }

    const totalMs = timeoutMinutes * 60 * 1000;
    const warnMs = Math.min(WARNING_SECONDS * 1000, Math.floor(totalMs * 0.25));

    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
    } catch {}

    let lastThrottle = 0;
    const handleUserActivity = () => {
      if (warningOpenedRef.current) return;
      const current = Date.now();
      if (current - lastThrottle < 1000) return;
      lastThrottle = current;
      lastActivityRef.current = current;
      try {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(current));
      } catch {}
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const synced = Number(e.newValue);
        if (!isNaN(synced) && synced > lastActivityRef.current) {
          lastActivityRef.current = synced;
          setWarningState(false);
        }
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((evt) => window.addEventListener(evt, handleUserActivity, { passive: true }));
    window.addEventListener('storage', handleStorageSync);

    const ticker = window.setInterval(() => {
      if (loggingOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const remainingMs = totalMs - elapsed;

      if (remainingMs <= 0) {
        window.clearInterval(ticker);
        performIdleLogout();
      } else if (remainingMs <= warnMs) {
        setWarningState(true);
        setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
      } else if (warningOpenedRef.current) {
        setWarningState(false);
      }
    }, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      window.removeEventListener('storage', handleStorageSync);
      window.clearInterval(ticker);
    };
  }, [timeoutMinutes, performIdleLogout, setWarningState]);

  const effectiveWarningOpened = timeoutMinutes > 0 && warningOpened;

  return (
    <NotificationProvider>
      <div style={{ minHeight: '100vh' }}>
        {/* Mobile hamburger — floating top-left */}
        {isMobile && (
          <div
            style={{
              position: 'fixed',
              top: 12,
              left: 12,
              zIndex: 220,
              width: 44,
              height: 44,
              background: 'var(--mantine-color-body)',
              borderRadius: 8,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            onClick={() => setMobileOpened((o) => !o)}
            role="button"
            aria-label="Toggle navigation"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setMobileOpened((o) => !o);
              }
            }}
          >
            <Burger
              opened={mobileOpened}
              size="sm"
              aria-label="Toggle navigation"
              style={{ pointerEvents: 'none' }}
            />
          </div>
        )}

        <Sidebar
          role={role}
          email={email}
          fname={fname}
          lname={lname}
          oic_start={oic_start}
          oic_end={oic_end}
          isMobile={isMobile}
          mobileOpened={mobileOpened}
          onMobileClose={() => setMobileOpened(false)}
        />

        <main
          style={{
            marginLeft: isMobile ? 0 : MINI_WIDTH,
            padding: isMobile ? 16 : 32,
            paddingTop: isMobile ? 72 : 32,
            background: 'var(--background)',
            minHeight: '100vh',
            overflowX: 'hidden',
            filter: isMobile ? 'none' : 'blur(calc(16px * var(--sidebar-hovered, 0)))',
            transition:
              'filter 0.3s cubic-bezier(0.4, 0, 0.2, 1), margin-left 0.25s ease, padding 0.25s ease',
            willChange: 'filter',
            pointerEvents: isMobile
              ? 'auto'
              : ('var(--sidebar-hovered-pointer, auto)' as React.CSSProperties['pointerEvents']),
          }}
        >
          {children}
        </main>

        {/* Inactivity Warning Modal */}
        <Modal
          opened={effectiveWarningOpened}
          onClose={resetActivityTimer}
          title={
            <Group gap="xs">
              <IconClock size={20} color="orange" />
              <Text fw={700}>Session Timeout Warning</Text>
            </Group>
          }
          centered
          closeOnClickOutside={false}
          withCloseButton={false}
        >
          <Stack gap="md">
            <Text size="sm">
              You have been inactive for a while. For your security, you will be logged out automatically in{' '}
              <b>{secondsLeft} second{secondsLeft === 1 ? '' : 's'}</b>.
            </Text>
            <Group justify="flex-end">
              <Button variant="light" color="red" onClick={performIdleLogout}>
                Log Out Now
              </Button>
              <Button onClick={resetActivityTimer}>
                Stay Logged In
              </Button>
            </Group>
          </Stack>
        </Modal>
      </div>
    </NotificationProvider>
  );
}