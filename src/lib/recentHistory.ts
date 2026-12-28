'use client';

export interface RecentItem {
  id: string; // e.g. "6743"
  type: 'asset' | 'serial' | 'employee' | 'model';
  title: string; // e.g. "Dell Pro 14 Plus" or "Fatih Yavuz"
  subtitle?: string; // e.g. "Tag: 6743 • SN: 1KC5CH4"
  tag?: string;
  serial?: string;
  custodian?: string;
  department?: string;
  purchase_date?: string;
  location?: string;
  status?: string;
  url: string;
  timestamp: number;
}

const STORAGE_KEY = 'irh_recent_searches_v1';
const MAX_ITEMS = 10;

export function getRecentHistory(): RecentItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ITEMS) : [];
  } catch (err) {
    return [];
  }
}

export function saveRecentItem(item: Omit<RecentItem, 'timestamp'>): RecentItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const existing = getRecentHistory();
    // Remove if already exists with same URL or same ID/Tag
    const filtered = existing.filter(x => {
      if (x.url && item.url && x.url === item.url) return false;
      if (x.id && item.id && x.id === item.id) return false;
      if (x.tag && item.tag && x.tag === item.tag) return false;
      if (x.serial && item.serial && x.serial === item.serial) return false;
      return true;
    });

    const updated: RecentItem[] = [{ ...item, timestamp: Date.now() }, ...filtered].slice(0, MAX_ITEMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('recent-history-updated'));
    return updated;
  } catch (err) {
    return [];
  }
}

export function clearRecentHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('recent-history-updated'));
  } catch (err) {}
}
