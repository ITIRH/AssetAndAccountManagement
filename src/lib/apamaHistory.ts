import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  deleteArchivedSnapshotById,
  getLocalDateKey,
  readArchivedReportById,
  readOrInitHistoryStore,
  readRawUnitAccountsCache,
  readScheduleConfig,
  recordApamaCheckFailure,
  recordApamaSnapshotFromDataset,
  writeScheduleConfig,
  type ApamaAccountHistoryRecord,
  type ApamaAccountTimelineEntry,
  type ApamaArchivedReport,
  type ApamaChangeEvent,
  type ApamaChangeType,
  type ApamaCheckStatus,
  type ApamaCheckTrigger,
  type ApamaFieldDiff,
  type ApamaHistoryStore,
  type ApamaScheduleConfig,
  type ApamaSnapshotSummary,
  type ApamaTrackedField,
  type ApamaUnitAccountRecord,
  type ApamaUnitAccountsDataset,
} from './apamaHistoryCore.mjs';

export type {
  ApamaAccountHistoryRecord,
  ApamaAccountTimelineEntry,
  ApamaArchivedReport,
  ApamaChangeEvent,
  ApamaChangeType,
  ApamaCheckStatus,
  ApamaCheckTrigger,
  ApamaFieldDiff,
  ApamaHistoryStore,
  ApamaScheduleConfig,
  ApamaSnapshotSummary,
  ApamaTrackedField,
  ApamaUnitAccountRecord,
  ApamaUnitAccountsDataset,
};

export {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  deleteArchivedSnapshotById,
  getLocalDateKey,
  readArchivedReportById,
  readOrInitHistoryStore,
  readRawUnitAccountsCache,
  readScheduleConfig,
  recordApamaCheckFailure,
  recordApamaSnapshotFromDataset,
  writeScheduleConfig,
};

export interface ApamaDailyTrendPoint {
  dateKey: string;
  checkedAt: string;
  totalCount: number;
  e5Count: number;
  e3Count: number;
  adActiveCount: number;
  separatedCount: number;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
}

import type { ApamaSyncProgress } from './apamaMailboxes';

export interface ApamaScheduleRuntimeStatus extends ApamaScheduleConfig {
  isRunning: boolean;
  checkedToday: boolean;
  nextRunAt: string | null;
  todayDateKey: string;
  syncProgress?: ApamaSyncProgress | null;
}

export interface ApamaHistorySummary {
  unitId: string;
  unit: string;
  sourceUrl: string;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  daysTracked: number;
  totalTrackedAccounts: number;
  activeAccounts: number;
  removedAccounts: number;
  separatedAccounts: number;
  accountsWithChanges: number;
  totalAddedEvents: number;
  totalRemovedEvents: number;
  totalModifiedEvents: number;
  totalChangeEvents: number;
  firstCheckAt: string | null;
  lastCheckAt: string | null;
  lastSuccessfulAt: string | null;
}

export interface ApamaHistoryApiResponse {
  summary: ApamaHistorySummary;
  dailyTrend: ApamaDailyTrendPoint[];
  snapshots: ApamaSnapshotSummary[];
  events: Array<ApamaChangeEvent & { trigger: ApamaCheckTrigger }>;
  accounts: ApamaAccountHistoryRecord[];
  schedule: ApamaScheduleRuntimeStatus;
}

export function buildHistoryViewPayload(
  store: ApamaHistoryStore,
  schedule: ApamaScheduleRuntimeStatus
): ApamaHistoryApiResponse {
  const chronological = [...store.snapshots];
  const snapshotsNewestFirst = [...chronological].reverse();

  let successfulChecks = 0;
  let failedChecks = 0;
  let totalAddedEvents = 0;
  let totalRemovedEvents = 0;
  let totalModifiedEvents = 0;

  const dailyMap = new Map<string, ApamaDailyTrendPoint>();
  const allEvents: Array<ApamaChangeEvent & { trigger: ApamaCheckTrigger }> = [];

  for (const snap of chronological) {
    if (snap.status === 'success') {
      successfulChecks++;
      const existingDay = dailyMap.get(snap.dateKey);
      dailyMap.set(snap.dateKey, {
        dateKey: snap.dateKey,
        checkedAt: snap.checkedAt,
        totalCount: snap.totalCount,
        e5Count: snap.e5Count,
        e3Count: snap.e3Count,
        adActiveCount: snap.adActiveCount,
        separatedCount: snap.separatedCount,
        addedCount: (existingDay?.addedCount || 0) + snap.addedCount,
        removedCount: (existingDay?.removedCount || 0) + snap.removedCount,
        modifiedCount: (existingDay?.modifiedCount || 0) + snap.modifiedCount,
      });
    } else {
      failedChecks++;
    }

    totalAddedEvents += snap.addedCount;
    totalRemovedEvents += snap.removedCount;
    totalModifiedEvents += snap.modifiedCount;

    if (Array.isArray(snap.changes) && snap.changes.length > 0) {
      for (const ev of snap.changes) {
        allEvents.push({
          ...ev,
          trigger: snap.trigger,
        });
      }
    }
  }

  allEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const accounts = Object.values(store.accounts).sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'removed' ? -1 : 1;
    }
    if (a.changeCount !== b.changeCount) {
      return b.changeCount - a.changeCount;
    }
    return (a.fullName || a.mail).localeCompare(b.fullName || b.mail);
  });

  let activeAccounts = 0;
  let removedAccounts = 0;
  let separatedAccounts = 0;
  let accountsWithChanges = 0;
  for (const acc of accounts) {
    if (acc.status === 'active') {
      activeAccounts++;
      if (acc.latestRecord?.quantumStatus?.toLowerCase() === 'separated') {
        separatedAccounts++;
      }
    } else {
      removedAccounts++;
    }
    if (acc.changeCount > 0) accountsWithChanges++;
  }

  const dailyTrend = Array.from(dailyMap.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );

  const summary: ApamaHistorySummary = {
    unitId: store.unitId || DEFAULT_APAMA_UNIT_ID,
    unit: store.unit,
    sourceUrl: store.sourceUrl || buildUnitAccountsUrl(store.unitId || DEFAULT_APAMA_UNIT_ID),
    totalChecks: chronological.length,
    successfulChecks,
    failedChecks,
    daysTracked: dailyTrend.length,
    totalTrackedAccounts: accounts.length,
    activeAccounts,
    removedAccounts,
    separatedAccounts,
    accountsWithChanges,
    totalAddedEvents,
    totalRemovedEvents,
    totalModifiedEvents,
    totalChangeEvents: allEvents.length,
    firstCheckAt: chronological[0]?.checkedAt ?? null,
    lastCheckAt: chronological[chronological.length - 1]?.checkedAt ?? null,
    lastSuccessfulAt: store.lastSuccessfulAt,
  };

  return {
    summary,
    dailyTrend,
    snapshots: snapshotsNewestFirst,
    events: allEvents,
    accounts,
    schedule,
  };
}
