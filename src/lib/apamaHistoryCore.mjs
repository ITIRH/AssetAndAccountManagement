import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_APAMA_UNIT = 'CO/RSCTR';
export const DEFAULT_APAMA_UNIT_ID = '258';
export const APAMA_BASE_URL = 'https://apama.undp.org/wf/MailboxCountDetails';
export const APAMA_UNIT_ACCOUNTS_BASE_URL = 'https://apama.undp.org/wf/UnitAccountsGroups';

export const HISTORY_SCHEMA_VERSION = 2;

export const TRACKED_FIELDS = [
  { field: 'fullName', label: 'Full Name', caseInsensitive: false },
  { field: 'license', label: 'License', caseInsensitive: false },
  { field: 'title', label: 'Title', caseInsensitive: false },
  { field: 'dutyStation', label: 'Duty Station', caseInsensitive: false },
  { field: 'manager', label: 'Manager', caseInsensitive: true },
  { field: 'adStatus', label: 'Status in AD', caseInsensitive: true },
  { field: 'adExpiryDate', label: 'AD Expiry Date', caseInsensitive: false },
  { field: 'empType', label: 'Empl. Type', caseInsensitive: false },
  { field: 'quantumStatus', label: 'Quantum Status', caseInsensitive: true },
  { field: 'contractEndDate', label: 'Contract End', caseInsensitive: false },
  { field: 'updatedBy', label: 'Updated By', caseInsensitive: false },
];

const ARCHIVE_DIR_NAME = 'apama-history-archive';

export function resolveDataRoot(projectRoot = process.cwd()) {
  const envDir = (process.env.APAMA_DATA_DIR || '').trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  return projectRoot;
}

export function getArchiveDirPath(projectRoot = process.cwd()) {
  return path.join(resolveDataRoot(projectRoot), ARCHIVE_DIR_NAME);
}

export function getLocalDateKey(dateInput = new Date()) {
  const raw = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const d = Number.isNaN(raw.getTime()) ? new Date() : raw;
  const tz = (process.env.APAMA_TIMEZONE || process.env.TZ || 'Europe/Istanbul').trim();
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}

export function buildUnitAccountsUrl(unitId = DEFAULT_APAMA_UNIT_ID) {
  const safeId = String(unitId || DEFAULT_APAMA_UNIT_ID).trim() || DEFAULT_APAMA_UNIT_ID;
  return `${APAMA_UNIT_ACCOUNTS_BASE_URL}?uid=${encodeURIComponent(safeId)}`;
}

export function getUnitAccountsCacheJsonPath(projectRoot = process.cwd()) {
  return path.join(resolveDataRoot(projectRoot), 'apama-unit-accounts.json');
}

export function getHistoryJsonPath(projectRoot = process.cwd()) {
  return path.join(resolveDataRoot(projectRoot), 'apama-mailbox-history.json');
}

export function getScheduleConfigPath(projectRoot = process.cwd()) {
  return path.join(resolveDataRoot(projectRoot), 'apama-schedule-config.json');
}

export function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(filePath, payload, 'utf8');
  }
}

export function normalizeAccountKey(record) {
  const mail = String(record?.mail ?? '').trim().toLowerCase();
  if (mail) return mail;
  const fullName = String(record?.fullName ?? '').trim().toLowerCase();
  if (fullName) return `name:${fullName}`;
  return `row:${record?.no ?? 0}`;
}

function extractUidFromUrl(urlStr) {
  if (!urlStr) return DEFAULT_APAMA_UNIT_ID;
  try {
    const u = new URL(urlStr);
    return u.searchParams.get('uid') || DEFAULT_APAMA_UNIT_ID;
  } catch {
    return DEFAULT_APAMA_UNIT_ID;
  }
}

function extractUnitNameFromRawPayload(parsed) {
  const tables = Array.isArray(parsed?.tables) ? parsed.tables : [];
  for (const t of tables) {
    const rows = Array.isArray(t?.rawRows) ? t.rawRows : [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      for (const cell of row) {
        const text = String(cell ?? '').trim();
        const match = text.match(/^([A-Za-z0-9/_-]+)\s*-\s*Mailbox Accounts/i);
        if (match && match[1]) {
          return match[1].trim();
        }
      }
    }
  }
  return DEFAULT_APAMA_UNIT;
}

export function extractReportTakenFromRawPayload(parsed) {
  const tables = Array.isArray(parsed?.tables) ? parsed.tables : [];
  for (const t of tables) {
    const rows = Array.isArray(t?.rawRows) ? t.rawRows : [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      for (const cell of row) {
        const text = String(cell ?? '');
        const match = text.match(/Report Taken\s+([0-9]{1,2}\s+[A-Za-z]+,?\s+[0-9]{4})/i);
        if (match && match[1]) {
          return match[1].trim();
        }
      }
    }
  }
  return null;
}

export function extractSignedInUserFromRawPayload(parsed) {
  const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  let name =
    typeof parsed?.signedInUser?.name === 'string' && parsed.signedInUser.name.trim()
      ? parsed.signedInUser.name.trim()
      : null;
  let email =
    typeof parsed?.signedInUser?.email === 'string' && emailRe.test(parsed.signedInUser.email)
      ? parsed.signedInUser.email.trim().toLowerCase()
      : null;

  const tables = Array.isArray(parsed?.tables) ? parsed.tables : [];
  if (!name) {
    for (const t of tables) {
      const rows = Array.isArray(t?.rawRows) ? t.rawRows : [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length < 2) continue;
        const hasApamaHeader = row.some((cell) =>
          /APAMA\s+UNDP\s+Account\s+Provisioning/i.test(String(cell ?? ''))
        );
        if (!hasApamaHeader) continue;
        for (let i = row.length - 1; i >= 0; i--) {
          const text = String(row[i] ?? '').replace(/\s+/g, ' ').trim();
          if (!text) continue;
          if (/APAMA|UNDP Account Provisioning/i.test(text)) continue;
          const m = text.match(emailRe);
          if (m && !email) email = m[0].toLowerCase();
          name = text;
          break;
        }
        if (name) break;
      }
      if (name) break;
    }
  }

  // If we have a display name but no email yet, try matching an exact Full Name row in the scraped table
  if (name && !email) {
    const normName = name.toLowerCase();
    for (const t of tables) {
      const recs = Array.isArray(t?.records) ? t.records : [];
      for (const rec of recs) {
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
        const recName = String(rec['Full Name'] ?? '').trim().toLowerCase();
        const recMail = String(rec['Email Address'] ?? rec['Mail'] ?? '').trim().toLowerCase();
        if (recName === normName && emailRe.test(recMail)) {
          email = recMail;
          break;
        }
      }
      if (email) break;
    }
  }

  if (!name && !email) return null;
  return { name, email };
}

function cleanPlaceholder(val) {
  const s = String(val ?? '').trim();
  return s === '--' ? '' : s;
}

export function parseRawUnitAccountsPayload(parsed) {
  const tables = Array.isArray(parsed?.tables) ? parsed.tables : [];
  const primary =
    tables.find((t) => t.id === 'MainContent_gridUnitAccounts') ||
    tables.find(
      (t) =>
        Array.isArray(t.headers) &&
        t.headers.some((h) => String(h).toLowerCase().includes('email address'))
    ) ||
    [...tables].sort((a, b) => (b.rowCount || 0) - (a.rowCount || 0))[0];

  const rawRecords = Array.isArray(primary?.records) ? primary.records : [];
  const records = rawRecords
    .map((row, idx) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
      const parsedNo = Number.parseInt(String(row['No'] ?? '').trim(), 10);
      const mail = String(row['Email Address'] ?? row['Mail'] ?? '').trim();
      const fullName = String(row['Full Name'] ?? '').trim();
      if (!mail && !fullName) return null;
      return {
        no: Number.isFinite(parsedNo) ? parsedNo : idx + 1,
        fullName,
        mail,
        license: cleanPlaceholder(row['License']),
        title: cleanPlaceholder(row['Title']),
        dutyStation: cleanPlaceholder(row['Duty Station']),
        manager: cleanPlaceholder(row['Manager']),
        adStatus: cleanPlaceholder(row['Status in AD']),
        adExpiryDate: cleanPlaceholder(row['AD Expiry Date']),
        indexNo: cleanPlaceholder(row['Index No']),
        empType: cleanPlaceholder(row['Empl. Type in Quantum'] ?? row['Emp Type']),
        quantumStatus: cleanPlaceholder(row['Empl. Status in Quantum']),
        contractEndDate: cleanPlaceholder(row['End of Contract in Quantum']),
        updatedBy: cleanPlaceholder(row['Updated By']),
      };
    })
    .filter(Boolean);

  const url = parsed?.url || buildUnitAccountsUrl(DEFAULT_APAMA_UNIT_ID);
  const unitId = extractUidFromUrl(url);
  const unit = extractUnitNameFromRawPayload(parsed);
  const signedInUser = extractSignedInUserFromRawPayload(parsed);

  return {
    url,
    unitId,
    unit,
    title: parsed?.title || 'UNDP APAMA Unit Mailbox Accounts',
    scrapedAt: parsed?.scrapedAt || null,
    signedInUser,
    totalCount: records.length,
    records,
    hasCache: true,
  };
}

export function readRawUnitAccountsCache(projectRoot = process.cwd()) {
  const cachePath = getUnitAccountsCacheJsonPath(projectRoot);
  if (!fs.existsSync(cachePath)) {
    return null;
  }
  try {
    const rawText = fs.readFileSync(cachePath, 'utf8');
    const parsed = JSON.parse(rawText);
    return parseRawUnitAccountsPayload(parsed);
  } catch {
    return null;
  }
}

export function computeUnitAccountStats(records) {
  let e5Count = 0;
  let e3Count = 0;
  let adActiveCount = 0;
  let separatedCount = 0;
  let quantumUpdatedCount = 0;
  let ictUpdatedCount = 0;

  for (const r of records) {
    const lic = String(r.license || '').trim().toUpperCase();
    if (lic === 'E5') e5Count++;
    else if (lic === 'E3') e3Count++;

    if (String(r.adStatus || '').trim().toLowerCase() === 'active') adActiveCount++;
    if (String(r.quantumStatus || '').trim().toLowerCase() === 'separated') separatedCount++;

    const upd = String(r.updatedBy || '').trim().toLowerCase();
    if (upd === 'quantum') quantumUpdatedCount++;
    else if (upd === 'ict') ictUpdatedCount++;
  }

  return {
    totalCount: records.length,
    e5Count,
    e3Count,
    adActiveCount,
    separatedCount,
    quantumUpdatedCount,
    ictUpdatedCount,
  };
}

export function diffUnitAccountRecords(prevRecord, nextRecord) {
  const diffs = [];
  for (const spec of TRACKED_FIELDS) {
    const rawFrom = String(prevRecord?.[spec.field] ?? '').trim();
    const rawTo = String(nextRecord?.[spec.field] ?? '').trim();
    const cmpFrom = spec.caseInsensitive ? rawFrom.toLowerCase() : rawFrom;
    const cmpTo = spec.caseInsensitive ? rawTo.toLowerCase() : rawTo;
    if (cmpFrom !== cmpTo) {
      diffs.push({
        field: spec.field,
        label: spec.label,
        from: rawFrom,
        to: rawTo,
      });
    }
  }
  return diffs;
}

function makeSnapshotId(checkedAt) {
  const clean = checkedAt.replace(/[^0-9A-Za-z]/g, '').slice(0, 17);
  const rand = Math.random().toString(36).slice(2, 6);
  return `snap_${clean}_${rand}`;
}

function makeEventId(snapshotId, index) {
  return `${snapshotId}_ev_${index + 1}`;
}

function createEmptyStore(unitId = DEFAULT_APAMA_UNIT_ID, unit = DEFAULT_APAMA_UNIT) {
  const now = new Date().toISOString();
  return {
    version: HISTORY_SCHEMA_VERSION,
    source: 'unit_accounts',
    sourceUrl: buildUnitAccountsUrl(unitId),
    unitId,
    unit,
    createdAt: now,
    updatedAt: now,
    lastSuccessfulSnapshotId: null,
    lastSuccessfulAt: null,
    lastSnapshotRecords: [],
    snapshots: [],
    accounts: {},
  };
}

function createTimelineEntry(snapshotId, timestamp, dateKey, type, record, diffs) {
  const entry = {
    id: `${snapshotId}_tl_${type}_${Math.random().toString(36).slice(2, 7)}`,
    snapshotId,
    timestamp,
    dateKey,
    type,
    license: record.license || '',
    title: record.title || '',
    dutyStation: record.dutyStation || '',
    manager: record.manager || '',
    adStatus: record.adStatus || '',
    adExpiryDate: record.adExpiryDate || '',
    empType: record.empType || '',
    quantumStatus: record.quantumStatus || '',
    contractEndDate: record.contractEndDate || '',
    updatedBy: record.updatedBy || '',
  };
  if (diffs && diffs.length > 0) {
    entry.diffs = diffs;
  }
  return entry;
}

export function saveArchivedReport(snapshot, records, projectRoot = process.cwd()) {
  const archiveDir = getArchiveDirPath(projectRoot);
  fs.mkdirSync(archiveDir, { recursive: true });
  const safeDate = String(snapshot.dateKey || getLocalDateKey()).replace(/[^0-9-]/g, '');
  const timeStamp = String(snapshot.checkedAt || new Date().toISOString())
    .replace(/[^0-9TZ]/g, '')
    .slice(0, 16);
  const safeId = String(snapshot.id || '').replace(/[^A-Za-z0-9_-]/g, '');

  // Check if an archive file for this exact checkedAt timestamp already exists
  const existingFiles = fs.readdirSync(archiveDir).filter((f) => f.endsWith('.json'));
  for (const f of existingFiles) {
    if (f.includes(timeStamp)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
        if (parsed?.checkedAt === snapshot.checkedAt) {
          return f;
        }
      } catch {
        // ignore unreadable file
      }
    }
  }

  const fileName = `${safeDate}_${safeId}.json`;
  const filePath = path.join(archiveDir, fileName);

  // Immutable: never overwrite an already archived report file
  if (!fs.existsSync(filePath)) {
    const payload = {
      id: snapshot.id,
      checkedAt: snapshot.checkedAt,
      dateKey: snapshot.dateKey,
      unitId: snapshot.unitId,
      unit: snapshot.unit,
      sourceUrl: snapshot.sourceUrl,
      trigger: snapshot.trigger,
      totalCount: records.length,
      e5Count: snapshot.e5Count,
      e3Count: snapshot.e3Count,
      adActiveCount: snapshot.adActiveCount,
      separatedCount: snapshot.separatedCount,
      records,
    };
    writeJsonAtomic(filePath, payload);
  }
  return fileName;
}

export function pruneSameDayArchiveFiles(dateKey, keepFileName, projectRoot = process.cwd()) {
  const archiveDir = getArchiveDirPath(projectRoot);
  if (!fs.existsSync(archiveDir)) return 0;
  const safeDate = String(dateKey || '').replace(/[^0-9-]/g, '');
  if (!safeDate) return 0;

  let removed = 0;
  const files = fs.readdirSync(archiveDir).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    if (f === keepFileName) continue;
    let matchesDate = f.startsWith(`${safeDate}_`);
    if (!matchesDate) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
        const fileDate = parsed?.dateKey || (parsed?.checkedAt ? getLocalDateKey(parsed.checkedAt) : '');
        if (fileDate === safeDate) matchesDate = true;
      } catch {
        // ignore unreadable file
      }
    }
    if (matchesDate) {
      try {
        fs.unlinkSync(path.join(archiveDir, f));
        removed++;
      } catch {
        // ignore unlink error
      }
    }
  }
  return removed;
}

export function deduplicateArchiveByDay(projectRoot = process.cwd()) {
  const archiveDir = getArchiveDirPath(projectRoot);
  if (!fs.existsSync(archiveDir)) return 0;
  const files = fs.readdirSync(archiveDir).filter((f) => f.endsWith('.json'));
  if (files.length <= 1) return 0;

  const latestByDate = new Map();
  const entries = [];
  for (const f of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
      if (!parsed || !Array.isArray(parsed.records) || !parsed.checkedAt) continue;
      const dKey = parsed.dateKey || getLocalDateKey(parsed.checkedAt);
      const ts = new Date(parsed.checkedAt).getTime();
      entries.push({ fileName: f, dateKey: dKey, ts });
      const prev = latestByDate.get(dKey);
      if (!prev || ts >= prev.ts) {
        latestByDate.set(dKey, { fileName: f, ts });
      }
    } catch {
      // skip unreadable file
    }
  }

  let removed = 0;
  for (const entry of entries) {
    const winner = latestByDate.get(entry.dateKey);
    if (winner && winner.fileName !== entry.fileName) {
      try {
        fs.unlinkSync(path.join(archiveDir, entry.fileName));
        removed++;
      } catch {
        // ignore unlink error
      }
    }
  }
  return removed;
}

export function readArchivedReportById(snapshotId, projectRoot = process.cwd()) {
  const archiveDir = getArchiveDirPath(projectRoot);
  if (!fs.existsSync(archiveDir)) return null;
  const safeId = String(snapshotId || '').trim();
  if (!safeId || !/^[A-Za-z0-9_-]+$/.test(safeId)) return null;

  const files = fs.readdirSync(archiveDir).filter((f) => f.endsWith('.json'));
  const direct = files.find((f) => f.endsWith(`_${safeId}.json`) || f === `${safeId}.json`);
  if (direct) {
    try {
      return JSON.parse(fs.readFileSync(path.join(archiveDir, direct), 'utf8'));
    } catch {
      return null;
    }
  }
  // Fallback: match by id inside JSON if archive filename was deduplicated
  for (const f of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
      if (parsed?.id === safeId) return parsed;
    } catch {
      // ignore
    }
  }
  return null;
}

export function rebuildStoreFromArchive(projectRoot = process.cwd()) {
  const archiveDir = getArchiveDirPath(projectRoot);
  if (!fs.existsSync(archiveDir)) return null;
  const files = fs
    .readdirSync(archiveDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  if (files.length === 0) return null;

  // Keep only the latest report per calendar day (dateKey)
  const latestByDate = new Map();
  for (const f of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
      if (parsed && Array.isArray(parsed.records) && parsed.checkedAt) {
        const dKey = parsed.dateKey || getLocalDateKey(parsed.checkedAt);
        const ts = new Date(parsed.checkedAt).getTime();
        const prev = latestByDate.get(dKey);
        if (!prev || ts >= prev.ts) {
          latestByDate.set(dKey, { fileName: f, data: parsed, ts });
        }
      }
    } catch {
      // skip unreadable file
    }
  }
  const reports = Array.from(latestByDate.values());
  if (reports.length === 0) return null;

  reports.sort((a, b) => a.ts - b.ts);

  const first = reports[0].data;
  const store = createEmptyStore(
    first.unitId || DEFAULT_APAMA_UNIT_ID,
    first.unit || DEFAULT_APAMA_UNIT
  );

  for (const { fileName, data } of reports) {
    const snap = applySnapshotToStore(
      store,
      {
        url: data.sourceUrl || buildUnitAccountsUrl(data.unitId || DEFAULT_APAMA_UNIT_ID),
        unitId: data.unitId || DEFAULT_APAMA_UNIT_ID,
        unit: data.unit || DEFAULT_APAMA_UNIT,
        title: 'UNDP APAMA Unit Mailbox Accounts',
        scrapedAt: data.checkedAt,
        totalCount: data.records.length,
        records: data.records,
        hasCache: true,
      },
      {
        trigger: data.trigger || 'daily-auto',
        checkedAt: data.checkedAt,
        snapshotIdOverride: data.id,
        archiveFileOverride: fileName,
      }
    );
    snap.archiveFile = fileName;
  }

  return store;
}

export function applySnapshotToStore(store, dataset, options = {}) {
  const checkedAt = options.checkedAt || dataset.scrapedAt || new Date().toISOString();
  const dateKey = getLocalDateKey(checkedAt);
  const trigger = options.trigger || 'manual';
  const unitId = dataset.unitId || store.unitId || DEFAULT_APAMA_UNIT_ID;
  const unit = dataset.unit || store.unit || DEFAULT_APAMA_UNIT;
  const sourceUrl = dataset.url || buildUnitAccountsUrl(unitId);
  const records = Array.isArray(dataset.records) ? dataset.records : [];
  const stats = computeUnitAccountStats(records);
  const snapshotId = options.snapshotIdOverride || makeSnapshotId(checkedAt);

  const isFirstBaseline =
    !store.lastSuccessfulSnapshotId ||
    (store.lastSnapshotRecords.length === 0 && Object.keys(store.accounts).length === 0);

  const sameUnitAsBaseline = !store.unitId || store.unitId === unitId;
  const changes = [];
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;

  const nextMap = new Map();
  for (const r of records) {
    const key = normalizeAccountKey(r);
    nextMap.set(key, r);
  }

  if (isFirstBaseline || !sameUnitAsBaseline) {
    store.unitId = unitId;
    store.unit = unit;
    store.sourceUrl = sourceUrl;

    for (const [key, rec] of nextMap.entries()) {
      const existing = store.accounts[key];
      if (!existing) {
        store.accounts[key] = {
          key,
          mail: rec.mail || key,
          fullName: rec.fullName || '',
          status: 'active',
          firstSeenAt: checkedAt,
          lastSeenAt: checkedAt,
          removedAt: null,
          readdedCount: 0,
          changeCount: 0,
          latestRecord: rec,
          timeline: [createTimelineEntry(snapshotId, checkedAt, dateKey, 'baseline', rec)],
        };
      } else {
        existing.status = 'active';
        existing.lastSeenAt = checkedAt;
        existing.removedAt = null;
        existing.fullName = rec.fullName || existing.fullName;
        existing.latestRecord = rec;
      }
    }
  } else {
    const prevMap = new Map();
    for (const r of store.lastSnapshotRecords) {
      const key = normalizeAccountKey(r);
      prevMap.set(key, r);
    }

    // 1. Check added / re-added / modified
    for (const [key, nextRec] of nextMap.entries()) {
      const prevRec = prevMap.get(key);
      const existingAccount = store.accounts[key];

      if (!prevRec) {
        const isReadded = Boolean(existingAccount && existingAccount.status === 'removed');
        const changeType = isReadded ? 're-added' : 'added';
        addedCount++;

        changes.push({
          id: makeEventId(snapshotId, changes.length),
          snapshotId,
          timestamp: checkedAt,
          dateKey,
          type: changeType,
          mail: nextRec.mail || key,
          fullName: nextRec.fullName || '',
          record: nextRec,
        });

        if (existingAccount) {
          existingAccount.status = 'active';
          existingAccount.fullName = nextRec.fullName || existingAccount.fullName;
          existingAccount.lastSeenAt = checkedAt;
          existingAccount.removedAt = null;
          if (isReadded) {
            existingAccount.readdedCount = (existingAccount.readdedCount || 0) + 1;
          }
          existingAccount.changeCount = (existingAccount.changeCount || 0) + 1;
          existingAccount.latestRecord = nextRec;
          existingAccount.timeline.push(
            createTimelineEntry(snapshotId, checkedAt, dateKey, changeType, nextRec)
          );
        } else {
          store.accounts[key] = {
            key,
            mail: nextRec.mail || key,
            fullName: nextRec.fullName || '',
            status: 'active',
            firstSeenAt: checkedAt,
            lastSeenAt: checkedAt,
            removedAt: null,
            readdedCount: 0,
            changeCount: 1,
            latestRecord: nextRec,
            timeline: [createTimelineEntry(snapshotId, checkedAt, dateKey, 'added', nextRec)],
          };
        }
      } else {
        const diffs = diffUnitAccountRecords(prevRec, nextRec);
        if (diffs.length > 0) {
          modifiedCount++;
          changes.push({
            id: makeEventId(snapshotId, changes.length),
            snapshotId,
            timestamp: checkedAt,
            dateKey,
            type: 'modified',
            mail: nextRec.mail || key,
            fullName: nextRec.fullName || '',
            record: nextRec,
            previousRecord: prevRec,
            diffs,
          });

          if (existingAccount) {
            existingAccount.status = 'active';
            existingAccount.fullName = nextRec.fullName || existingAccount.fullName;
            existingAccount.lastSeenAt = checkedAt;
            existingAccount.removedAt = null;
            existingAccount.changeCount = (existingAccount.changeCount || 0) + 1;
            existingAccount.latestRecord = nextRec;
            existingAccount.timeline.push(
              createTimelineEntry(snapshotId, checkedAt, dateKey, 'modified', nextRec, diffs)
            );
          } else {
            store.accounts[key] = {
              key,
              mail: nextRec.mail || key,
              fullName: nextRec.fullName || '',
              status: 'active',
              firstSeenAt: checkedAt,
              lastSeenAt: checkedAt,
              removedAt: null,
              readdedCount: 0,
              changeCount: 1,
              latestRecord: nextRec,
              timeline: [
                createTimelineEntry(snapshotId, checkedAt, dateKey, 'modified', nextRec, diffs),
              ],
            };
          }
        } else if (existingAccount) {
          existingAccount.status = 'active';
          existingAccount.lastSeenAt = checkedAt;
          existingAccount.removedAt = null;
          existingAccount.fullName = nextRec.fullName || existingAccount.fullName;
          existingAccount.latestRecord = nextRec;
        } else {
          store.accounts[key] = {
            key,
            mail: nextRec.mail || key,
            fullName: nextRec.fullName || '',
            status: 'active',
            firstSeenAt: checkedAt,
            lastSeenAt: checkedAt,
            removedAt: null,
            readdedCount: 0,
            changeCount: 0,
            latestRecord: nextRec,
            timeline: [createTimelineEntry(snapshotId, checkedAt, dateKey, 'baseline', nextRec)],
          };
        }
      }
    }

    // 2. Check removed accounts
    for (const [key, prevRec] of prevMap.entries()) {
      if (nextMap.has(key)) continue;
      removedCount++;
      changes.push({
        id: makeEventId(snapshotId, changes.length),
        snapshotId,
        timestamp: checkedAt,
        dateKey,
        type: 'removed',
        mail: prevRec.mail || key,
        fullName: prevRec.fullName || '',
        record: prevRec,
        previousRecord: prevRec,
      });

      const existingAccount = store.accounts[key];
      if (existingAccount) {
        existingAccount.status = 'removed';
        existingAccount.removedAt = checkedAt;
        existingAccount.changeCount = (existingAccount.changeCount || 0) + 1;
        existingAccount.latestRecord = prevRec;
        existingAccount.timeline.push(
          createTimelineEntry(snapshotId, checkedAt, dateKey, 'removed', prevRec)
        );
      } else {
        store.accounts[key] = {
          key,
          mail: prevRec.mail || key,
          fullName: prevRec.fullName || '',
          status: 'removed',
          firstSeenAt: store.lastSuccessfulAt || checkedAt,
          lastSeenAt: store.lastSuccessfulAt || checkedAt,
          removedAt: checkedAt,
          readdedCount: 0,
          changeCount: 1,
          latestRecord: prevRec,
          timeline: [createTimelineEntry(snapshotId, checkedAt, dateKey, 'removed', prevRec)],
        };
      }
    }
  }

  const snapshot = {
    id: snapshotId,
    checkedAt,
    dateKey,
    unitId,
    unit,
    sourceUrl,
    trigger,
    status: 'success',
    archiveFile: options.archiveFileOverride || null,
    ...stats,
    addedCount,
    removedCount,
    modifiedCount,
    hasChanges: addedCount > 0 || removedCount > 0 || modifiedCount > 0,
    changes,
  };

  store.unitId = unitId;
  store.unit = unit;
  store.sourceUrl = sourceUrl;
  store.updatedAt = checkedAt;
  store.lastSuccessfulSnapshotId = snapshotId;
  store.lastSuccessfulAt = checkedAt;
  store.lastSnapshotRecords = records;
  store.snapshots.push(snapshot);

  return snapshot;
}

function safeReadHistoryFile(historyPath) {
  if (!fs.existsSync(historyPath)) return { exists: false, data: null, corrupt: false };
  // Retry briefly in case a concurrent write is completing on Windows
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const raw = fs.readFileSync(historyPath, 'utf8');
      const parsed = JSON.parse(raw);
      return { exists: true, data: parsed, corrupt: false };
    } catch {
      if (attempt < 2) {
        const until = Date.now() + 30;
        while (Date.now() < until) {
          // tiny synchronous pause
        }
      }
    }
  }
  return { exists: true, data: null, corrupt: true };
}

export function readOrInitHistoryStore(projectRoot = process.cwd(), options = {}) {
  const { ingestExternalCache = true } = options;
  const historyPath = getHistoryJsonPath(projectRoot);
  let store = null;
  let dirty = false;

  const fileState = safeReadHistoryFile(historyPath);
  if (fileState.exists) {
    const parsed = fileState.data;
    if (
      parsed &&
      parsed.version === HISTORY_SCHEMA_VERSION &&
      parsed.source === 'unit_accounts' &&
      Array.isArray(parsed.snapshots)
    ) {
      store = parsed;
    } else {
      // Corrupted OR legacy v1 file: back it up and rebuild cleanly from all archived v2 reports
      if (fileState.corrupt) {
        try {
          fs.copyFileSync(historyPath, `${historyPath}.corrupt.${Date.now()}.bak`);
        } catch {
          // ignore backup error
        }
      }
      store = rebuildStoreFromArchive(projectRoot);
      if (store) dirty = true;
    }
  } else {
    // No history index file yet — rebuild from archive directory if reports exist
    store = rebuildStoreFromArchive(projectRoot);
    if (store) dirty = true;
  }

  const cacheDataset = ingestExternalCache ? readRawUnitAccountsCache(projectRoot) : null;

  if (!store) {
    store = createEmptyStore(
      cacheDataset?.unitId || DEFAULT_APAMA_UNIT_ID,
      cacheDataset?.unit || DEFAULT_APAMA_UNIT
    );
    if (ingestExternalCache && cacheDataset && cacheDataset.records.length > 0) {
      const snap = applySnapshotToStore(store, cacheDataset, {
        trigger: 'seed',
        checkedAt: cacheDataset.scrapedAt || new Date().toISOString(),
      });
      snap.archiveFile = saveArchivedReport(snap, cacheDataset.records, projectRoot);
      dirty = true;
    }
  } else {
    // Ensure the latest snapshot has an immutable archive file on disk
    if (
      store.lastSuccessfulSnapshotId &&
      Array.isArray(store.lastSnapshotRecords) &&
      store.lastSnapshotRecords.length > 0
    ) {
      const latestSnap = store.snapshots.find((s) => s.id === store.lastSuccessfulSnapshotId);
      if (latestSnap && !latestSnap.archiveFile) {
        latestSnap.archiveFile = saveArchivedReport(
          latestSnap,
          store.lastSnapshotRecords,
          projectRoot
        );
        dirty = true;
      }
    }

    if (
      ingestExternalCache &&
      cacheDataset &&
      cacheDataset.scrapedAt &&
      cacheDataset.records.length > 0 &&
      (!store.lastSuccessfulAt ||
        new Date(cacheDataset.scrapedAt).getTime() >
          new Date(store.lastSuccessfulAt).getTime() + 1000)
    ) {
      const snap = applySnapshotToStore(store, cacheDataset, {
        trigger: 'script',
        checkedAt: cacheDataset.scrapedAt,
      });
      snap.archiveFile = saveArchivedReport(snap, cacheDataset.records, projectRoot);
      dirty = true;
    }
  }

  // Automatically prune any duplicate same-day snapshots so only the latest report per day is kept
  if (store && Array.isArray(store.snapshots) && store.snapshots.length > 1) {
    const seenDates = new Set();
    let hasDuplicateDay = false;
    for (const s of store.snapshots) {
      if (seenDates.has(s.dateKey)) {
        hasDuplicateDay = true;
        break;
      }
      seenDates.add(s.dateKey);
    }
    if (hasDuplicateDay) {
      deduplicateArchiveByDay(projectRoot);
      const rebuilt = rebuildStoreFromArchive(projectRoot);
      if (rebuilt) {
        store = rebuilt;
        dirty = true;
      }
    }
  }

  if (dirty) {
    writeJsonAtomic(historyPath, store);
  }

  return store;
}

export function recordApamaSnapshotFromDataset(dataset, options = {}) {
  const projectRoot = options.projectRoot || process.cwd();
  const historyPath = getHistoryJsonPath(projectRoot);
  let store = readOrInitHistoryStore(projectRoot, { ingestExternalCache: false });
  const checkedAt = options.checkedAt || dataset.scrapedAt || new Date().toISOString();
  const dateKey = getLocalDateKey(checkedAt);

  if (
    store.lastSuccessfulAt &&
    dataset.scrapedAt &&
    store.lastSuccessfulAt === dataset.scrapedAt &&
    !options.forceRecord
  ) {
    const lastSnap = store.snapshots.find((s) => s.id === store.lastSuccessfulSnapshotId);
    if (lastSnap) {
      return { store, snapshot: lastSnap, deduplicated: true };
    }
  }

  const hadSameDaySnapshot = store.snapshots.some((s) => s.dateKey === dateKey);
  const snapshot = applySnapshotToStore(store, dataset, {
    trigger: options.trigger || 'manual',
    checkedAt,
  });
  const archiveFile = saveArchivedReport(snapshot, dataset.records || [], projectRoot);
  snapshot.archiveFile = archiveFile;

  // If another report already existed for today, remove older same-day archive files
  // and rebuild cleanly so today's single latest report diffs accurately against the previous day
  if (hadSameDaySnapshot) {
    pruneSameDayArchiveFiles(dateKey, archiveFile, projectRoot);
    const rebuilt = rebuildStoreFromArchive(projectRoot);
    if (rebuilt) {
      store = rebuilt;
    }
  }

  writeJsonAtomic(historyPath, store);
  const finalSnap =
    store.snapshots.find((s) => s.id === snapshot.id) ||
    store.snapshots[store.snapshots.length - 1] ||
    snapshot;
  return { store, snapshot: finalSnap, deduplicated: false };
}

export function deleteArchivedSnapshotById(snapshotId, projectRoot = process.cwd()) {
  const safeId = String(snapshotId || '').trim();
  if (!safeId || !/^[A-Za-z0-9_-]+$/.test(safeId)) {
    return { deleted: false, store: null };
  }

  const historyPath = getHistoryJsonPath(projectRoot);
  const archiveDir = getArchiveDirPath(projectRoot);
  const currentStore = readOrInitHistoryStore(projectRoot, { ingestExternalCache: false });
  const targetSnap = currentStore.snapshots.find((s) => s.id === safeId) || null;

  let removedFile = false;
  if (fs.existsSync(archiveDir)) {
    const files = fs.readdirSync(archiveDir).filter((f) => f.endsWith('.json'));
    for (const f of files) {
      let match =
        (targetSnap?.archiveFile && f === targetSnap.archiveFile) ||
        f.endsWith(`_${safeId}.json`) ||
        f === `${safeId}.json`;
      if (!match) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(archiveDir, f), 'utf8'));
          if (parsed?.id === safeId) match = true;
        } catch {
          // ignore
        }
      }
      if (match) {
        try {
          fs.unlinkSync(path.join(archiveDir, f));
          removedFile = true;
        } catch {
          // ignore
        }
      }
    }
  }

  if (!targetSnap && !removedFile) {
    return { deleted: false, store: currentStore };
  }

  // If the deleted snapshot's timestamp matches the raw cache file, remove the raw cache
  // so readOrInitHistoryStore does not re-ingest the deleted report automatically.
  if (targetSnap?.checkedAt) {
    const cachePath = getUnitAccountsCacheJsonPath(projectRoot);
    if (fs.existsSync(cachePath)) {
      try {
        const rawCache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
        if (rawCache?.scrapedAt === targetSnap.checkedAt) {
          fs.unlinkSync(cachePath);
        }
      } catch {
        // ignore
      }
    }
  }

  // Keep any remaining non-success (failed) snapshots from other days
  const remainingFailures = currentStore.snapshots.filter(
    (s) => s.status !== 'success' && s.id !== safeId
  );

  let nextStore = rebuildStoreFromArchive(projectRoot);
  if (!nextStore) {
    nextStore = createEmptyStore(
      currentStore.unitId || DEFAULT_APAMA_UNIT_ID,
      currentStore.unit || DEFAULT_APAMA_UNIT
    );
  }

  if (remainingFailures.length > 0) {
    const existingSuccessDates = new Set(nextStore.snapshots.map((s) => s.dateKey));
    for (const failSnap of remainingFailures) {
      if (!existingSuccessDates.has(failSnap.dateKey)) {
        nextStore.snapshots.push(failSnap);
      }
    }
    nextStore.snapshots.sort(
      (a, b) => new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime()
    );
  }

  writeJsonAtomic(historyPath, nextStore);
  return { deleted: true, store: nextStore };
}

export function recordApamaCheckFailure(options = {}) {
  const projectRoot = options.projectRoot || process.cwd();
  const historyPath = getHistoryJsonPath(projectRoot);
  const store = readOrInitHistoryStore(projectRoot, { ingestExternalCache: false });
  const checkedAt = options.checkedAt || new Date().toISOString();
  const dateKey = getLocalDateKey(checkedAt);
  const status = options.status || 'error';
  const snapshotId = makeSnapshotId(checkedAt);
  const prevStats = computeUnitAccountStats(store.lastSnapshotRecords || []);
  const unitId = options.unitId || store.unitId || DEFAULT_APAMA_UNIT_ID;

  const snapshot = {
    id: snapshotId,
    checkedAt,
    dateKey,
    unitId,
    unit: options.unit || store.unit || DEFAULT_APAMA_UNIT,
    sourceUrl: buildUnitAccountsUrl(unitId),
    trigger: options.trigger || 'daily-auto',
    status,
    error: String(options.error || 'Failed to sync live APAMA Unit Accounts list.'),
    archiveFile: null,
    ...prevStats,
    addedCount: 0,
    removedCount: 0,
    modifiedCount: 0,
    hasChanges: false,
    changes: [],
  };

  store.updatedAt = checkedAt;
  store.snapshots.push(snapshot);
  writeJsonAtomic(historyPath, store);
  return { store, snapshot };
}

export function getDefaultScheduleConfig() {
  return {
    enabled: true,
    checkTime: '09:00',
    unitId: DEFAULT_APAMA_UNIT_ID,
    unit: DEFAULT_APAMA_UNIT,
    sourceUrl: buildUnitAccountsUrl(DEFAULT_APAMA_UNIT_ID),
    preferredLoginEmail: null,
    signedInUserName: null,
    signedInUserEmail: null,
    lastAttemptAt: null,
    lastAttemptDateKey: null,
    lastSuccessAt: null,
    lastSuccessDateKey: null,
    lastStatus: 'idle',
    lastError: null,
    updatedAt: new Date().toISOString(),
  };
}

export function readScheduleConfig(projectRoot = process.cwd()) {
  const configPath = getScheduleConfigPath(projectRoot);
  const defaults = getDefaultScheduleConfig();
  if (!fs.existsSync(configPath)) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const unitId =
      typeof parsed?.unitId === 'string' && /^\d{1,10}$/.test(parsed.unitId.trim())
        ? parsed.unitId.trim()
        : defaults.unitId;
    return {
      ...defaults,
      ...parsed,
      unitId,
      sourceUrl: buildUnitAccountsUrl(unitId),
      enabled: typeof parsed?.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
      checkTime:
        typeof parsed?.checkTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.checkTime)
          ? parsed.checkTime
          : defaults.checkTime,
      unit:
        typeof parsed?.unit === 'string' && parsed.unit.trim()
          ? parsed.unit.trim()
          : defaults.unit,
      preferredLoginEmail:
        typeof parsed?.preferredLoginEmail === 'string' && parsed.preferredLoginEmail.trim()
          ? parsed.preferredLoginEmail.trim().toLowerCase()
          : null,
      signedInUserName:
        typeof parsed?.signedInUserName === 'string' && parsed.signedInUserName.trim()
          ? parsed.signedInUserName.trim()
          : null,
      signedInUserEmail:
        typeof parsed?.signedInUserEmail === 'string' && parsed.signedInUserEmail.trim()
          ? parsed.signedInUserEmail.trim().toLowerCase()
          : null,
    };
  } catch {
    return defaults;
  }
}

export function writeScheduleConfig(patch, projectRoot = process.cwd()) {
  const configPath = getScheduleConfigPath(projectRoot);
  const current = readScheduleConfig(projectRoot);
  const nextUnitId = patch?.unitId || current.unitId || DEFAULT_APAMA_UNIT_ID;
  const next = {
    ...current,
    ...patch,
    unitId: nextUnitId,
    sourceUrl: buildUnitAccountsUrl(nextUnitId),
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(configPath, next);
  return next;
}
