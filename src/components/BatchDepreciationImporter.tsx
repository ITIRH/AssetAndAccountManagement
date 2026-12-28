'use client';

import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload,
  FileSpreadsheet,
  Download,
  Trash2,
  Database,
  Search,
  X,
  Plus
} from 'lucide-react';
import { ComputerAsset } from '@/lib/types';
import { toast } from '@/components/ToastProvider';

export interface ImportedAssetRow {
  id: string;
  description: string;
  serialNumber: string;
  atlasAssetId: string;
  tagId: string;
  location: string;
  purchaseDate: string; // YYYY-MM-DD or ''
  purchaseCost: number | null;
  disposalMethod: string;
  usefulLifeOverride?: number | null;
  monthsUsedOverride?: number | null;
}

interface BatchDepreciationImporterProps {
  defaultUsefulLifeYears: number;
  defaultResidualValue: number;
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMoneyValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const str = String(raw).trim();
  if (!str || str === '-' || str.toLowerCase() === 'n/a') return null;
  // Remove currency symbols and spaces
  let cleaned = str.replace(/[$€£₺\s]/g, '');
  // Handle European decimal comma (e.g. "1.234,56" or "1234,56")
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function parseExcelDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getFullYear()}-${pad2(raw.getMonth() + 1)}-${pad2(raw.getDate())}`;
  }

  if (typeof raw === 'number') {
    // Plain 4-digit year e.g. 2018
    if (raw >= 1990 && raw <= 2100 && Number.isInteger(raw)) {
      return `${raw}-01-01`;
    }
    // Excel serial date number
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
    }
    return '';
  }

  const str = String(raw).trim();
  if (!str || str === '-' || str.toLowerCase() === 'n/a') return '';

  // Plain 4-digit year string
  if (/^(19|20)\d{2}$/.test(str)) {
    return `${str}-01-01`;
  }

  // ISO YYYY-MM-DD (or with timestamp)
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}`;
  }

  // MM/DD/YYYY (US Excel format used in Disposal_Table) or DD/MM/YYYY
  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yr = Number(slashMatch[3]);
    // If first part > 12, it must be DD/MM/YYYY; otherwise default MM/DD/YYYY (matches Disposal_Table)
    if (p1 > 12 && p2 <= 12) {
      return `${yr}-${pad2(p2)}-${pad2(p1)}`;
    }
    if (p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 31) {
      return `${yr}-${pad2(p1)}-${pad2(p2)}`;
    }
  }

  // DD.MM.YYYY (TR/EU dot format)
  const dotMatch = str.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (dotMatch) {
    const d = Number(dotMatch[1]);
    const m = Number(dotMatch[2]);
    const yr = Number(dotMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${yr}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // Fallback JS Date parsing
  const fallback = new Date(str);
  if (!Number.isNaN(fallback.getTime())) {
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`;
  }

  return '';
}

function computeMonthsBetween(purchaseDateStr: string, valuationDateStr: string): number | null {
  if (!purchaseDateStr || !valuationDateStr) return null;
  const p = new Date(`${purchaseDateStr}T00:00:00`);
  const v = new Date(`${valuationDateStr}T00:00:00`);
  if (Number.isNaN(p.getTime()) || Number.isNaN(v.getTime())) return null;
  const diff = (v.getFullYear() - p.getFullYear()) * 12 + (v.getMonth() - p.getMonth());
  return Math.max(0, diff);
}

const BATCH_STORAGE_KEY = 'irh_batch_depreciation_v1';

export default function BatchDepreciationImporter({
  defaultUsefulLifeYears,
  defaultResidualValue
}: BatchDepreciationImporterProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [storageLoaded, setStorageLoaded] = useState(false);

  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  })();

  const [rows, setRows] = useState<ImportedAssetRow[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [usefulLifeYears, setUsefulLifeYears] = useState<string>(String(defaultUsefulLifeYears || 8));
  const [residualValue, setResidualValue] = useState<string>(String(defaultResidualValue || 0));
  const [valuationDate, setValuationDate] = useState<string>(todayIso);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [dbFillLoading, setDbFillLoading] = useState(false);

  // Restore saved imported disposal table & settings from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(BATCH_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved.rows)) setRows(saved.rows);
        if (typeof saved.fileName === 'string') setFileName(saved.fileName);
        if (typeof saved.usefulLifeYears === 'string') setUsefulLifeYears(saved.usefulLifeYears);
        if (typeof saved.residualValue === 'string') setResidualValue(saved.residualValue);
        if (typeof saved.valuationDate === 'string' && saved.valuationDate) setValuationDate(saved.valuationDate);
      }
    } catch {
      // Ignore corrupt storage
    } finally {
      setStorageLoaded(true);
    }
  }, []);

  // Auto-save imported table & settings whenever modified
  useEffect(() => {
    if (!storageLoaded) return;
    try {
      if (rows.length === 0) {
        localStorage.removeItem(BATCH_STORAGE_KEY);
      } else {
        localStorage.setItem(
          BATCH_STORAGE_KEY,
          JSON.stringify({
            rows,
            fileName,
            usefulLifeYears,
            residualValue,
            valuationDate
          })
        );
      }
    } catch {
      // Ignore quota/storage errors
    }
  }, [storageLoaded, rows, fileName, usefulLifeYears, residualValue, valuationDate]);

  const parsedUsefulLife = Math.max(0, parseFloat(usefulLifeYears) || 0);
  const parsedResidual = Math.max(0, parseFloat(residualValue) || 0);

  const formatMoney = (val: number) =>
    `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const calculateRowMetrics = (row: ImportedAssetRow) => {
    const lifeYrs = row.usefulLifeOverride != null ? row.usefulLifeOverride : parsedUsefulLife;
    const totalMonths = lifeYrs * 12;
    const monthsUsed =
      row.monthsUsedOverride != null
        ? Math.max(0, row.monthsUsedOverride)
        : computeMonthsBetween(row.purchaseDate, valuationDate);
    const cost = row.purchaseCost;

    if (cost === null || monthsUsed === null || totalMonths <= 0) {
      return {
        lifeYrs,
        totalMonths,
        monthsUsed,
        monthlyDep: cost !== null && totalMonths > 0 ? Math.max(0, cost - parsedResidual) / totalMonths : null,
        accumulatedDep: null,
        nbv: null,
        status: 'Missing Data' as const
      };
    }

    const depreciableBase = Math.max(0, cost - parsedResidual);
    const monthlyDep = depreciableBase / totalMonths;
    const accumulatedDep = Math.min(depreciableBase, monthlyDep * monthsUsed);
    const nbv = Math.max(parsedResidual, cost - accumulatedDep);
    const isFullyDep = monthsUsed >= totalMonths || nbv <= parsedResidual;

    return {
      lifeYrs,
      totalMonths,
      monthsUsed,
      monthlyDep,
      accumulatedDep,
      nbv,
      status: isFullyDep ? ('Fully Depreciated' as const) : ('Active' as const)
    };
  };

  const handleFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        toast.error('No worksheet found in the uploaded file.');
        return;
      }

      const sheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' });

      if (!matrix || matrix.length < 2) {
        toast.warning('The spreadsheet appears to be empty or has no data rows.');
        return;
      }

      // Find the header row (first row containing description / serial / tag / purchase / cost)
      let headerRowIndex = 0;
      for (let r = 0; r < Math.min(10, matrix.length); r++) {
        const joined = (matrix[r] || []).map(normalizeHeader).join(' ');
        if (
          joined.includes('description') ||
          joined.includes('serial') ||
          joined.includes('tag') ||
          joined.includes('purchase') ||
          joined.includes('net book')
        ) {
          headerRowIndex = r;
          break;
        }
      }

      const headers = (matrix[headerRowIndex] || []).map(normalizeHeader);
      const findCol = (matchers: ((h: string) => boolean)[]): number => {
        for (const fn of matchers) {
          const idx = headers.findIndex(fn);
          if (idx !== -1) return idx;
        }
        return -1;
      };

      const colDesc = findCol([
        h => h.includes('description') || h.includes('item name') || h.includes('model'),
        h => h.includes('asset name') || h === 'item'
      ]);
      const colSerial = findCol([h => h.includes('serial') || h === 'sn']);
      const colAtlasId = findCol([h => h.includes('atlas asset id') || h === 'asset id']);
      const colTag = findCol([h => h.includes('tag') || h.includes('barcode') || h.includes('bar-coded')]);
      const colLoc = findCol([h => h.includes('location')]);
      const colDate = findCol([
        h => h.includes('year of purchase') || h.includes('purchase date') || h.includes('date of purchase'),
        h => h.includes('purchase') && h.includes('year'),
        h => h === 'date' || h === 'year'
      ]);
      const colPurchaseValue = findCol([
        h => h.includes('purchase value') || h.includes('purchase cost') || h.includes('acquisition cost'),
        h => h.includes('cost') || h.includes('price')
      ]);
      const colNbv = findCol([h => h.includes('net book value') || h === 'nbv']);
      const colDisposal = findCol([h => h.includes('disposal method') || h.includes('disposal')]);

      const dataRows = matrix.slice(headerRowIndex + 1);

      // Check whether Purchase Value column is empty while NBV column has numbers
      // (as seen in UNDP Disposal_Table spreadsheets where original costs were placed in the NBV column)
      let purchaseValCount = 0;
      let nbvValCount = 0;
      for (const r of dataRows) {
        if (!Array.isArray(r)) continue;
        if (colPurchaseValue >= 0 && parseMoneyValue(r[colPurchaseValue]) !== null) purchaseValCount++;
        if (colNbv >= 0 && parseMoneyValue(r[colNbv]) !== null) nbvValCount++;
      }

      const useNbvAsFallbackCost = purchaseValCount === 0 && nbvValCount > 0;

      const parsedRows: ImportedAssetRow[] = [];
      dataRows.forEach((r, idx) => {
        if (!Array.isArray(r)) return;
        const nonEmpty = r.some(cell => String(cell ?? '').trim() !== '');
        if (!nonEmpty) return;

        const desc = colDesc >= 0 ? String(r[colDesc] ?? '').trim() : String(r[0] ?? '').trim();
        const serial = colSerial >= 0 ? String(r[colSerial] ?? '').trim() : '';
        const atlasId = colAtlasId >= 0 ? String(r[colAtlasId] ?? '').trim() : '';
        const tag = colTag >= 0 ? String(r[colTag] ?? '').trim() : '';
        const loc = colLoc >= 0 ? String(r[colLoc] ?? '').trim() : '';
        const purchaseDate = colDate >= 0 ? parseExcelDate(r[colDate]) : '';
        const disposal = colDisposal >= 0 ? String(r[colDisposal] ?? '').trim() : '';

        let cost: number | null = colPurchaseValue >= 0 ? parseMoneyValue(r[colPurchaseValue]) : null;
        if (cost === null && useNbvAsFallbackCost && colNbv >= 0) {
          cost = parseMoneyValue(r[colNbv]);
        }

        // Skip summary/total rows at the bottom if any
        if (/^total\b/i.test(desc) && !serial && !tag) return;

        parsedRows.push({
          id: `imp-${Date.now()}-${idx}`,
          description: desc || `Asset #${idx + 1}`,
          serialNumber: serial,
          atlasAssetId: atlasId,
          tagId: tag,
          location: loc,
          purchaseDate,
          purchaseCost: cost,
          disposalMethod: disposal
        });
      });

      setRows(parsedRows);
      setFileName(file.name);

      if (useNbvAsFallbackCost) {
        toast.info(
          `Loaded ${parsedRows.length} assets. Used "Net Book Value" values as Purchase Cost since "Atlas Purchase Value" was empty.`
        );
      } else {
        toast.success(`Imported ${parsedRows.length} assets from ${file.name}.`);
      }
    } catch (err) {
      console.error('Excel import error:', err);
      toast.error('Failed to parse file. Please upload a valid .xlsx, .xls, or .csv file.');
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFile(file);
    }
  };

  const handleFillMissingDatesFromDB = async () => {
    if (rows.length === 0) return;
    setDbFillLoading(true);
    try {
      const res = await fetch('/api/computersList', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load DB');
      const computers: ComputerAsset[] = await res.json();

      let filledCount = 0;
      const updated = rows.map(row => {
        if (row.purchaseDate) return row;
        const tagClean = row.tagId.trim().toLowerCase();
        const serialClean = row.serialNumber.trim().toLowerCase();

        const match = computers.find(c => {
          const cId = (c.id || '').trim().toLowerCase();
          const cSn = (c.serial_number || '').trim().toLowerCase();
          return (tagClean && cId === tagClean) || (serialClean && cSn && cSn === serialClean);
        });

        if (match?.purchase_date) {
          const parsed = parseExcelDate(match.purchase_date);
          if (parsed) {
            filledCount++;
            return { ...row, purchaseDate: parsed };
          }
        }
        return row;
      });

      setRows(updated);
      if (filledCount > 0) {
        toast.success(`Filled ${filledCount} missing purchase date${filledCount === 1 ? '' : 's'} from WaspTrackAsset DB.`);
      } else {
        toast.info('No additional missing purchase dates were found in the live DB.');
      }
    } catch (err) {
      console.error('DB lookup error:', err);
      toast.error('Could not connect to asset database.');
    } finally {
      setDbFillLoading(false);
    }
  };

  const updateRow = (id: string, patch: Partial<ImportedAssetRow>) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addManualRow = () => {
    setRows(prev => [
      ...prev,
      {
        id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: '',
        serialNumber: '',
        atlasAssetId: '',
        tagId: '',
        location: 'UNDP-IRH-IST-KEYPLAZA-10.04',
        purchaseDate: '',
        purchaseCost: null,
        disposalMethod: 'Discard/ Recycle',
        usefulLifeOverride: null,
        monthsUsedOverride: null
      }
    ]);
  };

  const removeRow = (id: string) => {
    setRows(prev => prev.filter(r => r.id !== id));
  };

  const computedRows = rows.map(row => ({
    row,
    calc: calculateRowMetrics(row)
  }));

  const filteredRows = computedRows.filter(({ row, calc }) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      row.description.toLowerCase().includes(q) ||
      row.serialNumber.toLowerCase().includes(q) ||
      row.tagId.toLowerCase().includes(q) ||
      row.location.toLowerCase().includes(q) ||
      calc.status.toLowerCase().includes(q)
    );
  });

  // Totals across all imported rows
  const calculatedCount = computedRows.filter(x => x.calc.nbv !== null).length;
  const missingDateCount = rows.filter(r => !r.purchaseDate).length;
  const fullyDepCount = computedRows.filter(x => x.calc.status === 'Fully Depreciated').length;
  const totalPurchaseCost = rows.reduce((acc, r) => acc + (r.purchaseCost ?? 0), 0);
  const totalMonthlyDep = computedRows.reduce((acc, x) => acc + (x.calc.monthlyDep ?? 0), 0);
  const totalAccumulatedDep = computedRows.reduce((acc, x) => acc + (x.calc.accumulatedDep ?? 0), 0);
  const totalNbv = computedRows.reduce((acc, x) => acc + (x.calc.nbv ?? 0), 0);

  const buildExportRecords = () => {
    return computedRows.map(({ row, calc }) => ({
      'Description (item name/ model/manufacturer)': row.description,
      'Serial Number': row.serialNumber,
      'Atlas Asset ID': row.atlasAssetId,
      'Atlas Tag ID': row.tagId,
      'Location': row.location,
      'Year of Purchase': row.purchaseDate || '',
      'Atlas Purchase Value ($)': row.purchaseCost !== null ? Number(row.purchaseCost.toFixed(2)) : '',
      'Useful Life (Years)': calc.lifeYrs,
      'Months Used': calc.monthsUsed !== null ? calc.monthsUsed : '',
      'Monthly Depreciation ($)': calc.monthlyDep !== null ? Number(calc.monthlyDep.toFixed(2)) : '',
      'Accumulated Depreciation ($)': calc.accumulatedDep !== null ? Number(calc.accumulatedDep.toFixed(2)) : '',
      'Net Book Value of Asset ($)': calc.nbv !== null ? Number(calc.nbv.toFixed(2)) : '',
      'Status': calc.status as string,
      'Disposal Method': row.disposalMethod
    }));
  };

  const handleExportExcel = () => {
    if (rows.length === 0) return;
    const records = buildExportRecords();
    records.push({
      'Description (item name/ model/manufacturer)': 'TOTAL',
      'Serial Number': '',
      'Atlas Asset ID': '',
      'Atlas Tag ID': `${rows.length} assets`,
      'Location': '',
      'Year of Purchase': `As of ${valuationDate}`,
      'Atlas Purchase Value ($)': Number(totalPurchaseCost.toFixed(2)),
      'Useful Life (Years)': parsedUsefulLife,
      'Months Used': '',
      'Monthly Depreciation ($)': Number(totalMonthlyDep.toFixed(2)),
      'Accumulated Depreciation ($)': Number(totalAccumulatedDep.toFixed(2)),
      'Net Book Value of Asset ($)': Number(totalNbv.toFixed(2)),
      'Status': `${fullyDepCount} Fully Depreciated`,
      'Disposal Method': ''
    });

    const worksheet = XLSX.utils.json_to_sheet(records);
    worksheet['!cols'] = [
      { wch: 30 },
      { wch: 16 },
      { wch: 14 },
      { wch: 18 },
      { wch: 28 },
      { wch: 14 },
      { wch: 20 },
      { wch: 16 },
      { wch: 12 },
      { wch: 20 },
      { wch: 22 },
      { wch: 22 },
      { wch: 18 },
      { wch: 18 }
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Disposal_NBV');
    const baseName = fileName ? fileName.replace(/\.(xlsx|xls|csv)$/i, '') : 'Disposal_Table';
    XLSX.writeFile(workbook, `${baseName}_Calculated_${valuationDate}.xlsx`);
    toast.success(`Exported ${rows.length} assets to Excel (.xlsx).`);
  };

  const handleExportCSV = () => {
    if (rows.length === 0) return;
    const records = buildExportRecords();
    const worksheet = XLSX.utils.json_to_sheet(records);
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const baseName = fileName ? fileName.replace(/\.(xlsx|xls|csv)$/i, '') : 'Disposal_Table';
    link.href = url;
    link.download = `${baseName}_Calculated_${valuationDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} assets to CSV.`);
  };

  const handleDownloadSampleTemplate = () => {
    const sample = [
      {
        Description: 'Dell Latitude 5420 Laptop',
        'Serial Number': '1KC5CH4',
        'Atlas Asset ID': '000012345',
        'Atlas Tag ID': '6743',
        Location: 'UNDP-IRH-IST-KEYPLAZA-10.04',
        'Year of Purchase': '2021-05-15',
        'Atlas Purchase Value ($)': 1300,
        'Disposal Method': 'Discard/ Recycle',
      },
    ];
    const worksheet = XLSX.utils.json_to_sheet(sample);
    worksheet['!cols'] = [
      { wch: 28 },
      { wch: 15 },
      { wch: 15 },
      { wch: 14 },
      { wch: 28 },
      { wch: 16 },
      { wch: 22 },
      { wch: 18 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Disposal_Template');
    XLSX.writeFile(workbook, 'Disposal_Table_Template.xlsx');
    toast.success('Downloaded sample Excel template.');
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
      {/* Section Header */}
      <div className="px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center space-x-2">
          <FileSpreadsheet className="w-4 h-4 text-[#006EB5] shrink-0" />
          <h2 className="text-sm font-bold text-slate-900">
            Disposal Table Import (Excel / CSV)
          </h2>
          {fileName && (
            <span className="text-xs text-slate-400 truncate max-w-[200px]">· {fileName}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0 print:hidden">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileInputChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-white border border-slate-200 hover:border-[#006EB5] text-slate-700 hover:text-[#006EB5] text-xs font-semibold rounded-lg transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{rows.length > 0 ? 'Import Another' : 'Import Excel / CSV'}</span>
          </button>

          {rows.length > 0 && missingDateCount > 0 && (
            <button
              type="button"
              onClick={handleFillMissingDatesFromDB}
              disabled={dbFillLoading}
              className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
              title="Look up missing purchase dates by Asset Tag or Serial Number in WaspTrackAsset"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{dbFillLoading ? 'Checking...' : `Fill Dates (${missingDateCount})`}</span>
            </button>
          )}

          {rows.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportExcel}
                className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportCSV}
                className="flex items-center space-x-1.5 px-2.5 py-1.5 bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRows([]);
                  setFileName('');
                  toast.info('Imported table cleared.');
                }}
                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 border border-slate-200 transition-colors"
                title="Clear imported table"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Empty Dropzone State */}
      {rows.length === 0 ? (
        <div className="p-3.5 space-y-3">
          <div
            onDragOver={e => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-xl border-2 border-dashed py-4 px-4 flex items-center justify-center gap-2.5 text-center transition-all ${
              isDragging
                ? 'border-[#006EB5] bg-sky-50/70'
                : 'border-slate-200 hover:border-[#006EB5]/60 hover:bg-slate-50/70'
            }`}
          >
            <Upload className="w-4 h-4 text-slate-400 shrink-0" />
            <p className="text-xs font-semibold text-slate-700">
              Drop Excel (.xlsx / .xls) or CSV file here, or click to browse
            </p>
          </div>

          {/* Example Table Header Preview */}
          <div className="rounded-lg border border-slate-200/80 overflow-hidden">
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Expected Excel / CSV Columns (order is flexible)
              </span>
              <button
                type="button"
                onClick={handleDownloadSampleTemplate}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#006EB5] hover:underline print:hidden"
              >
                <Download className="w-3 h-3" />
                <span>Sample .xlsx</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-50/60 text-slate-600 font-semibold border-b border-slate-100">
                  <tr>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Description</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Serial Number</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Atlas Asset ID</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Atlas Tag ID</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Location</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Year of Purchase</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Atlas Purchase Value ($)</th>
                    <th className="py-1.5 px-2.5 whitespace-nowrap">Disposal Method</th>
                  </tr>
                </thead>
                <tbody className="text-slate-400 font-mono text-[10px]">
                  <tr>
                    <td className="py-1.5 px-2.5 whitespace-nowrap font-sans">Dell Latitude 5420</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">1KC5CH4</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">000012345</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">6743</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap font-sans">KEYPLAZA-10.04</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">2021-05-15</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">1300</td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap font-sans">Discard/ Recycle</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div>
          {/* Batch Settings Bar */}
          <div className="px-4 py-2.5 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">Life (Yrs):</span>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={usefulLifeYears}
                  onChange={e => setUsefulLifeYears(e.target.value)}
                  className="w-14 font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-md px-1.5 py-0.5 focus:outline-none focus:border-[#006EB5]"
                />
                <div className="flex items-center gap-1 print:hidden">
                  {[4, 5, 8].map(yr => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setUsefulLifeYears(String(yr))}
                      className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border transition-colors ${
                        Number(usefulLifeYears) === yr
                          ? 'bg-[#006EB5] text-white border-[#006EB5]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {yr}y
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">Residual ($):</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={residualValue}
                  onChange={e => setResidualValue(e.target.value)}
                  className="w-14 font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-md px-1.5 py-0.5 focus:outline-none focus:border-[#006EB5]"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">As of:</span>
                <input
                  type="date"
                  value={valuationDate}
                  onChange={e => setValuationDate(e.target.value)}
                  className="font-mono font-medium text-slate-900 bg-white border border-slate-200 rounded-md px-1.5 py-0.5 focus:outline-none focus:border-[#006EB5]"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 print:hidden">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter assets..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="pl-7 pr-2.5 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006EB5] w-40"
                />
              </div>
              <button
                type="button"
                onClick={addManualRow}
                className="flex items-center space-x-1 px-2.5 py-1 bg-white hover:bg-slate-50 border border-slate-200 hover:border-[#006EB5] text-slate-700 hover:text-[#006EB5] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Row</span>
              </button>
            </div>
          </div>

          {/* Compact Batch KPI Strip */}
          <div className="p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Assets Loaded</div>
              <div className="text-base font-extrabold text-slate-900 mt-0.5">{rows.length}</div>
              <div className="text-[10px] text-slate-500">
                {calculatedCount} calc · {fullyDepCount} fully dep.
              </div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Purchase Cost</div>
              <div className="text-base font-extrabold text-slate-900 font-mono mt-0.5">{formatMoney(totalPurchaseCost)}</div>
              <div className="text-[10px] text-slate-500">Original value</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Monthly Dep.</div>
              <div className="text-base font-extrabold text-[#006EB5] font-mono mt-0.5">{formatMoney(totalMonthlyDep)}</div>
              <div className="text-[10px] text-slate-500">Combined / mo</div>
            </div>
            <div className="px-3 py-2 rounded-lg bg-emerald-50/70 border border-emerald-200/80">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">Total NBV</div>
              <div className="text-base font-extrabold text-emerald-700 font-mono mt-0.5">{formatMoney(totalNbv)}</div>
              <div className="text-[10px] text-emerald-700/80">Remaining value</div>
            </div>
          </div>

          {/* Calculated Table */}
          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 text-[10px] uppercase font-semibold text-slate-500 tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-2 px-2.5">#</th>
                  <th className="py-2 px-2 min-w-[160px]">Description / Disposal</th>
                  <th className="py-2 px-2 min-w-[120px]">Tag / Serial</th>
                  <th className="py-2 px-2 min-w-[130px]">Location / Atlas ID</th>
                  <th className="py-2 px-2">Purchase Date</th>
                  <th className="py-2 px-2 text-right">Cost ($)</th>
                  <th className="py-2 px-2 text-center">Life</th>
                  <th className="py-2 px-2 text-center">Months</th>
                  <th className="py-2 px-2 text-right">Monthly</th>
                  <th className="py-2 px-2 text-right">Accum.</th>
                  <th className="py-2 px-2 text-right">NBV</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2 text-center print:hidden" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map(({ row, calc }, idx) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 text-slate-400 font-mono align-top pt-3">{idx + 1}</td>
                    <td className="py-2 px-2.5 align-top space-y-1">
                      <input
                        type="text"
                        value={row.description}
                        placeholder="Item description"
                        onChange={e => updateRow(row.id, { description: e.target.value })}
                        className="w-full font-semibold text-xs text-slate-900 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={row.disposalMethod}
                        placeholder="Disposal method"
                        onChange={e => updateRow(row.id, { disposalMethod: e.target.value })}
                        className="w-full text-[10px] text-slate-500 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5 align-top space-y-1">
                      <input
                        type="text"
                        value={row.tagId}
                        placeholder="Tag ID"
                        onChange={e => updateRow(row.id, { tagId: e.target.value })}
                        className="w-full font-semibold text-xs text-[#006EB5] bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={row.serialNumber}
                        placeholder="Serial Number"
                        onChange={e => updateRow(row.id, { serialNumber: e.target.value })}
                        className="w-full font-mono text-[10px] text-slate-500 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5 align-top space-y-1">
                      <input
                        type="text"
                        value={row.location}
                        placeholder="Location"
                        onChange={e => updateRow(row.id, { location: e.target.value })}
                        className="w-full text-[11px] text-slate-700 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={row.atlasAssetId}
                        placeholder="Atlas Asset ID"
                        onChange={e => updateRow(row.id, { atlasAssetId: e.target.value })}
                        className="w-full font-mono text-[10px] text-slate-400 bg-transparent hover:bg-white focus:bg-white border border-transparent hover:border-slate-200 focus:border-[#006EB5] rounded-md px-1.5 py-0.5 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap align-top pt-2.5">
                      <input
                        type="date"
                        value={row.purchaseDate}
                        onChange={e =>
                          updateRow(row.id, {
                            purchaseDate: e.target.value,
                            monthsUsedOverride: null
                          })
                        }
                        className={`font-mono text-[11px] px-2 py-1 rounded-lg border focus:outline-none focus:border-[#006EB5] ${
                          row.purchaseDate
                            ? 'bg-white border-slate-200 text-slate-800'
                            : 'bg-amber-50/60 border-amber-300 text-amber-800'
                        }`}
                      />
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap align-top pt-2.5">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Enter $"
                        value={row.purchaseCost ?? ''}
                        onChange={e => {
                          const v = e.target.value;
                          updateRow(row.id, {
                            purchaseCost: v === '' ? null : Math.max(0, parseFloat(v) || 0)
                          });
                        }}
                        className={`w-24 text-right font-mono text-[11px] font-semibold px-2 py-1 rounded-lg border focus:outline-none focus:border-[#006EB5] ${
                          row.purchaseCost !== null
                            ? 'bg-white border-slate-200 text-slate-900'
                            : 'bg-amber-50/60 border-amber-300 text-amber-800'
                        }`}
                      />
                    </td>
                    <td className="py-2 px-2.5 text-center whitespace-nowrap align-top pt-2.5">
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        placeholder={String(parsedUsefulLife)}
                        value={row.usefulLifeOverride ?? ''}
                        onChange={e => {
                          const v = e.target.value;
                          updateRow(row.id, {
                            usefulLifeOverride: v === '' ? null : Math.max(0.5, parseFloat(v) || parsedUsefulLife)
                          });
                        }}
                        className="w-14 text-center font-mono text-[11px] font-semibold px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#006EB5]"
                        title="Leave empty to use global Useful Life"
                      />
                    </td>
                    <td className="py-2 px-2.5 text-center whitespace-nowrap align-top pt-2.5">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="—"
                        value={row.monthsUsedOverride ?? calc.monthsUsed ?? ''}
                        onChange={e => {
                          const v = e.target.value;
                          updateRow(row.id, {
                            monthsUsedOverride: v === '' ? null : Math.max(0, parseInt(v, 10) || 0)
                          });
                        }}
                        className="w-16 text-center font-mono text-[11px] font-semibold px-1.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-[#006EB5]"
                        title="Auto-calculated from Purchase Date; type to override"
                      />
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono text-[#006EB5] font-semibold whitespace-nowrap align-top pt-3.5">
                      {calc.monthlyDep !== null ? formatMoney(calc.monthlyDep) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono text-rose-600 whitespace-nowrap align-top pt-3.5">
                      {calc.accumulatedDep !== null ? formatMoney(calc.accumulatedDep) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-extrabold text-emerald-700 whitespace-nowrap align-top pt-3.5">
                      {calc.nbv !== null ? formatMoney(calc.nbv) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap align-top pt-3.5">
                      {calc.status === 'Fully Depreciated' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          Fully Dep.
                        </span>
                      ) : calc.status === 'Active' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Active
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          Missing Data
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-center print:hidden align-top pt-3">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition-colors"
                        title="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-sky-50/70 border-t border-slate-200 font-bold text-slate-900">
                <tr>
                  <td colSpan={5} className="py-3 px-4 uppercase tracking-wider text-[11px]">
                    Total ({rows.length} assets)
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono whitespace-nowrap">
                    {formatMoney(totalPurchaseCost)}
                  </td>
                  <td className="py-3 px-2.5 text-center text-slate-400">—</td>
                  <td className="py-3 px-2.5 text-center text-slate-400">—</td>
                  <td className="py-3 px-2.5 text-right font-mono text-[#006EB5] whitespace-nowrap">
                    {formatMoney(totalMonthlyDep)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono text-rose-600 whitespace-nowrap">
                    {formatMoney(totalAccumulatedDep)}
                  </td>
                  <td className="py-3 px-2.5 text-right font-mono text-emerald-700 text-sm whitespace-nowrap">
                    {formatMoney(totalNbv)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
