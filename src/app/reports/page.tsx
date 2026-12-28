'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { 
  Laptop, 
  Archive, 
  AlertTriangle, 
  Users, 
  Download, 
  Search, 
  ArrowUpDown, 
  CheckCircle2, 
  AlertCircle,
  ExternalLink,
  Filter,
  RefreshCw
} from 'lucide-react';
import { ComputerAsset, CheckedOutAsset } from '@/lib/types';
import { formatPersonName } from '@/lib/format';
import { toast } from '@/components/ToastProvider';

function ReportsContent() {
  const searchParams = useSearchParams();
  const initialFilter = searchParams.get('filter');

  type ReportFilter = 'all' | 'expired' | 'itroom' | 'checkedout' | 'checkedout_other' | 'inactive' | 'multi';
  const isValidFilter = (val: string | null): val is ReportFilter =>
    val === 'all' ||
    val === 'expired' ||
    val === 'itroom' ||
    val === 'checkedout' ||
    val === 'checkedout_other' ||
    val === 'inactive' ||
    val === 'multi';

  const [data, setData] = useState<ComputerAsset[]>([]);
  const [checkedOutAll, setCheckedOutAll] = useState<CheckedOutAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOther, setLoadingOther] = useState(true);
  const [checkedOutSubTab, setCheckedOutSubTab] = useState<'laptop' | 'other'>(
    initialFilter === 'checkedout_other' ? 'other' : 'laptop'
  );
  const [otherCategoryFilter, setOtherCategoryFilter] = useState<string>('all');
  const [filterType, setFilterType] = useState<ReportFilter>(
    isValidFilter(initialFilter) ? initialFilter : 'all'
  );

  useEffect(() => {
    const f = searchParams.get('filter');
    if (isValidFilter(f)) {
      setFilterType(f);
      if (f === 'checkedout_other') setCheckedOutSubTab('other');
      if (f === 'checkedout') setCheckedOutSubTab('laptop');
      if (f === 'multi') {
        setSortField('employee_name');
        setSortOrder('asc');
      }
    }
  }, [searchParams]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<keyof ComputerAsset>(initialFilter === 'multi' ? 'employee_name' : 'id');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  useEffect(() => {
    let cancelled = false;
    const controllers: AbortController[] = [];

    async function fetchFleet() {
      setLoading(true);
      const controller = new AbortController();
      controllers.push(controller);
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch('/api/computersList', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!cancelled && res.ok) {
          const json = await res.json();
          if (!cancelled && Array.isArray(json)) setData(json);
        }
      } catch (err) {
        if (!cancelled) console.error('Failed to fetch computers:', err);
      } finally {
        clearTimeout(timer);
        if (!cancelled) setLoading(false);
      }
    }
    async function fetchCheckedOutAll() {
      setLoadingOther(true);
      const controller = new AbortController();
      controllers.push(controller);
      const timer = setTimeout(() => controller.abort(), 18000);
      try {
        const res = await fetch('/api/checkedOutItems', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!cancelled && res.ok) {
          const json = await res.json();
          if (!cancelled && Array.isArray(json)) setCheckedOutAll(json);
        }
      } catch (err) {
        if (!cancelled) console.error('Failed to fetch checked-out items:', err);
      } finally {
        clearTimeout(timer);
        if (!cancelled) setLoadingOther(false);
      }
    }
    void fetchFleet();
    void fetchCheckedOutAll();

    return () => {
      cancelled = true;
      controllers.forEach((c) => c.abort());
    };
  }, []);

  const isExpired = (dateString: string) => {
    const purchaseDate = new Date(dateString);
    const fourYearsAgo = new Date();
    fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
    return purchaseDate < fourYearsAgo;
  };

  // Count checked-out laptops per custodian (to identify users with >1 laptop)
  const ownerLaptopCounts = new Map<string, number>();
  data.forEach(asset => {
    if (asset.is_checked_out === 'T') {
      const owner = formatPersonName(asset.employee_name).toLowerCase();
      if (owner) {
        ownerLaptopCounts.set(owner, (ownerLaptopCounts.get(owner) || 0) + 1);
      }
    }
  });

  // Filter based on tab
  const tabFiltered = data.filter(asset => {
    if (filterType === 'expired') {
      return isExpired(asset.purchase_date);
    }
    if (filterType === 'itroom') {
      return asset.location === '10.04';
    }
    if (filterType === 'checkedout') {
      return asset.is_checked_out === 'T';
    }
    if (filterType === 'inactive') {
      return asset.is_checked_out !== 'T';
    }
    if (filterType === 'multi') {
      if (asset.is_checked_out !== 'T') return false;
      const owner = formatPersonName(asset.employee_name).toLowerCase();
      return Boolean(owner && (ownerLaptopCounts.get(owner) || 0) > 1);
    }
    return true;
  });

  // Filter based on search query
  const searched = tabFiltered.filter(asset => {
    const q = searchQuery.toLowerCase();
    const tag = asset.id.toLowerCase();
    const model = (asset.asset_description || '').toLowerCase();
    const serial = (asset.serial_number || '').toLowerCase();
    const owner = (asset.employee_name || '').toLowerCase();
    const dept = (asset.department_code || '').toLowerCase();
    const loc = (asset.location || '').toLowerCase();
    return tag.includes(q) || model.includes(q) || serial.includes(q) || owner.includes(q) || dept.includes(q) || loc.includes(q);
  });

  // Sort
  const sorted = [...searched].sort((a, b) => {
    let valA = a[sortField] || '';
    let valB = b[sortField] || '';

    if (sortField === 'purchase_date') {
      const timeA = new Date(valA).getTime();
      const timeB = new Date(valB).getTime();
      return sortOrder === 'asc' ? timeA - timeB : timeB - timeA;
    }

    valA = valA.toString().toLowerCase();
    valB = valB.toString().toLowerCase();
    if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
    if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
    return 0;
  });

  const toggleSort = (field: keyof ComputerAsset) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const otherCheckedOutItems = checkedOutAll.filter(
    item => item.category.toLowerCase() !== 'it - laptops'
  );

  const otherCategories = Array.from(
    otherCheckedOutItems.reduce((map, item) => {
      map.set(item.category, (map.get(item.category) || 0) + 1);
      return map;
    }, new Map<string, number>())
  ).sort((a, b) => b[1] - a[1]);

  const filteredOtherItems = otherCheckedOutItems
    .filter(item => {
      if (otherCategoryFilter !== 'all' && item.category !== otherCategoryFilter) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.asset_description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.serial_number.toLowerCase().includes(q) ||
        item.employee_name.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aVal =
        sortField === 'asset_description'
          ? a.asset_description
          : sortField === 'serial_number'
          ? a.serial_number
          : sortField === 'employee_name'
          ? a.employee_name
          : a.id;
      const bVal =
        sortField === 'asset_description'
          ? b.asset_description
          : sortField === 'serial_number'
          ? b.serial_number
          : sortField === 'employee_name'
          ? b.employee_name
          : b.id;
      const cmp = aVal.toLowerCase().localeCompare(bVal.toLowerCase());
      return sortOrder === 'asc' ? cmp : -cmp;
    });

  const handleExportCSV = () => {
    if (filterType === 'checkedout_other') {
      const headers = ['Asset Tag', 'Asset Description', 'Category', 'Serial Number', 'Owner'];
      const rows = filteredOtherItems.map(a => [
        `"${a.id}"`,
        `"${a.asset_description.replace(/"/g, '""')}"`,
        `"${a.category.replace(/"/g, '""')}"`,
        `"${a.serial_number}"`,
        `"${a.employee_name}"`
      ]);
      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const link = document.createElement('a');
      link.setAttribute('href', encodeURI(csvContent));
      link.setAttribute('download', `UNDP_Asset_Report_checkedout_other_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success(`Exported ${filteredOtherItems.length} assets to CSV.`);
      return;
    }

    const headers = ['Asset Tag', 'Asset Description', 'Serial Number', 'Purchase Date', 'Location', 'Checked Out', 'Owner', 'Department', 'Lifecycle Status'];
    const rows = sorted.map(a => [
      `"${a.id}"`,
      `"${a.asset_description?.replace(/"/g, '""') || ''}"`,
      `"${a.serial_number}"`,
      `"${new Date(a.purchase_date).toLocaleDateString()}"`,
      `"${a.location}"`,
      `"${a.is_checked_out}"`,
      `"${a.employee_name || ''}"`,
      `"${a.department_code || ''}"`,
      `"${isExpired(a.purchase_date) ? 'Expired (>4 yrs)' : 'Active'}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `UNDP_Asset_Report_${filterType}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(`Exported ${sorted.length} laptops to CSV.`);
  };

  const totalCount = data.length;
  const expiredCount = data.filter(a => isExpired(a.purchase_date)).length;
  const itRoomCount = data.filter(a => a.location === '10.04').length;
  const inUseCount = data.filter(a => a.is_checked_out === 'T').length;
  const inactiveCount = data.filter(a => a.is_checked_out !== 'T').length;
  const multiOwnerUsersCount = Array.from(ownerLaptopCounts.values()).filter(n => n > 1).length;
  const multiLaptopCount = data.filter(a => {
    if (a.is_checked_out !== 'T') return false;
    const owner = formatPersonName(a.employee_name).toLowerCase();
    return Boolean(owner && (ownerLaptopCounts.get(owner) || 0) > 1);
  }).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Reports
          </h1>
        </div>
      </div>

      {/* KPI Cards / Filter Buttons (Same order as Home page) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <button
          onClick={() => setFilterType('all')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            filterType === 'all'
              ? 'bg-sky-50 border-[#006EB5] ring-2 ring-sky-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 h-6">
            <span className="whitespace-nowrap">Total Laptops</span>
            <Laptop className="w-4 h-4 text-[#006EB5] shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-2 whitespace-nowrap">{totalCount}</p>
        </button>

        <div
          onClick={() => setFilterType(checkedOutSubTab === 'laptop' ? 'checkedout' : 'checkedout_other')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setFilterType(checkedOutSubTab === 'laptop' ? 'checkedout' : 'checkedout_other');
            }
          }}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
            filterType === 'checkedout' || filterType === 'checkedout_other'
              ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-xs font-semibold text-emerald-600 h-6">
            <span className="whitespace-nowrap">Checked Out</span>
            <div className="inline-flex items-center gap-1 text-[10px] font-semibold shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCheckedOutSubTab('laptop');
                  setFilterType('checkedout');
                }}
                className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                  checkedOutSubTab === 'laptop'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                Laptop
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCheckedOutSubTab('other');
                  setFilterType('checkedout_other');
                }}
                className={`px-1.5 py-0.5 rounded-lg border transition-colors whitespace-nowrap ${
                  checkedOutSubTab === 'other'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                Other
              </button>
            </div>
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-2 whitespace-nowrap">
            {checkedOutSubTab === 'laptop' ? inUseCount : loadingOther ? '...' : otherCheckedOutItems.length}
          </p>
        </div>

        <button
          onClick={() => setFilterType('itroom')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            filterType === 'itroom'
              ? 'bg-purple-50 border-purple-500 ring-2 ring-purple-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-purple-600">
            <span className="whitespace-nowrap">IT Room 10.04</span>
            <Archive className="w-4 h-4 text-purple-500 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-purple-600 mt-2 whitespace-nowrap">{itRoomCount}</p>
        </button>

        <button
          onClick={() => setFilterType('expired')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            filterType === 'expired'
              ? 'bg-rose-50 border-rose-500 ring-2 ring-rose-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-600">
            <span className="whitespace-nowrap">Over 4 Years</span>
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-rose-600 mt-2 whitespace-nowrap">{expiredCount}</p>
        </button>

        <button
          onClick={() => {
            setFilterType('multi');
            setSortField('employee_name');
            setSortOrder('asc');
          }}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            filterType === 'multi'
              ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-indigo-600">
            <span className="whitespace-nowrap">Multi-Laptop</span>
            <Users className="w-4 h-4 text-indigo-500 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-2xl font-bold text-indigo-600">{multiOwnerUsersCount}</span>
            <span className="text-[11px] text-slate-400">({multiLaptopCount})</span>
          </div>
        </button>

        <button
          onClick={() => setFilterType('inactive')}
          className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between ${
            filterType === 'inactive'
              ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-600">
            <span className="whitespace-nowrap">Inactive</span>
            <Archive className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-amber-600 mt-2 whitespace-nowrap">{inactiveCount}</p>
        </button>
      </div>

      {/* Main Table Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Table Search & Title Header */}
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {filterType === 'all' && 'Total Laptops'}
              {filterType === 'checkedout' && 'Checked Out - Laptops'}
              {filterType === 'checkedout_other' && `Checked Out - Other Assets (${filteredOtherItems.length})`}
              {filterType === 'itroom' && 'IT Room 10.04'}
              {filterType === 'expired' && 'Over 4 Years Old'}
              {filterType === 'multi' && `Multi-Laptop Users (${multiOwnerUsersCount} users • ${multiLaptopCount} laptops)`}
              {filterType === 'inactive' && 'Inactive (Not Checked Out)'}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {filterType === 'checkedout_other' && (
              <select
                value={otherCategoryFilter}
                onChange={(e) => setOtherCategoryFilter(e.target.value)}
                className="py-1.5 px-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#006EB5] text-slate-700"
              >
                <option value="all">All Categories ({otherCheckedOutItems.length})</option>
                {otherCategories.map(([cat, cnt]) => (
                  <option key={cat} value={cat}>
                    {cat} ({cnt})
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search in table..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#006EB5] focus:bg-white w-full sm:w-64"
              />
            </div>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white border border-[#006EB5] text-xs font-semibold rounded-xl shadow-xs transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV ({filterType === 'checkedout_other' ? filteredOtherItems.length : sorted.length})</span>
            </button>
          </div>
        </div>

        {/* Table View */}
        <div className="overflow-x-auto">
          {filterType === 'checkedout_other' ? (
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="bg-slate-50/80 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100 select-none">
                <tr>
                  <th onClick={() => toggleSort('id')} className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900">
                    <div className="flex items-center space-x-1">
                      <span>Asset Tag</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>
                  <th onClick={() => toggleSort('asset_description')} className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900">
                    <div className="flex items-center space-x-1">
                      <span>Asset Model</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>
                  <th className="py-3.5 px-4 sm:px-6">Category</th>
                  <th onClick={() => toggleSort('serial_number')} className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900">
                    <div className="flex items-center space-x-1">
                      <span>Serial Number</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>
                  <th onClick={() => toggleSort('employee_name')} className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900">
                    <div className="flex items-center space-x-1">
                      <span>Custodian / Owner</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingOther ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      Loading checked-out assets...
                    </td>
                  </tr>
                ) : filteredOtherItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      No assets match the current filter or search criteria.
                    </td>
                  </tr>
                ) : (
                  filteredOtherItems.map((item) => (
                    <tr key={item.id} className="hover:bg-sky-50/40 transition-colors group">
                      <td className="py-3.5 px-4 sm:px-6 font-semibold">
                        <Link href={`/asset/${encodeURIComponent(item.id)}`} className="text-[#006EB5] group-hover:underline">
                          {item.id}
                        </Link>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                        <Link href={`/asset/${encodeURIComponent(item.id)}`} className="block">
                          {item.asset_description}
                        </Link>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-50 text-[#006EB5] border border-sky-200">
                          {item.category}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 font-mono text-xs text-slate-500">
                        {item.serial_number ? (
                          <Link href={`/asset/serial/${encodeURIComponent(item.serial_number)}`} className="hover:underline">
                            {item.serial_number}
                          </Link>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs">
                        {item.employee_name ? (
                          <Link
                            href={`/employee/${encodeURIComponent(item.employee_name)}`}
                            className="font-medium text-slate-900 hover:text-[#006EB5]"
                          >
                            {item.employee_name}
                          </Link>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50/80 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100 select-none">
              <tr>
                <th 
                  onClick={() => toggleSort('id')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Asset Tag</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('asset_description')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Asset Model</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('serial_number')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Serial Number</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('department_code')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Department</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('purchase_date')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Purchase Date</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('location')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Location</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th 
                  onClick={() => toggleSort('employee_name')} 
                  className="py-3.5 px-4 sm:px-6 cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center space-x-1">
                    <span>Custodian / Owner</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="py-3.5 px-4 sm:px-6">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Loading inventory records...
                  </td>
                </tr>
              ) : sorted.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No computers match the current filter or search criteria.
                  </td>
                </tr>
              ) : (
                sorted.map((item) => {
                  const expired = isExpired(item.purchase_date);
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-sky-50/40 transition-colors group cursor-pointer"
                    >
                      <td className="py-3.5 px-4 sm:px-6 font-semibold">
                        <Link
                          href={`/asset/${item.id}`}
                          className="text-[#006EB5] group-hover:underline flex items-center space-x-1"
                        >
                          <span>{item.id}</span>
                        </Link>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                        <Link href={`/asset/${item.id}`} className="block">
                          {item.asset_description}
                        </Link>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 font-mono text-xs text-slate-500">
                        <Link href={`/asset/serial/${item.serial_number}`} className="hover:underline">
                          {item.serial_number}
                        </Link>
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-600">
                        {item.department_code && item.department_code.trim() ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                            {item.department_code.trim()}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-600 whitespace-nowrap">
                        {new Date(item.purchase_date).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric'
                        })}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-700">
                        {item.location}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 text-xs">
                        {item.employee_name ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Link
                              href={`/employee/${encodeURIComponent(formatPersonName(item.employee_name))}`}
                              className="font-medium text-slate-900 hover:text-[#006EB5]"
                            >
                              {formatPersonName(item.employee_name)}
                            </Link>
                            {item.is_checked_out === 'T' &&
                              (ownerLaptopCounts.get(formatPersonName(item.employee_name).toLowerCase()) || 0) > 1 && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  ×{ownerLaptopCounts.get(formatPersonName(item.employee_name).toLowerCase())}
                                </span>
                              )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">None (In Storage)</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 sm:px-6 whitespace-nowrap">
                        {expired ? (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertCircle className="w-3 h-3" />
                            <span>Expired</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Active</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto px-4 py-16 text-center text-slate-500 text-sm">Loading reports...</div>}>
      <ReportsContent />
    </Suspense>
  );
}
