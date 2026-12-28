import { ComputerAsset, CheckedOutAsset, AssetTransaction, EmployeeCombinedData } from './types';
import { mockComputers, mockEmployeesList } from './mockData';
import { formatPersonName } from './format';

const BACKEND_URL = process.env.BACKEND_API_URL || process.env.REACT_APP_API_URL || 'http://10.20.103.37:3000';

let cachedComputers: { data: ComputerAsset[]; timestamp: number } | null = null;
let inFlightComputers: Promise<ComputerAsset[]> | null = null;
let cachedEmployees: { data: string[]; timestamp: number } | null = null;
let inFlightEmployees: Promise<string[]> | null = null;
let cachedCheckedOut: { data: CheckedOutAsset[]; timestamp: number } | null = null;
let inFlightCheckedOut: Promise<CheckedOutAsset[]> | null = null;
const cachedAssetLocations = new Map<string, { location: string | null; timestamp: number }>();
const CACHE_TTL_MS = 30 * 1000; // 30 seconds fresh cache
const CHECKEDOUT_CACHE_TTL_MS = 60 * 1000; // 60 seconds fresh cache

function extractLatestLocationCodeFromRaw(raw: any): string | null {
  const rows: any[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray(raw.transactions)
      ? raw.transactions
      : [];

  if (rows.length === 0) return null;

  const indexed = rows.map((tx, idx) => ({ tx, idx }));
  indexed.sort((a, b) => {
    const timeA = a.tx?.trans_date ? new Date(a.tx.trans_date).getTime() : 0;
    const timeB = b.tx?.trans_date ? new Date(b.tx.trans_date).getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return b.idx - a.idx;
  });

  for (const { tx } of indexed) {
    const code = tx?.code != null ? String(tx.code).trim() : '';
    if (code) return code;
  }
  return null;
}

async function fetchLatestLocationFromHistory(
  assetTag?: string | null,
  serialNumber?: string | null
): Promise<string | null> {
  const tag = (assetTag || '').trim();
  const serial = (serialNumber || '').trim();
  const cacheKey = tag ? `tag:${tag.toLowerCase()}` : serial ? `serial:${serial.toLowerCase()}` : '';
  if (!cacheKey) return null;

  const now = Date.now();
  const cached = cachedAssetLocations.get(cacheKey);
  if (cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.location;
  }

  let location: string | null = null;

  if (tag) {
    try {
      const res = await fetch(`${BACKEND_URL}/api/assetHistory/${encodeURIComponent(tag)}`, {
        signal: AbortSignal.timeout(6000),
        cache: 'no-store'
      });
      if (res.ok) {
        const raw = await res.json();
        location = extractLatestLocationCodeFromRaw(raw);
      }
    } catch {
      // Ignore individual lookup errors and fall back
    }
  }

  if (!location && serial) {
    try {
      const res = await fetch(`${BACKEND_URL}/api/serialassetHistory/${encodeURIComponent(serial)}`, {
        signal: AbortSignal.timeout(6000),
        cache: 'no-store'
      });
      if (res.ok) {
        const raw = await res.json();
        location = extractLatestLocationCodeFromRaw(raw);
      }
    } catch {
      // Ignore individual lookup errors and fall back
    }
  }

  cachedAssetLocations.set(cacheKey, { location, timestamp: now });
  return location;
}

async function resolveLatestLocationsForPossessions(
  possessions: Array<{ asset_tag?: string | null; serial_number?: string | null }>
): Promise<Map<string, string | null>> {
  const uniqueTargets = new Map<string, { assetTag: string; serialNumber: string }>();
  for (const p of possessions) {
    const tag = (p.asset_tag || '').trim();
    const serial = (p.serial_number || '').trim();
    const key = tag ? `tag:${tag.toLowerCase()}` : serial ? `serial:${serial.toLowerCase()}` : '';
    if (key && !uniqueTargets.has(key)) {
      uniqueTargets.set(key, { assetTag: tag, serialNumber: serial });
    }
  }

  const entries = Array.from(uniqueTargets.entries());
  const results = new Map<string, string | null>();
  const concurrency = 10;

  for (let i = 0; i < entries.length; i += concurrency) {
    const batch = entries.slice(i, i + concurrency);
    const resolved = await Promise.all(
      batch.map(async ([key, target]) => {
        const loc = await fetchLatestLocationFromHistory(target.assetTag, target.serialNumber);
        return [key, loc] as const;
      })
    );
    for (const [key, loc] of resolved) {
      results.set(key, loc);
    }
  }

  return results;
}

export async function getLiveComputers(): Promise<ComputerAsset[]> {
  const now = Date.now();
  if (cachedComputers && now - cachedComputers.timestamp < CACHE_TTL_MS) {
    return cachedComputers.data;
  }
  if (inFlightComputers) {
    return inFlightComputers;
  }

  inFlightComputers = (async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/computersList`, {
        signal: AbortSignal.timeout(8000),
        cache: 'no-store'
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const normalized = data.map((item: ComputerAsset) => ({
            ...item,
            employee_name: formatPersonName(item.employee_name)
          }));
          cachedComputers = { data: normalized, timestamp: Date.now() };
          return normalized;
        }
      }
    } catch {
      // Backend offline / error
    } finally {
      inFlightComputers = null;
    }

    if (cachedComputers) return cachedComputers.data;
    return mockComputers.map(item => ({
      ...item,
      employee_name: formatPersonName(item.employee_name)
    }));
  })();

  return inFlightComputers;
}

export async function getLiveEmployees(): Promise<string[]> {
  const now = Date.now();
  if (cachedEmployees && now - cachedEmployees.timestamp < CACHE_TTL_MS) {
    return cachedEmployees.data;
  }
  if (inFlightEmployees) {
    return inFlightEmployees;
  }

  inFlightEmployees = (async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/employeeList`, {
        signal: AbortSignal.timeout(8000),
        cache: 'no-store'
      });

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          cachedEmployees = { data, timestamp: Date.now() };
          return data;
        }
      }
    } catch {
      // Backend offline / error
    } finally {
      inFlightEmployees = null;
    }

    if (cachedEmployees) return cachedEmployees.data;
    return mockEmployeesList;
  })();

  return inFlightEmployees;
}

export async function getLiveCheckedOutItems(): Promise<CheckedOutAsset[]> {
  const now = Date.now();
  if (cachedCheckedOut && now - cachedCheckedOut.timestamp < CHECKEDOUT_CACHE_TTL_MS) {
    return cachedCheckedOut.data;
  }
  if (inFlightCheckedOut) {
    return inFlightCheckedOut;
  }

  inFlightCheckedOut = (async () => {
    try {
      const employees = await getLiveEmployees();
      const ids = Array.from(
        new Set(
          employees
            .map(e => e.split(',')[1]?.trim())
            .filter((v): v is string => Boolean(v))
        )
      );

      if (ids.length === 0) return cachedCheckedOut?.data || [];

      const chunkSize = 80;
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += chunkSize) {
        chunks.push(ids.slice(i, i + chunkSize));
      }

      const batchResults = await Promise.all(
        chunks.map(async chunk => {
          try {
            const res = await fetch(
              `${BACKEND_URL}/api/posessedItems/${encodeURIComponent(chunk.join(','))}`,
              {
                signal: AbortSignal.timeout(12000),
                cache: 'no-store'
              }
            );
            if (!res.ok) return [];
            const data = await res.json();
            return Array.isArray(data) ? data.flat() : [];
          } catch {
            return [];
          }
        })
      );

      const seen = new Set<string>();
      const items: CheckedOutAsset[] = [];

      for (const raw of batchResults.flat()) {
        if (!raw || typeof raw !== 'object') continue;
        const tag = String(raw.asset_tag || '').trim();
        if (!tag || seen.has(tag.toLowerCase())) continue;
        seen.add(tag.toLowerCase());

        items.push({
          id: tag,
          asset_description: String(raw.item_number || raw.asset_description || '—').trim(),
          category: String(raw.cadescription || 'Other').trim(),
          serial_number: String(raw.serial_number || '').trim(),
          employee_name: formatPersonName(raw.employee_name),
          is_checked_out: 'T'
        });
      }

      if (items.length > 0) {
        cachedCheckedOut = { data: items, timestamp: Date.now() };
        return items;
      }
    } catch {
      // Backend offline / error
    } finally {
      inFlightCheckedOut = null;
    }

    return cachedCheckedOut?.data || [];
  })();

  return inFlightCheckedOut;
}

export async function getLiveAssetHistory(id: string): Promise<AssetTransaction[]> {
  try {
    const trimmedId = id.trim();
    const [res, computers] = await Promise.all([
      fetch(`${BACKEND_URL}/api/assetHistory/${encodeURIComponent(trimmedId)}`, {
        signal: AbortSignal.timeout(8000),
        cache: 'no-store'
      }),
      getLiveComputers()
    ]);

    if (res.ok) {
      const data = await res.json();
      const matched = computers.find(c => c.id?.trim().toLowerCase() === trimmedId.toLowerCase());
      return normalizeAssetHistory(data, matched?.department_code?.trim() || null);
    }
  } catch (err) {
    // Backend offline / error
  }

  return [];
}

export async function getLiveSerialHistory(serial: string): Promise<AssetTransaction[]> {
  try {
    const trimmedSerial = serial.trim();
    const [res, computers] = await Promise.all([
      fetch(`${BACKEND_URL}/api/serialassetHistory/${encodeURIComponent(trimmedSerial)}`, {
        signal: AbortSignal.timeout(8000),
        cache: 'no-store'
      }),
      getLiveComputers()
    ]);

    if (res.ok) {
      const data = await res.json();
      const matched = computers.find(c => c.serial_number?.trim().toLowerCase() === trimmedSerial.toLowerCase());
      return normalizeAssetHistory(data, matched?.department_code?.trim() || null);
    }
  } catch (err) {
    // Backend offline / error
  }

  return [];
}

function resolveEmployeeTokenToId(token: string, employees: string[]): string {
  const cleaned = token.trim();
  if (!cleaned) return cleaned;

  // Already matches an exact employee_number suffix
  const exactId = employees.find(e => {
    const empId = e.split(',')[1]?.trim();
    return empId && empId.toLowerCase() === cleaned.toLowerCase();
  });
  if (exactId) return exactId.split(',')[1].trim();

  // Try matching by formatted or raw name
  const normalizedTarget = formatPersonName(cleaned).toLowerCase();
  const targetTokens = normalizedTarget.split(/\s+/).filter(Boolean);

  const exactName = employees.find(e => {
    const [rawName, empId] = e.split(',');
    if (!rawName || !empId) return false;
    const formatted = formatPersonName(rawName).toLowerCase();
    return formatted === normalizedTarget || rawName.trim().toLowerCase() === cleaned.toLowerCase();
  });
  if (exactName) return exactName.split(',')[1].trim();

  if (targetTokens.length > 0) {
    const tokenMatch = employees.find(e => {
      const [rawName, empId] = e.split(',');
      if (!rawName || !empId) return false;
      const formatted = formatPersonName(rawName).toLowerCase();
      return targetTokens.every(t => formatted.includes(t));
    });
    if (tokenMatch) return tokenMatch.split(',')[1].trim();
  }

  return cleaned;
}

export async function getLiveCombinedData(ids: string): Promise<EmployeeCombinedData[]> {
  try {
    const [employees, computers] = await Promise.all([
      getLiveEmployees(),
      getLiveComputers()
    ]);

    const resolvedIds = ids
      .split(',')
      .map(s => resolveEmployeeTokenToId(s, employees))
      .filter(Boolean)
      .join(',');

    if (!resolvedIds) return [];

    const res = await fetch(`${BACKEND_URL}/api/combinedData/${encodeURIComponent(resolvedIds)}`, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store'
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const allPossessions = data.flatMap((emp: EmployeeCombinedData) => emp.possession || []);
        const latestLocations = await resolveLatestLocationsForPossessions(allPossessions);

        return data.map((emp: EmployeeCombinedData) => {
          let name = formatPersonName(emp.employee_name);
          if (!name) {
            const matched = employees.find(e => e.endsWith(`,${emp.employee_id}`));
            if (matched) {
              name = formatPersonName(matched.split(',')[0]);
            } else if (emp.transactions && emp.transactions.length > 0 && emp.transactions[0].name) {
              name = formatPersonName(emp.transactions[0].name);
            } else if (emp.possession && emp.possession.length > 0 && emp.possession[0].employee_name) {
              name = formatPersonName(emp.possession[0].employee_name);
            } else {
              name = `Employee #${emp.employee_id}`;
            }
          }
          return {
            ...emp,
            employee_name: name,
            possession: (emp.possession || []).map(p => {
              const matchedComp = computers.find(
                c => c.id === p.asset_tag || (p.serial_number && c.serial_number === p.serial_number)
              );
              const tag = (p.asset_tag || '').trim();
              const serial = (p.serial_number || '').trim();
              const locKey = tag ? `tag:${tag.toLowerCase()}` : serial ? `serial:${serial.toLowerCase()}` : '';
              const historyLoc = locKey ? latestLocations.get(locKey) : null;
              const rawLoc = typeof p.location === 'string' ? p.location.trim() : '';

              return {
                ...p,
                item_number: p.item_number || matchedComp?.asset_description || '—',
                employee_name: formatPersonName(p.employee_name),
                location: historyLoc || rawLoc || matchedComp?.location?.trim() || '',
                department: matchedComp?.department_code?.trim() || (p as any).department || null
              };
            }),
            transactions: (emp.transactions || []).map(t => {
              const matchedComp = computers.find(
                c => (t.asset_tag && c.id === t.asset_tag) || (t.serial_number && c.serial_number === t.serial_number)
              );
              return {
                ...t,
                name: formatPersonName(t.name),
                asset_description: t.asset_description || matchedComp?.asset_description || '—',
                department: (t as any).department?.trim() || matchedComp?.department_code?.trim() || null
              };
            })
          };
        });
      }
    }
  } catch (err) {
    // Backend offline / error
  }

  return [];
}

function normalizeAssetHistory(data: any, departmentCode?: string | null): AssetTransaction[] {
  if (!data) return [];

  if (Array.isArray(data)) {
    return data.map(item => ({
      ...item,
      department: item.department || departmentCode || null
    }));
  }

  if (typeof data === 'object' && Array.isArray(data.transactions)) {
    const baseInfo = {
      asset_tag: data.asset_tag || '',
      asset_description: data.asset_description || '',
      serial_number: data.serial_number || '',
      purchase_date: data.purchase_date || null,
      description: data.description || 'IT Asset',
      department: data.department || departmentCode || null,
      note_text: data.note_text || ''
    };

    if (data.transactions.length === 0) {
      return [{
        ...baseInfo,
        trans_description: 'Registered in Inventory',
        trans_date: data.purchase_date || new Date().toISOString(),
        first_name: null,
        last_name: null,
        code: '10.04',
        updated_by: 'Inventory System'
      }];
    }

    return data.transactions.map((t: any) => ({
      ...baseInfo,
      trans_description: t.trans_description || 'Transaction',
      trans_date: t.trans_date || new Date().toISOString(),
      first_name: t.first_name || null,
      last_name: t.last_name || null,
      code: t.code ? String(t.code).trim() : null,
      updated_by: t.updated_by || 'Admin'
    }));
  }

  return [];
}
