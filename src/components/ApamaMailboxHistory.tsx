'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  KeyRound,
  Loader2,
  LogOut,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ApamaAccountHistoryRecord,
  ApamaArchivedReport,
  ApamaChangeType,
  ApamaHistoryApiResponse,
  ApamaScheduleRuntimeStatus,
  ApamaSnapshotSummary,
} from '@/lib/apamaHistory';
import type { ApamaSyncProgress, ApamaSyncStep } from '@/lib/apamaMailboxes';
import { copyTextSafely } from '@/lib/clipboard';
import { toast } from '@/components/ToastProvider';
import ApamaWebLoginModal from '@/components/ApamaWebLoginModal';

type ChangeFilter = 'all' | 'added' | 'removed' | 'modified';

const CHECK_PIPELINE_STAGES: Array<{
  id: string;
  label: string;
  steps: ApamaSyncStep[];
}> = [
  { id: 'browser', label: 'Browser', steps: ['launch'] },
  { id: 'connect', label: 'APAMA', steps: ['navigate'] },
  { id: 'sso', label: 'SSO Auth', steps: ['sso'] },
  { id: 'fetch', label: 'Fetch Accounts', steps: ['loading_table', 'extracting'] },
  { id: 'compare', label: 'Compare & Save', steps: ['comparing', 'done'] },
];

function getPipelineStageIndex(step: ApamaSyncStep | undefined): number {
  if (!step) return 0;
  const idx = CHECK_PIPELINE_STAGES.findIndex((stage) => stage.steps.includes(step));
  return idx === -1 ? 0 : idx;
}

function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface ApamaMailboxHistoryProps {
  history: ApamaHistoryApiResponse | null;
  loading: boolean;
  syncing: boolean;
  selectedAccountKey: string | null;
  onSelectAccountKey: (key: string | null) => void;
  onSync: (options?: { interactive?: boolean }) => Promise<void>;
  onScheduleUpdated: (schedule: ApamaScheduleRuntimeStatus) => void;
  onRefreshHistory: () => Promise<void>;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function changeBadge(type: 'baseline' | ApamaChangeType) {
  switch (type) {
    case 'added':
      return {
        label: 'Added',
        classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        Icon: UserPlus,
      };
    case 're-added':
      return {
        label: 'Re-added',
        classes: 'bg-sky-50 text-[#006EB5] border-sky-200',
        Icon: PlusCircle,
      };
    case 'removed':
      return {
        label: 'Removed',
        classes: 'bg-rose-50 text-rose-700 border-rose-200',
        Icon: UserMinus,
      };
    case 'modified':
      return {
        label: 'Updated',
        classes: 'bg-amber-50 text-amber-700 border-amber-200',
        Icon: Edit3,
      };
    default:
      return {
        label: 'Recorded',
        classes: 'bg-slate-100 text-slate-600 border-slate-200',
        Icon: Clock,
      };
  }
}

export default function ApamaMailboxHistory({
  history,
  loading,
  syncing,
  selectedAccountKey,
  onSelectAccountKey,
  onSync,
  onScheduleUpdated,
  onRefreshHistory,
}: ApamaMailboxHistoryProps) {
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [viewingArchive, setViewingArchive] = useState<ApamaArchivedReport | null>(null);
  const [loadingArchiveId, setLoadingArchiveId] = useState<string | null>(null);
  const [deletingArchiveId, setDeletingArchiveId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [archiveSearch, setArchiveSearch] = useState('');
  const archiveViewerRef = useRef<HTMLDivElement>(null);

  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [draftCheckTime, setDraftCheckTime] = useState<string | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginSwitchAccount, setLoginSwitchAccount] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const [liveProgress, setLiveProgress] = useState<ApamaSyncProgress | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const checkStartedMsRef = useRef<number | null>(null);
  const wasBackgroundRunningRef = useRef(false);

  const summary = history?.summary;
  const schedule = history?.schedule;
  const events = useMemo(() => history?.events ?? [], [history?.events]);
  const accounts = useMemo(() => history?.accounts ?? [], [history?.accounts]);
  const snapshots = useMemo(() => history?.snapshots ?? [], [history?.snapshots]);

  const isChecking = syncing || Boolean(schedule?.isRunning);
  const authRequired = schedule?.lastStatus === 'auth_required';
  const activeAccountName = schedule?.signedInUserName || null;
  const activeAccountEmail = schedule?.signedInUserEmail || schedule?.preferredLoginEmail || null;
  const activeAccountLabel = activeAccountName || activeAccountEmail;
  const isSignedIn = !authRequired && Boolean(activeAccountLabel);

  // Close account popover on outside click or Escape
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  // Tick elapsed timer & poll live backend progress while checking
  useEffect(() => {
    if (!isChecking) {
      checkStartedMsRef.current = null;
      return;
    }

    const initialStart = schedule?.syncProgress?.startedAt
      ? new Date(schedule.syncProgress.startedAt).getTime()
      : Date.now();
    checkStartedMsRef.current = Number.isFinite(initialStart) ? initialStart : Date.now();

    let cancelled = false;
    let inFlight = false;
    if (!syncing && schedule?.isRunning) {
      wasBackgroundRunningRef.current = true;
    }

    const tickTimer = setInterval(() => {
      if (cancelled || !checkStartedMsRef.current) return;
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - checkStartedMsRef.current) / 1000)));
    }, 500);

    const pollProgress = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/mailboxes/schedule', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const nextSchedule = (await res.json()) as ApamaScheduleRuntimeStatus;
        if (cancelled) return;

        if (nextSchedule.syncProgress) {
          setLiveProgress(nextSchedule.syncProgress);
          const started = new Date(nextSchedule.syncProgress.startedAt).getTime();
          if (Number.isFinite(started)) {
            checkStartedMsRef.current = started;
            setElapsedSeconds(Math.max(0, Math.floor((Date.now() - started) / 1000)));
          }
        }

        // Keep top-bar account & auth status synchronized while checking
        // (avoid regressing to stale auth_required in the brief moment before the new sync writes 'running')
        if (!syncing || nextSchedule.lastStatus !== 'auth_required') {
          onScheduleUpdated(nextSchedule);
        }

        if (!nextSchedule.isRunning && wasBackgroundRunningRef.current && !syncing) {
          wasBackgroundRunningRef.current = false;
          setLiveProgress(null);
          void onRefreshHistory();
        }
      } catch {
        // Retry on next tick
      } finally {
        inFlight = false;
      }
    };

    void pollProgress();
    const intervalId = setInterval(() => {
      void pollProgress();
    }, 700);

    return () => {
      cancelled = true;
      clearInterval(tickTimer);
      clearInterval(intervalId);
    };
  }, [isChecking, syncing, schedule?.isRunning, schedule?.syncProgress?.startedAt, onScheduleUpdated, onRefreshHistory]);

  const checkTimeInput = draftCheckTime ?? schedule?.checkTime ?? '09:00';
  const timeChanged = Boolean(schedule && checkTimeInput !== schedule.checkTime);

  const selectedAccount: ApamaAccountHistoryRecord | null = useMemo(() => {
    if (!selectedAccountKey) return null;
    const norm = selectedAccountKey.trim().toLowerCase();
    return accounts.find((a) => a.key === norm || a.mail.toLowerCase() === norm) || null;
  }, [accounts, selectedAccountKey]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (changeFilter === 'added' && ev.type !== 'added' && ev.type !== 're-added') return false;
      if (changeFilter === 'removed' && ev.type !== 'removed') return false;
      if (changeFilter === 'modified' && ev.type !== 'modified') return false;
      if (q) {
        const diffText = (ev.diffs || []).map((d) => `${d.label} ${d.from} ${d.to}`).join(' ');
        const hay = [
          ev.fullName,
          ev.mail,
          ev.dateKey,
          ev.record?.license,
          ev.record?.empType,
          ev.record?.manager,
          diffText,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, changeFilter, searchQuery]);

  const handleCopy = async (text: string, key: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      toast.success(`Copied ${text}`, { durationMs: 2000 });
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
    }
  };

  const saveSchedule = async (patch: { enabled?: boolean; checkTime?: string }) => {
    setScheduleSaving(true);
    try {
      const res = await fetch('/api/mailboxes/schedule', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (res.ok && json.schedule) {
        onScheduleUpdated(json.schedule as ApamaScheduleRuntimeStatus);
        setDraftCheckTime(null);
        toast.success('Daily check schedule updated.');
      } else {
        toast.error(json?.error || 'Failed to update schedule.');
      }
    } catch {
      toast.error('Failed to update schedule.');
    } finally {
      setScheduleSaving(false);
    }
  };

  const scrollToArchiveViewer = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        archiveViewerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

  const handleOpenArchiveReport = async (snapshotId: string) => {
    if (viewingArchive?.id === snapshotId) {
      scrollToArchiveViewer();
      return;
    }
    setLoadingArchiveId(snapshotId);
    try {
      const res = await fetch(
        `/api/mailboxes/history/snapshot/${encodeURIComponent(snapshotId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        toast.error('Archived report could not be loaded.');
        return;
      }
      const report = (await res.json()) as ApamaArchivedReport;
      setViewingArchive(report);
      setArchiveSearch('');
      scrollToArchiveViewer();
    } catch {
      toast.error('Failed to load archived report.');
    } finally {
      setLoadingArchiveId(null);
    }
  };

  const handleDeleteSnapshot = async (snap: ApamaSnapshotSummary) => {
    setDeletingArchiveId(snap.id);
    try {
      const res = await fetch(
        `/api/mailboxes/history/snapshot/${encodeURIComponent(snap.id)}`,
        { method: 'DELETE' }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to delete report from storage.');
        return;
      }
      if (viewingArchive?.id === snap.id) {
        setViewingArchive(null);
      }
      setConfirmDeleteId(null);
      toast.success(`Deleted report ${snap.dateKey} from storage.`);
      await onRefreshHistory();
    } catch {
      toast.error('Failed to delete report from storage.');
    } finally {
      setDeletingArchiveId(null);
    }
  };

  const handleExportChangesCsv = () => {
    const headers = ['Date', 'Type', 'Full Name', 'Email', 'License', 'Emp Type', 'Manager', 'Details'];
    const rows = filteredEvents.map((ev) => {
      const diffSummary = (ev.diffs || [])
        .map((d) => `${d.label}: ${d.from || '(empty)'} -> ${d.to || '(empty)'}`)
        .join(' | ');
      return [
        ev.dateKey,
        ev.type,
        ev.fullName,
        ev.mail,
        ev.record?.license,
        ev.record?.empType,
        ev.record?.manager,
        diffSummary,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    const blob = new Blob(['\uFEFF' + [headers.join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `APAMA_Account_Changes_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredEvents.length} account changes to CSV.`);
  };

  if (loading && !history) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 py-14 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
        <RefreshCw className="w-5 h-5 animate-spin text-[#006EB5]" />
        <span>Loading account history...</span>
      </div>
    );
  }

  const handleInteractiveSignIn = (switchAccount = false) => {
    setAccountMenuOpen(false);
    setLoginSwitchAccount(switchAccount);
    setLoginModalOpen(true);
  };

  const handleStartCheck = () => {
    setLiveProgress(null);
    setElapsedSeconds(0);
    void onSync({ interactive: false });
  };

  const activeProgress = isChecking ? liveProgress ?? schedule?.syncProgress ?? null : null;
  const activeStep: ApamaSyncStep = activeProgress?.step ?? 'launch';
  const activeStageIndex = getPipelineStageIndex(activeStep);
  const displayElapsed = isChecking ? elapsedSeconds : 0;
  const progressPercent = activeProgress?.percent ?? Math.min(22, 8 + displayElapsed * 2);
  const progressMessage = activeProgress?.message ?? 'Starting live APAMA check...';
  const progressDetail = activeProgress?.detail ?? 'Preparing secure headless browser session';

  return (
    <div className="space-y-4">
      {/* Minimal Status & Controls Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <CalendarClock className="w-4 h-4 text-[#006EB5] shrink-0" />
          <span>
            <strong className="text-slate-900">{summary?.activeAccounts ?? 0}</strong> active accounts
          </span>
          <span className="text-slate-300">·</span>
          {isChecking ? (
            <span className="text-[#006EB5] font-medium animate-pulse">
              Checking today&apos;s report...
            </span>
          ) : schedule?.checkedToday ? (
            <span className="text-emerald-700 font-medium">Checked today</span>
          ) : schedule && !schedule.enabled ? (
            <span className="text-amber-700 font-medium">
              Not checked today (Auto-check paused)
            </span>
          ) : (
            <span className="text-amber-700 font-medium">Not checked today</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200">
            <button
              type="button"
              disabled={scheduleSaving || !schedule}
              onClick={() => saveSchedule({ enabled: !schedule?.enabled })}
              title={schedule?.enabled ? 'Pause automatic daily check' : 'Enable automatic daily check'}
              className={`inline-flex items-center gap-1 font-semibold ${
                schedule?.enabled ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {schedule?.enabled ? (
                <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <PauseCircle className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{schedule?.enabled ? 'Daily' : 'Paused'}</span>
            </button>
            <input
              type="time"
              value={checkTimeInput}
              onChange={(e) => setDraftCheckTime(e.target.value)}
              aria-label="Daily check time"
              className="text-xs font-semibold text-slate-800 bg-transparent focus:outline-none"
            />
            {timeChanged && (
              <button
                type="button"
                disabled={scheduleSaving}
                onClick={() => saveSchedule({ checkTime: checkTimeInput })}
                className="px-1.5 py-0.5 rounded bg-[#006EB5] text-white text-[10px] font-bold"
              >
                Save
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={isChecking}
            onClick={handleStartCheck}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#006EB5] hover:bg-[#005590] text-white font-semibold transition-colors disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? `Checking (${progressPercent}%)` : 'Check Now'}</span>
          </button>

          {isSignedIn ? (
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                disabled={isChecking}
                onClick={() => setAccountMenuOpen((open) => !open)}
                title={`Signed in as ${activeAccountLabel}${
                  activeAccountName && activeAccountEmail ? ` (${activeAccountEmail})` : ''
                }`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold transition-colors disabled:opacity-60"
              >
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="max-w-[150px] truncate">{activeAccountLabel}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 opacity-70 transition-transform ${
                    accountMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {accountMenuOpen && (
                <div className="apama-panel-enter absolute right-0 mt-1.5 w-64 rounded-2xl bg-white border border-slate-200 shadow-xl z-30 overflow-hidden">
                  <div className="px-3.5 py-3 bg-slate-50/80 border-b border-slate-200 space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>APAMA Session Active</span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {activeAccountName || activeAccountEmail}
                    </p>
                    {activeAccountName && activeAccountEmail && (
                      <p className="text-[11px] font-mono text-slate-500 truncate">
                        {activeAccountEmail}
                      </p>
                    )}
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => handleInteractiveSignIn(true)}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Switch Account</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInteractiveSignIn(false)}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#006EB5] shrink-0" />
                      <span>Re-authenticate Session</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={isChecking}
              onClick={() => handleInteractiveSignIn(false)}
              title="Sign in to Microsoft SSO directly in your browser"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold transition-colors disabled:opacity-60"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden sm:inline">Sign In</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Animated Sync Progress Banner */}
      {isChecking && (
        <div
          role="status"
          aria-live="polite"
          className="apama-panel-enter bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden"
        >
          <div className="px-4 py-3.5 bg-sky-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-sky-200 shadow-xs shrink-0">
                  <span className="absolute inset-0 rounded-xl border-2 border-[#006EB5]/35 animate-ping" />
                  <Loader2 className="w-4 h-4 text-[#006EB5] animate-spin relative" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      {progressMessage}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-[#006EB5] border border-sky-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#006EB5] animate-pulse" />
                      Live
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {progressDetail}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 text-xs">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-600">
                  <Clock className="w-3 h-3 text-slate-400" />
                  {formatElapsedTime(displayElapsed)}
                </span>
                <span className="min-w-[44px] text-right font-mono font-bold text-[#006EB5]">
                  {progressPercent}%
                </span>
              </div>
            </div>

            {/* Smooth Animated Shimmer Progress Bar */}
            <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${Math.max(8, progressPercent)}%` }}
                className="apama-progress-shimmer h-full rounded-full bg-gradient-to-r from-[#006EB5] via-sky-500 to-cyan-400 transition-all duration-500 ease-out"
              />
            </div>

            {/* 5-Stage Real-Time Pipeline Stepper */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 pt-0.5">
              {CHECK_PIPELINE_STAGES.map((stage, idx) => {
                const completed = idx < activeStageIndex || activeStep === 'done';
                const current = idx === activeStageIndex && activeStep !== 'done';
                return (
                  <div
                    key={stage.id}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-all ${
                      completed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : current
                          ? 'bg-white text-[#006EB5] border-sky-200 shadow-xs'
                          : 'bg-slate-50/70 text-slate-400 border-slate-200/70'
                    }`}
                  >
                    {completed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : current ? (
                      <Loader2 className="w-3.5 h-3.5 text-[#006EB5] animate-spin shrink-0" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-slate-300 mx-0.5 shrink-0" />
                    )}
                    <span className="truncate">{stage.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Auth Warning Only When Needed (hidden while actively checking) */}
      {authRequired && !isChecking && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>Microsoft SSO sign-in is required to refresh the APAMA session.</span>
          </div>
          <button
            type="button"
            disabled={isChecking}
            onClick={() => handleInteractiveSignIn(false)}
            className="shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
          >
            Sign In &amp; Check
          </button>
        </div>
      )}

      {/* Last Auto-Check Error Banner (so server-side failures are never silent) */}
      {schedule?.lastStatus === 'error' && schedule?.lastError && !isChecking && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <XCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span className="truncate">
              Last automatic check failed: {schedule.lastError}
            </span>
          </div>
          <button
            type="button"
            disabled={isChecking}
            onClick={handleStartCheck}
            className="shrink-0 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
          >
            Retry Now
          </button>
        </div>
      )}

      {/* Selected Single-Account Timeline Banner (when opened from Mailboxes table) */}
      {selectedAccount && (
        <div className="bg-white rounded-2xl border-2 border-[#006EB5] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <History className="w-4 h-4 text-[#006EB5]" />
              <strong className="text-slate-900">{selectedAccount.fullName || selectedAccount.mail}</strong>
              <span className="font-mono text-slate-600">{selectedAccount.mail}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  selectedAccount.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {selectedAccount.status === 'active' ? 'Active' : 'Removed'}
              </span>
              <span className="text-slate-500">
                First seen {formatDateTime(selectedAccount.firstSeenAt)} • Last seen{' '}
                {formatDateTime(selectedAccount.lastSeenAt)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectAccountKey(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              aria-label="Close account timeline"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {[...selectedAccount.timeline].reverse().map((entry) => {
              const b = changeBadge(entry.type);
              return (
                <div
                  key={entry.id}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2"
                >
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${b.classes}`}>
                    {b.label}
                  </span>
                  <span className="text-slate-600">{formatDateTime(entry.timestamp)}</span>
                  {entry.diffs && entry.diffs.length > 0 && (
                    <span className="text-slate-800 font-medium">
                      {entry.diffs.map((d) => `${d.label}: ${d.from || '—'} → ${d.to || '—'}`).join(', ')}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Simple 2-Column Layout: Changes (Left 8) + Saved Daily Reports (Right 4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Added / Removed / Updated Accounts */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  ['all', `All (${events.length})`],
                  ['added', `Added (${summary?.totalAddedEvents ?? 0})`],
                  ['removed', `Removed (${summary?.totalRemovedEvents ?? 0})`],
                  ['modified', `Updated (${summary?.totalModifiedEvents ?? 0})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChangeFilter(key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    changeFilter === key
                      ? 'bg-[#006EB5] text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search email or name..."
                  className="w-44 sm:w-52 pl-8 pr-6 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#006EB5]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={filteredEvents.length === 0}
                onClick={handleExportChangesCsv}
                title="Export changes CSV"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {filteredEvents.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-1.5">
                <History className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  {events.length === 0 ? 'No account changes yet' : 'No matching changes'}
                </p>
                <p className="text-xs text-slate-500">
                  Added, removed, and updated email accounts will show up here automatically.
                </p>
              </div>
            ) : (
              filteredEvents.map((ev) => {
                const badge = changeBadge(ev.type);
                const BadgeIcon = badge.Icon;
                return (
                  <div
                    key={ev.id}
                    className="px-4 py-3 hover:bg-sky-50/30 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${badge.classes}`}
                        >
                          <BadgeIcon className="w-3 h-3" />
                          {badge.label}
                        </span>
                        <span className="font-bold text-slate-900">{ev.fullName || '—'}</span>
                        <span className="font-mono text-[11px] text-slate-600">{ev.mail}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(ev.mail, `ev-${ev.id}`)}
                          title="Copy email"
                          className="p-0.5 text-slate-400 hover:text-[#006EB5]"
                        >
                          {copiedKey === `ev-${ev.id}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>

                      {ev.type === 'modified' && ev.diffs && ev.diffs.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {ev.diffs.map((d) => (
                            <span key={d.field} className="inline-flex items-center gap-1">
                              <span className="font-semibold text-slate-500">{d.label}:</span>
                              <span className="text-rose-700 line-through">{d.from || '—'}</span>
                              <ArrowRight className="w-3 h-3 text-slate-400" />
                              <span className="text-emerald-700 font-semibold">{d.to || '—'}</span>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                          {ev.record?.license && <span>License: {ev.record.license}</span>}
                          {ev.record?.empType && <span>Type: {ev.record.empType}</span>}
                          {ev.record?.manager && <span>Manager: {ev.record.manager}</span>}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-500">
                      <span>{formatDateTime(ev.timestamp)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT: Saved Daily Reports Archive */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#006EB5]" />
              Saved Daily Reports ({snapshots.length})
            </span>
            <span className="text-[10px] text-slate-400">Permanent archive</span>
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {snapshots.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">No reports saved yet.</div>
            ) : (
              snapshots.map((snap: ApamaSnapshotSummary) => (
                <div
                  key={snap.id}
                  className="px-4 py-3 hover:bg-sky-50/30 transition-colors flex items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {snap.status === 'success' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : snap.status === 'auth_required' ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      )}
                      <span className="font-bold text-slate-900 font-mono">{snap.dateKey}</span>
                      <span className="text-slate-500 font-semibold">({snap.totalCount})</span>
                      {snap.addedCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          +{snap.addedCount}
                        </span>
                      )}
                      {snap.removedCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold">
                          -{snap.removedCount}
                        </span>
                      )}
                      {snap.modifiedCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-bold">
                          ~{snap.modifiedCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {snap.error ? snap.error : formatDateTime(snap.checkedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {confirmDeleteId === snap.id ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingArchiveId === snap.id}
                          onClick={() => handleDeleteSnapshot(snap)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold disabled:opacity-60"
                        >
                          {deletingArchiveId === snap.id ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingArchiveId === snap.id}
                          onClick={() => setConfirmDeleteId(null)}
                          className="p-1 rounded-lg bg-white hover:bg-slate-100 text-slate-500 border border-slate-200"
                          title="Cancel delete"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </>
                    ) : (
                      <>
                        {snap.status === 'success' && snap.archiveFile && (
                          <>
                            <button
                              type="button"
                              disabled={loadingArchiveId === snap.id}
                              onClick={() => handleOpenArchiveReport(snap.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-[#006EB5] border border-sky-200 text-[11px] font-semibold"
                            >
                              {loadingArchiveId === snap.id ? (
                                <RefreshCw className="w-3 h-3 animate-spin" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                              <span>View</span>
                            </button>
                            <a
                              href={`/api/mailboxes/history/snapshot/${encodeURIComponent(
                                snap.id
                              )}?format=csv`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold"
                            >
                              <Download className="w-3 h-3" />
                              <span>CSV</span>
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(snap.id)}
                          title="Delete report from storage"
                          aria-label={`Delete report ${snap.dateKey}`}
                          className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Archived Full Report Viewer (only shown when clicking View on a saved report) */}
      {viewingArchive && (
        <div
          ref={archiveViewerRef}
          className="scroll-mt-20 bg-white rounded-2xl border-2 border-[#006EB5] shadow-md overflow-hidden"
        >
          <div className="px-4 py-3 bg-sky-50/80 border-b border-sky-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <FileSpreadsheet className="w-4 h-4 text-[#006EB5]" />
              <strong className="text-slate-900">
                Report {viewingArchive.dateKey} ({viewingArchive.totalCount} accounts)
              </strong>
              <span className="text-slate-500">
                E5: {viewingArchive.e5Count} • E3: {viewingArchive.e3Count}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Search report..."
                className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#006EB5]"
              />
              <a
                href={`/api/mailboxes/history/snapshot/${encodeURIComponent(
                  viewingArchive.id
                )}?format=csv`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#006EB5] text-white text-xs font-semibold"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </a>
              <button
                type="button"
                onClick={() => setViewingArchive(null)}
                className="p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-white"
                aria-label="Close report"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="min-w-full divide-y divide-slate-100 text-xs">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left">#</th>
                  <th className="px-3 py-2 text-left">Full Name</th>
                  <th className="px-3 py-2 text-left">Email</th>
                  <th className="px-3 py-2 text-left">License</th>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2 text-left">Quantum</th>
                  <th className="px-3 py-2 text-left">Manager</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {viewingArchive.records
                  .filter((r) => {
                    const q = archiveSearch.trim().toLowerCase();
                    if (!q) return true;
                    return [r.fullName, r.mail, r.license, r.empType, r.manager]
                      .join(' ')
                      .toLowerCase()
                      .includes(q);
                  })
                  .map((r) => (
                    <tr key={`${r.no}-${r.mail}`} className="hover:bg-sky-50/40">
                      <td className="px-3 py-2 font-mono text-slate-400">{r.no}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {r.fullName || '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {r.mail}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{r.license || '—'}</td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {r.empType || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {r.quantumStatus || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {r.manager || '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ApamaWebLoginModal
        open={loginModalOpen}
        switchAccount={loginSwitchAccount}
        onClose={() => {
          const wasSwitching = loginSwitchAccount;
          setLoginModalOpen(false);
          setLoginSwitchAccount(false);
          if (wasSwitching) {
            void onRefreshHistory();
          }
        }}
        onAuthenticated={(signedInUser) => {
          setLoginModalOpen(false);
          setLoginSwitchAccount(false);
          if (schedule) {
            onScheduleUpdated({
              ...schedule,
              lastStatus: 'running',
              lastError: null,
              isRunning: true,
              signedInUserName: signedInUser?.name ?? schedule.signedInUserName ?? null,
              signedInUserEmail: signedInUser?.email ?? schedule.signedInUserEmail ?? null,
              preferredLoginEmail: signedInUser?.email ?? schedule.preferredLoginEmail ?? null,
            });
          }
          void onSync({ interactive: false });
        }}
      />
    </div>
  );
}
