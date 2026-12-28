'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  KeyRound,
  PauseCircle,
  PlayCircle,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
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
import { copyTextSafely } from '@/lib/clipboard';
import { toast } from '@/components/ToastProvider';

type ChangeFilter = 'all' | 'added' | 'removed' | 'modified';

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

  const summary = history?.summary;
  const schedule = history?.schedule;
  const events = useMemo(() => history?.events ?? [], [history?.events]);
  const accounts = useMemo(() => history?.accounts ?? [], [history?.accounts]);
  const snapshots = useMemo(() => history?.snapshots ?? [], [history?.snapshots]);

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

  const novncPort = (process.env.NEXT_PUBLIC_NOVNC_PORT || '').trim();
  const getNovncUrl = () => {
    if (!novncPort || typeof window === 'undefined') return null;
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${window.location.hostname}:${novncPort}/vnc.html?autoconnect=true&resize=scale`;
  };

  const handleInteractiveSignIn = () => {
    const novncUrl = getNovncUrl();
    if (novncUrl) {
      window.open(novncUrl, '_blank', 'noopener,noreferrer');
      toast.info(
        'Opened remote login browser (noVNC). Complete Microsoft SSO & MFA there to refresh the APAMA session.',
        { durationMs: 8000 }
      );
    }
    void onSync({ interactive: true });
  };

  return (
    <div className="space-y-4">
      {/* Minimal Status & Controls Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <CalendarClock className="w-4 h-4 text-[#006EB5] shrink-0" />
          <span>
            <strong className="text-slate-900">{summary?.activeAccounts ?? 0}</strong> active accounts
          </span>
          {schedule?.checkedToday && (
            <>
              <span className="text-slate-300">·</span>
              <span className="text-emerald-700 font-medium">Checked today</span>
            </>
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
            disabled={syncing}
            onClick={() => onSync({ interactive: false })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#006EB5] hover:bg-[#005590] text-white font-semibold transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Checking...' : 'Check Now'}</span>
          </button>

          <button
            type="button"
            disabled={syncing}
            onClick={handleInteractiveSignIn}
            title={
              novncPort
                ? 'Open remote browser (noVNC) to sign in with Microsoft SSO'
                : 'Sign in via visible browser if Microsoft SSO expired'
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold transition-colors disabled:opacity-60"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">{novncPort ? 'Sign In (noVNC)' : 'Sign In'}</span>
          </button>
        </div>
      </div>

      {/* Auth Warning Only When Needed */}
      {schedule?.lastStatus === 'auth_required' && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              Microsoft SSO sign-in is required to refresh the daily check session.
              {novncPort ? ' Click below to open the remote login browser (noVNC).' : ''}
            </span>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={handleInteractiveSignIn}
            className="shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
          >
            {novncPort ? 'Open noVNC & Sign In' : 'Sign In & Check'}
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
    </div>
  );
}
