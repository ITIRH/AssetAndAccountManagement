'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { 
  ArrowLeft, 
  History, 
  Laptop, 
  AlertCircle,
  Hash
} from 'lucide-react';
import AssetCard from '@/components/AssetCard';
import TransactionTable from '@/components/TransactionTable';
import OmniSearch from '@/components/OmniSearch';
import { AssetTransaction } from '@/lib/types';
import { saveRecentItem } from '@/lib/recentHistory';
import { formatPersonName } from '@/lib/format';

export default function SerialDetailPage({ params }: { params: Promise<{ serial: string }> }) {
  const resolvedParams = use(params);
  const serial = (() => {
    try {
      return decodeURIComponent(resolvedParams.serial);
    } catch {
      return resolvedParams.serial;
    }
  })();

  const [history, setHistory] = useState<AssetTransaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    async function fetchSerialAsset() {
      setLoading(true);
      try {
        const res = await fetch(`/api/serialassetHistory/${encodeURIComponent(serial)}`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        if (res.ok) {
          const data: AssetTransaction[] = await res.json();
          if (controller.signal.aborted) return;
          setHistory(data);
          if (data && data.length > 0) {
            const base = data[0];
            const sorted = [...data].sort((a, b) => new Date(b.trans_date).getTime() - new Date(a.trans_date).getTime());
            const latestLoc = sorted.find(t => t.code && t.code.trim())?.code;
            let custodian: string | undefined;
            for (const t of sorted) {
              const desc = (t.trans_description || '').toLowerCase().trim();
              if (desc.includes('check-in') || desc.includes('check in') || desc.includes('checkin') || desc.includes('return') || desc.includes('dispose')) {
                custodian = 'In IT Storage';
                break;
              }
              if (desc.includes('check-out') || desc.includes('check out') || desc.includes('checkout') || t.first_name || t.last_name) {
                if (t.first_name || t.last_name) {
                  custodian = formatPersonName(`${t.first_name || ''} ${t.last_name || ''}`.trim());
                  break;
                }
              }
            }

            saveRecentItem({
              id: serial,
              type: 'serial',
              title: base.asset_description || `Serial: ${serial}`,
              subtitle: `Tag: ${base.asset_tag || 'N/A'} • SN: ${serial}`,
              tag: base.asset_tag,
              serial: serial,
              custodian: custodian || 'In IT Storage',
              department: base.department || undefined,
              purchase_date: base.purchase_date || undefined,
              location: latestLoc || '10.04',
              url: `/asset/serial/${encodeURIComponent(serial)}`
            });
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load serial details:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    fetchSerialAsset();

    return () => controller.abort();
  }, [serial]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Bar Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <Link
          href="/"
          className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Overview</span>
        </Link>

        <div className="w-full sm:w-80">
          <OmniSearch size="medium" placeholder="Search other asset/serial..." />
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center">
          <div className="w-8 h-8 border-3 border-[#006EB5] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-sm text-slate-500 font-medium">Scanning serial number #{serial}...</p>
        </div>
      ) : history.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <AlertCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900">Serial Record Not Found</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
            No equipment or transaction history exists for Serial Number &quot;{serial}&quot;.
          </p>
          <div className="mt-6">
            <Link
              href="/"
              className="px-4 py-2 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl inline-block"
            >
              Search Another Asset
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-8 animate-in fade-in duration-200">
          {/* Main Asset Overview Card */}
          <AssetCard data={history} />

          {/* Transaction Audit Trail */}
          <TransactionTable transactions={history} />
        </div>
      )}
    </div>
  );
}
