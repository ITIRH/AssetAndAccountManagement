import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  extractReportTakenFromRawPayload,
  getLocalDateKey,
  readRawUnitAccountsCache,
  recordApamaCheckFailure,
  recordApamaSnapshotFromDataset,
  resolveDataRoot,
  writeScheduleConfig,
  type ApamaCheckTrigger,
  type ApamaSnapshotSummary,
  type ApamaUnitAccountsDataset,
} from './apamaHistoryCore.mjs';
import { isApamaWebLoginActive, waitForApamaWebLoginToFinish } from './apamaWebLogin';

const execFileAsync = promisify(execFile);

export const DEFAULT_APAMA_UNIT = 'CO/RSCTR';
export const APAMA_BASE_URL = 'https://apama.undp.org/wf/MailboxCountDetails';
export { DEFAULT_APAMA_UNIT_ID };

export interface ApamaMailboxRecord {
  no: number;
  fullName: string;
  mail: string;
  license: string;
  empType: string;
  hrRecord: string;
  costRecovery: string;
  country: string;
  manager: string;
  managerUnit: string;
}

export interface ApamaMailboxDataset {
  url: string;
  unit: string;
  title: string;
  scrapedAt: string | null;
  reportTaken?: string | null;
  totalCount: number;
  records: ApamaMailboxRecord[];
  hasCache: boolean;
}

export interface ApamaUnitAccountsSyncResult extends ApamaUnitAccountsDataset {
  snapshot?: ApamaSnapshotSummary;
}

interface RawScrapeTable {
  index?: number;
  id?: string | null;
  headers?: string[];
  rowCount?: number;
  records?: Array<Record<string, string>>;
  rawRows?: unknown[][];
}

interface RawScrapePayload {
  url?: string;
  title?: string;
  scrapedAt?: string;
  tables?: RawScrapeTable[];
}

function getCacheJsonPath(): string {
  return path.join(resolveDataRoot(), 'apama-mailbox-details.json');
}

function getScraperScriptPath(): string {
  return path.join(process.cwd(), 'scripts', 'scrape-apama.mjs');
}

export function sanitizeUnit(unit?: string | null): string {
  const cleaned = (unit || '').trim();
  if (!cleaned) return DEFAULT_APAMA_UNIT;
  if (!/^[A-Za-z0-9/_-]{2,40}$/.test(cleaned)) {
    throw new Error('Invalid APAMA unit format.');
  }
  return cleaned;
}

export function sanitizeUnitId(unitId?: string | null): string {
  const cleaned = (unitId || '').trim();
  if (!cleaned) return DEFAULT_APAMA_UNIT_ID;
  if (!/^\d{1,10}$/.test(cleaned)) {
    throw new Error('Invalid APAMA unit ID format.');
  }
  return cleaned;
}

export function buildApamaUrl(unit?: string | null): string {
  const safeUnit = sanitizeUnit(unit);
  return `${APAMA_BASE_URL}?un=${safeUnit}`;
}

export function buildApamaUnitAccountsUrl(unitId?: string | null): string {
  return buildUnitAccountsUrl(sanitizeUnitId(unitId));
}

function extractUnitFromUrl(urlStr?: string): string {
  if (!urlStr) return DEFAULT_APAMA_UNIT;
  try {
    const u = new URL(urlStr);
    return u.searchParams.get('un') || DEFAULT_APAMA_UNIT;
  } catch {
    return DEFAULT_APAMA_UNIT;
  }
}

export function readApamaCache(): ApamaMailboxDataset {
  const cachePath = getCacheJsonPath();
  if (!fs.existsSync(cachePath)) {
    return {
      url: buildApamaUrl(DEFAULT_APAMA_UNIT),
      unit: DEFAULT_APAMA_UNIT,
      title: 'UNDP APAMA Mailbox Details',
      scrapedAt: null,
      reportTaken: null,
      totalCount: 0,
      records: [],
      hasCache: false,
    };
  }

  const rawText = fs.readFileSync(cachePath, 'utf8');
  const parsed = JSON.parse(rawText) as RawScrapePayload;
  const tables = Array.isArray(parsed.tables) ? parsed.tables : [];

  const primary =
    tables.find((t) => t.id === 'MainContent_gridMbCount') ||
    [...tables].sort((a, b) => (b.rowCount || 0) - (a.rowCount || 0))[0];

  const rawRecords = Array.isArray(primary?.records) ? primary.records : [];

  const records: ApamaMailboxRecord[] = rawRecords.map((row, idx) => {
    const parsedNo = Number.parseInt(String(row['No'] ?? '').trim(), 10);
    return {
      no: Number.isFinite(parsedNo) ? parsedNo : idx + 1,
      fullName: String(row['Full Name'] ?? '').trim(),
      mail: String(row['Mail'] ?? '').trim(),
      license: String(row['License'] ?? '').trim(),
      empType: String(row['Emp Type'] ?? '').trim(),
      hrRecord: String(row['HR record'] ?? '').trim(),
      costRecovery: String(row['CostRecovery'] ?? '').trim(),
      country: String(row['Country'] ?? '').trim(),
      manager: String(row['Manager'] ?? '').trim(),
      managerUnit: String(row['Manager Unit'] ?? '').trim(),
    };
  });

  const url = parsed.url || buildApamaUrl(DEFAULT_APAMA_UNIT);

  return {
    url,
    unit: extractUnitFromUrl(url),
    title: parsed.title || 'UNDP APAMA Mailbox Details',
    scrapedAt: parsed.scrapedAt || null,
    reportTaken: extractReportTakenFromRawPayload(parsed),
    totalCount: records.length,
    records,
    hasCache: true,
  };
}

export function readApamaUnitAccountsCache(): ApamaUnitAccountsDataset {
  const parsed = readRawUnitAccountsCache(process.cwd());
  if (!parsed) {
    return {
      url: buildApamaUnitAccountsUrl(DEFAULT_APAMA_UNIT_ID),
      unitId: DEFAULT_APAMA_UNIT_ID,
      unit: DEFAULT_APAMA_UNIT,
      title: 'UNDP APAMA Unit Mailbox Accounts',
      scrapedAt: null,
      totalCount: 0,
      records: [],
      hasCache: false,
    };
  }
  return parsed;
}

let inFlightQuarterlySync: Promise<ApamaMailboxDataset> | null = null;
let inFlightUnitAccountsSync: Promise<ApamaUnitAccountsSyncResult> | null = null;

export function isApamaSyncRunning(): boolean {
  return inFlightUnitAccountsSync !== null || inFlightQuarterlySync !== null;
}

export function isApamaUnitAccountsSyncRunning(): boolean {
  return inFlightUnitAccountsSync !== null;
}

export function isAuthRequiredMessage(message: string): boolean {
  return /Microsoft SSO.*(login|sign-in) required|interactive login|needsInteractiveLogin/i.test(
    message
  );
}

/**
 * Syncs the quarterly MailboxCountDetails report (used for Cost Recovery & COA Builder).
 */
export async function syncApamaFromEdge(options?: {
  unit?: string;
  interactive?: boolean;
  noFallback?: boolean;
}): Promise<ApamaMailboxDataset> {
  if (inFlightQuarterlySync) {
    return inFlightQuarterlySync;
  }
  await waitForApamaWebLoginToFinish();
  if (isApamaWebLoginActive()) {
    throw new Error('A Microsoft SSO sign-in session is currently open. Finish signing in first.');
  }

  const targetUrl = buildApamaUrl(options?.unit);
  const scriptPath = getScraperScriptPath();

  if (!fs.existsSync(scriptPath)) {
    throw new Error('APAMA scraper script not found.');
  }

  const cliArgs = [scriptPath, targetUrl, '--mode=mailbox-count', '--no-history', '--headless', '--no-fallback'];

  inFlightQuarterlySync = (async () => {
    try {
      await execFileAsync(process.execPath, cliArgs, {
        cwd: process.cwd(),
        timeout: 320_000,
        maxBuffer: 4 * 1024 * 1024,
      });
      return readApamaCache();
    } catch (err) {
      const stderr =
        typeof err === 'object' && err && 'stderr' in err
          ? String((err as { stderr?: string }).stderr || '')
          : '';
      const message =
        stderr.trim() ||
        (err instanceof Error ? err.message : 'Failed to sync APAMA mailbox data.');
      if (isAuthRequiredMessage(message)) {
        throw new Error('Microsoft SSO sign-in required to refresh APAMA session.');
      }
      throw new Error(message);
    } finally {
      inFlightQuarterlySync = null;
    }
  })();

  return inFlightQuarterlySync;
}

/**
 * Syncs the live UnitAccountsGroups?uid=258 page and records daily account addition/removal/change history.
 */
export async function syncApamaUnitAccountsFromEdge(options?: {
  unitId?: string;
  interactive?: boolean;
  noFallback?: boolean;
  trigger?: ApamaCheckTrigger;
}): Promise<ApamaUnitAccountsSyncResult> {
  if (inFlightUnitAccountsSync) {
    return inFlightUnitAccountsSync;
  }
  await waitForApamaWebLoginToFinish();
  if (isApamaWebLoginActive()) {
    throw new Error('A Microsoft SSO sign-in session is currently open. Finish signing in first.');
  }

  const safeUnitId = sanitizeUnitId(options?.unitId);
  const targetUrl = buildApamaUnitAccountsUrl(safeUnitId);
  const scriptPath = getScraperScriptPath();
  const trigger: ApamaCheckTrigger = options?.trigger || 'manual';

  if (!fs.existsSync(scriptPath)) {
    throw new Error('APAMA scraper script not found.');
  }

  const cliArgs = [scriptPath, targetUrl, '--mode=unit-accounts', '--no-history', '--headless', '--no-fallback'];

  inFlightUnitAccountsSync = (async () => {
    const attemptAt = new Date().toISOString();
    const attemptDateKey = getLocalDateKey(attemptAt);
    writeScheduleConfig({
      unitId: safeUnitId,
      lastAttemptAt: attemptAt,
      lastAttemptDateKey: attemptDateKey,
      lastStatus: 'running',
      lastError: null,
    });

    try {
      await execFileAsync(process.execPath, cliArgs, {
        cwd: process.cwd(),
        timeout: 320_000,
        maxBuffer: 4 * 1024 * 1024,
      });

      const dataset = readApamaUnitAccountsCache();
      const recordedAt = dataset.scrapedAt || new Date().toISOString();
      const { snapshot } = recordApamaSnapshotFromDataset(dataset, {
        trigger,
        checkedAt: recordedAt,
        forceRecord: true,
      });

      writeScheduleConfig({
        unitId: dataset.unitId,
        unit: dataset.unit,
        lastAttemptAt: recordedAt,
        lastAttemptDateKey: getLocalDateKey(recordedAt),
        lastSuccessAt: recordedAt,
        lastSuccessDateKey: getLocalDateKey(recordedAt),
        lastStatus: 'success',
        lastError: null,
      });

      return {
        ...dataset,
        snapshot,
      };
    } catch (err) {
      const stderr =
        typeof err === 'object' && err && 'stderr' in err
          ? String((err as { stderr?: string }).stderr || '')
          : '';
      const message =
        stderr.trim() ||
        (err instanceof Error
          ? err.message
          : 'Failed to sync live APAMA Unit Accounts via Edge.');

      const failureStatus = isAuthRequiredMessage(message) ? 'auth_required' : 'error';
      const failedAt = new Date().toISOString();
      const cleanMessage =
        failureStatus === 'auth_required'
          ? 'Microsoft SSO interactive sign-in required to refresh APAMA session.'
          : message.slice(0, 600);

      recordApamaCheckFailure({
        unitId: safeUnitId,
        trigger,
        status: failureStatus,
        error: cleanMessage,
        checkedAt: failedAt,
      });

      writeScheduleConfig({
        unitId: safeUnitId,
        lastAttemptAt: failedAt,
        lastAttemptDateKey: getLocalDateKey(failedAt),
        lastStatus: failureStatus,
        lastError: cleanMessage,
      });

      throw new Error(cleanMessage);
    } finally {
      inFlightUnitAccountsSync = null;
    }
  })();

  return inFlightUnitAccountsSync;
}
