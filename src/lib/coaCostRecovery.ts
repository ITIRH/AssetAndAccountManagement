import * as XLSX from 'xlsx';
import type { ApamaMailboxRecord } from '@/lib/apamaMailboxes';

export const FCR_CSV_HEADERS = [
  'Title',
  'License Type',
  'Total Fee',
  'Status',
  'Billing Period',
  'Operating Unit',
  'Fund Code',
  'Cost Center (Dept ID)',
  'Agency (Business Unit)',
  'Output Project',
  'Task Number (Activity)',
  'Responsible Party',
  'Funding Source (Donor)',
  'Contract Number / Award',
  'Notes from Finance',
] as const;

export type FcrCsvHeader = (typeof FCR_CSV_HEADERS)[number];

export interface CoaFields {
  operatingUnit: string;
  fundCode: string;
  costCenter: string;
  agency: string;
  outputProject: string;
  taskNumber: string;
  responsibleParty: string;
  fundingSource: string;
  contractNumber: string;
}

export type CoaSource = 'finance' | 'newcomer' | 'missing' | 'manual';

export interface EditableCostRecoveryRow extends CoaFields {
  id: string;
  title: string;
  licenseType: string;
  totalFee: string;
  status: string;
  billingPeriod: string;
  notesFromFinance: string;
  // Metadata (not exported to Finance CSV)
  fullName: string;
  empType: string;
  costRecoveryType: string;
  apamaLicense: string;
  coaSource: CoaSource;
  sourceDetail: string;
  sourceHint: string;
  feeRatio?: number;
  isEdited?: boolean;
}

export interface ParsedTabularFile {
  fileName: string;
  headers: string[];
  rows: Record<string, string>[];
}

export interface FinanceDatasetSummary {
  fileName: string;
  rowCount: number;
  uniqueEmailCount: number;
  latestBillingPeriod: string;
  suggestedNextBillingPeriod: string;
  detectedE5Fee: string;
  detectedE3Fee: string;
  rows: Record<string, string>[];
}

export interface NewcomerDatasetSummary {
  fileName: string;
  rowCount: number;
  hasDedicatedCoaColumns: boolean;
  detectedCoaColumns: string[];
  rows: Record<string, string>[];
}

export const DEFAULT_NEWCOMER_MAX_AGE_MONTHS = 12;

export interface BuildCostRecoveryOptions {
  billingPeriod: string;
  defaultStatus: string;
  e5Fee: string;
  e3Fee: string;
  newcomerMaxAgeMonths?: number;
  referenceDate?: Date;
}

export const EMPTY_COA: CoaFields = {
  operatingUnit: '',
  fundCode: '',
  costCenter: '',
  agency: '',
  outputProject: '',
  taskNumber: '',
  responsibleParty: '',
  fundingSource: '',
  contractNumber: '',
};

const COA_FIELD_KEYS: (keyof CoaFields)[] = [
  'operatingUnit',
  'fundCode',
  'costCenter',
  'agency',
  'outputProject',
  'taskNumber',
  'responsibleParty',
  'fundingSource',
  'contractNumber',
];

export function hasAnyCoa(coa: Partial<CoaFields> | null | undefined): boolean {
  if (!coa) return false;
  return COA_FIELD_KEYS.some((k) => Boolean((coa[k] || '').trim()));
}

export function countFilledCoaFields(coa: Partial<CoaFields> | null | undefined): number {
  if (!coa) return 0;
  return COA_FIELD_KEYS.filter((k) => Boolean((coa[k] || '').trim())).length;
}

export function cleanCellValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/\u00A0/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[^>]+(>|$)/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const PLACEHOLDER_COA_REGEX = /^(?:x+|n\/?a|tbd|tba|none|null|nil|no|pending|missing|-+|\?+|\.+)$/i;

export function isPlaceholderCoaValue(val: string): boolean {
  const cleaned = cleanCellValue(val);
  if (!cleaned) return true;
  return PLACEHOLDER_COA_REGEX.test(cleaned);
}

export function cleanCoaCellValue(raw: unknown): string {
  const cleaned = cleanCellValue(raw);
  return isPlaceholderCoaValue(cleaned) ? '' : cleaned;
}

export function normalizeEmail(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const match = s.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return match ? match[0].toLowerCase() : s.replace(/\s+/g, '').toLowerCase();
}

export function normalizeName(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * RFC 4180 CSV parser preserving leading zeros, quoted newlines, and UTF-8 BOM.
 */
export function parseCsvText(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const cleanText = text.replace(/^\uFEFF/, '');
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        matrix.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        matrix.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    matrix.push(row);
  }

  // Drop trailing completely empty lines
  while (matrix.length > 0 && matrix[matrix.length - 1].every((c) => c.trim() === '')) {
    matrix.pop();
  }

  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  const rawHeaders = matrix[0].map((h, idx) => h.trim() || `Column_${idx + 1}`);
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (cells.every((c) => c.trim() === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      obj[rawHeaders[c]] = cells[c] ?? '';
    }
    rows.push(obj);
  }

  return { headers: rawHeaders, rows };
}

/**
 * Parses an uploaded CSV or Excel (.xlsx/.xls) File into normalized row objects.
 */
export async function parseUploadedTabularFile(file: File): Promise<ParsedTabularFile> {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    const { headers, rows } = parseCsvText(text);
    return { fileName: file.name, headers, rows };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { fileName: file.name, headers: [], rows: [] };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (matrix.length === 0) {
    return { fileName: file.name, headers: [], rows: [] };
  }

  const headers = (matrix[0] || []).map((h, idx) => String(h ?? '').trim() || `Column_${idx + 1}`);
  const rows: Record<string, string>[] = [];
  for (let r = 1; r < matrix.length; r++) {
    const line = matrix[r] || [];
    const strLine = line.map((c) => String(c ?? ''));
    if (strLine.every((c) => c.trim() === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = strLine[c] ?? '';
    }
    rows.push(obj);
  }

  return { fileName: file.name, headers, rows };
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function getFieldByAliases(row: Record<string, string>, aliases: string[]): string {
  const normalizedMap = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeHeaderKey(k), v);
  }
  for (const alias of aliases) {
    const key = normalizeHeaderKey(alias);
    if (normalizedMap.has(key)) {
      const val = normalizedMap.get(key);
      if (val !== undefined && String(val).trim() !== '') {
        return String(val);
      }
    }
  }
  return '';
}

const COA_HEADER_ALIASES: Record<keyof CoaFields, string[]> = {
  operatingUnit: ['Operating Unit', 'Oper Unit', 'Oper. Unit', 'Op Unit', 'OU', 'COA Operating Unit'],
  fundCode: ['Fund Code', 'Fund', 'COA Fund Code', 'COA Fund'],
  costCenter: [
    'Cost Center (Dept ID)',
    'Cost Center',
    'Cost Centre',
    'Dept ID',
    'DeptID',
    'Department ID',
    'Dept',
    'Department',
    'Expenditure Organization',
    'Expenditure Org',
    'Exp Org',
  ],
  agency: [
    'Agency (Business Unit)',
    'PC Bus Unit',
    'PC Business Unit',
    'Bus Unit',
    'Agency',
    'Business Unit',
    'BU',
  ],
  outputProject: ['Output Project', 'Project Number', 'Project ID', 'Project', 'Output'],
  taskNumber: [
    'Task Number (Activity)',
    'Task / Activity Number',
    'Task Number',
    'Task (Activity)',
    'Activity Number',
    'Activity',
    'Task',
  ],
  responsibleParty: [
    'Responsible Party',
    'Resp Party',
    'Impl Agent',
    'Implementing Agent',
    'Implementing Partner',
    'Impl Agency',
  ],
  fundingSource: ['Funding Source (Donor)', 'Funding Source', 'Funding Source Name', 'Donor', 'Donor Code'],
  contractNumber: [
    'Contract Number / Award',
    'Award/ Contract',
    'Contract / Award',
    'Award / Contract',
    'Contract Number',
    'Award Number',
    'Award',
    'Contract',
  ],
};

export function detectCoaHeaders(headers: string[]): string[] {
  const matched: string[] = [];
  const normHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeaderKey(h) }));
  for (const aliases of Object.values(COA_HEADER_ALIASES)) {
    const normAliases = new Set(aliases.map(normalizeHeaderKey));
    const found = normHeaders.find((h) => normAliases.has(h.norm));
    if (found) matched.push(found.raw);
  }
  return matched;
}

const REGIONAL_BUR_EUROPE_CIS_REGEX =
  /^regional\s+bur(?:eau)?(?:\s+for)?\s+europe\s*(?:&|and)\s*cis$/i;

export function normalizeOperatingUnitValue(raw: string): string {
  const cleaned = cleanCoaCellValue(raw);
  if (!cleaned) return '';
  if (REGIONAL_BUR_EUROPE_CIS_REGEX.test(cleaned)) {
    return 'UNDP-IRH';
  }
  return cleaned;
}

export function extractCoaFromColumns(row: Record<string, string>): CoaFields {
  return {
    operatingUnit: normalizeOperatingUnitValue(getFieldByAliases(row, COA_HEADER_ALIASES.operatingUnit)),
    fundCode: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.fundCode)),
    costCenter: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.costCenter)),
    agency: normalizeOperatingUnitValue(getFieldByAliases(row, COA_HEADER_ALIASES.agency)),
    outputProject: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.outputProject)),
    taskNumber: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.taskNumber)),
    responsibleParty: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.responsibleParty)),
    fundingSource: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.fundingSource)),
    contractNumber: cleanCoaCellValue(getFieldByAliases(row, COA_HEADER_ALIASES.contractNumber)),
  };
}

/**
 * Parse Billing Period string into comparable rank:
 * e.g. "2026 Qtr 4" -> { year: 2026, quarter: 4 }
 *      "Qtr 1, Qtr 2" -> { year: 0, quarter: 2 }
 *      "Annually" -> { year: 0, quarter: 4 }
 */
export function parseBillingPeriodRank(period: string): { year: number; quarter: number } {
  const s = (period || '').trim();
  const yearMatch = s.match(/\b(20\d{2})\b/);
  const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : 0;

  let maxQuarter = 0;
  const qRegex = /(?:qtr|quarter|q)\s*([1-4])/gi;
  let m: RegExpExecArray | null;
  while ((m = qRegex.exec(s)) !== null) {
    const q = Number.parseInt(m[1], 10);
    if (q > maxQuarter) maxQuarter = q;
  }

  if (maxQuarter === 0 && /annual/i.test(s)) {
    maxQuarter = 4;
  }

  return { year, quarter: maxQuarter };
}

export function suggestNextBillingPeriod(latestPeriod: string): string {
  const { year, quarter } = parseBillingPeriodRank(latestPeriod);
  if (year > 0 && quarter > 0) {
    if (quarter >= 4) return `${year + 1} Qtr 1`;
    return `${year} Qtr ${quarter + 1}`;
  }
  const now = new Date();
  const q = Math.floor(now.getMonth() / 3) + 1;
  return `${now.getFullYear()} Qtr ${q}`;
}

export function summarizeFinanceFile(parsed: ParsedTabularFile): FinanceDatasetSummary {
  const uniqueEmails = new Set<string>();
  let bestYear = -1;
  let bestQuarter = -1;
  let latestBillingPeriod = '';

  const e5Fees: { rank: number; idx: number; fee: string }[] = [];
  const e3Fees: { rank: number; idx: number; fee: string }[] = [];

  parsed.rows.forEach((row, idx) => {
    const email = normalizeEmail(getFieldByAliases(row, ['Title', 'Mail', 'Email', 'Email Address']));
    if (email) uniqueEmails.add(email);

    const period = cleanCellValue(getFieldByAliases(row, ['Billing Period', 'Period']));
    const { year, quarter } = parseBillingPeriodRank(period);
    const rank = year * 10 + quarter;
    if (period && (year > bestYear || (year === bestYear && quarter > bestQuarter))) {
      bestYear = year;
      bestQuarter = quarter;
      latestBillingPeriod = period;
    }

    const lic = cleanCellValue(getFieldByAliases(row, ['License Type', 'License'])).toLowerCase();
    const fee = cleanCellValue(getFieldByAliases(row, ['Total Fee', 'Fee', 'Amount']));
    const numericFee = Number.parseFloat(fee);
    // Filter out half-quarter / upgrade difference outlier fees when detecting standard quarterly rate
    if (Number.isFinite(numericFee) && numericFee > 0 && !lic.includes('%50') && !lic.includes('50%')) {
      if (lic.includes('e5') && numericFee >= 200 && numericFee <= 320) {
        e5Fees.push({ rank, idx, fee });
      } else if (lic.includes('e3') && numericFee >= 100 && numericFee <= 180) {
        e3Fees.push({ rank, idx, fee });
      }
    }
  });

  const pickMostRecentMode = (items: { rank: number; idx: number; fee: string }[], fallback: string) => {
    if (items.length === 0) return fallback;
    const maxRank = Math.max(...items.map((i) => i.rank));
    const top = items.filter((i) => i.rank === maxRank);
    const counts = new Map<string, number>();
    for (const t of top) {
      counts.set(t.fee, (counts.get(t.fee) || 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return sorted[0]?.[0] || fallback;
  };

  return {
    fileName: parsed.fileName,
    rowCount: parsed.rows.length,
    uniqueEmailCount: uniqueEmails.size,
    latestBillingPeriod,
    suggestedNextBillingPeriod: suggestNextBillingPeriod(latestBillingPeriod),
    detectedE5Fee: pickMostRecentMode(e5Fees, '251.58'),
    detectedE3Fee: pickMostRecentMode(e3Fees, '131.94'),
    rows: parsed.rows,
  };
}

export function summarizeNewcomerFile(parsed: ParsedTabularFile): NewcomerDatasetSummary {
  const detectedCoaColumns = detectCoaHeaders(parsed.headers);
  return {
    fileName: parsed.fileName,
    rowCount: parsed.rows.length,
    hasDedicatedCoaColumns: detectedCoaColumns.length >= 2,
    detectedCoaColumns,
    rows: parsed.rows,
  };
}

interface ParsedFcrCandidate {
  idx: number;
  email: string;
  licenseType: string;
  totalFee: string;
  status: string;
  billingPeriod: string;
  notesFromFinance: string;
  coa: CoaFields;
  rankYear: number;
  rankQuarter: number;
  isMailboxLicense: boolean;
}

export type LicenseTier = 'E5' | 'E3' | 'OTHER';

export function parseFeeNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw ?? '')
    .replace(/[$,\s]/g, '')
    .trim();
  if (!cleaned) return null;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function detectLicenseTier(licenseType: string): LicenseTier {
  const s = (licenseType || '').trim();
  if (/\be5\b/i.test(s)) return 'E5';
  if (/\be3\b/i.test(s)) return 'E3';
  return 'OTHER';
}

export function parseLicensePercentageRatio(licenseType: string): number | null {
  const s = (licenseType || '').trim();
  const m = s.match(/(?:%\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*%)/i);
  if (!m) return null;
  const pct = Number.parseFloat(m[1] ?? m[2]);
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 100) return null;
  return pct / 100;
}

export function getExpectedLicenseFee(
  licenseType: string,
  e5Fee: string,
  e3Fee: string
): number | null {
  const tier = detectLicenseTier(licenseType);
  if (tier === 'E5') {
    const n = parseFeeNumber(e5Fee);
    return n !== null && n > 0 ? roundCurrency(n) : null;
  }
  if (tier === 'E3') {
    const n = parseFeeNumber(e3Fee);
    return n !== null && n > 0 ? roundCurrency(n) : null;
  }
  return null;
}

/**
 * Allocates a full quarterly fee across split rows using integer cents (largest-remainder method)
 * so the split fees ALWAYS sum to the exact base fee down to the penny.
 */
export function allocateSplitFees(baseFee: number, ratios: number[]): string[] {
  if (ratios.length === 0) return [];
  const totalCents = Math.round(baseFee * 100);
  if (ratios.length === 1) {
    const ratio = Number.isFinite(ratios[0]) && ratios[0] > 0 ? ratios[0] : 1;
    return [(Math.round(totalCents * ratio) / 100).toFixed(2)];
  }

  const safeRatios = ratios.map((r) => (Number.isFinite(r) && r > 0 ? r : 0));
  const sumRatios = safeRatios.reduce((acc, r) => acc + r, 0);
  const normalized =
    sumRatios > 0
      ? safeRatios.map((r) => r / sumRatios)
      : ratios.map(() => 1 / ratios.length);

  const exactCents = normalized.map((r) => totalCents * r);
  const floored = exactCents.map((c) => Math.floor(c));
  let remainder = totalCents - floored.reduce((acc, c) => acc + c, 0);

  const order = exactCents
    .map((c, idx) => ({ idx, frac: c - floored[idx] }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);

  for (let i = 0; i < remainder && i < order.length; i++) {
    floored[order[i].idx] += 1;
  }

  return floored.map((c) => (c / 100).toFixed(2));
}

interface PeriodFeeRates {
  byPeriod: Map<string, { e5: number | null; e3: number | null }>;
  overall: { e5: number | null; e3: number | null };
}

function pickNumericMode(values: number[]): number | null {
  if (values.length === 0) return null;
  const counts = new Map<string, { val: number; count: number }>();
  for (const v of values) {
    const key = v.toFixed(2);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { val: v, count: 1 });
  }
  const sorted = [...counts.values()].sort((a, b) => b.count - a.count || b.val - a.val);
  return sorted[0]?.val ?? null;
}

function buildFinanceLookup(fcrRows: Record<string, string>[]): {
  byEmail: Map<string, ParsedFcrCandidate[]>;
  periodRates: PeriodFeeRates;
} {
  const map = new Map<string, ParsedFcrCandidate[]>();
  const periodBuckets = new Map<string, { e5: number[]; e3: number[] }>();
  const overallE5: number[] = [];
  const overallE3: number[] = [];

  fcrRows.forEach((row, idx) => {
    const email = normalizeEmail(getFieldByAliases(row, ['Title', 'Mail', 'Email', 'Email Address']));
    if (!email) return;

    const licenseType = cleanCellValue(getFieldByAliases(row, ['License Type', 'License']));
    const billingPeriod = cleanCellValue(getFieldByAliases(row, ['Billing Period', 'Period']));
    const { year, quarter } = parseBillingPeriodRank(billingPeriod);
    const totalFee = cleanCellValue(getFieldByAliases(row, ['Total Fee', 'Fee']));

    const candidate: ParsedFcrCandidate = {
      idx,
      email,
      licenseType,
      totalFee,
      status: cleanCellValue(getFieldByAliases(row, ['Status'])),
      billingPeriod,
      notesFromFinance: cleanCellValue(getFieldByAliases(row, ['Notes from Finance', 'Notes'])),
      coa: extractCoaFromColumns(row),
      rankYear: year,
      rankQuarter: quarter,
      isMailboxLicense: /ict collaboration bundle|e5|e3/i.test(licenseType),
    };

    const existing = map.get(email);
    if (existing) existing.push(candidate);
    else map.set(email, [candidate]);

    // Collect full-rate quarterly fees per period to accurately distinguish splits from full-fee duplicates
    const feeNum = parseFeeNumber(totalFee);
    const tier = detectLicenseTier(licenseType);
    const hasPctSuffix = parseLicensePercentageRatio(licenseType) !== null;
    if (feeNum !== null && feeNum > 0 && !hasPctSuffix && (tier === 'E5' || tier === 'E3')) {
      const inRange =
        (tier === 'E5' && feeNum >= 180 && feeNum <= 380) ||
        (tier === 'E3' && feeNum >= 90 && feeNum <= 220);
      if (inRange) {
        const pKey = `${year}-${quarter}`;
        let bucket = periodBuckets.get(pKey);
        if (!bucket) {
          bucket = { e5: [], e3: [] };
          periodBuckets.set(pKey, bucket);
        }
        if (tier === 'E5') {
          bucket.e5.push(feeNum);
          overallE5.push(feeNum);
        } else {
          bucket.e3.push(feeNum);
          overallE3.push(feeNum);
        }
      }
    }
  });

  // Sort each email's rows from most recent to oldest
  for (const [, list] of map) {
    list.sort((a, b) => {
      if (a.rankYear !== b.rankYear) return b.rankYear - a.rankYear;
      if (a.rankQuarter !== b.rankQuarter) return b.rankQuarter - a.rankQuarter;
      if (a.isMailboxLicense !== b.isMailboxLicense) return a.isMailboxLicense ? -1 : 1;
      return b.idx - a.idx;
    });
  }

  const byPeriod = new Map<string, { e5: number | null; e3: number | null }>();
  for (const [pKey, bucket] of periodBuckets) {
    byPeriod.set(pKey, {
      e5: pickNumericMode(bucket.e5),
      e3: pickNumericMode(bucket.e3),
    });
  }

  return {
    byEmail: map,
    periodRates: {
      byPeriod,
      overall: {
        e5: pickNumericMode(overallE5),
        e3: pickNumericMode(overallE3),
      },
    },
  };
}

/**
 * Extracts COA fields from free-text Newcomer comments (Creators Comments / Comment).
 * Supports:
 *  1) Tab-separated table with header + data row
 *  2) Raw tab-separated PTAEO line (8-10 tab-separated columns)
 *  3) Labeled key: value or label \n value blocks
 *  4) Inline comma-separated key-value COA summary
 */
export function parseCoaFromFreeText(text: string): CoaFields {
  const result: CoaFields = { ...EMPTY_COA };
  if (!text || !text.trim()) return result;

  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());

  // 1) Check for tab-separated header + value table
  for (let i = 0; i < lines.length - 1; i++) {
    const headerCells = lines[i].split('\t').map((c) => c.trim()).filter(Boolean);
    const valueCells = lines[i + 1].split('\t').map((c) => c.trim());
    if (headerCells.length >= 4 && valueCells.length >= 4) {
      const tempRow: Record<string, string> = {};
      const rawHeaders = lines[i].split('\t').map((c) => c.trim());
      for (let c = 0; c < rawHeaders.length; c++) {
        if (rawHeaders[c]) {
          tempRow[rawHeaders[c]] = valueCells[c] ?? '';
        }
      }
      const extracted = extractCoaFromColumns(tempRow);
      // Extract fund code from pipe-delimited Funding Source if missing (e.g. UNDP|11300|XB GMS...|00012|...)
      if (!extracted.fundCode && extracted.fundingSource.includes('|')) {
        const parts = extracted.fundingSource.split('|').map((p) => p.trim());
        if (parts[1] && /^\d{4,6}$/.test(parts[1])) extracted.fundCode = parts[1];
      }
      if (countFilledCoaFields(extracted) >= 3) {
        return extracted;
      }
    }
  }

  // 2) Check for raw tab-separated PTAEO line without header row
  for (const line of lines) {
    const parts = line.split('\t').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 8 && parts.length <= 10) {
      // Pattern A: UNDP1 | IRH | 11300 | 57401 | SVK10 | 93600 | 93600.80 | MISCCOSTS | 001981 | 00012
      if (/^UNDP\d?$/i.test(parts[0]) && /^\d{4,6}$/.test(parts[2])) {
        return {
          agency: parts[0],
          operatingUnit: parts[1],
          fundCode: parts[2],
          costCenter: parts[3],
          outputProject: parts[5] || '',
          contractNumber: parts[6] || '',
          taskNumber: parts[7] || '',
          responsibleParty: parts[8] || '',
          fundingSource: parts[9] || '',
        };
      }
      // Pattern B: IRH | 11300 | 57401 | SVK10 | 93595 | 1221277 | INTERNSHIP | 001981 | UNDP|11300|...
      if (/^[A-Z0-9]{2,6}$/i.test(parts[0]) && /^\d{4,6}$/.test(parts[1]) && /^\d{4,6}$/.test(parts[2])) {
        return {
          operatingUnit: parts[0],
          fundCode: parts[1],
          costCenter: parts[2],
          agency: 'UNDP-IRH',
          outputProject: parts[4] || '',
          contractNumber: parts[5] || '',
          taskNumber: parts[6] || '',
          responsibleParty: parts[7] || '',
          fundingSource: parts[8] || '',
        };
      }
      // Pattern C: Project | Task | Business Unit | Exp Org | Fund | Contract | Donor | Resp Party
      if (/^\d{5,8}\b/.test(parts[0]) && /undp/i.test(parts[2])) {
        return {
          operatingUnit: parts[2].includes('IRH') ? 'IRH' : '',
          agency: parts[2],
          costCenter: parts[3] || '',
          fundCode: parts[4] || '',
          outputProject: parts[0],
          taskNumber: parts[1] || '',
          contractNumber: parts[5] || '',
          fundingSource: parts[6] || '',
          responsibleParty: parts[7] || '',
        };
      }
    }
  }

  // 3) Key-Value patterns (either "Label: Value" on same line or "Label\nValue" on next non-empty line)
  // Order matters: more specific labels (like "Funding Source") MUST come before shorter ones (like "Fund").
  const labelPatterns: { field: keyof CoaFields; regex: RegExp }[] = [
    { field: 'fundingSource', regex: /^(?:[-•*]\s*)?(?:funding\s*source(?:\s*\(donor\))?|donor)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'operatingUnit', regex: /^(?:[-•*]\s*)?(?:operating\s*unit|oper\.?\s*unit|op\.?\s*unit|ou)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'fundCode', regex: /^(?:[-•*]\s*)?(?:fund\s*code|fund)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'costCenter', regex: /^(?:[-•*]\s*)?(?:cost\s*cent(?:er|re)(?:\s*\(dept\s*id\))?|dept\.?\s*id|expenditure\s*org(?:anization)?|exp\.?\s*org)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'agency', regex: /^(?:[-•*]\s*)?(?:agency(?:\s*\(business\s*unit\))?|business\s*unit)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'outputProject', regex: /^(?:[-•*]\s*)?(?:output\s*project|project\s*number|project\s*id|project)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'taskNumber', regex: /^(?:[-•*]\s*)?(?:task\s*\/?\s*activity\s*(?:number)?|task\s*number(?:\s*\(activity\))?|task|activity(?:\s*number)?)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'responsibleParty', regex: /^(?:[-•*]\s*)?(?:responsible\s*party|resp\.?\s*party)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
    { field: 'contractNumber', regex: /^(?:[-•*]\s*)?(?:contract\s*(?:number\s*)?\/?\s*award|award\s*\/?\s*contract|contract\s*number|award\s*number(?:\s*\([^)]+\))?|contract|award)\b\s*(?:[:=-]\s*|\s+|$)(.*)$/i },
  ];

  const isAnyLabelLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    return labelPatterns.some(({ regex }) => {
      const m = trimmed.match(regex);
      return Boolean(m && m[1].trim() === '');
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    for (const { field, regex } of labelPatterns) {
      const m = trimmed.match(regex);
      if (!m) continue;
      let val = m[1].trim();
      if (!val) {
        // Look ahead to next non-empty line if it is not another label
        for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) {
          const nextLine = lines[j].trim();
          if (!nextLine) continue;
          if (!isAnyLabelLine(nextLine)) {
            val = nextLine;
            i = j;
          }
          break;
        }
      }
      if (val && !result[field]) {
        result[field] = cleanCellValue(val);
      }
      break;
    }
  }

  // 4) Inline comma-separated pattern (e.g. "UNDP-IRH, fund 02300, donor 000012, project 00093597, task/activity INTERNSHIP, award/contract 1221277")
  if (countFilledCoaFields(result) < 2) {
    const flat = cleanCellValue(text);
    const inlinePairs: { field: keyof CoaFields; regex: RegExp }[] = [
      { field: 'fundCode', regex: /\bfund(?:\s+code)?\s*[:=]?\s*([A-Z0-9]{4,8})\b/i },
      { field: 'outputProject', regex: /\bproject(?:\s+number)?\s*[:=]?\s*([0-9]{5,10})\b/i },
      { field: 'taskNumber', regex: /\btask\/?activity\s*[:=]?\s*([^,;]+)/i },
      { field: 'contractNumber', regex: /\b(?:award\/?contract|contract\/?award|award|contract)\s*[:=]?\s*([0-9A-Z.-]{5,15})\b/i },
      { field: 'fundingSource', regex: /\bfunding\s+source\s*[:=]?\s*([^,;]+)/i },
    ];
    for (const { field, regex } of inlinePairs) {
      const m = flat.match(regex);
      if (m && m[1] && !result[field]) {
        result[field] = cleanCellValue(m[1]);
      }
    }
    if (countFilledCoaFields(result) >= 2) {
      const donorMatch = flat.match(/\bdonor\s*[:=]?\s*([0-9]{4,8})\b/i);
      if (!result.fundingSource && donorMatch) result.fundingSource = donorMatch[1];
      if (!result.agency && /\bUNDP-IRH\b/i.test(flat)) result.agency = 'UNDP-IRH';
      if (!result.operatingUnit && /\bIRH\b/.test(flat)) result.operatingUnit = 'IRH';
      const ccMatch = flat.match(/\b(574\d{2}|286\d{2}|29\d{3}|B0574)\b/);
      if (!result.costCenter && ccMatch) result.costCenter = ccMatch[1];
      const rpMatch = flat.match(/\b(001981)\b/);
      if (!result.responsibleParty && rpMatch) result.responsibleParty = rpMatch[1];
    }
  }

  // Require at least 2 COA fields to avoid false positives from casual prose
  if (countFilledCoaFields(result) < 2) {
    return { ...EMPTY_COA };
  }

  // Fill fund code from pipe-delimited funding source if missing
  if (!result.fundCode && result.fundingSource.includes('|')) {
    const parts = result.fundingSource.split('|').map((p) => p.trim());
    if (parts[1] && /^\d{4,6}$/.test(parts[1])) result.fundCode = parts[1];
  }

  // Normalize known Operating Unit / Agency aliases
  result.operatingUnit = normalizeOperatingUnitValue(result.operatingUnit);
  result.agency = normalizeOperatingUnitValue(result.agency);

  return result;
}

interface ParsedNewcomerRecord {
  idx: number;
  createdMs: number;
  createdRaw: string;
  firstNameNorm: string;
  lastNameNorm: string;
  fullNameNorm: string;
  nameTokens: string[];
  undpEmail: string;
  currentEmail: string;
  teamUnit: string;
  comment: string;
  creatorsComments: string;
  coa: CoaFields;
  coaFromColumns: boolean;
}

function parseDateMs(raw: string): number {
  const s = (raw || '').trim();
  if (!s) return 0;

  // Handle DD.MM.YYYY (e.g. 14.12.2026)
  const dotMatch = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dotMatch) {
    const [, dd, mm, yyyy, hh = '0', mi = '0', ss = '0'] = dotMatch;
    return new Date(
      Number.parseInt(yyyy, 10),
      Number.parseInt(mm, 10) - 1,
      Number.parseInt(dd, 10),
      Number.parseInt(hh, 10),
      Number.parseInt(mi, 10),
      Number.parseInt(ss, 10)
    ).getTime();
  }

  // Handle SharePoint US M/D/YYYY [H:mm[:ss]]
  const slashMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (slashMatch) {
    const [, mm, dd, yyyy, hh = '0', mi = '0', ss = '0'] = slashMatch;
    const mNum = Number.parseInt(mm, 10);
    const dNum = Number.parseInt(dd, 10);
    // If first number > 12, interpret as DD/MM/YYYY
    const monthIdx = mNum > 12 ? dNum - 1 : mNum - 1;
    const dayNum = mNum > 12 ? mNum : dNum;
    return new Date(
      Number.parseInt(yyyy, 10),
      monthIdx,
      dayNum,
      Number.parseInt(hh, 10),
      Number.parseInt(mi, 10),
      Number.parseInt(ss, 10)
    ).getTime();
  }

  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function computeNewcomerCutoffMs(maxAgeMonths: number, referenceDate?: Date): number {
  const ref = referenceDate ? new Date(referenceDate.getTime()) : new Date();
  const months = Math.max(0, Math.floor(maxAgeMonths));
  ref.setMonth(ref.getMonth() - months);
  return ref.getTime();
}

function parseNewcomerRecords(rows: Record<string, string>[]): ParsedNewcomerRecord[] {
  return rows.map((row, idx) => {
    const first = cleanCellValue(
      getFieldByAliases(row, ['First Name or Prefered Name', 'First Name', 'First Name or Preferred Name'])
    );
    const last = cleanCellValue(getFieldByAliases(row, ['Last Name', 'Surname']));
    const firstNameNorm = normalizeName(first);
    const lastNameNorm = normalizeName(last);
    const fullNameNorm = normalizeName(`${first} ${last}`);
    const nameTokens = fullNameNorm ? fullNameNorm.split(' ').filter(Boolean) : [];

    const undpEmail = normalizeEmail(getFieldByAliases(row, ['UNDP Email Address', 'UNDP Email', 'Mail']));
    const currentEmail = normalizeEmail(
      getFieldByAliases(row, ['Current Email Address', 'Email Address', 'Email'])
    );
    const createdRaw = cleanCellValue(
      getFieldByAliases(row, ['Created', 'Created Date', 'First Day in the Office'])
    );
    const comment = String(getFieldByAliases(row, ['Comment', 'Comments', 'IT Comment']) || '').trim();
    const creatorsComments = String(
      getFieldByAliases(row, ['Creators Comments', "Creator's Comments", 'Creator Comments']) || ''
    ).trim();

    const colCoa = extractCoaFromColumns(row);
    const colHasCoa = hasAnyCoa(colCoa);
    let finalCoa = colCoa;

    if (!colHasCoa) {
      const fromCreators = parseCoaFromFreeText(creatorsComments);
      const fromComment = parseCoaFromFreeText(comment);
      finalCoa = hasAnyCoa(fromComment) ? fromComment : fromCreators;
    }

    return {
      idx,
      createdMs: parseDateMs(createdRaw),
      createdRaw,
      firstNameNorm,
      lastNameNorm,
      fullNameNorm,
      nameTokens,
      undpEmail,
      currentEmail,
      teamUnit: cleanCellValue(getFieldByAliases(row, ['Team/Unit', 'Team', 'Unit'])),
      comment,
      creatorsComments,
      coa: finalCoa,
      coaFromColumns: colHasCoa,
    };
  });
}

function escapeRegexLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesFirstLastRegex(
  candidateFirstNorm: string,
  candidateLastNorm: string,
  targetTextNorm: string
): boolean {
  if (!candidateFirstNorm || !candidateLastNorm || !targetTextNorm) return false;
  // Use the primary first token (handles middle names in Newcomer "First Name" like "Marina Fawn")
  const firstPrimary = candidateFirstNorm.split(' ')[0];
  const lastTokens = candidateLastNorm.split(' ').filter(Boolean);
  if (!firstPrimary || lastTokens.length === 0) return false;

  const firstEsc = escapeRegexLiteral(firstPrimary);
  const lastEsc = lastTokens.map(escapeRegexLiteral).join('\\s+');
  // Match "first ... last" (allowing optional middle name tokens between first and last)
  const forwardRegex = new RegExp(`\\b${firstEsc}\\b(?:\\s+\\S+){0,2}\\s+\\b${lastEsc}\\b`, 'i');
  return forwardRegex.test(targetTextNorm);
}

function findMatchingNewcomers(
  mailbox: ApamaMailboxRecord,
  newcomers: ParsedNewcomerRecord[]
): { matches: ParsedNewcomerRecord[]; matchMethod: 'email' | 'name' | 'name-regex' | null } {
  const email = normalizeEmail(mailbox.mail);
  const emailLocalNorm = email ? normalizeName(email.split('@')[0].replace(/[._-]+/g, ' ')) : '';
  const fullNameNorm = normalizeName(mailbox.fullName);

  const sortLatestFirst = (arr: ParsedNewcomerRecord[]) =>
    [...arr].sort((a, b) => {
      if (a.createdMs !== b.createdMs) return b.createdMs - a.createdMs;
      return b.idx - a.idx;
    });

  // 1) Exact email match against UNDP Email Address or Current Email Address
  if (email) {
    const byEmail = newcomers.filter((n) => n.undpEmail === email || n.currentEmail === email);
    if (byEmail.length > 0) {
      return { matches: sortLatestFirst(byEmail), matchMethod: 'email' };
    }
  }

  // 2) Exact normalized Full Name match (for rows where UNDP Email Address is empty or differs)
  if (fullNameNorm) {
    const byExactName = newcomers.filter(
      (n) => !n.undpEmail && n.fullNameNorm && n.fullNameNorm === fullNameNorm
    );
    if (byExactName.length > 0) {
      return { matches: sortLatestFirst(byExactName), matchMethod: 'name' };
    }
  }

  // 3) Regex match using First Name + Last Name against APAMA Full Name and APAMA Mail local-part
  if (fullNameNorm || emailLocalNorm) {
    const byRegex = newcomers.filter((n) => {
      // Only fall back to name regex when UNDP Email Address is empty (or matches email)
      if (n.undpEmail && email && n.undpEmail !== email) return false;
      return (
        matchesFirstLastRegex(n.firstNameNorm, n.lastNameNorm, fullNameNorm) ||
        matchesFirstLastRegex(n.firstNameNorm, n.lastNameNorm, emailLocalNorm)
      );
    });
    if (byRegex.length > 0) {
      return { matches: sortLatestFirst(byRegex), matchMethod: 'name-regex' };
    }
  }

  return { matches: [], matchMethod: null };
}

export function mapApamaLicenseType(apamaLicense: string): string {
  const upper = (apamaLicense || '').trim().toUpperCase();
  if (upper === 'E5') return 'ICT collaboration bundle - E5';
  if (upper === 'E3') return 'ICT collaboration bundle - E3';
  return apamaLicense.trim() || 'ICT collaboration bundle - E3';
}

export function computeDefaultFee(
  licenseType: string,
  e5Fee: string,
  e3Fee: string,
  feeRatio?: number
): string {
  const baseNum = getExpectedLicenseFee(licenseType, e5Fee, e3Fee);
  if (baseNum === null) return '';

  const tier = detectLicenseTier(licenseType);
  const baseStr = tier === 'E5' ? e5Fee : tier === 'E3' ? e3Fee : '';

  let effectiveRatio =
    typeof feeRatio === 'number' && Number.isFinite(feeRatio) && feeRatio > 0 ? feeRatio : 1;
  if (effectiveRatio === 1) {
    const pctRatio = parseLicensePercentageRatio(licenseType);
    if (pctRatio !== null) {
      effectiveRatio = pctRatio;
    }
  }

  if (Math.abs(effectiveRatio - 1) < 1e-6) {
    return baseStr;
  }

  return (baseNum * effectiveRatio).toFixed(2);
}

function getCoaSignature(coa: CoaFields): string {
  return COA_FIELD_KEYS.map((k) => (coa[k] || '').trim().toLowerCase()).join('|');
}

function buildSplitLicenseType(apamaLicense: string, fcrLicenseType: string): string {
  const base = mapApamaLicenseType(apamaLicense);
  const fcrTrim = (fcrLicenseType || '').trim();
  const suffixMatch = fcrTrim.match(/(\s*-\s*(?:%\d+(?:\.\d+)?|\d+(?:\.\d+)?%))$/i);
  if (suffixMatch) {
    return `${base}${suffixMatch[1]}`;
  }
  return base;
}

function isSupersededFinanceStatus(status: string): boolean {
  return /coa\s*to\s*be\s*revised|cancel|void|reject|duplicate/i.test((status || '').trim());
}

function pickBestFinanceRow(rows: ParsedFcrCandidate[]): ParsedFcrCandidate {
  const active = rows.filter((r) => !isSupersededFinanceStatus(r.status));
  const pool = active.length > 0 ? active : rows;
  return pool[pool.length - 1];
}

function resolveHistoricalRefFee(
  candidate: ParsedFcrCandidate,
  periodRates: PeriodFeeRates,
  fallbackFees: { e5: number | null; e3: number | null }
): number | null {
  const tier = detectLicenseTier(candidate.licenseType);
  if (tier === 'OTHER') return null;
  const pKey = `${candidate.rankYear}-${candidate.rankQuarter}`;
  const periodMatch = periodRates.byPeriod.get(pKey);
  if (tier === 'E5') {
    return periodMatch?.e5 ?? periodRates.overall.e5 ?? fallbackFees.e5;
  }
  return periodMatch?.e3 ?? periodRates.overall.e3 ?? fallbackFees.e3;
}

interface SelectedFinanceEntry {
  candidate: ParsedFcrCandidate;
  feeRatio: number;
  auditNote: string;
}

/**
 * Selects the latest COA entry (or split-COA entries) for an email from Finance Cost Recovery.
 * - Filters strictly to the latest billing period for that email & license category.
 * - Confirms true splits vs. duplicate full-fee entries by comparing the period's combined fee sum
 *   against the related license type's quarterly fee (E5 / E3).
 * - Deduplicates superseded ("COA to be revised") or duplicate full-fee rows while preserving true
 *   partial-fee splits even when one half needs COA revision.
 */
function selectLatestFinanceCoaEntries(
  fcrCandidates: ParsedFcrCandidate[],
  periodRates: PeriodFeeRates,
  fallbackFees: { e5: number | null; e3: number | null }
): SelectedFinanceEntry[] {
  const withCoa = fcrCandidates.filter((c) => hasAnyCoa(c.coa));
  if (withCoa.length === 0) return [];

  const latest = withCoa[0];
  // Collect all rows from the same latest billing period that match the same license category (mailbox bundle)
  let samePeriod = withCoa
    .filter(
      (c) =>
        c.rankYear === latest.rankYear &&
        c.rankQuarter === latest.rankQuarter &&
        c.isMailboxLicense === latest.isMailboxLicense
    )
    .sort((a, b) => a.idx - b.idx);

  if (samePeriod.length === 1) {
    const single = samePeriod[0];
    const pctRatio = parseLicensePercentageRatio(single.licenseType);
    return [{ candidate: single, feeRatio: pctRatio ?? 1, auditNote: '' }];
  }

  const refFee = resolveHistoricalRefFee(samePeriod[0], periodRates, fallbackFees);
  const tier = detectLicenseTier(samePeriod[0].licenseType);
  const periodLabel = samePeriod[0].billingPeriod || 'latest period';

  // Drop superseded ("COA to be revised"/cancelled) rows ONLY when the remaining active rows
  // already cover a full license fee (so a genuine split where one half is under revision is kept).
  const activeRows = samePeriod.filter((r) => !isSupersededFinanceStatus(r.status));
  if (activeRows.length > 0 && activeRows.length < samePeriod.length) {
    const activeByCoa = new Map<string, ParsedFcrCandidate>();
    for (const r of activeRows) {
      activeByCoa.set(getCoaSignature(r.coa), r);
    }
    const activeUnique = [...activeByCoa.values()];
    const activeFees = activeUnique.map((c) => parseFeeNumber(c.totalFee));
    const activeAllPositive = activeFees.every((f): f is number => f !== null && f > 0);
    const activeSum = activeAllPositive ? activeFees.reduce((acc, f) => acc + f, 0) : 0;
    if (refFee !== null && activeAllPositive && activeSum >= refFee * 0.9) {
      samePeriod = activeRows;
    }
  }

  if (samePeriod.length === 1) {
    const single = samePeriod[0];
    const pctRatio = parseLicensePercentageRatio(single.licenseType);
    return [
      {
        candidate: single,
        feeRatio: pctRatio ?? 1,
        auditNote: `Ignored superseded Finance CR row(s) in ${periodLabel}`,
      },
    ];
  }

  // Group rows by COA signature within the same latest billing period
  const distinctByCoa = new Map<string, ParsedFcrCandidate[]>();
  for (const row of samePeriod) {
    const sig = getCoaSignature(row.coa);
    const group = distinctByCoa.get(sig);
    if (group) group.push(row);
    else distinctByCoa.set(sig, [row]);
  }

  // Case 1: Multiple distinct COAs in the same latest billing period
  if (distinctByCoa.size > 1) {
    const selected = [...distinctByCoa.values()].map((group) => pickBestFinanceRow(group));
    selected.sort((a, b) => a.idx - b.idx);

    const parsedFees = selected.map((c) => parseFeeNumber(c.totalFee));
    const allPositive = parsedFees.every((f): f is number => f !== null && f > 0);
    const feeSum = allPositive ? roundCurrency(parsedFees.reduce((acc, f) => acc + f, 0)) : 0;
    const hasExplicitPct = selected.some((c) => parseLicensePercentageRatio(c.licenseType) !== null);

    // Confirm against the related license type fee:
    // If combined fee significantly exceeds 1x the license fee AND at least one row is already a full-fee row,
    // treat it as a duplicate/revised-COA full-fee entry rather than a genuine split!
    if (
      allPositive &&
      refFee !== null &&
      refFee > 0 &&
      !hasExplicitPct &&
      feeSum > refFee * 1.25 &&
      parsedFees.some((f) => f >= refFee * 0.85)
    ) {
      const winner = pickBestFinanceRow(selected);
      return [
        {
          candidate: winner,
          feeRatio: 1,
          auditNote: `Deduplicated ${selected.length} full-fee Finance CR rows in ${periodLabel} (combined $${feeSum.toFixed(2)} exceeded 1× ${tier} rate $${refFee.toFixed(2)})`,
        },
      ];
    }

    const explicitRatios = selected.map((c) => parseLicensePercentageRatio(c.licenseType));
    const allExplicitRatios = explicitRatios.every((r): r is number => r !== null);
    const explicitRatioSum = allExplicitRatios ? explicitRatios.reduce((acc, r) => acc + r, 0) : 0;

    let auditNote = '';
    if (allPositive && refFee !== null && refFee > 0) {
      if (Math.abs(feeSum - refFee) <= Math.max(0.05, refFee * 0.05)) {
        auditNote = `Split verified in ${periodLabel} (sum $${feeSum.toFixed(2)} matches ${tier} $${refFee.toFixed(2)})`;
      } else {
        auditNote = `Split detected in ${periodLabel} (historical sum $${feeSum.toFixed(2)} vs ${tier} $${refFee.toFixed(2)}; re-scaled to 100%)`;
      }
    }

    return selected.map((candidate, i) => {
      let feeRatio = 1 / selected.length;
      if (allPositive && feeSum > 0) {
        feeRatio = parsedFees[i] / feeSum;
      } else if (allExplicitRatios && explicitRatioSum > 0) {
        feeRatio = explicitRatios[i] / explicitRatioSum;
      }
      return { candidate, feeRatio, auditNote };
    });
  }

  // Case 2: All rows in the same latest period have identical COA
  // Keep as split ONLY if explicit fractional percentage or fractional fees summing to ~1x license fee
  const parsedFees = samePeriod.map((c) => parseFeeNumber(c.totalFee));
  const allPositive = parsedFees.every((f): f is number => f !== null && f > 0);
  const feeSum = allPositive ? roundCurrency(parsedFees.reduce((acc, f) => acc + f, 0)) : 0;
  const hasExplicitPct = samePeriod.some((c) => parseLicensePercentageRatio(c.licenseType) !== null);
  const looksLikeFractionalSplit =
    allPositive &&
    refFee !== null &&
    refFee > 0 &&
    feeSum <= refFee * 1.15 &&
    parsedFees.every((f) => f < refFee * 0.85);

  if ((hasExplicitPct && (refFee === null || !allPositive || feeSum <= refFee * 1.25)) || looksLikeFractionalSplit) {
    return samePeriod.map((candidate, i) => ({
      candidate,
      feeRatio: allPositive && feeSum > 0 ? parsedFees[i] / feeSum : 1 / samePeriod.length,
      auditNote:
        refFee !== null && allPositive
          ? `Split verified in ${periodLabel} (sum $${feeSum.toFixed(2)} vs ${tier} $${refFee.toFixed(2)})`
          : '',
    }));
  }

  // Accidental exact full-fee duplicate -> keep single latest row
  return [
    {
      candidate: pickBestFinanceRow(samePeriod),
      feeRatio: 1,
      auditNote: `Collapsed ${samePeriod.length} duplicate Finance CR rows in ${periodLabel} (identical COA${
        allPositive ? `, raw sum $${feeSum.toFixed(2)}` : ''
      })`,
    },
  ];
}

export function isPayrollRecovery(record: ApamaMailboxRecord): boolean {
  return (record.costRecovery || '').trim().toLowerCase() === 'payroll recovery';
}

export function isServiceMailbox(record: Pick<ApamaMailboxRecord, 'empType'>): boolean {
  return (record.empType || '').trim().toLowerCase() === 'service';
}

export const SERVICE_ACCOUNT_STATUS = 'Service Account';

/**
 * Generates the editable Finance Cost Recovery table for all non-Payroll Recovery APAMA accounts.
 * Priority:
 *  1) Latest entry with COA in Finance Cost Recovery CSV (matched by email)
 *  2) Latest entry with COA in Newcomer Registration Form CSV (matched by email, fallback to name)
 *  3) Empty COA flagged as missing for manual entry
 */
export function buildCostRecoveryList(
  apamaRecords: ApamaMailboxRecord[],
  financeRows: Record<string, string>[],
  newcomerRows: Record<string, string>[],
  options: BuildCostRecoveryOptions
): EditableCostRecoveryRow[] {
  const nonPayrollRaw = apamaRecords.filter((r) => !isPayrollRecovery(r));

  // Deduplicate APAMA input records by normalized email (keeps record with license if duplicated)
  const seenApamaEmails = new Map<string, number>();
  const nonPayroll: ApamaMailboxRecord[] = [];
  for (const rec of nonPayrollRaw) {
    const emailKey = normalizeEmail(rec.mail);
    if (!emailKey) {
      nonPayroll.push(rec);
      continue;
    }
    const prevIdx = seenApamaEmails.get(emailKey);
    if (prevIdx === undefined) {
      seenApamaEmails.set(emailKey, nonPayroll.length);
      nonPayroll.push(rec);
    } else if (!nonPayroll[prevIdx].license.trim() && rec.license.trim()) {
      nonPayroll[prevIdx] = rec;
    }
  }

  const { byEmail: fcrLookup, periodRates } = buildFinanceLookup(financeRows);
  const fallbackFees = {
    e5: parseFeeNumber(options.e5Fee),
    e3: parseFeeNumber(options.e3Fee),
  };
  const newcomers = parseNewcomerRecords(newcomerRows);
  const maxAgeMonths =
    typeof options.newcomerMaxAgeMonths === 'number' && Number.isFinite(options.newcomerMaxAgeMonths)
      ? Math.max(1, Math.floor(options.newcomerMaxAgeMonths))
      : DEFAULT_NEWCOMER_MAX_AGE_MONTHS;
  const newcomerCutoffMs = computeNewcomerCutoffMs(maxAgeMonths, options.referenceDate);

  const built: EditableCostRecoveryRow[] = [];

  nonPayroll.forEach((mailbox, idx) => {
    const email = normalizeEmail(mailbox.mail) || mailbox.mail.trim();
    const defaultLicenseType = mapApamaLicenseType(mailbox.license);
    const rowStatus = isServiceMailbox(mailbox) ? SERVICE_ACCOUNT_STATUS : options.defaultStatus;

    const fcrCandidates = email ? fcrLookup.get(email) || [] : [];
    const selectedFinanceEntries = selectLatestFinanceCoaEntries(
      fcrCandidates,
      periodRates,
      fallbackFees
    );

    if (selectedFinanceEntries.length > 0) {
      const isSplit = selectedFinanceEntries.length > 1;
      const baseExpectedFee = getExpectedLicenseFee(defaultLicenseType, options.e5Fee, options.e3Fee);
      const allocatedSplitFees =
        isSplit && baseExpectedFee !== null
          ? allocateSplitFees(
              baseExpectedFee,
              selectedFinanceEntries.map((e) => e.feeRatio)
            )
          : null;

      selectedFinanceEntries.forEach(({ candidate, feeRatio, auditNote }, splitIdx) => {
        const licenseType = buildSplitLicenseType(mailbox.license, candidate.licenseType);
        const totalFee = allocatedSplitFees
          ? allocatedSplitFees[splitIdx]
          : computeDefaultFee(licenseType, options.e5Fee, options.e3Fee, feeRatio);
        const periodLabel = candidate.billingPeriod ? candidate.billingPeriod : 'Finance CR';
        const splitSuffix = isSplit
          ? ` • Split ${splitIdx + 1}/${selectedFinanceEntries.length} (${Math.round(feeRatio * 100)}%)`
          : Math.abs(feeRatio - 1) > 1e-4
          ? ` • ${Math.round(feeRatio * 100)}%`
          : '';
        const sourceDetail = candidate.billingPeriod
          ? `Finance CR (${periodLabel}${splitSuffix})`
          : `Finance CR${splitSuffix}`;

        const hintParts: string[] = [];
        if (auditNote) hintParts.push(auditNote);
        if (candidate.notesFromFinance) {
          hintParts.push(`Previous Finance note: ${candidate.notesFromFinance}`);
        }

        built.push({
          id: `${email || 'row'}-${idx}${isSplit ? `-split-${splitIdx + 1}` : ''}`,
          title: email,
          licenseType,
          totalFee,
          status: rowStatus,
          billingPeriod: options.billingPeriod,
          ...candidate.coa,
          notesFromFinance: '',
          fullName: mailbox.fullName,
          empType: mailbox.empType,
          costRecoveryType: mailbox.costRecovery,
          apamaLicense: mailbox.license,
          coaSource: 'finance',
          sourceDetail,
          sourceHint: hintParts.join(' • '),
          feeRatio,
          isEdited: false,
        });
      });
      return;
    }

    const totalFee = computeDefaultFee(defaultLicenseType, options.e5Fee, options.e3Fee, 1);
    let coa: CoaFields = { ...EMPTY_COA };
    let coaSource: CoaSource = 'missing';
    let sourceDetail = 'No COA found';
    let sourceHint = '';

    const { matches: ncMatches, matchMethod } = findMatchingNewcomers(mailbox, newcomers);
    const recentNcMatches = ncMatches.filter(
      (n) => n.createdMs > 0 && n.createdMs >= newcomerCutoffMs
    );
    const latestRecentNcWithCoa = recentNcMatches.find((n) => hasAnyCoa(n.coa));
    const staleNcWithCoa = ncMatches.find(
      (n) => hasAnyCoa(n.coa) && (n.createdMs <= 0 || n.createdMs < newcomerCutoffMs)
    );

    if (latestRecentNcWithCoa) {
      coa = { ...latestRecentNcWithCoa.coa };
      coaSource = 'newcomer';
      const via = latestRecentNcWithCoa.coaFromColumns ? 'COA columns' : 'comments';
      const matchedLabel =
        matchMethod === 'email' ? 'email' : matchMethod === 'name-regex' ? 'name regex' : 'name';
      sourceDetail = `Newcomer (${via}, by ${matchedLabel})`;
      sourceHint = latestRecentNcWithCoa.createdRaw
        ? `Newcomer created ${latestRecentNcWithCoa.createdRaw}${latestRecentNcWithCoa.teamUnit ? ` • ${latestRecentNcWithCoa.teamUnit}` : ''}`
        : '';
    } else {
      coaSource = 'missing';
      if (staleNcWithCoa) {
        sourceDetail = `Newcomer COA too old (>${maxAgeMonths} mo)`;
        sourceHint = `Skipped Newcomer COA from ${staleNcWithCoa.createdRaw || 'unknown date'} (older than ${maxAgeMonths} months).`;
      } else if (fcrCandidates.length > 0 && ncMatches.length === 0) {
        sourceDetail = 'In Finance CR (COA empty)';
        sourceHint = `Found ${fcrCandidates.length} Finance CR row(s) with empty COA.`;
      } else if (recentNcMatches.length > 0) {
        const latestNc = recentNcMatches[0];
        sourceDetail = 'In Newcomer (no COA)';
        const snippet = cleanCellValue(latestNc.comment || latestNc.creatorsComments).slice(0, 160);
        sourceHint = snippet
          ? `Newcomer (${latestNc.createdRaw || 'date n/a'}): ${snippet}`
          : `Matched in Newcomer (${latestNc.createdRaw || 'date n/a'}), no COA fields/text found.`;
      } else if (ncMatches.length > 0) {
        const latestNc = ncMatches[0];
        sourceDetail = `Newcomer record too old (>${maxAgeMonths} mo)`;
        sourceHint = `Matched Newcomer record from ${latestNc.createdRaw || 'unknown date'} is older than ${maxAgeMonths} months and has no recent COA.`;
      } else if (mailbox.empType.trim().toLowerCase() === 'service') {
        sourceDetail = 'Service mailbox (no COA)';
        sourceHint = 'Service account not present in Finance CR or Newcomer form.';
      } else {
        sourceDetail = 'Not in Finance CR or Newcomer';
        sourceHint = 'Enter COA manually or verify email spelling.';
      }
    }

    built.push({
      id: `${email || 'row'}-${idx}`,
      title: email,
      licenseType: defaultLicenseType,
      totalFee,
      status: rowStatus,
      billingPeriod: options.billingPeriod,
      ...coa,
      notesFromFinance: '',
      fullName: mailbox.fullName,
      empType: mailbox.empType,
      costRecoveryType: mailbox.costRecovery,
      apamaLicense: mailbox.license,
      coaSource,
      sourceDetail,
      sourceHint,
      feeRatio: 1,
      isEdited: false,
    });
  });

  // Sort alphabetically by email (Title), preserving split row order for identical emails
  return built.sort((a, b) => a.title.localeCompare(b.title));
}

export type AccountAuditStatus =
  | 'ok'
  | 'split_ok'
  | 'partial_single'
  | 'fee_mismatch'
  | 'duplicate_full_fee'
  | 'mixed_license'
  | 'missing_fee';

export interface AccountAuditGroup {
  key: string;
  email: string;
  billingPeriod: string;
  rowIds: string[];
  rowCount: number;
  licenseTier: LicenseTier | 'MIXED';
  expectedFee: number | null;
  actualFeeSum: number;
  feeDelta: number;
  status: AccountAuditStatus;
  message: string;
}

export interface RowValidationInfo {
  groupKey: string;
  rowCount: number;
  status: AccountAuditStatus;
  severity: 'ok_split' | 'warning' | 'error';
  badge: string;
  message: string;
  canAutoSplit: boolean;
  canFixSingleFee: boolean;
}

export interface LicenseTypeReconciliation {
  tier: LicenseTier;
  label: string;
  unitFee: number | null;
  uniqueAccounts: number;
  rowCount: number;
  splitAccountCount: number;
  issueAccountCount: number;
  expectedTotal: number | null;
  actualTotal: number;
  delta: number;
  isConfirmed: boolean;
}

export interface CostRecoveryValidationReport {
  groupsByKey: Record<string, AccountAuditGroup>;
  rowValidationById: Record<string, RowValidationInfo>;
  multiRowAccountCount: number;
  confirmedSplitAccountCount: number;
  duplicateErrorAccountCount: number;
  feeMismatchAccountCount: number;
  totalIssueAccountCount: number;
  issueRowIds: string[];
  splitRowIds: string[];
  licenseBreakdown: LicenseTypeReconciliation[];
  allAccountsConfirmed: boolean;
  expectedE5E3Total: number;
  actualE5E3Total: number;
  e5E3Delta: number;
  actualGrandTotal: number;
}

export function makeAccountPeriodKey(
  row: Pick<EditableCostRecoveryRow, 'id' | 'title' | 'billingPeriod'>
): string {
  const email = normalizeEmail(row.title);
  const period = cleanCellValue(row.billingPeriod).toLowerCase();
  return email ? `${email}||${period}` : `__blank__||${row.id}`;
}

/**
 * Audits all Cost Recovery rows grouped by (Email, Billing Period):
 *  1) Checks duplicate accounts vs. valid billing-period splits
 *  2) Confirms each account's combined Total Fee matches its related license type (E5 / E3)
 *  3) Produces per-license-type total fee reconciliation summaries
 */
export function validateCostRecoveryRows(
  rows: EditableCostRecoveryRow[],
  e5Fee: string,
  e3Fee: string
): CostRecoveryValidationReport {
  const e5Num = parseFeeNumber(e5Fee);
  const e3Num = parseFeeNumber(e3Fee);
  const validE5 = e5Num !== null && e5Num > 0 ? roundCurrency(e5Num) : null;
  const validE3 = e3Num !== null && e3Num > 0 ? roundCurrency(e3Num) : null;

  const grouped = new Map<string, EditableCostRecoveryRow[]>();
  for (const r of rows) {
    const key = makeAccountPeriodKey(r);
    const list = grouped.get(key);
    if (list) list.push(r);
    else grouped.set(key, [r]);
  }

  const groupsByKey: Record<string, AccountAuditGroup> = {};
  const rowValidationById: Record<string, RowValidationInfo> = {};
  const issueRowIds: string[] = [];
  const splitRowIds: string[] = [];

  let multiRowAccountCount = 0;
  let confirmedSplitAccountCount = 0;
  let duplicateErrorAccountCount = 0;
  let feeMismatchAccountCount = 0;
  let totalIssueAccountCount = 0;
  let actualGrandTotal = 0;

  const tierStats: Record<
    LicenseTier,
    {
      uniqueAccounts: number;
      rowCount: number;
      splitAccountCount: number;
      issueAccountCount: number;
      actualTotal: number;
    }
  > = {
    E5: { uniqueAccounts: 0, rowCount: 0, splitAccountCount: 0, issueAccountCount: 0, actualTotal: 0 },
    E3: { uniqueAccounts: 0, rowCount: 0, splitAccountCount: 0, issueAccountCount: 0, actualTotal: 0 },
    OTHER: { uniqueAccounts: 0, rowCount: 0, splitAccountCount: 0, issueAccountCount: 0, actualTotal: 0 },
  };

  for (const [key, groupRows] of grouped) {
    const email = normalizeEmail(groupRows[0].title) || groupRows[0].title.trim();
    const billingPeriod = cleanCellValue(groupRows[0].billingPeriod);
    const periodLabel = billingPeriod || 'no billing period';
    const rowCount = groupRows.length;
    const rowIds = groupRows.map((r) => r.id);

    const tiers = new Set<LicenseTier>(groupRows.map((r) => detectLicenseTier(r.licenseType)));
    const licenseTier: LicenseTier | 'MIXED' = tiers.size > 1 ? 'MIXED' : [...tiers][0];
    const expectedFee =
      licenseTier === 'E5' ? validE5 : licenseTier === 'E3' ? validE3 : null;

    const parsedFees = groupRows.map((r) => parseFeeNumber(r.totalFee));
    const hasMissingFee = parsedFees.some((f) => f === null || f <= 0);
    const actualFeeSum = roundCurrency(
      parsedFees.reduce<number>((acc, f) => acc + (f !== null && f > 0 ? f : 0), 0)
    );
    const feeDelta = expectedFee !== null ? roundCurrency(actualFeeSum - expectedFee) : 0;
    actualGrandTotal = roundCurrency(actualGrandTotal + actualFeeSum);

    let status: AccountAuditStatus = 'ok';
    let severity: 'ok_split' | 'warning' | 'error' | null = null;
    let badge = '';
    let message = '';
    let canAutoSplit = false;
    let canFixSingleFee = false;

    if (rowCount > 1) {
      multiRowAccountCount += 1;
    }

    if (licenseTier === 'MIXED') {
      status = 'mixed_license';
      severity = 'error';
      badge = 'Mixed License';
      message = `Account appears ${rowCount}× in ${periodLabel} with mixed license types (${[...tiers].join(' & ')}).`;
      duplicateErrorAccountCount += 1;
      feeMismatchAccountCount += 1;
      totalIssueAccountCount += 1;
    } else if (hasMissingFee) {
      status = 'missing_fee';
      severity = 'error';
      badge = 'Missing Fee';
      message = `Missing or non-positive Total Fee in ${periodLabel}${
        expectedFee !== null ? ` (expected $${expectedFee.toFixed(2)} for ${licenseTier})` : ''
      }.`;
      feeMismatchAccountCount += 1;
      totalIssueAccountCount += 1;
      canAutoSplit = rowCount > 1 && expectedFee !== null;
      canFixSingleFee = rowCount === 1 && expectedFee !== null;
    } else if (rowCount > 1) {
      if (expectedFee !== null) {
        if (Math.abs(feeDelta) < 0.005) {
          status = 'split_ok';
          severity = 'ok_split';
          badge = `Split (${rowCount}×) OK`;
          message = `Split across ${rowCount} rows in ${periodLabel}: combined sum $${actualFeeSum.toFixed(
            2
          )} matches ${licenseTier} ($${expectedFee.toFixed(2)}).`;
          confirmedSplitAccountCount += 1;
        } else if (feeDelta > 0.005) {
          status = 'duplicate_full_fee';
          severity = 'error';
          badge = `Duplicate (+$${feeDelta.toFixed(2)})`;
          message = `Duplicate account in ${periodLabel}: ${rowCount} rows sum to $${actualFeeSum.toFixed(
            2
          )}, exceeding ${licenseTier} rate $${expectedFee.toFixed(2)} by +$${feeDelta.toFixed(2)}.`;
          duplicateErrorAccountCount += 1;
          feeMismatchAccountCount += 1;
          totalIssueAccountCount += 1;
          canAutoSplit = true;
        } else {
          status = 'fee_mismatch';
          severity = 'error';
          badge = `Split (-$${Math.abs(feeDelta).toFixed(2)})`;
          message = `Split sum mismatch in ${periodLabel}: ${rowCount} rows sum to $${actualFeeSum.toFixed(
            2
          )} vs ${licenseTier} rate $${expectedFee.toFixed(2)} (-$${Math.abs(feeDelta).toFixed(2)}).`;
          feeMismatchAccountCount += 1;
          totalIssueAccountCount += 1;
          canAutoSplit = true;
        }
      } else {
        const distinctCoas = new Set(groupRows.map((r) => getCoaSignature(r)));
        if (distinctCoas.size === 1) {
          status = 'duplicate_full_fee';
          severity = 'warning';
          badge = `Duplicate (${rowCount}×)`;
          message = `Account appears ${rowCount}× in ${periodLabel} with identical COA (combined $${actualFeeSum.toFixed(
            2
          )}).`;
          duplicateErrorAccountCount += 1;
          totalIssueAccountCount += 1;
        } else {
          status = 'split_ok';
          severity = 'ok_split';
          badge = `Split (${rowCount}×)`;
          message = `Split across ${rowCount} distinct COAs in ${periodLabel} (sum $${actualFeeSum.toFixed(2)}).`;
          confirmedSplitAccountCount += 1;
        }
      }
    } else if (expectedFee !== null && Math.abs(feeDelta) >= 0.005) {
      const pct = parseLicensePercentageRatio(groupRows[0].licenseType);
      const expectedPartial = pct !== null ? roundCurrency(expectedFee * pct) : null;
      if (expectedPartial !== null && Math.abs(actualFeeSum - expectedPartial) < 0.015) {
        status = 'partial_single';
        severity = 'warning';
        badge = `Partial (${Math.round((pct ?? 0) * 100)}%)`;
        message = `Single partial-fee row ($${actualFeeSum.toFixed(
          2
        )} vs full ${licenseTier} $${expectedFee.toFixed(
          2
        )}) in ${periodLabel} — verify if second split row is missing or externally funded.`;
        feeMismatchAccountCount += 1;
        totalIssueAccountCount += 1;
        canFixSingleFee = true;
      } else {
        status = 'fee_mismatch';
        severity = 'error';
        badge = `Fee ${feeDelta > 0 ? '+' : '-'}$${Math.abs(feeDelta).toFixed(2)}`;
        message = `Total Fee $${actualFeeSum.toFixed(2)} does not match ${licenseTier} rate $${expectedFee.toFixed(
          2
        )} (${feeDelta > 0 ? '+' : '-'}$${Math.abs(feeDelta).toFixed(2)}).`;
        feeMismatchAccountCount += 1;
        totalIssueAccountCount += 1;
        canFixSingleFee = true;
      }
    }

    const isIssue = status !== 'ok' && status !== 'split_ok';
    if (rowCount > 1) {
      splitRowIds.push(...rowIds);
    }
    if (isIssue) {
      issueRowIds.push(...rowIds);
    }

    if (licenseTier !== 'MIXED') {
      const bucket = tierStats[licenseTier];
      bucket.uniqueAccounts += 1;
      bucket.rowCount += rowCount;
      if (rowCount > 1) bucket.splitAccountCount += 1;
      if (isIssue) bucket.issueAccountCount += 1;
      bucket.actualTotal = roundCurrency(bucket.actualTotal + actualFeeSum);
    }

    groupsByKey[key] = {
      key,
      email,
      billingPeriod,
      rowIds,
      rowCount,
      licenseTier,
      expectedFee,
      actualFeeSum,
      feeDelta,
      status,
      message,
    };

    if (severity) {
      for (const id of rowIds) {
        rowValidationById[id] = {
          groupKey: key,
          rowCount,
          status,
          severity,
          badge,
          message,
          canAutoSplit,
          canFixSingleFee,
        };
      }
    }
  }

  const buildTierSummary = (
    tier: LicenseTier,
    label: string,
    unitFee: number | null
  ): LicenseTypeReconciliation => {
    const s = tierStats[tier];
    const expectedTotal = unitFee !== null ? roundCurrency(s.uniqueAccounts * unitFee) : null;
    const delta = expectedTotal !== null ? roundCurrency(s.actualTotal - expectedTotal) : 0;
    const isConfirmed =
      unitFee !== null
        ? Math.abs(delta) < 0.005 && s.issueAccountCount === 0
        : s.issueAccountCount === 0;
    return {
      tier,
      label,
      unitFee,
      uniqueAccounts: s.uniqueAccounts,
      rowCount: s.rowCount,
      splitAccountCount: s.splitAccountCount,
      issueAccountCount: s.issueAccountCount,
      expectedTotal,
      actualTotal: s.actualTotal,
      delta,
      isConfirmed,
    };
  };

  const licenseBreakdown: LicenseTypeReconciliation[] = [
    buildTierSummary('E5', 'E5 Bundle', validE5),
    buildTierSummary('E3', 'E3 Bundle', validE3),
  ];
  if (tierStats.OTHER.rowCount > 0) {
    licenseBreakdown.push(buildTierSummary('OTHER', 'Other Licenses', null));
  }

  const expectedE5E3Total = roundCurrency(
    (licenseBreakdown[0].expectedTotal ?? 0) + (licenseBreakdown[1].expectedTotal ?? 0)
  );
  const actualE5E3Total = roundCurrency(
    licenseBreakdown[0].actualTotal + licenseBreakdown[1].actualTotal
  );
  const e5E3Delta = roundCurrency(actualE5E3Total - expectedE5E3Total);

  return {
    groupsByKey,
    rowValidationById,
    multiRowAccountCount,
    confirmedSplitAccountCount,
    duplicateErrorAccountCount,
    feeMismatchAccountCount,
    totalIssueAccountCount,
    issueRowIds,
    splitRowIds,
    licenseBreakdown,
    allAccountsConfirmed: totalIssueAccountCount === 0 && Math.abs(e5E3Delta) < 0.005,
    expectedE5E3Total,
    actualE5E3Total,
    e5E3Delta,
    actualGrandTotal,
  };
}

/**
 * Re-computes Total Fees across all rows using penny-exact split allocation per (email, billingPeriod).
 */
export function recalculateBatchFees(
  rows: EditableCostRecoveryRow[],
  e5Fee: string,
  e3Fee: string
): EditableCostRecoveryRow[] {
  const groupedIndices = new Map<string, number[]>();
  rows.forEach((r, idx) => {
    const key = makeAccountPeriodKey(r);
    const list = groupedIndices.get(key);
    if (list) list.push(idx);
    else groupedIndices.set(key, [idx]);
  });

  const next = rows.map((r) => ({ ...r }));

  for (const [, indices] of groupedIndices) {
    if (indices.length === 1) {
      const r = next[indices[0]];
      const computed = computeDefaultFee(r.licenseType, e5Fee, e3Fee, r.feeRatio);
      if (computed) {
        r.totalFee = computed;
      }
      continue;
    }

    const tiers = new Set(indices.map((i) => detectLicenseTier(next[i].licenseType)));
    if (tiers.size !== 1) continue;
    const baseFee = getExpectedLicenseFee(next[indices[0]].licenseType, e5Fee, e3Fee);
    if (baseFee === null) continue;

    // Derive weights from stored feeRatio if valid & summing near 1, otherwise from existing fees, else equal
    const storedRatios = indices.map((i) => next[i].feeRatio);
    const hasValidRatios =
      storedRatios.every((r): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0) &&
      Math.abs(storedRatios.reduce((a, b) => a + b, 0) - 1) < 0.05;

    let weights: number[];
    if (hasValidRatios) {
      weights = storedRatios as number[];
    } else {
      const existingFees = indices.map((i) => parseFeeNumber(next[i].totalFee));
      const allPositive = existingFees.every((f): f is number => f !== null && f > 0);
      weights = allPositive ? (existingFees as number[]) : indices.map(() => 1);
    }

    const allocated = allocateSplitFees(baseFee, weights);
    const weightSum = weights.reduce((a, b) => a + b, 0);
    indices.forEach((rowIdx, pos) => {
      next[rowIdx].totalFee = allocated[pos];
      next[rowIdx].feeRatio = weightSum > 0 ? weights[pos] / weightSum : 1 / indices.length;
    });
  }

  return next;
}

/**
 * Evenly splits the full license fee across all rows belonging to a specific (email, billingPeriod) group.
 */
export function autoSplitGroupFees(
  rows: EditableCostRecoveryRow[],
  groupKey: string,
  e5Fee: string,
  e3Fee: string
): EditableCostRecoveryRow[] {
  const targetIndices: number[] = [];
  rows.forEach((r, idx) => {
    if (makeAccountPeriodKey(r) === groupKey) targetIndices.push(idx);
  });
  if (targetIndices.length === 0) return rows;

  const baseFee = getExpectedLicenseFee(rows[targetIndices[0]].licenseType, e5Fee, e3Fee);
  if (baseFee === null) return rows;

  const equalWeights = targetIndices.map(() => 1);
  const allocated = allocateSplitFees(baseFee, equalWeights);
  const ratio = 1 / targetIndices.length;

  const next = rows.map((r) => ({ ...r }));
  targetIndices.forEach((rowIdx, pos) => {
    next[rowIdx].totalFee = allocated[pos];
    next[rowIdx].feeRatio = ratio;
    next[rowIdx].isEdited = true;
  });
  return next;
}

export function escapeCsvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function serializeCostRecoveryCsv(rows: EditableCostRecoveryRow[]): string {
  const headerLine = FCR_CSV_HEADERS.map(escapeCsvCell).join(',');
  const dataLines = rows.map((r) =>
    [
      r.title,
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
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}
