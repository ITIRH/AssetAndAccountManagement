import { NextRequest, NextResponse } from 'next/server';
import {
  getLiveComputers,
  getLiveEmployees,
  getLiveAssetHistory,
  getLiveSerialHistory
} from '@/lib/liveBackend';
import { AssetTransaction, SearchResultItem } from '@/lib/types';
import { formatPersonName } from '@/lib/format';

interface ScoredResult {
  score: number;
  item: SearchResultItem;
}

function isPurchaseExpired(purchaseDate?: string | null): boolean {
  if (!purchaseDate) return false;
  const d = new Date(purchaseDate);
  if (Number.isNaN(d.getTime())) return false;
  const fourYearsAgo = new Date();
  fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
  return d < fourYearsAgo;
}

function buildResultFromHistory(
  history: AssetTransaction[],
  matchType: 'asset' | 'serial',
  fallbackId: string
): SearchResultItem | null {
  if (!history || history.length === 0) return null;

  const base = history[0];
  const sorted = [...history].sort((a, b) => {
    const timeA = a.trans_date ? new Date(a.trans_date).getTime() : 0;
    const timeB = b.trans_date ? new Date(b.trans_date).getTime() : 0;
    return timeB - timeA;
  });

  const latestLoc = sorted.find(t => t.code && t.code.trim())?.code?.trim() || base.code?.trim() || '10.04';

  let custodian = '';
  for (const tx of sorted) {
    const desc = (tx.trans_description || '').toLowerCase().trim();
    if (
      desc.includes('check-in') ||
      desc.includes('check in') ||
      desc.includes('checkin') ||
      desc.includes('return') ||
      desc.includes('dispose')
    ) {
      custodian = '';
      break;
    }
    if (tx.first_name || tx.last_name) {
      const formatted = formatPersonName(`${tx.first_name || ''} ${tx.last_name || ''}`.trim());
      if (formatted) {
        custodian = formatted;
        break;
      }
    }
  }

  const tag = base.asset_tag?.trim() || fallbackId;
  const serial = base.serial_number?.trim() || '';
  const hasOwner = Boolean(custodian);
  const ownerName = hasOwner ? custodian : `In Storage (${latestLoc})`;
  const category = base.description?.trim();
  const assetName = base.asset_description?.trim() || 'Asset';
  const expired = isPurchaseExpired(base.purchase_date);

  if (matchType === 'serial') {
    const resolvedSerial = serial || fallbackId;
    return {
      id: resolvedSerial,
      title: `SN: ${resolvedSerial}${hasOwner ? ` — ${ownerName}` : ` — (${latestLoc})`}`,
      subtitle: `Tag: ${tag} • ${assetName}${category ? ` (${category})` : ''} • Custodian: ${ownerName}`,
      type: 'serial',
      tag,
      serial: resolvedSerial,
      owner: ownerName,
      department: base.department?.trim() || null,
      location: latestLoc,
      status: base.purchase_date ? (expired ? 'Expired' : 'Active') : undefined,
      url: `/asset/serial/${encodeURIComponent(resolvedSerial)}`
    };
  }

  return {
    id: tag,
    title: `Tag: ${tag}${hasOwner ? ` — ${ownerName}` : ` — (${latestLoc})`}`,
    subtitle: `${assetName}${category ? ` (${category})` : ''} • SN: ${serial || 'N/A'} • Custodian: ${ownerName}`,
    type: 'asset',
    tag,
    serial: serial || undefined,
    owner: ownerName,
    department: base.department?.trim() || null,
    location: latestLoc,
    status: base.purchase_date ? (expired ? 'Expired' : 'Active') : undefined,
    url: `/asset/${encodeURIComponent(tag)}`
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q')?.trim() || '';
  const limitParam = parseInt(searchParams.get('limit') || '50', 10);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 250) : 50;

  const [computers, employees] = await Promise.all([
    getLiveComputers(),
    getLiveEmployees()
  ]);

  if (!q) {
    return NextResponse.json({
      results: [],
      stats: {
        totalComputers: computers.length,
        inUse: computers.filter(c => c.is_checked_out === 'T').length,
        inStorage: computers.filter(c => c.location === '10.04').length,
        expired: computers.filter(c => isPurchaseExpired(c.purchase_date)).length
      }
    });
  }

  const query = q.toLowerCase();
  const queryTokens = query.split(/\s+/).filter(Boolean);
  const scoredResults: ScoredResult[] = [];

  const matchTokens = (str: string) => {
    const s = str.toLowerCase();
    return queryTokens.every(token => s.includes(token));
  };

  let hasExactTagInComputers = false;
  let hasExactSerialInComputers = false;

  // 1. Search in Live Computers / Laptops
  for (const comp of computers) {
    const compId = (comp.id || '').trim();
    const compIdLower = compId.toLowerCase();
    const compSerial = (comp.serial_number || '').trim();
    const compSerialLower = compSerial.toLowerCase();

    const exactTag = compIdLower === query;
    const tagStarts = !exactTag && compIdLower.startsWith(query);
    const tagMatches = exactTag || tagStarts || compIdLower.includes(query);

    const exactSerial = Boolean(compSerialLower) && compSerialLower === query;
    const serialStarts = !exactSerial && Boolean(compSerialLower) && compSerialLower.startsWith(query);
    const serialMatches = exactSerial || serialStarts || (Boolean(compSerialLower) && compSerialLower.includes(query));

    if (exactTag) hasExactTagInComputers = true;
    if (exactSerial) hasExactSerialInComputers = true;

    const modelMatches = Boolean(comp.asset_description) && matchTokens(comp.asset_description);
    const ownerMatches = Boolean(comp.employee_name) && matchTokens(comp.employee_name || '');
    const locMatches = Boolean(comp.location) && comp.location.toLowerCase().includes(query);
    const deptMatches = Boolean(comp.department_code) && comp.department_code!.toLowerCase().includes(query);

    if (!tagMatches && !serialMatches && !modelMatches && !ownerMatches && !locMatches && !deptMatches) {
      continue;
    }

    const isExpired = isPurchaseExpired(comp.purchase_date);
    const rawOwner = comp.employee_name && comp.employee_name.trim();
    const formattedOwner = rawOwner ? formatPersonName(rawOwner) : '';
    const hasOwner = Boolean(formattedOwner);
    const ownerName = hasOwner ? formattedOwner : 'In IT Storage (10.04)';

    if (tagMatches) {
      scoredResults.push({
        score: exactTag ? 1000 : tagStarts ? 700 : 400,
        item: {
          id: compId,
          title: `Tag: ${compId}${hasOwner ? ` — ${ownerName}` : ' — (IT Room)'}`,
          subtitle: `${comp.asset_description || 'Asset'} • SN: ${compSerial || 'N/A'} • Custodian: ${ownerName}`,
          type: 'asset',
          tag: compId,
          serial: compSerial,
          owner: ownerName,
          department: comp.department_code?.trim() || null,
          location: comp.location,
          status: isExpired ? 'Expired' : 'Active',
          url: `/asset/${encodeURIComponent(compId)}`
        }
      });
    } else if (serialMatches) {
      scoredResults.push({
        score: exactSerial ? 950 : serialStarts ? 650 : 380,
        item: {
          id: compSerial,
          title: `SN: ${compSerial}${hasOwner ? ` — ${ownerName}` : ' — (IT Room)'}`,
          subtitle: `Tag: ${compId} • ${comp.asset_description || 'Asset'} • Custodian: ${ownerName}`,
          type: 'serial',
          tag: compId,
          serial: compSerial,
          owner: ownerName,
          department: comp.department_code?.trim() || null,
          location: comp.location,
          status: isExpired ? 'Expired' : 'Active',
          url: `/asset/serial/${encodeURIComponent(compSerial)}`
        }
      });
    } else {
      scoredResults.push({
        score: ownerMatches ? 320 : modelMatches ? 260 : 200,
        item: {
          id: compId,
          title: `${comp.asset_description || `Asset #${compId}`}${hasOwner ? ` — ${ownerName}` : ''}`,
          subtitle: `Tag: ${compId} • SN: ${compSerial || 'N/A'} • Custodian: ${ownerName}`,
          type: 'model',
          tag: compId,
          serial: compSerial,
          owner: ownerName,
          department: comp.department_code?.trim() || null,
          location: comp.location,
          status: isExpired ? 'Expired' : 'Active',
          url: `/asset/${encodeURIComponent(compId)}`
        }
      });
    }
  }

  // 2. Direct live DB lookup for non-laptop assets (Monitors, UPS, Videoconference, Printers, Phones, Desktops, etc.)
  //    `/api/computersList` only returns `WHERE category = 'IT - Laptops'`, while `/api/assetHistory/:id`
  //    and `/api/serialassetHistory/:id` return ANY asset category in WaspTrackAsset.
  const isSingleToken = queryTokens.length === 1 && !/\s/.test(q);
  if (isSingleToken) {
    const shouldCheckTag = !hasExactTagInComputers && q.length >= 1;
    const shouldCheckSerial = !hasExactSerialInComputers && q.length >= 3;

    const [directAssetHistory, directSerialHistory] = await Promise.all([
      shouldCheckTag ? getLiveAssetHistory(q) : Promise.resolve([]),
      shouldCheckSerial ? getLiveSerialHistory(q) : Promise.resolve([])
    ]);

    if (directAssetHistory.length > 0) {
      const item = buildResultFromHistory(directAssetHistory, 'asset', q);
      if (item) {
        scoredResults.push({ score: 1000, item });
      }
    }

    if (directSerialHistory.length > 0) {
      const item = buildResultFromHistory(directSerialHistory, 'serial', q);
      if (item) {
        scoredResults.push({ score: 950, item });
      }
    }
  }

  // 3. Search in Live Employees
  for (const empString of employees) {
    const [name, rawEmpId] = empString.split(',');
    if (!name) continue;

    const empId = rawEmpId?.trim();
    const formattedEmpName = formatPersonName(name);
    const formattedLower = formattedEmpName.toLowerCase();
    const rawLower = name.trim().toLowerCase();
    const empIdLower = empId?.toLowerCase() || '';

    const exactEmpId = Boolean(empIdLower) && empIdLower === query;
    const exactEmpName = formattedLower === query || rawLower === query;
    const nameStarts = formattedLower.startsWith(query) || rawLower.startsWith(query);
    const nameMatches = matchTokens(formattedEmpName) || matchTokens(name);
    const idMatches = Boolean(empIdLower) && empIdLower.includes(query);

    if (nameMatches || idMatches) {
      const score = exactEmpId ? 900 : exactEmpName ? 850 : nameStarts ? 550 : idMatches ? 450 : 300;
      scoredResults.push({
        score,
        item: {
          id: empId || formattedEmpName,
          title: formattedEmpName,
          subtitle: `ID: ${empId || 'N/A'} • Staff Member`,
          type: 'employee',
          owner: formattedEmpName,
          url: `/employee/${encodeURIComponent(empId || formattedEmpName)}`
        }
      });
    }
  }

  scoredResults.sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const uniqueResults: SearchResultItem[] = [];
  for (const { item } of scoredResults) {
    const key = `${item.type}-${item.id.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueResults.push(item);
    if (uniqueResults.length >= limit) break;
  }

  return NextResponse.json({
    query: q,
    results: uniqueResults,
    total: uniqueResults.length
  });
}
