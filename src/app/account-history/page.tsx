'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Clock, ExternalLink, RefreshCw } from 'lucide-react';
import type {
  ApamaHistoryApiResponse,
  ApamaScheduleRuntimeStatus,
  ApamaSnapshotSummary,
} from '@/lib/apamaHistory';
import ApamaMailboxHistory from '@/components/ApamaMailboxHistory';
import ApamaWebLoginModal from '@/components/ApamaWebLoginModal';
import { toast } from '@/components/ToastProvider';

function formatCheckTime(iso: string | null | undefined): string {
  if (!iso) return 'Never checked';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function AccountHistoryContent() {
  const searchParams = useSearchParams();
  const initialAccount = searchParams.get('account');

  const [historyData, setHistoryData] = useState<ApamaHistoryApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [selectedAccountKey, setSelectedAccountKey] = useState<string | null>(
    initialAccount ? initialAccount.trim().toLowerCase() : null
  );

  useEffect(() => {
    if (initialAccount) {
      setSelectedAccountKey(initialAccount.trim().toLowerCase());
    }
  }, [initialAccount]);

  const fetchHistory = useCallback(async (options?: { autoCheck?: boolean }) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    try {
      const url = options?.autoCheck
        ? '/api/mailboxes/history?autoCheck=1'
        : '/api/mailboxes/history';
      const res = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || 'Failed to load APAMA account history.');
      }
      setHistoryData(json as ApamaHistoryApiResponse);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        toast.error(err instanceof Error ? err.message : 'Failed to load APAMA account history.');
      }
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchHistory({ autoCheck: true });

    const handleSyncStarted = (ev: Event) => {
      const nextSchedule = (ev as CustomEvent<ApamaScheduleRuntimeStatus | null>).detail;
      if (nextSchedule) {
        setHistoryData((prev) => (prev ? { ...prev, schedule: nextSchedule } : prev));
      } else {
        void fetchHistory();
      }
    };
    const handleAutoUpdated = () => {
      void fetchHistory();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchHistory({ autoCheck: true });
      }
    };
    window.addEventListener('apama-sync-started', handleSyncStarted);
    window.addEventListener('apama-history-updated', handleAutoUpdated);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('apama-sync-started', handleSyncStarted);
      window.removeEventListener('apama-history-updated', handleAutoUpdated);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchHistory]);

  const handleSyncLiveAccounts = async (options?: { interactive?: boolean }) => {
    setSyncing(true);
    try {
      const res = await fetch('/api/mailboxes/history/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitId: historyData?.summary.unitId || '258',
          interactive: Boolean(options?.interactive),
          trigger: 'manual',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json?.authRequired || res.status === 401) {
          toast.warning('Microsoft SSO sign-in required. Please sign in below.');
          setLoginModalOpen(true);
          await fetchHistory();
          return;
        }
        throw new Error(json?.error || 'Failed to check live APAMA Unit Accounts.');
      }
      const snap = json.snapshot as ApamaSnapshotSummary | undefined;
      if (snap && snap.hasChanges) {
        toast.success(
          `Checked ${json.totalCount} live APAMA accounts (+${snap.addedCount} added, -${snap.removedCount} removed, ~${snap.modifiedCount} modified).`
        );
      } else {
        toast.success(
          `Checked ${json.totalCount} live APAMA accounts (no account changes since last check).`
        );
      }
      await fetchHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to check live APAMA accounts.');
      await fetchHistory();
    } finally {
      setSyncing(false);
    }
  };

  const handleScheduleUpdated = useCallback((schedule: ApamaScheduleRuntimeStatus) => {
    setHistoryData((prev) => (prev ? { ...prev, schedule } : prev));
  }, []);

  const sourceUrl =
    historyData?.summary.sourceUrl ||
    historyData?.schedule.sourceUrl ||
    'https://apama.undp.org/wf/UnitAccountsGroups?uid=258';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Account History
            </h1>
            <span className="text-xs font-semibold text-slate-400">
              {historyData?.summary.unit || 'CO/RSCTR'}
            </span>
          </div>
          <div className="mt-1 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Last check:{' '}
              <strong className="text-slate-700">
                {formatCheckTime(historyData?.summary.lastCheckAt)}
              </strong>
            </span>
            <span className="text-slate-300">·</span>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#006EB5] hover:underline font-medium"
            >
              <span>APAMA Live</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      <ApamaMailboxHistory
        history={historyData}
        loading={loading}
        syncing={syncing}
        selectedAccountKey={selectedAccountKey}
        onSelectAccountKey={setSelectedAccountKey}
        onSync={handleSyncLiveAccounts}
        onScheduleUpdated={handleScheduleUpdated}
        onRefreshHistory={fetchHistory}
      />
      <ApamaWebLoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onAuthenticated={(signedInUser) => {
          setLoginModalOpen(false);
          setHistoryData((prev) =>
            prev
              ? {
                  ...prev,
                  schedule: {
                    ...prev.schedule,
                    lastStatus: 'running',
                    lastError: null,
                    isRunning: true,
                    signedInUserName: signedInUser?.name ?? prev.schedule.signedInUserName ?? null,
                    signedInUserEmail: signedInUser?.email ?? prev.schedule.signedInUserEmail ?? null,
                    preferredLoginEmail:
                      signedInUser?.email ?? prev.schedule.preferredLoginEmail ?? null,
                  },
                }
              : prev
          );
          void handleSyncLiveAccounts({ interactive: false });
        }}
      />
    </div>
  );
}

export default function AccountHistoryPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
          <RefreshCw className="w-5 h-5 animate-spin text-[#006EB5]" />
          <span>Loading account history...</span>
        </div>
      }
    >
      <AccountHistoryContent />
    </Suspense>
  );
}
