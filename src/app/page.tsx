'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { 
  Laptop, 
  Users, 
  Archive, 
  AlertTriangle, 
  ArrowRight, 
  History,
  Trash2,
  Tag,
  Hash,
  User,
  Clock
} from 'lucide-react';
import OmniSearch from '@/components/OmniSearch';
import { ComputerAsset, CheckedOutAsset } from '@/lib/types';
import { formatPersonName } from '@/lib/format';
import { getRecentHistory, clearRecentHistory, RecentItem } from '@/lib/recentHistory';
import { toast } from '@/components/ToastProvider';

export default function HomePage() {
  const [computers, setComputers] = useState<ComputerAsset[]>([]);
  const [checkedOutAll, setCheckedOutAll] = useState<CheckedOutAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOtherCheckedOut, setLoadingOtherCheckedOut] = useState(true);
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const [checkedOutMode, setCheckedOutMode] = useState<'laptop' | 'other'>('laptop');
  const [ageMode, setAgeMode] = useState<'inuse' | 'inactive'>('inuse');

  useEffect(() => {
    let cancelled = false;
    const controllers: AbortController[] = [];

    async function fetchJsonWithRetry<T>(url: string, timeoutMs = 12000, retries = 1): Promise<T | null> {
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (cancelled) return null;
        const controller = new AbortController();
        controllers.push(controller);
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(url, {
            cache: 'no-store',
            signal: controller.signal,
          });
          if (res.ok) {
            return (await res.json()) as T;
          }
        } catch (err) {
          if (cancelled) return null;
          if (attempt === retries) {
            console.error(`Failed to load ${url}:`, err);
          }
        } finally {
          clearTimeout(timer);
        }
        if (attempt < retries && !cancelled) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
      return null;
    }

    async function loadData() {
      try {
        const data = await fetchJsonWithRetry<ComputerAsset[]>('/api/computersList', 12000, 1);
        if (!cancelled && Array.isArray(data)) {
          setComputers(data);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    async function loadCheckedOutAll() {
      try {
        const data = await fetchJsonWithRetry<CheckedOutAsset[]>('/api/checkedOutItems', 18000, 1);
        if (!cancelled && Array.isArray(data)) {
          setCheckedOutAll(data);
        }
      } finally {
        if (!cancelled) setLoadingOtherCheckedOut(false);
      }
    }

    void loadData();
    void loadCheckedOutAll();

    // Load initial recent history
    setRecentItems(getRecentHistory());

    const handleHistoryUpdate = () => {
      setRecentItems(getRecentHistory());
    };

    window.addEventListener('recent-history-updated', handleHistoryUpdate);
    return () => {
      cancelled = true;
      controllers.forEach((c) => c.abort());
      window.removeEventListener('recent-history-updated', handleHistoryUpdate);
    };
  }, []);

  const totalAssets = computers.length;
  const inUseCount = computers.filter(c => c.is_checked_out === 'T').length;
  const otherCheckedOutCount = checkedOutAll.filter(
    item => item.category.toLowerCase() !== 'it - laptops'
  ).length;
  const inStorageCount = computers.filter(c => c.location === '10.04').length;
  const expiredCount = computers.filter(c => {
    const fourYearsAgo = new Date();
    fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
    return new Date(c.purchase_date) < fourYearsAgo;
  }).length;

  const getAssetAge = (purchaseDate?: string | null) => {
    if (!purchaseDate) return null;
    const diffMs = Date.now() - new Date(purchaseDate).getTime();
    const yrs = (diffMs / (1000 * 60 * 60 * 24 * 365.25)).toFixed(1);
    return yrs;
  };

  // Calculate average hardware age for In Use vs Inactive laptops
  const calcAvgAge = (list: ComputerAsset[]) => {
    let totalAgeYears = 0;
    let count = 0;
    list.forEach(c => {
      if (c.purchase_date) {
        const diffMs = Date.now() - new Date(c.purchase_date).getTime();
        const yrs = diffMs / (1000 * 60 * 60 * 24 * 365.25);
        if (yrs >= 0 && yrs < 30) {
          totalAgeYears += yrs;
          count++;
        }
      }
    });
    return count > 0 ? (totalAgeYears / count).toFixed(1) : '0.0';
  };

  const inUseComputers = computers.filter(c => c.is_checked_out === 'T');
  const inactiveComputers = computers.filter(c => c.is_checked_out !== 'T');
  const avgAgeInUse = calcAvgAge(inUseComputers);
  const avgAgeInactive = calcAvgAge(inactiveComputers);
  const displayedAvgAge = ageMode === 'inuse' ? avgAgeInUse : avgAgeInactive;

  // Count users with multiple checked-out laptops (>1)
  const ownerLaptopCounts = new Map<string, number>();
  inUseComputers.forEach(c => {
    const owner = formatPersonName(c.employee_name).toLowerCase();
    if (owner) {
      ownerLaptopCounts.set(owner, (ownerLaptopCounts.get(owner) || 0) + 1);
    }
  });
  const multiLaptopUsersCount = Array.from(ownerLaptopCounts.values()).filter(n => n > 1).length;
  const multiLaptopAssetsCount = inUseComputers.filter(c => {
    const owner = formatPersonName(c.employee_name).toLowerCase();
    return owner && (ownerLaptopCounts.get(owner) || 0) > 1;
  }).length;

  const hasHistory = recentItems.length > 0;

  return (
    <div className="space-y-8 pb-16">
      {/* Search Header */}
      <section className="pt-8 sm:pt-12 pb-4 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto text-center">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
          IT Asset Search
        </h1>
        <p className="mt-1 text-sm text-slate-500 font-normal">
          Search by name, asset tag, or serial number
        </p>

        {/* Unified Search Input Container */}
        <div className="mt-6 max-w-2xl mx-auto">
          <OmniSearch size="large" autoFocus={true} placeholder="Search staff name, asset tag, or serial number..." />
        </div>

        {/* Quick Suggestion Pills */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-slate-400">
          <span className="font-medium text-slate-500">Quick:</span>
          {hasHistory ? (
            recentItems.slice(0, 5).map((item) => {
              const label = item.type === 'asset' && item.tag 
                ? `Tag: ${item.tag}` 
                : item.type === 'serial' && item.serial 
                ? `SN: ${item.serial}` 
                : item.title;

              return (
                <Link
                  key={item.url}
                  href={item.url}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl text-xs text-[#006EB5] font-semibold transition-colors"
                >
                  {item.type === 'employee' ? (
                    <User className="w-3 h-3 text-[#006EB5]/75" />
                  ) : item.type === 'serial' ? (
                    <Hash className="w-3 h-3 text-[#006EB5]/75" />
                  ) : (
                    <Tag className="w-3 h-3 text-[#006EB5]/75" />
                  )}
                  <span>{label}</span>
                </Link>
              );
            })
          ) : (
            [
              { label: 'Tag: 6743', href: '/asset/6743' },
              { label: 'SN: 1KC5CH4', href: '/asset/serial/1KC5CH4' },
              { label: 'Dell Pro 14', href: '/search?q=Dell%20Pro%2014' },
              { label: 'Fatih Yavuz', href: '/search?q=Fatih%20Yavuz' }
            ].map((sample) => (
              <Link
                key={sample.label}
                href={sample.href}
                className="px-2.5 py-1 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl text-xs text-[#006EB5] font-semibold transition-colors"
              >
                {sample.label}
              </Link>
            ))
          )}
        </div>
      </section>

      {/* KPI Stats Overview - Clickable Cards */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
          {/* Card 1: Total Laptops */}
          <Link
            href="/reports?filter=all"
            className="group bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-[#006EB5] hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 h-8">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 group-hover:text-[#006EB5] transition-colors whitespace-nowrap">
                Total Laptops
              </span>
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#006EB5] group-hover:bg-[#006EB5] group-hover:text-white transition-colors flex items-center justify-center shrink-0">
                <Laptop className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {loading ? '...' : totalAssets}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-[#006EB5] group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">All laptops</p>
            </div>
          </Link>

          {/* Card 2: Checked Out (Laptop / Other toggle) */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-emerald-500 hover:shadow-md transition-all flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1 h-8">
              <span className="text-[10px] font-bold uppercase tracking-tight text-emerald-600 whitespace-nowrap">
                Checked Out
              </span>
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold shrink-0">
                <button
                  type="button"
                  onClick={() => setCheckedOutMode('laptop')}
                  className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                    checkedOutMode === 'laptop'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  Laptop
                </button>
                <button
                  type="button"
                  onClick={() => setCheckedOutMode('other')}
                  className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                    checkedOutMode === 'other'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  }`}
                >
                  Other
                </button>
              </div>
            </div>
            <Link
              href={checkedOutMode === 'laptop' ? '/reports?filter=checkedout' : '/reports?filter=checkedout_other'}
              className="mt-3 block group"
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {checkedOutMode === 'laptop'
                    ? loading ? '...' : inUseCount
                    : loadingOtherCheckedOut ? '...' : otherCheckedOutCount}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-600 group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">
                {checkedOutMode === 'laptop' ? 'Laptops in use' : 'Other assets'}
              </p>
            </Link>
          </div>

          {/* Card 3: IT Room 10.04 */}
          <Link
            href="/reports?filter=itroom"
            className="group bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-purple-500 hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 h-8">
              <span className="text-[11px] font-bold uppercase tracking-wider text-purple-600 whitespace-nowrap">
                IT Room 10.04
              </span>
              <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors flex items-center justify-center shrink-0">
                <Archive className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {loading ? '...' : inStorageCount}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-purple-600 group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">Location 10.04</p>
            </div>
          </Link>

          {/* Card 4: Over 4 Years */}
          <Link
            href="/reports?filter=expired"
            className="group bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-rose-500 hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 h-8">
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600 whitespace-nowrap">
                Over 4 Years
              </span>
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 group-hover:bg-rose-600 group-hover:text-white transition-colors flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {loading ? '...' : expiredCount}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-rose-600 group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">&gt; 4 years old</p>
            </div>
          </Link>

          {/* Card 5: Multi-Laptop */}
          <Link
            href="/reports?filter=multi"
            className="group bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 h-8">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 whitespace-nowrap">
                Multi-Laptop
              </span>
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {loading ? '...' : multiLaptopUsersCount}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-600 group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">
                {loading ? '...' : `${multiLaptopAssetsCount} laptops`}
              </p>
            </div>
          </Link>

          {/* Card 6: Average Age (In Use / Inactive toggle) */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs hover:border-amber-500 hover:shadow-md transition-all flex flex-col justify-between">
            <div className="flex items-center justify-between gap-1 h-8">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-600 whitespace-nowrap">
                Avg Age
              </span>
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold shrink-0">
                <button
                  type="button"
                  onClick={() => setAgeMode('inuse')}
                  className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                    ageMode === 'inuse'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                      : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  In Use
                </button>
                <button
                  type="button"
                  onClick={() => setAgeMode('inactive')}
                  className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                    ageMode === 'inactive'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                      : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  Inactive
                </button>
              </div>
            </div>
            <Link
              href={ageMode === 'inuse' ? '/reports?filter=checkedout' : '/reports?filter=inactive'}
              className="mt-3 block group"
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-2xl xl:text-3xl font-extrabold text-slate-900 tracking-tight whitespace-nowrap">
                  {loading ? '...' : `${displayedAvgAge} yrs`}
                </span>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-1 transition-all shrink-0" />
              </div>
              <p className="text-xs text-slate-500 mt-1 whitespace-nowrap truncate">
                {loading
                  ? '...'
                  : ageMode === 'inuse'
                  ? `In use (${inUseComputers.length})`
                  : `Inactive (${inactiveComputers.length})`}
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* Recent Monitored Laptops / Search History (Max 10) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 bg-slate-100 rounded-lg text-slate-700">
                <History className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    {hasHistory ? 'Recent History' : 'Recent Laptops'}
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 text-slate-600 rounded-full">
                    Max 10
                  </span>
                </div>
              </div>
            </div>

            {hasHistory && (
              <div className="flex items-center space-x-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    clearRecentHistory();
                    setRecentItems([]);
                    toast.info('Recent history cleared.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl transition-colors font-semibold text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear History</span>
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100">
                <tr>
                  <th className="py-3 px-4 sm:px-6">Identifier / Tag</th>
                  <th className="py-3 px-4 sm:px-6">Description</th>
                  <th className="py-3 px-4 sm:px-6">Serial Number</th>
                  <th className="py-3 px-4 sm:px-6">Department</th>
                  <th className="py-3 px-4 sm:px-6">Hardware Age</th>
                  <th className="py-3 px-4 sm:px-6">Custodian</th>
                  <th className="py-3 px-4 sm:px-6">Location</th>
                  <th className="py-3 px-4 sm:px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {hasHistory ? (
                  recentItems.slice(0, 10).map((item, idx) => {
                    const matchedComp = computers.find(c => 
                      (item.tag && c.id === item.tag) ||
                      (item.id && c.id === item.id) ||
                      (item.serial && c.serial_number === item.serial) ||
                      (item.custodian && c.employee_name && c.employee_name.toLowerCase().includes(item.custodian.toLowerCase())) ||
                      (item.title && c.employee_name && c.employee_name.toLowerCase().includes(item.title.toLowerCase()))
                    );
                    const department = item.department || matchedComp?.department_code?.trim() || null;
                    const location = item.location || matchedComp?.location || '—';

                    // Correct custodian detection: if machine is checked in (is_checked_out === 'F'), it is in IT Storage
                    const isCheckedOut = matchedComp 
                      ? matchedComp.is_checked_out === 'T' 
                      : (item.custodian && item.custodian !== 'In IT Storage');
                    const custodian = isCheckedOut 
                      ? (matchedComp?.employee_name ? formatPersonName(matchedComp.employee_name) : item.custodian)
                      : 'In IT Storage';

                    const purchaseDate = matchedComp?.purchase_date || item.purchase_date;
                    const ageYears = getAssetAge(purchaseDate);

                    return (
                      <tr key={`${item.url}-${idx}`} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 sm:px-6 font-semibold">
                          <Link href={item.url} className="text-[#006EB5] hover:underline flex items-center space-x-1.5">
                            {item.type === 'employee' ? (
                              <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : item.type === 'serial' ? (
                              <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span>{item.tag || item.id}</span>
                          </Link>
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-medium text-slate-900">
                          {item.title}
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-mono text-xs text-slate-500">
                          {item.serial ? (
                            <Link href={`/asset/serial/${encodeURIComponent(item.serial)}`} className="hover:underline">
                              {item.serial}
                            </Link>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-slate-600">
                          {department ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                              {department}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs whitespace-nowrap">
                          {ageYears ? (
                            <span 
                              title={`${ageYears} Years in Service (Purchase: ${new Date(purchaseDate!).toLocaleDateString()})`}
                              className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-md font-semibold text-[11px] ${
                                Number(ageYears) >= 4 
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{ageYears} yrs in service</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs">
                          {custodian && custodian !== 'In IT Storage' ? (
                            <Link 
                              href={`/employee/${encodeURIComponent(custodian)}`} 
                              className="text-slate-800 font-medium hover:text-[#006EB5]"
                            >
                              {custodian}
                            </Link>
                          ) : (
                            <span className="text-slate-400 italic">In IT Storage</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-slate-600">
                          {location}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-right whitespace-nowrap">
                          <Link
                            href={item.url}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 hover:bg-[#006EB5] text-[#006EB5] hover:text-white border border-sky-200 hover:border-[#006EB5] rounded-xl transition-colors font-semibold text-[11px]"
                          >
                            <span>Open</span>
                            <ArrowRight className="w-3 h-3" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  computers.slice(0, 10).map((comp) => {
                    const fourYearsAgo = new Date();
                    fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
                    const isExpired = new Date(comp.purchase_date) < fourYearsAgo;
                    const compAge = getAssetAge(comp.purchase_date);

                    return (
                      <tr key={comp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 sm:px-6 font-semibold">
                          <Link href={`/asset/${comp.id}`} className="text-[#006EB5] hover:underline flex items-center space-x-1.5">
                            <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{comp.id}</span>
                          </Link>
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-medium text-slate-900">
                          {comp.asset_description}
                        </td>
                        <td className="py-3 px-4 sm:px-6 font-mono text-xs text-slate-500">
                          <Link href={`/asset/serial/${comp.serial_number}`} className="hover:underline">
                            {comp.serial_number}
                          </Link>
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-slate-600">
                          {comp.department_code && comp.department_code.trim() ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                              {comp.department_code.trim()}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs whitespace-nowrap">
                          {compAge ? (
                            <span 
                              title={`${compAge} Years in Service (Purchase: ${new Date(comp.purchase_date).toLocaleDateString()})`}
                              className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-md font-semibold text-[11px] ${
                                Number(compAge) >= 4 
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200' 
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{compAge} yrs in service</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs">
                          {comp.employee_name ? (
                            <Link href={`/employee/${encodeURIComponent(formatPersonName(comp.employee_name))}`} className="text-slate-800 font-medium hover:text-[#006EB5]">
                              {formatPersonName(comp.employee_name)}
                            </Link>
                          ) : (
                            <span className="text-slate-400 italic">In IT Storage</span>
                          )}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-slate-600">
                          {comp.location || '10.04'}
                        </td>
                        <td className="py-3 px-4 sm:px-6 text-xs text-right whitespace-nowrap">
                          <Link
                            href={`/asset/${comp.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 hover:bg-[#006EB5] text-[#006EB5] hover:text-white border border-sky-200 hover:border-[#006EB5] rounded-xl transition-colors font-semibold text-[11px]"
                          >
                            <span>Open</span>
                            <ArrowRight className="w-3 h-3" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
