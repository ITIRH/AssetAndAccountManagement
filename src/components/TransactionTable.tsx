'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { 
  ArrowUpDown, 
  Calendar, 
  MapPin, 
  User, 
  CheckCircle2, 
  ArrowRightLeft, 
  History, 
  Search,
  Filter
} from 'lucide-react';
import { AssetTransaction } from '@/lib/types';
import { formatPersonName } from '@/lib/format';

interface TransactionTableProps {
  transactions: AssetTransaction[];
}

export default function TransactionTable({ transactions }: TransactionTableProps) {
  const [filterQuery, setFilterQuery] = useState('');
  const [sortAsc, setSortAsc] = useState(false);

  if (!transactions || transactions.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
        <History className="w-10 h-10 text-slate-300 mx-auto mb-2" />
        <h3 className="text-base font-semibold text-slate-900">No Transaction Records Found</h3>
        <p className="text-xs text-slate-400 mt-1">
          No movements, check-outs, or check-ins have been logged for this asset yet.
        </p>
      </div>
    );
  }

  const filtered = transactions.filter(t => {
    const q = filterQuery.toLowerCase();
    const typeMatches = t.trans_description.toLowerCase().includes(q);
    const nameMatches = `${t.first_name || ''} ${t.last_name || ''}`.toLowerCase().includes(q);
    const locMatches = (t.code || '').toLowerCase().includes(q);
    const userMatches = (t.updated_by || '').toLowerCase().includes(q);
    return typeMatches || nameMatches || locMatches || userMatches;
  });

  const sorted = [...filtered].sort((a, b) => {
    const timeA = new Date(a.trans_date).getTime();
    const timeB = new Date(b.trans_date).getTime();
    return sortAsc ? timeA - timeB : timeB - timeA;
  });

  const getActionBadge = (desc: string) => {
    const d = desc.toLowerCase();
    if (d.includes('check-out') || d.includes('checkout')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
          <ArrowRightLeft className="w-3 h-3" />
          <span>{desc}</span>
        </span>
      );
    }
    if (d.includes('check-in') || d.includes('checkin') || d.includes('return')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="w-3 h-3" />
          <span>{desc}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
        <span>{desc}</span>
      </span>
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
      {/* Header bar */}
      <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center space-x-2">
            <History className="w-5 h-5 text-[#006EB5]" />
            <span>Transaction History</span>
          </h3>
        </div>

        {/* Filter Input */}
        <div className="flex items-center space-x-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Filter transactions..."
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#006EB5] focus:bg-white w-48 sm:w-56"
            />
          </div>
          <button
            onClick={() => setSortAsc(!sortAsc)}
            className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-medium flex items-center space-x-1 transition-colors"
            title="Toggle Date Sort Order"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{sortAsc ? 'Oldest first' : 'Newest first'}</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-600">
          <thead className="bg-slate-50/70 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-100">
            <tr>
              <th className="py-3.5 px-4 sm:px-6">Transaction Type</th>
              <th className="py-3.5 px-4 sm:px-6">Date</th>
              <th className="py-3.5 px-4 sm:px-6">Custodian / Staff</th>
              <th className="py-3.5 px-4 sm:px-6">Department</th>
              <th className="py-3.5 px-4 sm:px-6">Location</th>
              <th className="py-3.5 px-4 sm:px-6">Updated By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-normal">
            {sorted.map((t, idx) => {
              const rawName = t.first_name || t.last_name 
                ? `${t.first_name || ''} ${t.last_name || ''}`.trim() 
                : null;
              const fullName = rawName ? formatPersonName(rawName) : null;

              return (
                <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-900">
                    {getActionBadge(t.trans_description)}
                  </td>
                  <td className="py-3.5 px-4 sm:px-6 whitespace-nowrap text-xs text-slate-600">
                    <div className="flex items-center space-x-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      <span>
                        {new Date(t.trans_date).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric'
                        })}
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 sm:px-6">
                    {fullName ? (
                      <Link 
                        href={`/employee/${encodeURIComponent(fullName)}`}
                        className="font-medium text-[#006EB5] hover:underline flex items-center space-x-1"
                      >
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>{fullName}</span>
                      </Link>
                    ) : (
                      <span className="text-slate-400 italic">None (In IT Storage)</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-600">
                    {t.department ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                        {t.department}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-700">
                    <span className="inline-flex items-center space-x-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>{t.code || '10.04'}</span>
                    </span>
                  </td>
                  <td className="py-3.5 px-4 sm:px-6 text-xs text-slate-500">
                    {t.updated_by || 'System Admin'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
