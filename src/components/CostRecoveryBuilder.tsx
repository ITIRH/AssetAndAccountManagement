'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Upload,
  FileSpreadsheet,
  Download,
  RefreshCw,
  Plus,
  Trash2,
  CopyPlus,
  Search,
  CheckCircle2,
  AlertTriangle,
  Info,
  X,
  Sparkles,
  DollarSign,
  Database,
  UserPlus,
  RotateCcw,
  EyeOff,
  Eye,
  ShieldCheck,
  GitFork,
  Wrench,
} from 'lucide-react';
import type { ApamaMailboxRecord } from '@/lib/apamaMailboxes';
import {
  type EditableCostRecoveryRow,
  type FinanceDatasetSummary,
  type NewcomerDatasetSummary,
  type CoaSource,
  EMPTY_COA,
  DEFAULT_NEWCOMER_MAX_AGE_MONTHS,
  SERVICE_ACCOUNT_STATUS,
  parseUploadedTabularFile,
  summarizeFinanceFile,
  summarizeNewcomerFile,
  buildCostRecoveryList,
  serializeCostRecoveryCsv,
  isPayrollRecovery,
  isServiceMailbox,
  computeDefaultFee,
  hasAnyCoa,
  validateCostRecoveryRows,
  recalculateBatchFees,
  autoSplitGroupFees,
} from '@/lib/coaCostRecovery';
import { toast } from '@/components/ToastProvider';

interface CostRecoveryBuilderProps {
  apamaRecords: ApamaMailboxRecord[];
  unit: string;
}

type SourceFilter = 'all' | CoaSource;
type AuditFilter = 'all' | 'issues' | 'splits';

const DRAFT_STORAGE_KEY = 'wasp_mailboxes_cost_recovery_draft_v1';

const LICENSE_TYPE_SUGGESTIONS = [
  'ICT collaboration bundle - E5',
  'ICT collaboration bundle - E3',
  'ICT collaboration bundle - E5 - %50',
  'ICT collaboration bundle - E3 - %50',
  'Acrobat Pro',
  'Creative Cloud All Apps',
  'Microsoft Visio Subscription',
];

const STATUS_SUGGESTIONS = [
  'New Request',
  'Recovery Initiated',
  'Recovery Completed',
  'COA to be revised',
  'Recorded for Tracking',
  'Service Account',
];

const DEFAULT_FCR_STATUS = 'New Request';

interface SavedDraft {
  rows: EditableCostRecoveryRow[];
  billingPeriod: string;
  defaultStatus: string;
  e5Fee: string;
  e3Fee: string;
  newcomerMaxAgeMonths?: number;
  financeFileName?: string;
  newcomerFileName?: string;
  savedAt: string;
}

function getDefaultCurrentQuarter(): string {
  const now = new Date();
  const q = Math.floor(now.getMonth() / 3) + 1;
  return `${now.getFullYear()} Qtr ${q}`;
}

function loadSavedDraft(): SavedDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedDraft;
    if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export default function CostRecoveryBuilder({ apamaRecords, unit }: CostRecoveryBuilderProps) {
  const [initialDraft] = useState<SavedDraft | null>(() => loadSavedDraft());

  const [financeSummary, setFinanceSummary] = useState<FinanceDatasetSummary | null>(null);
  const [newcomerSummary, setNewcomerSummary] = useState<NewcomerDatasetSummary | null>(null);

  const [rows, setRows] = useState<EditableCostRecoveryRow[]>(() => initialDraft?.rows ?? []);
  const [billingPeriod, setBillingPeriod] = useState<string>(
    () => initialDraft?.billingPeriod || getDefaultCurrentQuarter()
  );
  const [defaultStatus, setDefaultStatus] = useState<string>(
    () => initialDraft?.defaultStatus || DEFAULT_FCR_STATUS
  );
  const [e5Fee, setE5Fee] = useState<string>(() => initialDraft?.e5Fee || '251.58');
  const [e3Fee, setE3Fee] = useState<string>(() => initialDraft?.e3Fee || '131.94');
  const [newcomerMaxAgeMonths, setNewcomerMaxAgeMonths] = useState<number>(
    () => initialDraft?.newcomerMaxAgeMonths ?? DEFAULT_NEWCOMER_MAX_AGE_MONTHS
  );

  const [pendingRebuild, setPendingRebuild] = useState(false);
  const [restoredFromDraft, setRestoredFromDraft] = useState<{
    savedAt: string;
    financeFileName?: string;
    newcomerFileName?: string;
  } | null>(() =>
    initialDraft
      ? {
          savedAt: initialDraft.savedAt,
          financeFileName: initialDraft.financeFileName,
          newcomerFileName: initialDraft.newcomerFileName,
        }
      : null
  );

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [auditFilter, setAuditFilter] = useState<AuditFilter>('all');
  const [hideServiceAccounts, setHideServiceAccounts] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dragTarget, setDragTarget] = useState<'finance' | 'newcomer' | null>(null);

  const financeInputRef = useRef<HTMLInputElement | null>(null);
  const newcomerInputRef = useRef<HTMLInputElement | null>(null);

  const nonPayrollCount = useMemo(
    () => apamaRecords.filter((r) => !isPayrollRecovery(r)).length,
    [apamaRecords]
  );

  // Persist edits to localStorage
  useEffect(() => {
    if (rows.length === 0) return;
    try {
      const payload: SavedDraft = {
        rows,
        billingPeriod,
        defaultStatus,
        e5Fee,
        e3Fee,
        newcomerMaxAgeMonths,
        financeFileName: financeSummary?.fileName || restoredFromDraft?.financeFileName,
        newcomerFileName: newcomerSummary?.fileName || restoredFromDraft?.newcomerFileName,
        savedAt: new Date().toISOString(),
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [rows, billingPeriod, defaultStatus, e5Fee, e3Fee, newcomerMaxAgeMonths, financeSummary, newcomerSummary, restoredFromDraft]);

  const hasManualEdits = useMemo(() => rows.some((r) => r.isEdited), [rows]);

  const runBuild = (
    nextFinance: FinanceDatasetSummary | null,
    nextNewcomer: NewcomerDatasetSummary | null,
    opts?: {
      billingPeriod?: string;
      defaultStatus?: string;
      e5Fee?: string;
      e3Fee?: string;
      newcomerMaxAgeMonths?: number;
    }
  ) => {
    if (apamaRecords.length === 0) {
      toast.error('No APAMA mailbox records are loaded yet. Please sync APAMA Mailboxes first.');
      return;
    }

    const effectiveOpts = {
      billingPeriod: opts?.billingPeriod ?? billingPeriod,
      defaultStatus: opts?.defaultStatus ?? defaultStatus,
      e5Fee: opts?.e5Fee ?? e5Fee,
      e3Fee: opts?.e3Fee ?? e3Fee,
      newcomerMaxAgeMonths: opts?.newcomerMaxAgeMonths ?? newcomerMaxAgeMonths,
    };

    const built = buildCostRecoveryList(
      apamaRecords,
      nextFinance?.rows ?? [],
      nextNewcomer?.rows ?? [],
      effectiveOpts
    );

    setRows(built);
    setPendingRebuild(false);
    setRestoredFromDraft(null);

    const fromFinance = built.filter((r) => r.coaSource === 'finance').length;
    const fromNewcomer = built.filter((r) => r.coaSource === 'newcomer').length;
    const missing = built.filter((r) => r.coaSource === 'missing').length;
    toast.success(
      `Generated ${built.length} non-payroll mailbox records: ${fromFinance} from Finance CR, ${fromNewcomer} from Newcomer, ${missing} missing COA.`
    );
  };

  const handleFileUpload = async (kind: 'finance' | 'newcomer', file: File) => {
    try {
      const parsed = await parseUploadedTabularFile(file);
      if (parsed.rows.length === 0) {
        toast.error(`The file "${file.name}" appears to be empty or has no readable data rows.`);
        return;
      }

      if (kind === 'finance') {
        const summary = summarizeFinanceFile(parsed);
        setFinanceSummary(summary);

        const nextPeriod = summary.suggestedNextBillingPeriod || billingPeriod;
        const nextE5 = summary.detectedE5Fee || e5Fee;
        const nextE3 = summary.detectedE3Fee || e3Fee;
        setBillingPeriod(nextPeriod);
        setE5Fee(nextE5);
        setE3Fee(nextE3);

        if (hasManualEdits) {
          setPendingRebuild(true);
          toast.info(
            `Loaded Finance Cost Recovery "${file.name}" (${summary.rowCount} rows). Rebuild to apply while keeping or replacing manual edits.`,
            {
              action: {
                label: 'Rebuild List',
                onClick: () =>
                  runBuild(summary, newcomerSummary, {
                    billingPeriod: nextPeriod,
                    defaultStatus,
                    e5Fee: nextE5,
                    e3Fee: nextE3,
                  }),
              },
            }
          );
        } else {
          runBuild(summary, newcomerSummary, {
            billingPeriod: nextPeriod,
            defaultStatus,
            e5Fee: nextE5,
            e3Fee: nextE3,
          });
        }
      } else {
        const summary = summarizeNewcomerFile(parsed);
        setNewcomerSummary(summary);

        if (hasManualEdits) {
          setPendingRebuild(true);
          toast.info(
            `Loaded Newcomer file "${file.name}" (${summary.rowCount} rows). Rebuild to apply.`,
            {
              action: {
                label: 'Rebuild List',
                onClick: () => runBuild(financeSummary, summary),
              },
            }
          );
        } else {
          runBuild(financeSummary, summary);
        }
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? `Failed to parse "${file.name}": ${err.message}` : `Failed to parse "${file.name}".`
      );
    }
  };

  const handleDrop = (kind: 'finance' | 'newcomer', e: React.DragEvent) => {
    e.preventDefault();
    setDragTarget(null);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFileUpload(kind, file);
    }
  };

  const updateRowField = (
    id: string,
    field: keyof EditableCostRecoveryRow,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const updated: EditableCostRecoveryRow = {
          ...row,
          [field]: value,
          isEdited: true,
        };
        // If user edits License Type and Total Fee matches previous default, keep user control
        // If user enters any COA field on a "missing" row, mark it as manual COA!
        if (updated.coaSource === 'missing' && hasAnyCoa(updated)) {
          updated.coaSource = 'manual';
          updated.sourceDetail = 'Manually entered';
        } else if (updated.coaSource === 'manual' && !hasAnyCoa(updated)) {
          updated.coaSource = 'missing';
          updated.sourceDetail = 'No COA found';
        }
        return updated;
      })
    );
  };

  const handleApplyBatchDefaults = () => {
    setRows((prev) => {
      const updatedMeta = prev.map((r) => ({
        ...r,
        billingPeriod,
        status: isServiceMailbox(r) ? SERVICE_ACCOUNT_STATUS : defaultStatus,
        isEdited: true,
      }));
      return recalculateBatchFees(updatedMeta, e5Fee, e3Fee);
    });
    toast.success(
      `Applied Billing Period "${billingPeriod}", Status "${defaultStatus}", and E5 (${e5Fee}) / E3 (${e3Fee}) fees to ${rows.length} rows.`
    );
  };

  const handleAutoSplitGroup = (groupKey: string) => {
    setRows((prev) => autoSplitGroupFees(prev, groupKey, e5Fee, e3Fee));
  };

  const handleFixSingleRowFee = (id: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextFee = computeDefaultFee(row.licenseType, e5Fee, e3Fee, 1);
        if (!nextFee) return row;
        return {
          ...row,
          totalFee: nextFee,
          feeRatio: 1,
          isEdited: true,
        };
      })
    );
  };

  const handleAddRow = () => {
    const newRow: EditableCostRecoveryRow = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      licenseType: 'ICT collaboration bundle - E3',
      totalFee: e3Fee,
      status: defaultStatus,
      billingPeriod,
      ...EMPTY_COA,
      notesFromFinance: '',
      fullName: 'Manual Entry',
      empType: '',
      costRecoveryType: 'Manual',
      apamaLicense: 'E3',
      coaSource: 'manual',
      sourceDetail: 'Added manually',
      sourceHint: '',
      isEdited: true,
    };
    setRows((prev) => [newRow, ...prev]);
  };

  const handleDuplicateRow = (id: string) => {
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === id);
      if (idx === -1) return prev;
      const orig = prev[idx];
      const copy: EditableCostRecoveryRow = {
        ...orig,
        id: `${orig.title || 'row'}-copy-${Date.now()}`,
        isEdited: true,
      };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const handleDeleteRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleClearAll = () => {
    setRows([]);
    setFinanceSummary(null);
    setNewcomerSummary(null);
    setRestoredFromDraft(null);
    setPendingRebuild(false);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {}
    toast.info('Draft cleared.');
  };

  const stats = useMemo(() => {
    let finance = 0;
    let newcomer = 0;
    let missing = 0;
    let manual = 0;
    let serviceCount = 0;
    let totalFeeSum = 0;

    for (const r of rows) {
      if (r.coaSource === 'finance') finance++;
      else if (r.coaSource === 'newcomer') newcomer++;
      else if (r.coaSource === 'missing') missing++;
      else if (r.coaSource === 'manual') manual++;

      if (r.empType.trim().toLowerCase() === 'service') serviceCount++;

      const fee = Number.parseFloat(r.totalFee);
      if (Number.isFinite(fee)) totalFeeSum += fee;
    }

    return {
      total: rows.length,
      finance,
      newcomer,
      missing,
      manual,
      serviceCount,
      totalFeeSum,
    };
  }, [rows]);

  const validation = useMemo(
    () => validateCostRecoveryRows(rows, e5Fee, e3Fee),
    [rows, e5Fee, e3Fee]
  );

  const issueRowIdSet = useMemo(() => new Set(validation.issueRowIds), [validation.issueRowIds]);
  const splitRowIdSet = useMemo(() => new Set(validation.splitRowIds), [validation.splitRowIds]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (sourceFilter !== 'all' && r.coaSource !== sourceFilter) return false;
      if (auditFilter === 'issues' && !issueRowIdSet.has(r.id)) return false;
      if (auditFilter === 'splits' && !splitRowIdSet.has(r.id)) return false;
      if (hideServiceAccounts && r.empType.trim().toLowerCase() === 'service') return false;
      if (q) {
        const hay = [
          r.title,
          r.fullName,
          r.licenseType,
          r.totalFee,
          r.status,
          r.billingPeriod,
          r.operatingUnit,
          r.fundCode,
          r.costCenter,
          r.agency,
          r.outputProject,
          r.taskNumber,
          r.responsibleParty,
          r.fundingSource,
          r.contractNumber,
          r.notesFromFinance,
          r.sourceDetail,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, sourceFilter, auditFilter, issueRowIdSet, splitRowIdSet, hideServiceAccounts, searchQuery]);

  const handleExportCsv = (exportList: EditableCostRecoveryRow[], suffix = '') => {
    if (exportList.length === 0) return;
    const csvContent = serializeCostRecoveryCsv(exportList);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const periodSlug = (billingPeriod || 'Export').replace(/[^A-Za-z0-9_-]+/g, '_');
    const unitSlug = (unit || 'CO_RSCTR').replace(/[^A-Za-z0-9_-]+/g, '_');
    link.download = `Finance_Cost_Recovery_${unitSlug}_${periodSlug}${suffix}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderSourceBadge = (row: EditableCostRecoveryRow) => {
    if (row.coaSource === 'finance') {
      return (
        <span
          title={`${row.sourceDetail}${row.sourceHint ? ` — ${row.sourceHint}` : ''}`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap"
        >
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>Finance CR</span>
        </span>
      );
    }
    if (row.coaSource === 'newcomer') {
      return (
        <span
          title={`${row.sourceDetail}${row.sourceHint ? ` — ${row.sourceHint}` : ''}`}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 text-[#006EB5] border border-sky-200 whitespace-nowrap"
        >
          <UserPlus className="w-3 h-3 shrink-0" />
          <span>Newcomer</span>
        </span>
      );
    }
    if (row.coaSource === 'manual') {
      return (
        <span
          title={row.sourceDetail}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap"
        >
          <Sparkles className="w-3 h-3 shrink-0" />
          <span>Manual</span>
        </span>
      );
    }
    return (
      <span
        title={`${row.sourceDetail}${row.sourceHint ? ` — ${row.sourceHint}` : ''}`}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap"
      >
        <AlertTriangle className="w-3 h-3 shrink-0" />
        <span>Missing COA</span>
      </span>
    );
  };

  const cellInputClass =
    'w-full px-2 py-1 text-[11px] bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-200 transition-colors';

  const isFiltered =
    sourceFilter !== 'all' || auditFilter !== 'all' || hideServiceAccounts || searchQuery.trim() !== '';

  return (
    <div className="space-y-5">
      {/* Shared datalist for License Type autocomplete */}
      <datalist id="fcr-license-types">
        {LICENSE_TYPE_SUGGESTIONS.map((opt) => (
          <option key={opt} value={opt} />
        ))}
      </datalist>

      {/* Upload Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Finance Cost Recovery Upload */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragTarget('finance');
          }}
          onDragLeave={() => setDragTarget((prev) => (prev === 'finance' ? null : prev))}
          onDrop={(e) => handleDrop('finance', e)}
          className={`p-4 rounded-2xl border-2 border-dashed transition-all ${
            dragTarget === 'finance'
              ? 'border-[#006EB5] bg-sky-50'
              : financeSummary
              ? 'border-emerald-300 bg-emerald-50/40'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <input
            ref={financeInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload('finance', f);
              e.target.value = '';
            }}
          />
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl border ${
                  financeSummary
                    ? 'bg-emerald-100/70 border-emerald-200 text-emerald-700'
                    : 'bg-sky-50 border-sky-200 text-[#006EB5]'
                }`}
              >
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">
                    1. Finance Cost Recovery Tracking
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-emerald-100 text-emerald-800">
                    Priority 1 (Latest COA)
                  </span>
                </div>
                {financeSummary ? (
                  <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800 truncate max-w-md" title={financeSummary.fileName}>
                      {financeSummary.fileName}
                    </p>
                    <p>
                      <strong>{financeSummary.rowCount}</strong> rows •{' '}
                      <strong>{financeSummary.uniqueEmailCount}</strong> unique emails
                      {financeSummary.latestBillingPeriod && (
                        <>
                          {' '}
                          • Latest: <strong>{financeSummary.latestBillingPeriod}</strong>
                        </>
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Upload the SharePoint Finance Cost Recovery Tracking CSV/Excel. If an email exists here with a COA, the most recent billing period&apos;s COA is used first.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => financeInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{financeSummary ? 'Replace' : 'Upload CSV'}</span>
              </button>
              {financeSummary && (
                <button
                  type="button"
                  onClick={() => {
                    setFinanceSummary(null);
                    if (!hasManualEdits && newcomerSummary) runBuild(null, newcomerSummary);
                  }}
                  title="Remove Finance file"
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Newcomer Registration Form Upload */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragTarget('newcomer');
          }}
          onDragLeave={() => setDragTarget((prev) => (prev === 'newcomer' ? null : prev))}
          onDrop={(e) => handleDrop('newcomer', e)}
          className={`p-4 rounded-2xl border-2 border-dashed transition-all ${
            dragTarget === 'newcomer'
              ? 'border-[#006EB5] bg-sky-50'
              : newcomerSummary
              ? 'border-sky-300 bg-sky-50/40'
              : 'border-slate-200 bg-white hover:border-slate-300'
          }`}
        >
          <input
            ref={newcomerInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileUpload('newcomer', f);
              e.target.value = '';
            }}
          />
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl border ${
                  newcomerSummary
                    ? 'bg-sky-100/70 border-sky-200 text-[#006EB5]'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">
                    2. Newcomer Registration Form
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-sky-100 text-[#006EB5]">
                    Priority 2 (Fallback • ≤ {newcomerMaxAgeMonths} mo)
                  </span>
                </div>
                {newcomerSummary ? (
                  <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                    <p className="font-semibold text-slate-800 truncate max-w-md" title={newcomerSummary.fileName}>
                      {newcomerSummary.fileName}
                    </p>
                    <p>
                      <strong>{newcomerSummary.rowCount}</strong> rows •{' '}
                      {newcomerSummary.hasDedicatedCoaColumns ? (
                        <span className="text-emerald-700 font-medium">
                          {newcomerSummary.detectedCoaColumns.length} COA columns detected
                        </span>
                      ) : (
                        <span className="text-amber-700 font-medium">
                          No dedicated COA columns — parsing comments
                        </span>
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Upload the Newcomer Registration Form CSV/Excel. Used automatically when an email is missing from Finance Cost Recovery or has an empty COA there (only records created within the last <strong>{newcomerMaxAgeMonths} months</strong> are used).
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => newcomerInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 hover:border-slate-300 text-xs font-semibold rounded-xl transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#006EB5]" />
                <span>{newcomerSummary ? 'Replace' : 'Upload CSV'}</span>
              </button>
              {newcomerSummary && (
                <button
                  type="button"
                  onClick={() => {
                    setNewcomerSummary(null);
                    if (!hasManualEdits && financeSummary) runBuild(financeSummary, null);
                  }}
                  title="Remove Newcomer file"
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Helpful info if Newcomer file lacks dedicated COA columns */}
      {newcomerSummary && !newcomerSummary.hasDedicatedCoaColumns && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-sky-50 border border-sky-200 text-sky-900 text-xs">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[#006EB5]" />
          <div>
            <strong>Note about Newcomer CSV columns:</strong> This Newcomer CSV does not contain dedicated COA columns (e.g. <em>Operating Unit</em>, <em>Fund Code</em>, <em>Output Project</em>), so COA values are automatically extracted from <code>Creators Comments</code> / <code>Comment</code> where available. If your SharePoint Newcomer list has separate COA columns in another view, exporting that view will automatically populate them as well.
          </div>
        </div>
      )}

      {/* Draft restored notice */}
      {restoredFromDraft && !financeSummary && !newcomerSummary && (
        <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 shrink-0 text-indigo-600" />
            <span>
              Restored your last editable draft ({rows.length} rows
              {restoredFromDraft.financeFileName ? ` • ${restoredFromDraft.financeFileName}` : ''}
              {restoredFromDraft.newcomerFileName ? ` • ${restoredFromDraft.newcomerFileName}` : ''}).
              Upload new CSVs above to rebuild.
            </span>
          </div>
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-semibold shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Clear Draft</span>
          </button>
        </div>
      )}

      {pendingRebuild && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
          <span>New file uploaded — rebuild the list to apply updated COA data.</span>
          <button
            type="button"
            onClick={() => runBuild(financeSummary, newcomerSummary)}
            className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Rebuild List</span>
          </button>
        </div>
      )}

      {/* Action CTA when no list generated yet */}
      {rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-sky-50 border border-sky-200 flex items-center justify-center text-[#006EB5]">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            Ready to build the Finance Cost Recovery COA list
          </h3>
          <p className="text-xs text-slate-500 max-w-xl mx-auto">
            Currently <strong>{nonPayrollCount}</strong> non-Payroll Recovery mailbox accounts are available from APAMA (out of {apamaRecords.length} total). Upload your <strong>Finance Cost Recovery Tracking</strong> CSV and <strong>Newcomer Registration Form</strong> CSV above to automatically resolve the latest COA for every non-Payroll account.
          </p>
          <div className="pt-2 flex items-center justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => runBuild(financeSummary, newcomerSummary)}
              disabled={nonPayrollCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate List ({nonPayrollCount} Non-Payroll Accounts)</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <button
              type="button"
              onClick={() => setSourceFilter('all')}
              className={`p-3.5 rounded-2xl border text-left transition-all ${
                sourceFilter === 'all'
                  ? 'bg-sky-50 border-[#006EB5] ring-2 ring-sky-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Non-Payroll Rows</span>
                <FileSpreadsheet className="w-4 h-4 text-[#006EB5]" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-1.5">{stats.total}</p>
            </button>

            <button
              type="button"
              onClick={() => setSourceFilter(sourceFilter === 'finance' ? 'all' : 'finance')}
              className={`p-3.5 rounded-2xl border text-left transition-all ${
                sourceFilter === 'finance'
                  ? 'bg-emerald-50 border-emerald-500 ring-2 ring-emerald-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                <span>From Finance CR</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-1.5">{stats.finance}</p>
            </button>

            <button
              type="button"
              onClick={() => setSourceFilter(sourceFilter === 'newcomer' ? 'all' : 'newcomer')}
              className={`p-3.5 rounded-2xl border text-left transition-all ${
                sourceFilter === 'newcomer'
                  ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#006EB5]">
                <span>From Newcomer</span>
                <UserPlus className="w-4 h-4 text-[#006EB5]" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-1.5">{stats.newcomer}</p>
            </button>

            <button
              type="button"
              onClick={() => setSourceFilter(sourceFilter === 'missing' ? 'all' : 'missing')}
              className={`p-3.5 rounded-2xl border text-left transition-all ${
                sourceFilter === 'missing'
                  ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-200'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-amber-700">
                <span>Missing COA</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-1.5">{stats.missing}</p>
            </button>

            <div className="p-3.5 rounded-2xl border bg-white border-slate-200">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Total Fee (USD)</span>
                <DollarSign className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-1.5">
                $
                {stats.totalFeeSum.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </p>
            </div>
          </div>

          {/* Duplicate Account, Billing Period Split & License Fee Confirmation Panel */}
          <div
            className={`rounded-2xl border p-4 shadow-xs space-y-3 ${
              validation.allAccountsConfirmed
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-amber-50/50 border-amber-200'
            }`}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                {validation.allAccountsConfirmed ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <h4
                    className={`text-xs font-bold ${
                      validation.allAccountsConfirmed ? 'text-emerald-800' : 'text-amber-800'
                    }`}
                  >
                    {validation.allAccountsConfirmed
                      ? 'Duplicate, Billing-Period Split & License Fee Check Confirmed'
                      : `Attention: ${validation.totalIssueAccountCount} account(s) have duplicate or license fee mismatches`}
                  </h4>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {validation.allAccountsConfirmed ? (
                      <>
                        Checked every account per billing period:{' '}
                        <strong>{validation.confirmedSplitAccountCount}</strong> split account(s) sum
                        exactly to their license fee, and <strong>0</strong> unsplit duplicate charges
                        were found.
                      </>
                    ) : (
                      <>
                        {validation.duplicateErrorAccountCount > 0 && (
                          <>
                            <strong className="text-rose-700">
                              {validation.duplicateErrorAccountCount}
                            </strong>{' '}
                            duplicate/over-billed account(s) •{' '}
                          </>
                        )}
                        <strong>{validation.feeMismatchAccountCount}</strong> fee mismatch(es) •{' '}
                        <strong>{validation.confirmedSplitAccountCount}</strong> confirmed split(s).
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {validation.multiRowAccountCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAuditFilter((prev) => (prev === 'splits' ? 'all' : 'splits'))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                      auditFilter === 'splits'
                        ? 'bg-[#006EB5] text-white border-[#006EB5]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <GitFork className="w-3.5 h-3.5" />
                    <span>
                      {auditFilter === 'splits'
                        ? 'Showing Multi-Row / Splits'
                        : `Multi-Row / Splits (${validation.multiRowAccountCount})`}
                    </span>
                  </button>
                )}

                {validation.totalIssueAccountCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAuditFilter((prev) => (prev === 'issues' ? 'all' : 'issues'))}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                      auditFilter === 'issues'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {auditFilter === 'issues'
                        ? 'Showing Fee / Duplicate Issues'
                        : `Filter Issues (${validation.issueRowIds.length} rows)`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Per-License-Type Fee Reconciliation Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {validation.licenseBreakdown.map((item) => (
                <div
                  key={item.tier}
                  className={`rounded-xl border px-3 py-2.5 bg-white flex flex-col gap-1 ${
                    item.isConfirmed ? 'border-emerald-200' : 'border-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800">{item.label}</span>
                    {item.isConfirmed ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Confirmed</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                        <AlertTriangle className="w-3 h-3" />
                        <span>
                          {item.delta !== 0
                            ? `${item.delta > 0 ? '+' : '-'}$${Math.abs(item.delta).toFixed(2)}`
                            : `${item.issueAccountCount} issue(s)`}
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5">
                    <span>
                      <strong className="text-slate-700">{item.uniqueAccounts}</strong> account(s)
                    </span>
                    {item.rowCount !== item.uniqueAccounts && (
                      <span>
                        ({item.rowCount} rows, {item.splitAccountCount} split)
                      </span>
                    )}
                    {item.unitFee !== null && (
                      <span>
                        × <span className="font-mono">${item.unitFee.toFixed(2)}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] pt-0.5 border-t border-slate-100">
                    <span className="text-slate-500">
                      {item.expectedTotal !== null ? (
                        <>
                          Expected:{' '}
                          <strong className="font-mono text-slate-700">
                            $
                            {item.expectedTotal.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </strong>
                        </>
                      ) : (
                        'Custom / non-bundle rate'
                      )}
                    </span>
                    <span className="text-slate-600">
                      Actual:{' '}
                      <strong
                        className={`font-mono ${
                          item.isConfirmed ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        $
                        {item.actualTotal.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Batch Defaults Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 flex-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Billing Period
                  </label>
                  <input
                    type="text"
                    value={billingPeriod}
                    onChange={(e) => setBillingPeriod(e.target.value)}
                    placeholder="e.g. 2027 Qtr 1"
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Default Status
                  </label>
                  <select
                    value={defaultStatus}
                    onChange={(e) => setDefaultStatus(e.target.value)}
                    aria-label="Default Status"
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  >
                    {!STATUS_SUGGESTIONS.includes(defaultStatus) && defaultStatus && (
                      <option value={defaultStatus}>{defaultStatus}</option>
                    )}
                    {STATUS_SUGGESTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    E5 Quarterly Fee
                  </label>
                  <input
                    type="text"
                    value={e5Fee}
                    onChange={(e) => setE5Fee(e.target.value)}
                    placeholder="251.58"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    E3 Quarterly Fee
                  </label>
                  <input
                    type="text"
                    value={e3Fee}
                    onChange={(e) => setE3Fee(e.target.value)}
                    placeholder="131.94"
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Newcomer Max Age (mo)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={36}
                    value={newcomerMaxAgeMonths}
                    onChange={(e) => {
                      const val = Number.parseInt(e.target.value, 10);
                      setNewcomerMaxAgeMonths(
                        Number.isFinite(val) && val >= 1 ? val : DEFAULT_NEWCOMER_MAX_AGE_MONTHS
                      );
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleApplyBatchDefaults}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#006EB5]" />
                  <span>Apply to All Rows</span>
                </button>
                {(financeSummary || newcomerSummary) && (
                  <button
                    type="button"
                    onClick={() => runBuild(financeSummary, newcomerSummary)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold rounded-xl transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#006EB5]" />
                    <span>Rebuild List</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>

          {/* Editable Table Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Table Toolbar */}
            <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row gap-3 lg:items-center justify-between bg-slate-50/60">
              <div className="flex items-center gap-2.5 flex-wrap flex-1">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search email, project, fund, donor, notes..."
                    className="w-full pl-9 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-200 focus:border-[#006EB5]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {stats.serviceCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setHideServiceAccounts((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors ${
                      hideServiceAccounts
                        ? 'bg-sky-50 border-[#006EB5] text-[#006EB5]'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {hideServiceAccounts ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>
                      {hideServiceAccounts
                        ? `Showing Non-Service (${stats.serviceCount} hidden)`
                        : `Hide Service (${stats.serviceCount})`}
                    </span>
                  </button>
                )}

                {(sourceFilter !== 'all' || auditFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceFilter('all');
                      setAuditFilter('all');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear Filter</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold rounded-xl transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-[#006EB5]" />
                  <span>Add Row</span>
                </button>

                {isFiltered && filteredRows.length > 0 && filteredRows.length !== rows.length && (
                  <button
                    type="button"
                    onClick={() => handleExportCsv(filteredRows, '_Filtered')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-sky-50 text-[#006EB5] border border-sky-200 text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Filtered ({filteredRows.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleExportCsv(rows)}
                  disabled={rows.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Finance CSV ({rows.length})</span>
                </button>
              </div>
            </div>

            {/* Horizontally scrollable full-field editable table */}
            <div className="overflow-x-auto">
              <table className="min-w-max w-full divide-y divide-slate-100 text-xs">
                <thead className="bg-slate-50/90 border-b border-slate-200">
                  <tr>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 w-10">
                      #
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[115px]">
                      COA Source
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[235px]">
                      Title (Email)
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[215px]">
                      License Type
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[95px]">
                      Total Fee
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[165px]">
                      Status
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[125px]">
                      Billing Period
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[115px]">
                      Operating Unit
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[100px]">
                      Fund Code
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[150px]">
                      Cost Center (Dept ID)
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[140px]">
                      Agency (Business Unit)
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[175px]">
                      Output Project
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[205px]">
                      Task Number (Activity)
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[140px]">
                      Responsible Party
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[215px]">
                      Funding Source (Donor)
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[155px]">
                      Contract Number / Award
                    </th>
                    <th className="px-2.5 py-2.5 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 min-w-[200px]">
                      Notes from Finance
                    </th>
                    <th className="px-2.5 py-2.5 text-right text-[10px] font-semibold uppercase tracking-wider text-slate-500 w-20">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={18} className="py-12 text-center text-xs text-slate-500">
                        No rows match your current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row, idx) => {
                      const isMissing = row.coaSource === 'missing';
                      const rowCheck = validation.rowValidationById[row.id];
                      const hasError = rowCheck?.severity === 'error';
                      const hasWarning = rowCheck?.severity === 'warning';
                      return (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            hasError
                              ? 'bg-rose-50/30 hover:bg-rose-50'
                              : isMissing || hasWarning
                              ? 'bg-amber-50/50 hover:bg-amber-50'
                              : 'hover:bg-sky-50/30'
                          }`}
                        >
                          <td className="px-2.5 py-1.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <div className="flex flex-col gap-0.5">
                              {renderSourceBadge(row)}
                              <span
                                className="text-[10px] text-slate-400 truncate max-w-[130px]"
                                title={`${row.sourceDetail}${row.sourceHint ? `\n${row.sourceHint}` : ''}`}
                              >
                                {row.sourceDetail}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) => updateRowField(row.id, 'title', e.target.value)}
                              aria-label="Title Email"
                              placeholder="email@undp.org"
                              className={`${cellInputClass} font-mono font-medium`}
                            />
                            {(row.fullName || row.empType) && (
                              <div className="px-2 text-[10px] text-slate-400 truncate max-w-[230px]">
                                {row.fullName}
                                {row.empType ? ` • ${row.empType}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              list="fcr-license-types"
                              value={row.licenseType}
                              onChange={(e) => updateRowField(row.id, 'licenseType', e.target.value)}
                              aria-label="License Type"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.totalFee}
                              onChange={(e) => updateRowField(row.id, 'totalFee', e.target.value)}
                              aria-label="Total Fee"
                              className={`${cellInputClass} font-mono ${
                                hasError
                                  ? 'border-rose-200 bg-rose-50 text-rose-900 font-semibold'
                                  : hasWarning
                                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                                  : ''
                              }`}
                            />
                            {rowCheck && (
                              <div className="px-1 pt-0.5 flex items-center gap-1 flex-wrap">
                                <span
                                  title={rowCheck.message}
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold whitespace-nowrap ${
                                    rowCheck.severity === 'ok_split'
                                      ? 'bg-sky-50 text-[#006EB5] border border-sky-200'
                                      : rowCheck.severity === 'warning'
                                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                      : 'bg-rose-100 text-rose-800 border border-rose-200'
                                  }`}
                                >
                                  {rowCheck.severity === 'ok_split' ? (
                                    <GitFork className="w-2.5 h-2.5 shrink-0" />
                                  ) : (
                                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                  )}
                                  <span>{rowCheck.badge}</span>
                                </span>
                                {rowCheck.canAutoSplit && (
                                  <button
                                    type="button"
                                    onClick={() => handleAutoSplitGroup(rowCheck.groupKey)}
                                    title="Split the full license fee evenly across all rows for this account in this billing period"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-white border border-sky-300 text-[#006EB5] hover:bg-sky-50 whitespace-nowrap"
                                  >
                                    <Wrench className="w-2.5 h-2.5" />
                                    <span>Split evenly</span>
                                  </button>
                                )}
                                {rowCheck.canFixSingleFee && (
                                  <button
                                    type="button"
                                    onClick={() => handleFixSingleRowFee(row.id)}
                                    title="Reset Total Fee to the standard rate for this License Type"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-white border border-sky-300 text-[#006EB5] hover:bg-sky-50 whitespace-nowrap"
                                  >
                                    <Wrench className="w-2.5 h-2.5" />
                                    <span>Set rate</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              value={row.status}
                              onChange={(e) => updateRowField(row.id, 'status', e.target.value)}
                              aria-label="Status"
                              className={cellInputClass}
                            >
                              {!STATUS_SUGGESTIONS.includes(row.status) && row.status && (
                                <option value={row.status}>{row.status}</option>
                              )}
                              {STATUS_SUGGESTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.billingPeriod}
                              onChange={(e) => updateRowField(row.id, 'billingPeriod', e.target.value)}
                              aria-label="Billing Period"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.operatingUnit}
                              onChange={(e) => updateRowField(row.id, 'operatingUnit', e.target.value)}
                              aria-label="Operating Unit"
                              placeholder="e.g. IRH"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.fundCode}
                              onChange={(e) => updateRowField(row.id, 'fundCode', e.target.value)}
                              aria-label="Fund Code"
                              placeholder="e.g. 30000"
                              className={`${cellInputClass} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.costCenter}
                              onChange={(e) => updateRowField(row.id, 'costCenter', e.target.value)}
                              aria-label="Cost Center (Dept ID)"
                              placeholder="e.g. 57401"
                              className={`${cellInputClass} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.agency}
                              onChange={(e) => updateRowField(row.id, 'agency', e.target.value)}
                              aria-label="Agency (Business Unit)"
                              placeholder="e.g. UNDP-IRH"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.outputProject}
                              onChange={(e) => updateRowField(row.id, 'outputProject', e.target.value)}
                              aria-label="Output Project"
                              placeholder="Project ID"
                              className={`${cellInputClass} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.taskNumber}
                              onChange={(e) => updateRowField(row.id, 'taskNumber', e.target.value)}
                              aria-label="Task Number (Activity)"
                              placeholder="Activity"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.responsibleParty}
                              onChange={(e) => updateRowField(row.id, 'responsibleParty', e.target.value)}
                              aria-label="Responsible Party"
                              placeholder="e.g. 001981"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.fundingSource}
                              onChange={(e) => updateRowField(row.id, 'fundingSource', e.target.value)}
                              aria-label="Funding Source (Donor)"
                              placeholder="Donor"
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.contractNumber}
                              onChange={(e) => updateRowField(row.id, 'contractNumber', e.target.value)}
                              aria-label="Contract Number / Award"
                              placeholder="Award / Contract"
                              className={`${cellInputClass} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.notesFromFinance}
                              onChange={(e) => updateRowField(row.id, 'notesFromFinance', e.target.value)}
                              aria-label="Notes from Finance"
                              placeholder={row.sourceHint ? 'Optional note...' : ''}
                              title={row.sourceHint || undefined}
                              className={cellInputClass}
                            />
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDuplicateRow(row.id)}
                                title="Duplicate row (e.g. split COA)"
                                className="p-1 rounded-lg text-slate-400 hover:text-[#006EB5] hover:bg-sky-50 transition-colors"
                              >
                                <CopyPlus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(row.id)}
                                title="Remove row"
                                className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Showing <strong className="text-slate-800">{filteredRows.length}</strong> of{' '}
                <strong className="text-slate-800">{rows.length}</strong> Cost Recovery rows
              </span>
              <span className="text-slate-400">
                All 15 Finance Cost Recovery columns are editable inline • Exports exact SharePoint CSV format
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
