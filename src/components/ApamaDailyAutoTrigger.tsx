'use client';

import { useCallback, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mounted once in RootLayout. Whenever the user opens any page of the portal, navigates,
 * or returns to an already-open browser tab on a day that hasn't captured an APAMA report yet,
 * triggers a silent background check immediately and notifies open views.
 */
export default function ApamaDailyAutoTrigger() {
  const pathname = usePathname();
  const checkingRef = useRef(false);
  const lastAttemptAtRef = useRef(0);

  const runCheck = useCallback(async () => {
    const today = getTodayKey();
    const storageKey = `apama_daily_visit_checked_${today}`;

    try {
      if (sessionStorage.getItem(storageKey) === 'done') {
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    const now = Date.now();
    if (checkingRef.current || now - lastAttemptAtRef.current < 15_000) {
      return;
    }

    checkingRef.current = true;
    lastAttemptAtRef.current = now;

    try {
      const res = await fetch('/api/mailboxes/auto-check', {
        method: 'POST',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = await res.json();

      if (json?.schedule?.checkedToday || json?.reason === 'already-checked-today') {
        try {
          sessionStorage.setItem(storageKey, 'done');
        } catch {}
        return;
      }

      if (json?.triggered || json?.reason === 'already-running' || json?.schedule?.isRunning) {
        // Notify Account History page immediately so the live progress animation appears right away
        window.dispatchEvent(
          new CustomEvent('apama-sync-started', { detail: json?.schedule ?? null })
        );

        // Wait for the background scrape to finish (up to ~3 minutes), then notify open pages
        for (let i = 0; i < 45; i++) {
          await new Promise((r) => setTimeout(r, 4000));
          const sRes = await fetch('/api/mailboxes/schedule', { cache: 'no-store' });
          if (!sRes.ok) break;
          const sched = await sRes.json();
          if (!sched?.isRunning) {
            if (sched?.checkedToday) {
              try {
                sessionStorage.setItem(storageKey, 'done');
              } catch {}
            }
            window.dispatchEvent(new Event('apama-history-updated'));
            break;
          }
        }
      }
    } catch {
      // Silent background check — never disrupt user navigation
    } finally {
      checkingRef.current = false;
    }
  }, []);

  // Run on initial mount and on client-side navigation (handles tabs left open overnight)
  useEffect(() => {
    void runCheck();
  }, [pathname, runCheck]);

  // Also re-check when returning to an already-open tab on a new day
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [runCheck]);

  return null;
}
