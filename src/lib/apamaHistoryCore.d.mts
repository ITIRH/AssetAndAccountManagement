export type ApamaCheckTrigger = 'seed' | 'manual' | 'daily-auto' | 'script';
export type ApamaCheckStatus = 'success' | 'auth_required' | 'error';
export type ApamaChangeType = 'added' | 'removed' | 're-added' | 'modified';

export type ApamaTrackedField =
  | 'fullName'
  | 'license'
  | 'title'
  | 'dutyStation'
  | 'manager'
  | 'adStatus'
  | 'adExpiryDate'
  | 'empType'
  | 'quantumStatus'
  | 'contractEndDate'
  | 'updatedBy';

export interface ApamaUnitAccountRecord {
  no: number;
  fullName: string;
  mail: string;
  license: string;
  title: string;
  dutyStation: string;
  manager: string;
  adStatus: string;
  adExpiryDate: string;
  indexNo: string;
  empType: string;
  quantumStatus: string;
  contractEndDate: string;
  updatedBy: string;
}

export interface ApamaSignedInUser {
  name: string | null;
  email: string | null;
}

export interface ApamaUnitAccountsDataset {
  url: string;
  unitId: string;
  unit: string;
  title: string;
  scrapedAt: string | null;
  signedInUser?: ApamaSignedInUser | null;
  totalCount: number;
  records: ApamaUnitAccountRecord[];
  hasCache: boolean;
}

export interface ApamaFieldDiff {
  field: ApamaTrackedField;
  label: string;
  from: string;
  to: string;
}

export interface ApamaChangeEvent {
  id: string;
  snapshotId: string;
  timestamp: string;
  dateKey: string;
  type: ApamaChangeType;
  mail: string;
  fullName: string;
  record: ApamaUnitAccountRecord;
  previousRecord?: ApamaUnitAccountRecord;
  diffs?: ApamaFieldDiff[];
}

export interface ApamaSnapshotSummary {
  id: string;
  checkedAt: string;
  dateKey: string;
  unitId: string;
  unit: string;
  sourceUrl: string;
  trigger: ApamaCheckTrigger;
  status: ApamaCheckStatus;
  error?: string;
  archiveFile?: string | null;
  totalCount: number;
  e5Count: number;
  e3Count: number;
  adActiveCount: number;
  separatedCount: number;
  quantumUpdatedCount: number;
  ictUpdatedCount: number;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  hasChanges: boolean;
  changes: ApamaChangeEvent[];
}

export interface ApamaAccountTimelineEntry {
  id: string;
  snapshotId: string;
  timestamp: string;
  dateKey: string;
  type: 'baseline' | ApamaChangeType;
  diffs?: ApamaFieldDiff[];
  license: string;
  title: string;
  dutyStation: string;
  manager: string;
  adStatus: string;
  adExpiryDate: string;
  empType: string;
  quantumStatus: string;
  contractEndDate: string;
  updatedBy: string;
}

export interface ApamaAccountHistoryRecord {
  key: string;
  mail: string;
  fullName: string;
  status: 'active' | 'removed';
  firstSeenAt: string;
  lastSeenAt: string;
  removedAt: string | null;
  readdedCount: number;
  changeCount: number;
  latestRecord: ApamaUnitAccountRecord;
  timeline: ApamaAccountTimelineEntry[];
}

export interface ApamaHistoryStore {
  version: 2;
  source: 'unit_accounts';
  sourceUrl: string;
  unitId: string;
  unit: string;
  createdAt: string;
  updatedAt: string;
  lastSuccessfulSnapshotId: string | null;
  lastSuccessfulAt: string | null;
  lastSnapshotRecords: ApamaUnitAccountRecord[];
  snapshots: ApamaSnapshotSummary[];
  accounts: Record<string, ApamaAccountHistoryRecord>;
}

export interface ApamaScheduleConfig {
  enabled: boolean;
  checkTime: string;
  unitId: string;
  unit: string;
  sourceUrl: string;
  preferredLoginEmail?: string | null;
  signedInUserName?: string | null;
  signedInUserEmail?: string | null;
  lastAttemptAt: string | null;
  lastAttemptDateKey: string | null;
  lastSuccessAt: string | null;
  lastSuccessDateKey: string | null;
  lastStatus: ApamaCheckStatus | 'idle' | 'running';
  lastError: string | null;
  updatedAt: string;
}

export declare const DEFAULT_APAMA_UNIT: string;
export declare const DEFAULT_APAMA_UNIT_ID: string;
export declare const APAMA_BASE_URL: string;
export declare const APAMA_UNIT_ACCOUNTS_BASE_URL: string;
export declare const HISTORY_SCHEMA_VERSION: 2;
export declare const TRACKED_FIELDS: Array<{
  field: ApamaTrackedField;
  label: string;
  caseInsensitive: boolean;
}>;

export interface ApamaArchivedReport {
  id: string;
  checkedAt: string;
  dateKey: string;
  unitId: string;
  unit: string;
  sourceUrl: string;
  trigger: ApamaCheckTrigger;
  totalCount: number;
  e5Count: number;
  e3Count: number;
  adActiveCount: number;
  separatedCount: number;
  records: ApamaUnitAccountRecord[];
}

export declare function resolveDataRoot(projectRoot?: string): string;
export declare function getArchiveDirPath(projectRoot?: string): string;
export declare function saveArchivedReport(
  snapshot: ApamaSnapshotSummary,
  records: ApamaUnitAccountRecord[],
  projectRoot?: string
): string;
export declare function readArchivedReportById(
  snapshotId: string,
  projectRoot?: string
): ApamaArchivedReport | null;
export declare function deleteArchivedSnapshotById(
  snapshotId: string,
  projectRoot?: string
): { deleted: boolean; store: ApamaHistoryStore | null };
export declare function pruneSameDayArchiveFiles(
  dateKey: string,
  keepFileName: string,
  projectRoot?: string
): number;
export declare function deduplicateArchiveByDay(projectRoot?: string): number;
export declare function rebuildStoreFromArchive(projectRoot?: string): ApamaHistoryStore | null;
export declare function getLocalDateKey(dateInput?: Date | string): string;
export declare function buildUnitAccountsUrl(unitId?: string): string;
export declare function getUnitAccountsCacheJsonPath(projectRoot?: string): string;
export declare function getHistoryJsonPath(projectRoot?: string): string;
export declare function getScheduleConfigPath(projectRoot?: string): string;
export declare function writeJsonAtomic(filePath: string, data: unknown): void;
export declare function normalizeAccountKey(record: Partial<ApamaUnitAccountRecord>): string;
export declare function extractReportTakenFromRawPayload(parsed: unknown): string | null;
export declare function extractSignedInUserFromRawPayload(parsed: unknown): ApamaSignedInUser | null;
export declare function parseRawUnitAccountsPayload(parsed: unknown): ApamaUnitAccountsDataset;
export declare function readRawUnitAccountsCache(
  projectRoot?: string
): ApamaUnitAccountsDataset | null;
export declare function computeUnitAccountStats(records: ApamaUnitAccountRecord[]): {
  totalCount: number;
  e5Count: number;
  e3Count: number;
  adActiveCount: number;
  separatedCount: number;
  quantumUpdatedCount: number;
  ictUpdatedCount: number;
};
export declare function diffUnitAccountRecords(
  prevRecord: ApamaUnitAccountRecord,
  nextRecord: ApamaUnitAccountRecord
): ApamaFieldDiff[];
export declare function applySnapshotToStore(
  store: ApamaHistoryStore,
  dataset: ApamaUnitAccountsDataset,
  options?: {
    trigger?: ApamaCheckTrigger;
    checkedAt?: string;
    snapshotIdOverride?: string;
    archiveFileOverride?: string | null;
  }
): ApamaSnapshotSummary;
export declare function readOrInitHistoryStore(
  projectRoot?: string,
  options?: { ingestExternalCache?: boolean }
): ApamaHistoryStore;
export declare function recordApamaSnapshotFromDataset(
  dataset: ApamaUnitAccountsDataset,
  options?: {
    projectRoot?: string;
    trigger?: ApamaCheckTrigger;
    checkedAt?: string;
    forceRecord?: boolean;
  }
): {
  store: ApamaHistoryStore;
  snapshot: ApamaSnapshotSummary;
  deduplicated: boolean;
};
export declare function recordApamaCheckFailure(options?: {
  projectRoot?: string;
  unitId?: string;
  unit?: string;
  trigger?: ApamaCheckTrigger;
  status?: 'auth_required' | 'error';
  error?: string;
  checkedAt?: string;
}): {
  store: ApamaHistoryStore;
  snapshot: ApamaSnapshotSummary;
};
export declare function getDefaultScheduleConfig(): ApamaScheduleConfig;
export declare function readScheduleConfig(projectRoot?: string): ApamaScheduleConfig;
export declare function writeScheduleConfig(
  patch: Partial<ApamaScheduleConfig>,
  projectRoot?: string
): ApamaScheduleConfig;
