'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  Search, 
  User, 
  Tag, 
  Hash, 
  Laptop, 
  ArrowRight, 
  ExternalLink, 
  ChevronRight,
  Filter,
  AlertCircle
} from 'lucide-react';
import OmniSearch from '@/components/OmniSearch';
import { SearchResultItem } from '@/lib/types';

function SearchResultsContent() {
  const searchParams = useSearchParams();
  const q = searchParams.get('q') || '';
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'employee' | 'asset' | 'serial'>('all');

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    async function doSearch() {
      setLoading(true);
      try {
        const res = await fetch(`/api/unifiedSearch?q=${encodeURIComponent(q.trim())}&limit=200`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        if (res.ok) {
          const data = await res.json();
          setResults(data.results || []);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Search failed:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    doSearch();

    return () => controller.abort();
  }, [q]);

  const filtered = activeTab === 'all'
    ? results
    : results.filter(r => {
        if (activeTab === 'employee') return r.type === 'employee';
        if (activeTab === 'asset') return r.type === 'asset' || r.type === 'model';
        if (activeTab === 'serial') return r.type === 'serial';
        return true;
      });

  const employeeCount = results.filter(r => r.type === 'employee').length;
  const assetCount = results.filter(r => r.type === 'asset' || r.type === 'model').length;
  const serialCount = results.filter(r => r.type === 'serial').length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Search Header */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200/90 shadow-2xs">
        <h1 className="text-xl font-bold text-slate-900 mb-1">Asset & Staff Search</h1>
        <p className="text-xs text-slate-500 mb-4">
          Search by staff name, asset tag, or serial number
        </p>
        <OmniSearch defaultValue={q} />
      </div>

      {/* Tabs & Stats */}
      {q && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center space-x-1 overflow-x-auto text-xs font-semibold">
            {[
              { id: 'all', label: `All (${results.length})` },
              { id: 'employee', label: `Employees (${employeeCount})` },
              { id: 'asset', label: `Assets (${assetCount})` },
              { id: 'serial', label: `Serials (${serialCount})` },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3.5 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[#006EB5] text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-500">
            {loading ? 'Searching database...' : `Found ${filtered.length} matching item${filtered.length === 1 ? '' : 's'}`}
          </span>
        </div>
      )}

      {/* Results grid / list */}
      {loading ? (
        <div className="py-16 text-center">
          <div className="w-8 h-8 border-3 border-[#006EB5] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-sm text-slate-500 font-medium">Scanning assets & records...</p>
        </div>
      ) : q && filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">No matching records found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            We couldn&apos;t find any assets, employees, or serials matching &quot;{q}&quot;. Check the spelling or try another keyword.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <Link
              key={`${item.type}-${item.id}`}
              href={item.url}
              className="group p-5 bg-white hover:bg-slate-50/70 rounded-2xl border border-slate-200 hover:border-[#006EB5]/50 shadow-2xs transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center space-x-2">
                    {item.type === 'employee' && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1">
                        <User className="w-3 h-3" />
                        <span>Staff Member</span>
                      </span>
                    )}
                    {item.type === 'asset' && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 flex items-center space-x-1">
                        <Tag className="w-3 h-3" />
                        <span>Asset Tag</span>
                      </span>
                    )}
                    {item.type === 'serial' && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200 flex items-center space-x-1">
                        <Hash className="w-3 h-3" />
                        <span>Serial Number</span>
                      </span>
                    )}
                    {item.type === 'model' && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200 flex items-center space-x-1">
                        <Laptop className="w-3 h-3" />
                        <span>Equipment Model</span>
                      </span>
                    )}
                  </div>

                  {item.status && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      item.status === 'Active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {item.status}
                    </span>
                  )}
                </div>

                <h3 className="text-base font-bold text-slate-900 group-hover:text-[#006EB5] transition-colors">
                  {item.title}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {item.subtitle}
                </p>

                {(item.owner || item.department || item.location) && (
                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-3 text-xs text-slate-600">
                    {item.owner && (
                      <div>
                        <span className="text-slate-400">Custodian: </span>
                        <span className="font-medium text-slate-700">{item.owner}</span>
                      </div>
                    )}
                    {item.department && (
                      <div>
                        <span className="text-slate-400">Department: </span>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700">
                          {item.department}
                        </span>
                      </div>
                    )}
                    {item.location && (
                      <div>
                        <span className="text-slate-400">Location: </span>
                        <span className="font-medium text-slate-700">{item.location}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-end text-xs font-semibold text-[#006EB5] group-hover:translate-x-0.5 transition-transform">
                <span>View Full Record</span>
                <ChevronRight className="w-4 h-4 ml-0.5" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-slate-500">Loading search...</div>}>
      <SearchResultsContent />
    </Suspense>
  );
}
