import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  extractReportTakenFromRawPayload,
  extractSignedInUserFromRawPayload,
  getLocalDateKey,
  readRawUnitAccountsCache,
  recordApamaCheckFailure,
  recordApamaSnapshotFromDataset,
  resolveDataRoot,
  writeScheduleConfig,
  type ApamaCheckTrigger,
  type ApamaSignedInUser,
  type ApamaSnapshotSummary,
  type ApamaUnitAccountsDataset,
} from './apamaHistoryCore.mjs';
import { isApamaWebLoginActive, waitForApamaWebLoginToFinish } from './apamaWebLogin';

export const DEFAULT_APAMA_UNIT = 'CO/RSCTR';
export const APAMA_BASE_URL = 'https://apama.undp.org/wf/MailboxCountDetails';
export { DEFAULT_APAMA_UNIT_ID };

export type ApamaSyncStep =
  | 'launch'
  | 'navigate'
  | 'sso'
  | 'loading_table'
  | 'extracting'
  | 'comparing'
  | 'done';

export interface ApamaSyncProgress {
  running: boolean;
  step: ApamaSyncStep;
  percent: number;
  message: string;
  detail: string | null;
  startedAt: string;
  updatedAt: string;
}

const VALID_SYNC_STEPS = new Set<ApamaSyncStep>([
  'launch',
  'navigate',
  'sso',
  'loading_table',
  'extracting',
  'comparing',
  'done',
]);

const globalForSync = globalThis as typeof globalThis & {
  __apamaSyncProgress?: ApamaSyncProgress | null;
  __apamaInFlightQuarterlySync?: Promise<ApamaMailboxDataset> | null;
  __apamaInFlightUnitAccountsSync?: Promise<ApamaUnitAccountsSyncResult> | null;
};

export function getApamaSyncProgress(): ApamaSyncProgress | null {
  return globalForSync.__apamaSyncProgress ?? null;
}

function setApamaSyncProgress(
  step: ApamaSyncStep,
  percent: number,
  message: string,
  detail: string | null = null,
  running = true
) {
  const now = new Date().toISOString();
  const prevStarted = globalForSync.__apamaSyncProgress?.running
    ? globalForSync.__apamaSyncProgress.startedAt
    : now;
  globalForSync.__apamaSyncProgress = {
    running,
    step,
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    message,
    detail: detail || null,
    startedAt: prevStarted,
    updatedAt: now,
  };
}

function clearApamaSyncProgress() {
  globalForSync.__apamaSyncProgress = null;
}

function runScraperWithProgress(
  cliArgs: string[],
  timeoutMs = 320_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, cliArgs, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let lineBuffer = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore kill errors
      }
    }, timeoutMs);

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('[PROGRESS]')) return;
      const body = trimmed.slice('[PROGRESS]'.length).trim();
      const [rawStep, rawPercent, rawMessage, rawDetail] = body.split('|');
      const step = VALID_SYNC_STEPS.has(rawStep as ApamaSyncStep)
        ? (rawStep as ApamaSyncStep)
        : 'navigate';
      const parsedPct = Number.parseInt(rawPercent || '', 10);
      const percent = Number.isFinite(parsedPct) ? parsedPct : 25;
      const message = (rawMessage || 'Checking APAMA...').trim();
      const detail = (rawDetail || '').trim() || null;
      setApamaSyncProgress(step, percent, message, detail, true);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      stdout += text;
      lineBuffer += text;
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() || '';
      for (const line of lines) handleLine(line);
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (lineBuffer.trim()) handleLine(lineBuffer);
      if (timedOut) {
        const err = new Error('APAMA sync timed out.');
        (err as { stderr?: string }).stderr = stderr;
        reject(err);
        return;
      }
      if (code !== 0) {
        const err = new Error(stderr.trim() || `APAMA scraper exited with code ${code}.`);
        (err as { stderr?: string }).stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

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

export function readCachedApamaSignedInUser(): ApamaSignedInUser | null {
  const unitParsed = readRawUnitAccountsCache(process.cwd());
  if (unitParsed?.signedInUser && (unitParsed.signedInUser.name || unitParsed.signedInUser.email)) {
    return unitParsed.signedInUser;
  }
  const quarterlyPath = getCacheJsonPath();
  if (fs.existsSync(quarterlyPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(quarterlyPath, 'utf8'));
      const found = extractSignedInUserFromRawPayload(parsed);
      if (found && (found.name || found.email)) return found;
    } catch {
      // ignore parse error
    }
  }
  return null;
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

export function isApamaSyncRunning(): boolean {
  return (
    Boolean(globalForSync.__apamaInFlightUnitAccountsSync) ||
    Boolean(globalForSync.__apamaInFlightQuarterlySync)
  );
}

export function isApamaUnitAccountsSyncRunning(): boolean {
  return Boolean(globalForSync.__apamaInFlightUnitAccountsSync);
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
  if (globalForSync.__apamaInFlightQuarterlySync) {
    return globalForSync.__apamaInFlightQuarterlySync;
  }
  if (isApamaWebLoginActive()) {
    throw new Error('A Microsoft SSO sign-in session is currently open. Finish signing in first.');
  }

  const targetUrl = buildApamaUrl(options?.unit);
  const scriptPath = getScraperScriptPath();

  if (!fs.existsSync(scriptPath)) {
    throw new Error('APAMA scraper script not found.');
  }

  const cliArgs = [scriptPath, targetUrl, '--mode=mailbox-count', '--no-history', '--headless', '--no-fallback'];

  setApamaSyncProgress('launch', 8, 'Starting APAMA quarterly sync...', 'Initializing browser');
  globalForSync.__apamaInFlightQuarterlySync = (async () => {
    try {
      await waitForApamaWebLoginToFinish();
      await runScraperWithProgress(cliArgs, 320_000);
      const cached = readApamaCache();
      const user = readCachedApamaSignedInUser();
      if (user?.name || user?.email) {
        writeScheduleConfig({
          ...(user.name ? { signedInUserName: user.name } : {}),
          ...(user.email ? { signedInUserEmail: user.email, preferredLoginEmail: user.email } : {}),
        });
      }
      return cached;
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
      clearApamaSyncProgress();
      globalForSync.__apamaInFlightQuarterlySync = null;
    }
  })();

  return globalForSync.__apamaInFlightQuarterlySync;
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
  if (globalForSync.__apamaInFlightUnitAccountsSync) {
    return globalForSync.__apamaInFlightUnitAccountsSync;
  }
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

  // Assign progress & in-flight promise SYNCHRONOUSLY before any await so concurrent callers
  // and immediate /api/mailboxes/history or /auto-check responses see isRunning: true immediately.
  setApamaSyncProgress('launch', 8, 'Starting live APAMA check...', 'Preparing browser session');
  globalForSync.__apamaInFlightUnitAccountsSync = (async () => {
    await waitForApamaWebLoginToFinish();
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
      await runScraperWithProgress(cliArgs, 320_000);

      setApamaSyncProgress(
        'comparing',
        93,
        'Comparing accounts & archiving snapshot...',
        'Detecting added, removed, and updated accounts'
      );

      const dataset = readApamaUnitAccountsCache();
      const recordedAt = dataset.scrapedAt || new Date().toISOString();
      const { snapshot } = recordApamaSnapshotFromDataset(dataset, {
        trigger,
        checkedAt: recordedAt,
        forceRecord: true,
      });

      const identityPatch: Record<string, string> = {};
      if (dataset.signedInUser?.name) {
        identityPatch.signedInUserName = dataset.signedInUser.name;
      }
      if (dataset.signedInUser?.email) {
        identityPatch.signedInUserEmail = dataset.signedInUser.email;
        identityPatch.preferredLoginEmail = dataset.signedInUser.email;
      }

      writeScheduleConfig({
        unitId: dataset.unitId,
        unit: dataset.unit,
        ...identityPatch,
        lastAttemptAt: recordedAt,
        lastAttemptDateKey: getLocalDateKey(recordedAt),
        lastSuccessAt: recordedAt,
        lastSuccessDateKey: getLocalDateKey(recordedAt),
        lastStatus: 'success',
        lastError: null,
      });

      setApamaSyncProgress(
        'done',
        100,
        `Checked ${dataset.totalCount} live accounts`,
        snapshot.hasChanges
          ? `+${snapshot.addedCount} added, -${snapshot.removedCount} removed, ~${snapshot.modifiedCount} updated`
          : 'No account changes since previous check',
        false
      );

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
      clearApamaSyncProgress();
      globalForSync.__apamaInFlightUnitAccountsSync = null;
    }
  })();

  return globalForSync.__apamaInFlightUnitAccountsSync;
}
