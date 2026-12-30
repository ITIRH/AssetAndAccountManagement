import {
  DEFAULT_APAMA_UNIT_ID,
  getLocalDateKey,
  readOrInitHistoryStore,
  readScheduleConfig,
  writeScheduleConfig,
  type ApamaScheduleConfig,
  type ApamaScheduleRuntimeStatus,
} from './apamaHistory';
import {
  getApamaSyncProgress,
  isApamaUnitAccountsSyncRunning,
  readCachedApamaSignedInUser,
  sanitizeUnitId,
  syncApamaUnitAccountsFromEdge,
  type ApamaUnitAccountsSyncResult,
} from './apamaMailboxes';
import { isApamaWebLoginActive } from './apamaWebLogin';

const POLL_INTERVAL_MS = 5 * 60 * 1000; // Check every 5 minutes
const STARTUP_DELAY_MS = 10 * 1000; // Wait 10s after boot before initial check
const ERROR_RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 min cooldown on background timer errors
const VISIT_ERROR_RETRY_COOLDOWN_MS = 2 * 60 * 1000; // 2 min anti-spam cooldown on user-visit retries
const AUTH_RETRY_COOLDOWN_MS = 30 * 60 * 1000; // 30 min cooldown when SSO sign-in is needed
const SCHEDULER_VERSION = 5;

interface GlobalSchedulerState {
  version?: number;
  started: boolean;
  intervalId: ReturnType<typeof setInterval> | null;
  startupTimeoutId: ReturnType<typeof setTimeout> | null;
  dailyRetryCount: number;
  dailyRetryDateKey: string | null;
}

const globalForApama = globalThis as typeof globalThis & {
  __apamaDailyScheduler?: GlobalSchedulerState;
};

function getSchedulerState(): GlobalSchedulerState {
  if (!globalForApama.__apamaDailyScheduler) {
    globalForApama.__apamaDailyScheduler = {
      started: false,
      intervalId: null,
      startupTimeoutId: null,
      dailyRetryCount: 0,
      dailyRetryDateKey: null,
    };
  }
  return globalForApama.__apamaDailyScheduler;
}

function parseCheckTime(checkTime: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(checkTime.trim());
  if (!match) return { hour: 9, minute: 0 };
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return { hour: 9, minute: 0 };
  }
  return { hour, minute };
}

function buildLocalDateAtTime(baseDate: Date, checkTime: string, addDays = 0): Date {
  const { hour, minute } = parseCheckTime(checkTime);
  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + addDays,
    hour,
    minute,
    0,
    0
  );
}

function hasSuccessfulCheckToday(_config: ApamaScheduleConfig, todayDateKey: string): boolean {
  // Always verify against the actual v2 live UnitAccounts history store (never stale schedule metadata)
  const store = readOrInitHistoryStore();
  if (store.lastSuccessfulAt && getLocalDateKey(store.lastSuccessfulAt) === todayDateKey) {
    return true;
  }
  return false;
}

export function getApamaScheduleRuntimeStatus(): ApamaScheduleRuntimeStatus {
  const config = readScheduleConfig();
  const now = new Date();
  const todayDateKey = getLocalDateKey(now);
  const checkedToday = hasSuccessfulCheckToday(config, todayDateKey);
  const isRunning = isApamaUnitAccountsSyncRunning();
  const syncProgress = isRunning ? getApamaSyncProgress() : null;

  let signedInUserName = config.signedInUserName ?? null;
  let signedInUserEmail = config.signedInUserEmail ?? config.preferredLoginEmail ?? null;

  if (!signedInUserName || !signedInUserEmail) {
    const cachedUser = readCachedApamaSignedInUser();
    if (!signedInUserName && cachedUser?.name) signedInUserName = cachedUser.name;
    if (!signedInUserEmail && cachedUser?.email) signedInUserEmail = cachedUser.email;
  }

  let nextRunAt: string | null = null;
  if (config.enabled) {
    const todayTarget = buildLocalDateAtTime(now, config.checkTime, 0);
    if (checkedToday) {
      nextRunAt = buildLocalDateAtTime(now, config.checkTime, 1).toISOString();
    } else if (now.getTime() < todayTarget.getTime()) {
      nextRunAt = todayTarget.toISOString();
    } else if (
      config.lastAttemptAt &&
      config.lastAttemptDateKey === todayDateKey &&
      (config.lastStatus === 'auth_required' || config.lastStatus === 'error')
    ) {
      const cooldown =
        config.lastStatus === 'auth_required' ? AUTH_RETRY_COOLDOWN_MS : ERROR_RETRY_COOLDOWN_MS;
      const retryAt = new Date(new Date(config.lastAttemptAt).getTime() + cooldown);
      const tomorrowTarget = buildLocalDateAtTime(now, config.checkTime, 1);
      nextRunAt =
        retryAt.getTime() < tomorrowTarget.getTime()
          ? retryAt.toISOString()
          : tomorrowTarget.toISOString();
    } else {
      nextRunAt = now.toISOString();
    }
  }

  return {
    ...config,
    signedInUserName,
    signedInUserEmail,
    lastStatus: isRunning ? 'running' : config.lastStatus,
    isRunning,
    checkedToday,
    nextRunAt,
    todayDateKey,
    syncProgress,
  };
}

export function updateApamaScheduleConfig(patch: {
  enabled?: boolean;
  checkTime?: string;
  unitId?: string;
}): ApamaScheduleRuntimeStatus {
  const update: Partial<ApamaScheduleConfig> = {};

  if (typeof patch.enabled === 'boolean') {
    update.enabled = patch.enabled;
  }

  if (typeof patch.checkTime === 'string') {
    const trimmed = patch.checkTime.trim();
    if (!/^\d{2}:\d{2}$/.test(trimmed)) {
      throw new Error('Check time must be in HH:MM (24-hour) format.');
    }
    const { hour, minute } = parseCheckTime(trimmed);
    update.checkTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  if (typeof patch.unitId === 'string' && patch.unitId.trim()) {
    update.unitId = sanitizeUnitId(patch.unitId);
  }

  writeScheduleConfig(update);
  ensureApamaSchedulerStarted();
  if (patch.enabled === true) {
    triggerDailyCheckIfNeededOnVisit();
  }
  return getApamaScheduleRuntimeStatus();
}

export async function evaluateDailyApamaCheck(options?: {
  force?: boolean;
  ignoreScheduledTime?: boolean;
  fromVisit?: boolean;
}): Promise<{ triggered: boolean; reason: string; result?: ApamaUnitAccountsSyncResult }> {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return { triggered: false, reason: 'build-phase' };
  }

  const config = readScheduleConfig();
  if (!config.enabled && !options?.force) {
    return { triggered: false, reason: 'disabled' };
  }

  if (isApamaUnitAccountsSyncRunning()) {
    return { triggered: false, reason: 'already-running' };
  }

  if (isApamaWebLoginActive()) {
    return { triggered: false, reason: 'login-active' };
  }

  const now = new Date();
  const todayDateKey = getLocalDateKey(now);

  if (!options?.force) {
    if (hasSuccessfulCheckToday(config, todayDateKey)) {
      return { triggered: false, reason: 'already-checked-today' };
    }

    if (!options?.ignoreScheduledTime) {
      const todayTarget = buildLocalDateAtTime(now, config.checkTime, 0);
      if (now.getTime() < todayTarget.getTime()) {
        return { triggered: false, reason: 'before-scheduled-time' };
      }
    }

    const state = getSchedulerState();
    if (state.dailyRetryDateKey !== todayDateKey) {
      state.dailyRetryDateKey = todayDateKey;
      state.dailyRetryCount = 0;
    }

    if (config.lastAttemptAt && config.lastAttemptDateKey === todayDateKey) {
      const elapsed = now.getTime() - new Date(config.lastAttemptAt).getTime();
      if (config.lastStatus === 'auth_required' && elapsed < AUTH_RETRY_COOLDOWN_MS) {
        return { triggered: false, reason: 'auth-cooldown' };
      }
      if (config.lastStatus === 'error') {
        const errorCooldown = options?.fromVisit
          ? VISIT_ERROR_RETRY_COOLDOWN_MS
          : ERROR_RETRY_COOLDOWN_MS;
        if (!options?.fromVisit && state.dailyRetryCount >= 3) {
          return { triggered: false, reason: 'max-retries-reached' };
        }
        if (elapsed < errorCooldown) {
          return { triggered: false, reason: 'error-cooldown' };
        }
      }
    }
  }

  const state = getSchedulerState();
  if (state.dailyRetryDateKey !== todayDateKey) {
    state.dailyRetryDateKey = todayDateKey;
    state.dailyRetryCount = 0;
  }

  const unitId = config.unitId || DEFAULT_APAMA_UNIT_ID;
  console.log(
    `[APAMA Daily Scheduler] Starting automated daily live-accounts check for uid=${unitId} (${todayDateKey})...`
  );

  try {
    const result = await syncApamaUnitAccountsFromEdge({
      unitId,
      interactive: false,
      noFallback: true,
      trigger: 'daily-auto',
    });
    state.dailyRetryCount = 0;
    console.log(
      `[APAMA Daily Scheduler] Check completed (${result.unit}): ${result.totalCount} live accounts (+${
        result.snapshot?.addedCount ?? 0
      } / -${result.snapshot?.removedCount ?? 0} / ~${result.snapshot?.modifiedCount ?? 0}).`
    );
    return { triggered: true, reason: 'completed', result };
  } catch (err) {
    state.dailyRetryCount += 1;
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[APAMA Daily Scheduler] Check failed: ${msg}`);
    return { triggered: true, reason: `failed: ${msg}` };
  }
}

/**
 * Non-blocking trigger called whenever the user visits any page in the portal.
 * If today's live APAMA snapshot has not been captured yet, kicks it off immediately in the background
 * (without waiting for the configured morning clock time).
 */
export function triggerDailyCheckIfNeededOnVisit(): {
  triggered: boolean;
  reason: string;
} {
  ensureApamaSchedulerStarted();

  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return { triggered: false, reason: 'build-phase' };
  }

  const config = readScheduleConfig();
  if (!config.enabled) {
    return { triggered: false, reason: 'disabled' };
  }

  if (isApamaUnitAccountsSyncRunning()) {
    return { triggered: false, reason: 'already-running' };
  }

  if (isApamaWebLoginActive()) {
    return { triggered: false, reason: 'login-active' };
  }

  const now = new Date();
  const todayDateKey = getLocalDateKey(now);
  if (hasSuccessfulCheckToday(config, todayDateKey)) {
    return { triggered: false, reason: 'already-checked-today' };
  }

  if (config.lastAttemptAt && config.lastAttemptDateKey === todayDateKey) {
    const elapsed = now.getTime() - new Date(config.lastAttemptAt).getTime();
    if (config.lastStatus === 'auth_required' && elapsed < AUTH_RETRY_COOLDOWN_MS) {
      return { triggered: false, reason: 'auth-cooldown' };
    }
    if (config.lastStatus === 'error' && elapsed < VISIT_ERROR_RETRY_COOLDOWN_MS) {
      return { triggered: false, reason: 'error-cooldown' };
    }
  }

  // Fire and forget in background so the HTTP response returns immediately
  void evaluateDailyApamaCheck({ ignoreScheduledTime: true, fromVisit: true });
  return { triggered: true, reason: 'started-on-visit' };
}

export function ensureApamaSchedulerStarted(): void {
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return;
  }
  if (process.env.APAMA_DISABLE_SCHEDULER === '1') {
    return;
  }

  const state = getSchedulerState();
  if (state.started && state.version === SCHEDULER_VERSION) {
    return;
  }

  // Clear any legacy/stale HMR timer from an older code revision before registering the new one
  if (state.intervalId) {
    clearInterval(state.intervalId);
    state.intervalId = null;
  }
  if (state.startupTimeoutId) {
    clearTimeout(state.startupTimeoutId);
    state.startupTimeoutId = null;
  }

  state.version = SCHEDULER_VERSION;
  state.started = true;

  try {
    readOrInitHistoryStore();
  } catch (err) {
    console.warn('[APAMA Daily Scheduler] Failed to initialize history store:', err);
  }

  state.startupTimeoutId = setTimeout(() => {
    void evaluateDailyApamaCheck();
  }, STARTUP_DELAY_MS);
  if (typeof state.startupTimeoutId.unref === 'function') {
    state.startupTimeoutId.unref();
  }

  state.intervalId = setInterval(() => {
    void evaluateDailyApamaCheck();
  }, POLL_INTERVAL_MS);
  if (typeof state.intervalId.unref === 'function') {
    state.intervalId.unref();
  }
}
