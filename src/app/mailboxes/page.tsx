'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Mail,
  RefreshCw,
  Download,
  Search,
  ArrowUpDown,
  ShieldCheck,
  Award,
  UserCheck,
  UserX,
  CreditCard,
  ExternalLink,
  Copy,
  Check,
  Clock,
  X,
  Filter,
  FileSpreadsheet,
  History,
} from 'lucide-react';
import type { ApamaMailboxDataset, ApamaMailboxRecord } from '@/lib/apamaMailboxes';
import { copyTextSafely } from '@/lib/clipboard';
import CostRecoveryBuilder from '@/components/CostRecoveryBuilder';
import ApamaWebLoginModal from '@/components/ApamaWebLoginModal';
import { isPayrollRecovery } from '@/lib/coaCostRecovery';
import { toast } from '@/components/ToastProvider';

type KpiFilter = 'all' | 'e5' | 'e3' | 'hr' | 'non_hr' | 'non_payroll';
type MailboxesTab = 'directory' | 'cost_recovery';
type SortField = keyof ApamaMailboxRecord;

function normalizeEmpTypeLabel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'Unspecified';
  if (trimmed.toLowerCase() === 'volunteer') return 'Volunteer';
  return trimmed;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Never synced';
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

function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function MailboxesPage() {
  const router = useRouter();
  const [dataset, setDataset] = useState<ApamaMailboxDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<MailboxesTab>('directory');
  const [kpiFilter, setKpiFilter] = useState<KpiFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [empTypeFilter, setEmpTypeFilter] = useState('all');
  const [managerUnitFilter, setManagerUnitFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');

  const [sortField, setSortField] = useState<SortField>('no');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const mailController = new AbortController();
    const mailTimer = setTimeout(() => mailController.abort(), 15000);

    async function loadMailboxes() {
      try {
        const mailRes = await fetch('/api/mailboxes', {
          cache: 'no-store',
          signal: mailController.signal,
        });
        const mailJson = await mailRes.json();
        if (!active) return;
        if (!mailRes.ok) {
          throw new Error(mailJson?.error || 'Failed to load APAMA mailboxes.');
        }
        setDataset(mailJson as ApamaMailboxDataset);
      } catch (err) {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          toast.error(err instanceof Error ? err.message : 'Failed to load APAMA mailboxes.');
        }
      } finally {
        clearTimeout(mailTimer);
        if (active) setLoading(false);
      }
    }

    void loadMailboxes();

    return () => {
      active = false;
      clearTimeout(mailTimer);
      mailController.abort();
    };
  }, []);

  const handleSyncQuarterly = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/mailboxes/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unit: dataset?.unit || 'CO/RSCTR',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json?.authRequired || res.status === 401) {
          toast.warning('Microsoft SSO sign-in required. Please sign in below.');
          setLoginModalOpen(true);
          return;
        }
        throw new Error(json?.error || 'Failed to sync quarterly APAMA report.');
      }
      setDataset(json as ApamaMailboxDataset);
      toast.success(`Synced ${json.totalCount} mailbox records from APAMA quarterly report.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to sync from APAMA.');
    } finally {
      setSyncing(false);
    }
  };

  const handleOpenAccountHistory = (mail: string) => {
    if (!mail) return;
    router.push(`/account-history?account=${encodeURIComponent(mail.trim().toLowerCase())}`);
  };

  const handleCopy = async (value: string, key: string) => {
    if (!value) return;
    const ok = await copyTextSafely(value);
    if (ok) {
      setCopiedKey(key);
      toast.success(`Copied ${value}`, { durationMs: 2000 });
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    }
  };

  const records = useMemo(() => dataset?.records ?? [], [dataset]);

  // KPI metrics
  const stats = useMemo(() => {
    let e5 = 0;
    let e3 = 0;
    let hr = 0;
    let nonHr = 0;
    let nonPayroll = 0;

    for (const r of records) {
      const lic = r.license.toUpperCase();
      if (lic === 'E5') e5++;
      else if (lic === 'E3') e3++;

      if (r.hrRecord.toLowerCase() === 'hr') hr++;
      else nonHr++;

      if (!isPayrollRecovery(r)) nonPayroll++;
    }

    return {
      total: records.length,
      e5,
      e3,
      hr,
      nonHr,
      nonPayroll,
    };
  }, [records]);

  // Dropdown filter options with counts
  const filterOptions = useMemo(() => {
    const empMap = new Map<string, number>();
    const unitMap = new Map<string, number>();
    const countryMap = new Map<string, number>();

    for (const r of records) {
      const emp = normalizeEmpTypeLabel(r.empType);
      empMap.set(emp, (empMap.get(emp) || 0) + 1);

      const unit = r.managerUnit || '(Unspecified)';
      unitMap.set(unit, (unitMap.get(unit) || 0) + 1);

      const country = r.country || '(Unspecified)';
      countryMap.set(country, (countryMap.get(country) || 0) + 1);
    }

    const toSorted = (m: Map<string, number>) =>
      Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

    return {
      empTypes: toSorted(empMap),
      managerUnits: toSorted(unitMap),
      countries: toSorted(countryMap),
    };
  }, [records]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = records.filter((r) => {
      if (kpiFilter === 'e5' && r.license.toUpperCase() !== 'E5') return false;
      if (kpiFilter === 'e3' && r.license.toUpperCase() !== 'E3') return false;
      if (kpiFilter === 'hr' && r.hrRecord.toLowerCase() !== 'hr') return false;
      if (kpiFilter === 'non_hr' && r.hrRecord.toLowerCase() === 'hr') return false;
      if (kpiFilter === 'non_payroll' && isPayrollRecovery(r)) return false;

      if (empTypeFilter !== 'all' && normalizeEmpTypeLabel(r.empType) !== empTypeFilter) {
        return false;
      }
      if (managerUnitFilter !== 'all') {
        const u = r.managerUnit || '(Unspecified)';
        if (u !== managerUnitFilter) return false;
      }
      if (countryFilter !== 'all') {
        const c = r.country || '(Unspecified)';
        if (c !== countryFilter) return false;
      }

      if (q) {
        const hay = [
          String(r.no),
          r.fullName,
          r.mail,
          r.license,
          r.empType,
          r.hrRecord,
          r.costRecovery,
          r.country,
          r.manager,
          r.managerUnit,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortField === 'no') {
        return sortOrder === 'asc' ? a.no - b.no : b.no - a.no;
      }
      const valA = String(a[sortField] ?? '').toLowerCase();
      const valB = String(b[sortField] ?? '').toLowerCase();
      const cmp = valA.localeCompare(valB);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [
    records,
    kpiFilter,
    empTypeFilter,
    managerUnitFilter,
    countryFilter,
    searchQuery,
    sortField,
    sortOrder,
  ]);

  const hasActiveFilters =
    kpiFilter !== 'all' ||
    empTypeFilter !== 'all' ||
    managerUnitFilter !== 'all' ||
    countryFilter !== 'all' ||
    searchQuery.trim() !== '';

  const clearFilters = () => {
    setKpiFilter('all');
    setEmpTypeFilter('all');
    setManagerUnitFilter('all');
    setCountryFilter('all');
    setSearchQuery('');
  };

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'No',
      'Full Name',
      'Mail',
      'License',
      'Emp Type',
      'HR record',
      'CostRecovery',
      'Country',
      'Manager',
      'Manager Unit',
    ];
    const rows = filteredAndSorted.map((r) =>
      [
        r.no,
        r.fullName,
        r.mail,
        r.license,
        r.empType,
        r.hrRecord,
        r.costRecovery,
        r.country,
        r.manager,
        r.managerUnit,
      ]
        .map(escapeCsvCell)
        .join(',')
    );

    const csvBlob = new Blob(['\uFEFF' + [headers.join(','), ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(csvBlob);
    const link = document.createElement('a');
    link.href = url;
    const unitSlug = (dataset?.unit || 'CO_RSCTR').replace(/[^A-Za-z0-9_-]+/g, '_');
    link.download = `UNDP_APAMA_Mailboxes_${unitSlug}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredAndSorted.length} mailbox records to CSV.`);
  };

  const sortableHeader = (field: SortField, label: string, className = '') => {
    const active = sortField === field;
    return (
      <th
        onClick={() => toggleSort(field)}
        className={`px-3.5 py-3 text-left text-[11px] font-semibold uppercase tracking-wider cursor-pointer select-none transition-colors hover:text-[#006EB5] ${
          active ? 'text-[#006EB5]' : 'text-slate-500'
        } ${className}`}
      >
        <div className="inline-flex items-center gap-1 whitespace-nowrap">
          <span>{label}</span>
          <ArrowUpDown className={`w-3 h-3 ${active ? 'opacity-100' : 'opacity-40'}`} />
        </div>
      </th>
    );
  };

  return (
    <div
      className={`${
        activeTab === 'cost_recovery' ? 'max-w-[1600px]' : 'max-w-7xl'
      } mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 transition-all`}
    >
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              APAMA Mailboxes
            </h1>
            <span className="text-xs font-semibold text-slate-400">
              {dataset?.unit || 'CO/RSCTR'}
            </span>
          </div>
          <div className="mt-1 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Last synced:{' '}
              <strong className="text-slate-700">{formatSyncTime(dataset?.scrapedAt ?? null)}</strong>
            </span>
            <span className="text-slate-300">·</span>
            <a
              href={dataset?.url || 'https://apama.undp.org/wf/MailboxCountDetails?un=CO/RSCTR'}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#006EB5] hover:underline font-medium"
            >
              <span>APAMA Source</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
            activeTab === 'directory'
              ? 'bg-[#006EB5] text-white border-[#006EB5] shadow-xs'
              : 'bg-sky-50 text-[#006EB5] border-sky-200 hover:bg-sky-100'
          }`}
        >
          <Mail className="w-4 h-4" />
          <span>Mailboxes</span>
          <span className="text-[11px] font-medium opacity-80">({stats.total})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cost_recovery')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
            activeTab === 'cost_recovery'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Cost Recovery &amp; COA</span>
          <span className="text-[11px] font-medium opacity-80">({stats.nonPayroll})</span>
        </button>
      </div>

      {activeTab === 'cost_recovery' ? (
        <CostRecoveryBuilder
          apamaRecords={records}
          unit={dataset?.unit || 'CO/RSCTR'}
        />
      ) : (
        <>
          {/* KPI Filter Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <button
          type="button"
          onClick={() => setKpiFilter('all')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'all'
              ? 'bg-sky-50 border-[#006EB5] ring-2 ring-sky-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 h-6">
            <span className="whitespace-nowrap">Total Mailboxes</span>
            <Mail className="w-4 h-4 text-[#006EB5] shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.total}</p>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter(kpiFilter === 'e5' ? 'all' : 'e5')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'e5'
              ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#006EB5] h-6">
            <span className="whitespace-nowrap">E5 License</span>
            <ShieldCheck className="w-4 h-4 text-[#006EB5] shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.e5}</p>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter(kpiFilter === 'e3' ? 'all' : 'e3')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'e3'
              ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-600 h-6">
            <span className="whitespace-nowrap">E3 License</span>
            <Award className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.e3}</p>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter(kpiFilter === 'hr' ? 'all' : 'hr')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'hr'
              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-600 h-6">
            <span className="whitespace-nowrap">HR Record</span>
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.hr}</p>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter(kpiFilter === 'non_hr' ? 'all' : 'non_hr')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'non_hr'
              ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-600 h-6">
            <span className="whitespace-nowrap">Non-HR</span>
            <UserX className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.nonHr}</p>
        </button>

        <button
          type="button"
          onClick={() => setKpiFilter(kpiFilter === 'non_payroll' ? 'all' : 'non_payroll')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            kpiFilter === 'non_payroll'
              ? 'bg-rose-50 border-rose-500 ring-2 ring-rose-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-600 h-6">
            <span className="whitespace-nowrap">Non-Payroll</span>
            <CreditCard className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2">{stats.nonPayroll}</p>
        </button>
      </div>

      {/* Search, Filters & Table Actions Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between bg-slate-50/70">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, manager, unit, country..."
              className="w-full pl-9 pr-8 py-1.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Integrated Table Actions */}
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => handleSyncQuarterly()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 text-xs font-semibold rounded-xl transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#006EB5] ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Syncing...' : 'Sync from APAMA'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredAndSorted.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV ({filteredAndSorted.length})</span>
            </button>
          </div>
        </div>

        {/* Dropdown Filters Bar */}
        <div className="px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 mr-0.5">
              <Filter className="w-3.5 h-3.5" />
              <span>Filters:</span>
            </div>

            <select
              value={empTypeFilter}
              onChange={(e) => setEmpTypeFilter(e.target.value)}
              aria-label="Filter by Employee Type"
              className="px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
            >
              <option value="all">All Emp Types</option>
              {filterOptions.empTypes.map(([label, count]) => (
                <option key={label} value={label}>
                  {label} ({count})
                </option>
              ))}
            </select>

            <select
              value={managerUnitFilter}
              onChange={(e) => setManagerUnitFilter(e.target.value)}
              aria-label="Filter by Manager Unit"
              className="px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
            >
              <option value="all">All Manager Units</option>
              {filterOptions.managerUnits.map(([label, count]) => (
                <option key={label} value={label}>
                  {label} ({count})
                </option>
              ))}
            </select>

            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              aria-label="Filter by Country"
              className="px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
            >
              <option value="all">All Countries</option>
              {filterOptions.countries.map(([label, count]) => (
                <option key={label} value={label}>
                  {label} ({count})
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          {loading ? (
            <div className="py-16 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-[#006EB5]" />
              <span>Loading APAMA mailbox records...</span>
            </div>
          ) : filteredAndSorted.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 space-y-2">
              <p className="font-medium text-slate-700">
                {records.length === 0
                  ? 'No cached APAMA mailbox records yet.'
                  : 'No mailbox records match your current filters.'}
              </p>
              {records.length === 0 ? (
                <button
                  type="button"
                  onClick={() => handleSyncQuarterly()}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#006EB5] text-white text-xs font-semibold rounded-xl hover:bg-[#005590]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Sync from APAMA now</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold text-[#006EB5] hover:underline"
                >
                  Clear all filters
                </button>
              )}
            </div>
          ) : (
            <table className="min-w-full divide-y divide-slate-100 text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200">
                <tr>
                  {sortableHeader('no', '#', 'w-12')}
                  {sortableHeader('fullName', 'Full Name')}
                  {sortableHeader('mail', 'Mail')}
                  {sortableHeader('license', 'License')}
                  {sortableHeader('empType', 'Emp Type')}
                  {sortableHeader('hrRecord', 'HR Record')}
                  {sortableHeader('costRecovery', 'Cost Recovery')}
                  {sortableHeader('country', 'Country')}
                  {sortableHeader('manager', 'Manager')}
                  {sortableHeader('managerUnit', 'Manager Unit')}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredAndSorted.map((row) => {
                  const isE5 = row.license.toUpperCase() === 'E5';
                  const isHr = row.hrRecord.toLowerCase() === 'hr';
                  const isNonPayroll = !isPayrollRecovery(row);
                  const mailKey = `mail-${row.no}-${row.mail}`;
                  const mgrKey = `mgr-${row.no}-${row.manager}`;

                  return (
                    <tr
                      key={`${row.no}-${row.mail}`}
                      className="hover:bg-sky-50/40 transition-colors"
                    >
                      <td className="px-3.5 py-2.5 font-mono text-slate-400 whitespace-nowrap">
                        {row.no}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {row.fullName || '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">
                        {row.mail ? (
                          <div className="inline-flex items-center gap-1.5 group">
                            <span className="font-mono text-[11px]">{row.mail}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(row.mail, mailKey)}
                              title="Copy email"
                              className="p-1 rounded text-slate-400 hover:text-[#006EB5] hover:bg-sky-50 transition-colors"
                            >
                              {copiedKey === mailKey ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenAccountHistory(row.mail)}
                              title="View account history"
                              className="p-1 rounded text-slate-400 hover:text-[#006EB5] hover:bg-sky-50 transition-colors"
                            >
                              <History className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                            isE5
                              ? 'bg-sky-50 text-[#006EB5] border-sky-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}
                        >
                          {row.license || '—'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                          {row.empType || '—'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            isHr
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {row.hrRecord || '—'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium ${
                            isNonPayroll ? 'text-rose-700 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          {row.costRecovery || '—'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {row.country || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">
                        {row.manager ? (
                          <div className="inline-flex items-center gap-1">
                            <span className="font-mono text-[11px]">{row.manager}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(row.manager, mgrKey)}
                              title="Copy manager email"
                              className="p-1 rounded text-slate-400 hover:text-[#006EB5] hover:bg-sky-50 transition-colors"
                            >
                              {copiedKey === mgrKey ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        {row.managerUnit ? (
                          <button
                            type="button"
                            onClick={() =>
                              setManagerUnitFilter(
                                managerUnitFilter === row.managerUnit ? 'all' : row.managerUnit
                              )
                            }
                            title="Filter by this Manager Unit"
                            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-[#006EB5] border border-slate-200 transition-colors"
                          >
                            {row.managerUnit}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer count */}
        <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing <strong className="text-slate-800">{filteredAndSorted.length}</strong> of{' '}
            <strong className="text-slate-800">{records.length}</strong> mailboxes
          </span>
          <span className="hidden sm:inline text-slate-400">
            Click column headers to sort • Click Manager Unit pill to filter
          </span>
        </div>
      </div>
        </>
      )}
      <ApamaWebLoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
        onAuthenticated={() => {
          setLoginModalOpen(false);
          void handleSyncQuarterly();
        }}
      />
    </div>
  );
}
