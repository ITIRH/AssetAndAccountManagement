'use client';

import React, { useState } from 'react';
import { 
  Laptop, 
  Monitor, 
  Server, 
  Smartphone, 
  Tablet, 
  Printer, 
  Video, 
  Router, 
  Car, 
  Tv, 
  Box, 
  Calendar, 
  Clock, 
  ShieldCheck, 
  AlertTriangle, 
  Copy, 
  Check, 
  MapPin, 
  FileText,
  User,
  Building2
} from 'lucide-react';
import { AssetTransaction } from '@/lib/types';
import { formatPersonName } from '@/lib/format';

interface AssetCardProps {
  data: AssetTransaction[];
}

export default function AssetCard({ data }: AssetCardProps) {
  const [copiedTag, setCopiedTag] = useState(false);
  const [copiedSerial, setCopiedSerial] = useState(false);

  if (!data || data.length === 0) return null;

  // Primary hardware metadata from base asset record
  const baseItem = data[0];
  const {
    asset_description,
    description,
    asset_tag,
    serial_number,
    purchase_date,
    department,
    note_text
  } = baseItem;

  // Sort transactions by date descending (latest first)
  const sortedTransactions = [...data].sort((a, b) => {
    const timeA = a.trans_date ? new Date(a.trans_date).getTime() : 0;
    const timeB = b.trans_date ? new Date(b.trans_date).getTime() : 0;
    return timeB - timeA;
  });

  // Latest assigned location from the most recent transaction with a valid location code
  const latestLocationTx = sortedTransactions.find(t => t.code && t.code.trim().length > 0);
  const assignedLocation = latestLocationTx?.code?.trim() || baseItem.code || 'Room 10.04 (IT)';

  // Find latest custodian based on transaction timeline:
  // From newest to oldest:
  // If the latest status event is Check In / Return / Dispose, asset is currently in storage.
  // Otherwise, find the latest transaction that contains custodian name.
  let latestCustodian = 'In IT Storage';
  for (const tx of sortedTransactions) {
    const desc = (tx.trans_description || '').toLowerCase().trim();
    if (desc.includes('check-in') || desc.includes('check in') || desc.includes('checkin') || desc.includes('return') || desc.includes('dispose')) {
      latestCustodian = 'In IT Storage';
      break;
    }
    if (desc.includes('check-out') || desc.includes('check out') || desc.includes('checkout') || tx.first_name || tx.last_name) {
      if (tx.first_name || tx.last_name) {
        const formatted = formatPersonName(`${tx.first_name || ''} ${tx.last_name || ''}`.trim());
        if (formatted) {
          latestCustodian = formatted;
          break;
        }
      }
    }
  }

  const isCurrentlyInStorage = latestCustodian === 'In IT Storage';
  const lastOfficeTx = sortedTransactions.find(t => 
    t.code && 
    t.code.trim().length > 0 && 
    !t.code.toLowerCase().includes('10.04') && 
    !t.code.toLowerCase().includes('storage') &&
    !t.code.toLowerCase().includes('dispose')
  );

  // Determine if expired (> 4 years)
  const isExpired = () => {
    if (!purchase_date) return false;
    const purchaseDateObj = new Date(purchase_date);
    const fourYearsAgo = new Date();
    fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
    return purchaseDateObj < fourYearsAgo;
  };

  const getAgeYears = () => {
    if (!purchase_date) return null;
    const diffMs = Date.now() - new Date(purchase_date).getTime();
    const years = (diffMs / (1000 * 60 * 60 * 24 * 365.25)).toFixed(1);
    return years;
  };

  const getCategoryIcon = (cat?: string | null) => {
    const c = cat?.toLowerCase() || '';
    if (c.includes('laptop')) return <Laptop className="w-10 h-10 text-[#006EB5]" />;
    if (c.includes('desktop') || c.includes('pc')) return <Monitor className="w-10 h-10 text-indigo-600" />;
    if (c.includes('server')) return <Server className="w-10 h-10 text-emerald-600" />;
    if (c.includes('phone')) return <Smartphone className="w-10 h-10 text-purple-600" />;
    if (c.includes('tablet')) return <Tablet className="w-10 h-10 text-cyan-600" />;
    if (c.includes('printer')) return <Printer className="w-10 h-10 text-amber-600" />;
    if (c.includes('video') || c.includes('conference')) return <Video className="w-10 h-10 text-rose-600" />;
    if (c.includes('network') || c.includes('router')) return <Router className="w-10 h-10 text-teal-600" />;
    if (c.includes('vehicle')) return <Car className="w-10 h-10 text-orange-600" />;
    if (c.includes('tv')) return <Tv className="w-10 h-10 text-sky-600" />;
    return <Box className="w-10 h-10 text-slate-600" />;
  };

  const copyToClipboard = async (text: string, type: 'tag' | 'serial') => {
    const value = text ?? '';
    if (!value) return;

    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(textarea);
    }

    if (!copied) return;

    if (type === 'tag') {
      setCopiedTag(true);
      setTimeout(() => setCopiedTag(false), 2000);
    } else {
      setCopiedSerial(true);
      setTimeout(() => setCopiedSerial(false), 2000);
    }
  };

  const expired = isExpired();
  const age = getAgeYears();

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden mb-8">
      {/* Top Banner */}
      <div className="p-6 sm:p-8 bg-gradient-to-r from-slate-50 to-sky-50/40 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center space-x-4">
          <div className="p-4 bg-white rounded-2xl shadow-xs border border-slate-200/70 shrink-0">
            {getCategoryIcon(description)}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-100/70 text-[#006EB5] border border-sky-200">
                {description || 'Hardware Asset'}
              </span>
              {department && department.trim() && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                  {department.trim()}
                </span>
              )}
              {expired ? (
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>&gt; 4 yrs ({age} yrs)</span>
                </span>
              ) : (
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Active ({age} yrs)</span>
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {asset_description || 'Asset Details'}
            </h1>
          </div>
        </div>

        {/* Quick action badges */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={() => copyToClipboard(asset_tag, 'tag')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 rounded-lg text-xs font-medium shadow-2xs transition-colors"
          >
            {copiedTag ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>Tag: {asset_tag}</span>
          </button>
          <button
            onClick={() => copyToClipboard(serial_number, 'serial')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 rounded-lg text-xs font-medium shadow-2xs transition-colors"
          >
            {copiedSerial ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>SN: {serial_number}</span>
          </button>
        </div>
      </div>

      {/* Grid Specs */}
      <div className="p-6 sm:p-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 sm:gap-6">
        <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-100">
          <div className="flex items-center space-x-2 text-slate-400 text-xs font-medium mb-1">
            <Building2 className="w-4 h-4 text-slate-500" />
            <span>Department</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {department && department.trim() ? department.trim() : '—'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-100">
          <div className="flex items-center space-x-2 text-slate-400 text-xs font-medium mb-1">
            <Calendar className="w-4 h-4 text-slate-500" />
            <span>Purchase Date</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {purchase_date ? new Date(purchase_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : 'Unknown'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-100">
          <div className="flex items-center space-x-2 text-slate-400 text-xs font-medium mb-1">
            <MapPin className="w-4 h-4 text-slate-500" />
            <span>Assigned Location</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {assignedLocation}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {isCurrentlyInStorage && lastOfficeTx ? (
              <span>Last Office Place: <strong className="text-slate-700 font-semibold">{lastOfficeTx.code}</strong></span>
            ) : latestLocationTx?.trans_date ? (
              <>Updated {new Date(latestLocationTx.trans_date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</>
            ) : (
              'Office / Storage Site'
            )}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-100">
          <div className="flex items-center space-x-2 text-slate-400 text-xs font-medium mb-1">
            <User className="w-4 h-4 text-slate-500" />
            <span>Latest Custodian</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {latestCustodian}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {isCurrentlyInStorage && lastOfficeTx?.first_name ? (
              <span>Previous: <span className="text-slate-700 font-medium">{formatPersonName(`${lastOfficeTx.first_name || ''} ${lastOfficeTx.last_name || ''}`.trim())}</span></span>
            ) : isCurrentlyInStorage ? (
              'Available in storage'
            ) : (
              'Current staff holder'
            )}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-100">
          <div className="flex items-center space-x-2 text-slate-400 text-xs font-medium mb-1">
            <Clock className="w-4 h-4 text-slate-500" />
            <span>Hardware Age</span>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            {age ? `${age} years` : 'N/A'}
          </p>
        </div>
      </div>

      {/* Notes Section */}
      <div className="px-6 pb-6 sm:px-8 sm:pb-8">
        <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200/60 flex items-start space-x-3">
          <FileText className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber-800">Notes</h4>
            <p className="text-sm text-amber-950 mt-1 whitespace-pre-line">
              {note_text || 'No notes.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
