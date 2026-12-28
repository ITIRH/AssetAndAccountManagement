'use client';

import { useEffect } from 'react';

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mounted once in RootLayout. Whenever the user opens any page of the portal on a day
 * that hasn't captured an APAMA report yet, triggers a silent background check immediately.
 */
export default function ApamaDailyAutoTrigger() {
  useEffect(() => {
    let cancelled = false;
    const today = getTodayKey();
    const storageKey = `apama_daily_visit_checked_${today}`;

    try {
      if (sessionStorage.getItem(storageKey) === 'done') {
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    async function runCheck() {
      try {
        const res = await fetch('/api/mailboxes/auto-check', {
          method: 'POST',
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();

        if (json?.schedule?.checkedToday || json?.reason === 'already-checked-today') {
          try {
            sessionStorage.setItem(storageKey, 'done');
          } catch {}
          return;
        }

        if (json?.triggered || json?.reason === 'already-running') {
          // Wait briefly for the background scrape to finish, then notify open pages
          for (let i = 0; i < 12; i++) {
            await new Promise((r) => setTimeout(r, 4000));
            if (cancelled) return;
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
      }
    }

    void runCheck();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
