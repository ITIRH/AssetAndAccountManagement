'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { 
  ArrowLeft, 
  User, 
  Laptop, 
  Package, 
  History, 
  Printer, 
  Plus, 
  X, 
  Tag, 
  Hash, 
  Calendar,
  AlertCircle,
  FileCheck,
  MapPin
} from 'lucide-react';
import { EmployeeCombinedData } from '@/lib/types';
import { formatPersonName } from '@/lib/format';
import { saveRecentItem } from '@/lib/recentHistory';
import OmniSearch from '@/components/OmniSearch';
import HandoverPrintForm from '@/components/HandoverPrintForm';

export default function EmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const id = (() => {
    try {
      return decodeURIComponent(resolvedParams.id);
    } catch {
      return resolvedParams.id;
    }
  })();

  const [combinedData, setCombinedData] = useState<EmployeeCombinedData[]>([]);
  const [loading, setLoading] = useState(true);
  const [printTargetId, setPrintTargetId] = useState<string | null>(null);
  const selectedIds = id.split(',').map(s => s.trim()).filter(Boolean);
  const selectedIdsKey = selectedIds.join(',');

  useEffect(() => {
    if (!selectedIdsKey) {
      setCombinedData([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    async function loadData() {
      setLoading(true);
      try {
        const res = await fetch(`/api/combinedData/${encodeURIComponent(selectedIdsKey)}`, {
          signal: controller.signal,
          cache: 'no-store'
        });
        if (res.ok) {
          const data: EmployeeCombinedData[] = await res.json();
          if (controller.signal.aborted) return;
          setCombinedData(data);
          if (data && data.length > 0) {
            const firstEmp = data[0];
            const dept = firstEmp.possession?.[0]?.department || firstEmp.transactions?.[0]?.department;
            saveRecentItem({
              id: firstEmp.employee_id,
              type: 'employee',
              title: firstEmp.employee_name,
              subtitle: `Staff Member • ID: ${firstEmp.employee_id}`,
              custodian: firstEmp.employee_name,
              department: dept || undefined,
              url: `/employee/${encodeURIComponent(firstEmp.employee_id)}`
            });
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.error('Failed to load employee data:', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }
    loadData();

    return () => controller.abort();
  }, [selectedIdsKey]);

  const handlePrintHandover = (specificEmployeeId?: string) => {
    const targets = specificEmployeeId
      ? combinedData.filter(e => e.employee_id === specificEmployeeId)
      : combinedData;
    if (targets.length === 0) return;

    setPrintTargetId(specificEmployeeId || null);

    const prevTitle = document.title;
    if (targets.length === 1) {
      const cleanName = (formatPersonName(targets[0].employee_name) || targets[0].employee_id)
        .replace(/[^a-zA-Z0-9\s_-]/g, '')
        .trim()
        .replace(/\s+/g, '_');
      document.title = cleanName || 'Equipment_Loan_Agreement_Form';
    } else {
      document.title = 'Equipment_Loan_Agreement_Forms';
    }

    const restore = () => {
      document.title = prevTitle;
      setPrintTargetId(null);
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);

    // Let React commit printTargetId before opening the print dialog
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  const employeesToPrint = printTargetId
    ? combinedData.filter(e => e.employee_id === printTargetId)
    : combinedData;

  return (
    <>
    <HandoverPrintForm employees={employeesToPrint} />
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6 print:hidden">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 print:hidden">
        <Link
          href="/"
          className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Overview</span>
        </Link>

        <div className="w-full sm:w-80">
          <OmniSearch size="medium" placeholder="Search staff, asset tag, or serial..." />
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center">
          <div className="w-8 h-8 border-3 border-[#006EB5] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
          <p className="text-sm text-slate-500 font-medium">Loading...</p>
        </div>
      ) : combinedData.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <AlertCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-slate-900">No Staff Data Found</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
            No equipment or transaction logs found for the selected employee ID(s).
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {combinedData.map((emp) => (
            <div
              key={emp.employee_id}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden"
            >
              {/* Employee Header */}
              <div className="p-6 sm:p-8 bg-gradient-to-r from-slate-50 to-sky-50/50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center space-x-4">
                  <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-[#006EB5] font-bold text-lg">
                    <User className="w-7 h-7" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                      {formatPersonName(emp.employee_name) || 'Staff Member'}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Employee ID: <span className="font-semibold text-slate-700">{emp.employee_id}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  <div className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
                    Current Items: <span className="text-[#006EB5] font-bold">{emp.possession.length}</span>
                  </div>
                  <div className="px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs">
                    Historical Logs: <span className="text-purple-600 font-bold">{emp.transactions.length}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePrintHandover(emp.employee_id)}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl shadow-2xs transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Handover Form</span>
                  </button>
                </div>
              </div>

              {/* Current Possessions Section */}
              <div className="p-6 sm:p-8">
                <div className="flex items-center space-x-2 mb-4">
                  <Package className="w-5 h-5 text-[#006EB5]" />
                  <h3 className="text-lg font-bold text-slate-900">Current Possessions</h3>
                </div>

                {emp.possession.length === 0 ? (
                  <div className="p-6 bg-slate-50 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                    No active assets currently checked out to this employee.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">Device Description / Model</th>
                          <th className="py-3 px-4">Asset Tag</th>
                          <th className="py-3 px-4">Serial Number</th>
                          <th className="py-3 px-4">Department</th>
                          <th className="py-3 px-4">Current Location</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {emp.possession.map((pos, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/60">
                            <td className="py-3.5 px-4 text-slate-900 flex items-center space-x-2">
                              <Laptop className="w-4 h-4 text-slate-400 shrink-0" />
                              <span className="font-semibold">{pos.item_number || '—'}</span>
                            </td>
                            <td className="py-3.5 px-4">
                              <Link
                                href={`/asset/${pos.asset_tag}`}
                                className="text-[#006EB5] hover:underline font-semibold"
                              >
                                {pos.asset_tag}
                              </Link>
                            </td>
                            <td className="py-3.5 px-4 font-mono text-xs text-slate-500">
                              <Link
                                href={`/asset/serial/${pos.serial_number}`}
                                className="hover:underline"
                              >
                                {pos.serial_number || '—'}
                              </Link>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600">
                              {pos.department ? (
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                                  {pos.department}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-700">
                              <span className="inline-flex items-center space-x-1.5 font-medium">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{pos.location || '—'}</span>
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <Link
                                href={`/asset/${pos.asset_tag}`}
                                className="text-xs font-semibold text-[#006EB5] hover:underline"
                              >
                                View History &rarr;
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Transaction History Section */}
              <div className="px-6 pb-6 sm:px-8 sm:pb-8">
                <div className="flex items-center space-x-2 mb-4">
                  <History className="w-5 h-5 text-purple-600" />
                  <h3 className="text-lg font-bold text-slate-900">Historical Check-In / Check-Out Log</h3>
                </div>

                {emp.transactions.length === 0 ? (
                  <div className="p-6 bg-slate-50 rounded-xl border border-slate-200 text-center text-xs text-slate-500">
                    No historical handover records logged for this employee.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-4">Asset Tag</th>
                          <th className="py-3 px-4">Device Description</th>
                          <th className="py-3 px-4">Department</th>
                          <th className="py-3 px-4">Checked In Date</th>
                          <th className="py-3 px-4">Checked Out Date</th>
                          <th className="py-3 px-4">Serial Number</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {emp.transactions.map((tr, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/60">
                            <td className="py-3 px-4 font-semibold">
                              <Link href={`/asset/${tr.asset_tag}`} className="text-[#006EB5] hover:underline">
                                {tr.asset_tag}
                              </Link>
                            </td>
                            <td className="py-3 px-4 text-slate-900 font-medium min-w-[140px]">
                              {tr.asset_description || '—'}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {tr.department ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700">
                                  {tr.department}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600">{tr.checkin}</td>
                            <td className="py-3 px-4 text-slate-600">{tr.checkout}</td>
                            <td className="py-3 px-4 font-mono text-slate-500">{tr.serial_number || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    </>
  );
}
