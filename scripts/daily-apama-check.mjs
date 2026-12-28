import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  getLocalDateKey,
  readOrInitHistoryStore,
  readScheduleConfig,
  recordApamaCheckFailure,
  writeScheduleConfig,
} from '../src/lib/apamaHistoryCore.mjs';

const execFileAsync = promisify(execFile);

const args = process.argv.slice(2);
const force = args.includes('--force');
const interactive = args.includes('--interactive');
const projectRoot = process.cwd();

async function main() {
  const config = readScheduleConfig(projectRoot);
  const store = readOrInitHistoryStore(projectRoot);
  const todayKey = getLocalDateKey(new Date());

  const alreadyCheckedToday =
    config.lastSuccessDateKey === todayKey ||
    (store.lastSuccessfulAt && getLocalDateKey(store.lastSuccessfulAt) === todayKey);

  if (alreadyCheckedToday && !force) {
    console.log(
      `[APAMA Daily Check] Already checked live unit accounts today (${todayKey}). Pass --force to re-check.`
    );
    return;
  }

  const unitId = config.unitId || DEFAULT_APAMA_UNIT_ID;
  const targetUrl = buildUnitAccountsUrl(unitId);
  const scraperPath = path.join(projectRoot, 'scripts', 'scrape-apama.mjs');

  const cliArgs = [
    scraperPath,
    targetUrl,
    '--mode=unit-accounts',
    '--trigger=daily-auto',
  ];
  if (!interactive) {
    cliArgs.push('--headless', '--no-fallback');
  }

  const attemptAt = new Date().toISOString();
  writeScheduleConfig(
    {
      lastAttemptAt: attemptAt,
      lastAttemptDateKey: getLocalDateKey(attemptAt),
      lastStatus: 'running',
      lastError: null,
    },
    projectRoot
  );

  console.log(`[APAMA Daily Check] Checking live UnitAccountsGroups?uid=${unitId} (${todayKey})...`);

  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, cliArgs, {
      cwd: projectRoot,
      timeout: 320_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    if (stdout.trim()) console.log(stdout.trim());
    if (stderr.trim()) console.error(stderr.trim());
  } catch (err) {
    const stderr =
      typeof err === 'object' && err && 'stderr' in err ? String(err.stderr || '') : '';
    const message = stderr.trim() || (err instanceof Error ? err.message : String(err));
    const isAuth = /Microsoft SSO interactive login required|interactive login/i.test(message);
    const status = isAuth ? 'auth_required' : 'error';
    const cleanError = isAuth
      ? 'Microsoft SSO interactive sign-in required to refresh APAMA session.'
      : message.slice(0, 600);
    const failedAt = new Date().toISOString();

    recordApamaCheckFailure({
      projectRoot,
      unitId,
      unit: config.unit,
      trigger: 'daily-auto',
      status,
      error: cleanError,
      checkedAt: failedAt,
    });

    writeScheduleConfig(
      {
        lastAttemptAt: failedAt,
        lastAttemptDateKey: getLocalDateKey(failedAt),
        lastStatus: status,
        lastError: cleanError,
      },
      projectRoot
    );

    console.error(`[APAMA Daily Check] Failed (${status}): ${cleanError}`);
    process.exit(1);
  }
}

main();
