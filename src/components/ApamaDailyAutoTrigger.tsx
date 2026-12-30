'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowUpRight, Loader2, X } from 'lucide-react';
import type { ApamaScheduleRuntimeStatus } from '@/lib/apamaHistory';
import type { ApamaSyncProgress } from '@/lib/apamaMailboxes';
import { toast } from '@/components/ToastProvider';

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Mounted once in RootLayout. Whenever the user opens any page of the portal, navigates,
 * returns to an already-open browser tab, or crosses into a new calendar day without today's
 * APAMA report captured yet, triggers a daily background check immediately and shows a live
 * floating progress card (on pages other than /account-history, which renders the full banner).
 */
export default function ApamaDailyAutoTrigger() {
  const pathname = usePathname();
  const checkingRef = useRef(false);
  const lastAttemptAtRef = useRef(0);
  const lastKnownDayRef = useRef<string>(getTodayKey());

  const [bgRunning, setBgRunning] = useState(false);
  const [progress, setProgress] = useState<ApamaSyncProgress | null>(null);
  const [dismissed, setDismissed] = useState(false);

  const runCheck = useCallback(async () => {
    const today = getTodayKey();
    const dayRolledOver = lastKnownDayRef.current !== today;
    if (dayRolledOver) {
      lastKnownDayRef.current = today;
    }

    const storageKey = `apama_daily_visit_checked_${today}`;
    try {
      if (!dayRolledOver && sessionStorage.getItem(storageKey) === 'done') {
        return;
      }
    } catch {
      // Ignore storage access errors
    }

    const now = Date.now();
    if (checkingRef.current || (!dayRolledOver && now - lastAttemptAtRef.current < 10_000)) {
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
      const json = (await res.json()) as {
        triggered?: boolean;
        reason?: string;
        schedule?: ApamaScheduleRuntimeStatus;
      };

      const initialSchedule = json?.schedule;

      if (initialSchedule?.checkedToday || json?.reason === 'already-checked-today') {
        try {
          sessionStorage.setItem(storageKey, 'done');
        } catch {}
        if (dayRolledOver) {
          window.dispatchEvent(new Event('apama-history-updated'));
        }
        return;
      }

      if (json?.triggered || json?.reason === 'already-running' || initialSchedule?.isRunning) {
        setBgRunning(true);
        setDismissed(false);
        setProgress(
          initialSchedule?.syncProgress ?? {
            running: true,
            step: 'launch',
            percent: 8,
            message: 'Starting daily APAMA check...',
            detail: 'Preparing secure browser session',
            startedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        );

        // Notify Account History page immediately so its full live progress card appears right away
        window.dispatchEvent(
          new CustomEvent('apama-sync-started', { detail: initialSchedule ?? null })
        );

        // Poll live progress until completion (up to ~3 minutes)
        for (let i = 0; i < 180; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          const sRes = await fetch('/api/mailboxes/schedule', { cache: 'no-store' });
          if (!sRes.ok) break;
          const sched = (await sRes.json()) as ApamaScheduleRuntimeStatus;

          if (sched.syncProgress) {
            setProgress(sched.syncProgress);
          }

          if (!sched.isRunning) {
            setBgRunning(false);
            setProgress(null);

            if (sched.checkedToday) {
              try {
                sessionStorage.setItem(storageKey, 'done');
              } catch {}
              toast.success('Daily APAMA account history synced for today.');
            } else if (sched.lastStatus === 'auth_required') {
              toast.warning(
                'Daily APAMA check needs Microsoft SSO sign-in. Open Account History to sign in.'
              );
            } else if (sched.lastStatus === 'error' && sched.lastError) {
              toast.error(`Daily APAMA check failed: ${sched.lastError}`);
            }

            window.dispatchEvent(new Event('apama-history-updated'));
            break;
          }
        }
      }
    } catch {
      // Silent background check — never disrupt user navigation
    } finally {
      setBgRunning(false);
      checkingRef.current = false;
    }
  }, []);

  // Run on initial mount and on client-side navigation (handles tabs left open overnight)
  useEffect(() => {
    const timer = setTimeout(() => {
      void runCheck();
    }, 0);
    return () => clearTimeout(timer);
  }, [pathname, runCheck]);

  // Also re-check when returning to an already-open tab or when midnight passes
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    };
    const dayWatcher = setInterval(() => {
      if (getTodayKey() !== lastKnownDayRef.current) {
        void runCheck();
      }
    }, 60_000);

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(dayWatcher);
    };
  }, [runCheck]);

  // Account History page already renders the full 5-stage animated progress banner
  if (!bgRunning || dismissed || pathname === '/account-history') {
    return null;
  }

  const pct = progress?.percent ?? 10;
  const message = progress?.message ?? 'Checking daily APAMA accounts...';
  const detail = progress?.detail ?? 'Syncing today’s account snapshot';

  return (
    <div
      role="status"
      aria-live="polite"
      className="apama-panel-enter fixed bottom-4 right-4 z-40 w-[330px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-sky-200 shadow-xl overflow-hidden print:hidden"
    >
      <div className="px-3.5 py-3 bg-sky-50/70 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative flex items-center justify-center w-7 h-7 rounded-lg bg-white border border-sky-200 shrink-0">
              <Loader2 className="w-3.5 h-3.5 text-[#006EB5] animate-spin" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-900 truncate">
                  Daily APAMA Sync
                </span>
                <span className="font-mono text-[11px] font-bold text-[#006EB5]">
                  {pct}%
                </span>
              </div>
              <p className="text-[11px] text-slate-600 truncate">{message}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Hide daily sync indicator"
            className="p-0.5 rounded text-slate-400 hover:text-slate-700 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div
            style={{ width: `${Math.max(8, pct)}%` }}
            className="apama-progress-shimmer h-full rounded-full bg-gradient-to-r from-[#006EB5] via-sky-500 to-cyan-400 transition-all duration-500 ease-out"
          />
        </div>

        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="text-slate-500 truncate">{detail}</span>
          <Link
            href="/account-history"
            className="inline-flex items-center gap-0.5 font-semibold text-[#006EB5] hover:underline shrink-0"
          >
            <span>View</span>
            <ArrowUpRight className="w-3 h-3" />
          </Link>
        </div>
      </div>
    </div>
  );
}
