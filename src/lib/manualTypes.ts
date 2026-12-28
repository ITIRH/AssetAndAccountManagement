export type ManualFileExt = '.docx' | '.pdf' | '.xlsx' | '.xlsm' | '.pptx' | '.txt' | '.md';

export interface ManualSection {
  id: string;
  heading: string;
  content: string;
  order: number;
}

export interface IndexedManualDoc {
  id: string;
  title: string;
  fileName: string;
  relativePath: string;
  category: string;
  ext: ManualFileExt;
  sizeBytes: number;
  mtimeMs: number;
  modifiedAt: string;
  sections: ManualSection[];
  charCount: number;
}

export interface ManualIndexFailedFile {
  relativePath: string;
  error: string;
}

export interface ManualIndexMeta {
  rootDir: string;
  indexedAt: string;
  totalDocs: number;
  totalSections: number;
  failedCount: number;
  failedFiles: ManualIndexFailedFile[];
  durationMs: number;
}

export interface ManualMatchedSection {
  id: string;
  heading: string;
  content: string;
  score: number;
}

export interface ManualSearchResult {
  id: string;
  title: string;
  fileName: string;
  relativePath: string;
  category: string;
  ext: ManualFileExt;
  sizeBytes: number;
  modifiedAt: string;
  sectionCount: number;
  score: number;
  matchedTerms: string[];
  topSections: ManualMatchedSection[];
}

export interface ManualCategorySummary {
  name: string;
  count: number;
}

export interface ManualQuickGuide {
  docId: string;
  title: string;
  fileName: string;
  relativePath: string;
  category: string;
  ext: ManualFileExt;
  modifiedAt: string;
  matchedTerms: string[];
  sections: ManualMatchedSection[];
}

export interface ManualSearchResponse {
  meta: ManualIndexMeta;
  categories: ManualCategorySummary[];
  results: ManualSearchResult[];
  quickGuide: ManualQuickGuide | null;
  totalMatches: number;
  query: string;
}

const DIACRITIC_FOLD: Record<string, string> = {
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ı: 'i',
  İ: 'i',
  ö: 'o',
  Ö: 'o',
  ş: 's',
  Ş: 's',
  ü: 'u',
  Ü: 'u',
};

export function normalizeSearchText(value: string): string {
  return value
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => DIACRITIC_FOLD[ch] ?? ch)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
