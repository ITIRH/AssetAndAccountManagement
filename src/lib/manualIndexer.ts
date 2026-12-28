import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { extractText } from 'unpdf';
import {
  IndexedManualDoc,
  ManualCategorySummary,
  ManualFileExt,
  ManualIndexFailedFile,
  ManualIndexMeta,
  ManualMatchedSection,
  ManualQuickGuide,
  ManualSearchResponse,
  ManualSearchResult,
  ManualSection,
  normalizeSearchText,
} from './manualTypes';

export const DEFAULT_MANUAL_DIR =
  'C:\\Users\\fatih.yavuz\\United Nations Development Programme\\IT IRH - Documents (1)\\IT Manual';

export function getManualRootDir(): string {
  return (process.env.IT_MANUAL_DIR || DEFAULT_MANUAL_DIR).trim();
}

const INDEX_CACHE_PATH = path.join(process.cwd(), '.manual-index-cache.json');
const CACHE_SCHEMA_VERSION = 1;
const MAX_DOC_CHARS = 120_000;
const MAX_SECTION_CHARS = 5_000;
const MAX_XLSX_ROWS_PER_SHEET = 200;
const MAX_PDF_PAGES = 120;
const PER_FILE_TIMEOUT_MS = 18_000;

export const ALLOWED_MANUAL_EXTENSIONS = new Set<ManualFileExt>([
  '.docx',
  '.pdf',
  '.xlsx',
  '.xlsm',
  '.pptx',
  '.txt',
  '.md',
]);

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'do', 'for', 'from',
  'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'please', 'should',
  'that', 'the', 'this', 'to', 'use', 'using', 'what', 'when', 'where', 'with',
  'bir', 'bu', 'da', 'de', 'icin', 'ile', 'mi', 'mu', 'nasil', 'ne', 've', 'veya',
]);

interface PersistedIndex {
  version: number;
  meta: ManualIndexMeta;
  docs: IndexedManualDoc[];
}

interface SearchableSection {
  section: ManualSection;
  headingNorm: string;
  contentNorm: string;
  wordCount: number;
}

interface SearchableDoc {
  doc: IndexedManualDoc;
  titleNorm: string;
  pathNorm: string;
  categoryNorm: string;
  fullNorm: string;
  sections: SearchableSection[];
}

interface RuntimeIndex {
  meta: ManualIndexMeta;
  docs: IndexedManualDoc[];
  searchable: SearchableDoc[];
  docFreq: Map<string, number>;
  avgSectionWords: number;
}

let memoryIndex: RuntimeIndex | null = null;
let inFlightBuild: Promise<RuntimeIndex> | null = null;

function makeDocId(relativePath: string): string {
  return crypto.createHash('sha1').update(relativePath.toLowerCase()).digest('hex').slice(0, 12);
}

function cleanText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function stripTags(html: string): string {
  return cleanText(decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ')));
}

function splitLongTextIntoSections(
  baseHeading: string,
  text: string,
  startOrder: number
): ManualSection[] {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  if (cleaned.length <= MAX_SECTION_CHARS) {
    return [
      {
        id: `s-${startOrder}`,
        heading: baseHeading,
        content: cleaned,
        order: startOrder,
      },
    ];
  }

  const parts: ManualSection[] = [];
  const paragraphs = cleaned.split(/\n{2,}/);
  let bucket = '';
  let partIdx = 1;

  for (const para of paragraphs) {
    const candidate = bucket ? `${bucket}\n\n${para}` : para;
    if (candidate.length > MAX_SECTION_CHARS && bucket) {
      parts.push({
        id: `s-${startOrder + parts.length}`,
        heading: partIdx === 1 ? baseHeading : `${baseHeading} (Part ${partIdx})`,
        content: bucket.trim(),
        order: startOrder + parts.length,
      });
      bucket = para.slice(0, MAX_SECTION_CHARS);
      partIdx++;
    } else {
      bucket = candidate.slice(0, MAX_SECTION_CHARS);
    }
  }

  if (bucket.trim()) {
    parts.push({
      id: `s-${startOrder + parts.length}`,
      heading: partIdx === 1 ? baseHeading : `${baseHeading} (Part ${partIdx})`,
      content: bucket.trim(),
      order: startOrder + parts.length,
    });
  }

  return parts;
}

function parseHtmlToSections(html: string, fallbackTitle: string): ManualSection[] {
  const sections: ManualSection[] = [];
  let currentHeading = fallbackTitle;
  let currentLines: string[] = [];

  const flush = () => {
    const body = cleanText(currentLines.join('\n'));
    if (body) {
      const split = splitLongTextIntoSections(currentHeading, body, sections.length + 1);
      sections.push(...split);
    }
    currentLines = [];
  };

  // Match top-level semantic blocks in order
  const blockRegex = /<(h[1-6]|p|ol|ul|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(html)) !== null) {
    const tag = match[1].toLowerCase();
    const inner = match[2];

    if (tag.startsWith('h')) {
      const headingText = stripTags(inner);
      if (headingText) {
        flush();
        currentHeading = headingText.slice(0, 140);
      }
    } else if (tag === 'ol' || tag === 'ul') {
      const itemRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let itemMatch: RegExpExecArray | null;
      let idx = 1;
      while ((itemMatch = itemRegex.exec(inner)) !== null) {
        const line = stripTags(itemMatch[1]);
        if (line) {
          currentLines.push(tag === 'ol' ? `${idx}. ${line}` : `• ${line}`);
          idx++;
        }
      }
    } else if (tag === 'table') {
      const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let rowMatch: RegExpExecArray | null;
      while ((rowMatch = rowRegex.exec(inner)) !== null) {
        const cellRegex = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
        const cells: string[] = [];
        let cellMatch: RegExpExecArray | null;
        while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
          const val = stripTags(cellMatch[1]);
          if (val) cells.push(val);
        }
        if (cells.length > 0) {
          currentLines.push(cells.join(' | '));
        }
      }
    } else {
      const text = stripTags(inner);
      if (text) {
        // Detect bold-only short paragraphs that act as headings in Word docs
        const isBoldHeading =
          /^<(strong|b)>[\s\S]*<\/\1>$/i.test(inner.trim()) &&
          text.length >= 3 &&
          text.length <= 95 &&
          !text.endsWith('.');
        if (isBoldHeading && currentLines.length > 0) {
          flush();
          currentHeading = text;
        } else {
          currentLines.push(text);
        }
      }
    }
  }

  flush();
  return sections;
}

async function extractDocxSections(buffer: Buffer, title: string): Promise<ManualSection[]> {
  try {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    const parsed = parseHtmlToSections(htmlResult.value || '', title);
    if (parsed.length > 0) return parsed;
  } catch {
    // Fall back below
  }

  try {
    const rawResult = await mammoth.extractRawText({ buffer });
    const cleaned = cleanText(rawResult.value || '');
    if (cleaned) {
      return splitLongTextIntoSections(title, cleaned, 1);
    }
  } catch {
    // Fall back to direct XML extraction
  }

  try {
    const zip = await JSZip.loadAsync(buffer);
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (docXml) {
      const paragraphs = docXml
        .split(/<\/w:p>/i)
        .map((p) => {
          const runs = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) =>
            decodeHtmlEntities(m[1])
          );
          return runs.join('').trim();
        })
        .filter(Boolean);
      if (paragraphs.length > 0) {
        return splitLongTextIntoSections(title, paragraphs.join('\n'), 1);
      }
    }
  } catch {
    // Ignore
  }

  return [];
}

async function extractPdfSections(buffer: Buffer, title: string): Promise<ManualSection[]> {
  const { text, totalPages } = await extractText(new Uint8Array(buffer), {
    mergePages: false,
  });
  const pages = Array.isArray(text) ? text.slice(0, MAX_PDF_PAGES) : [String(text || '')];
  const sections: ManualSection[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageText = cleanText(pages[i] || '');
    if (!pageText) continue;
    const firstLine = pageText.split('\n').find((l) => l.trim().length >= 3)?.trim() || '';
    const heading =
      totalPages > 1
        ? firstLine && firstLine.length <= 75
          ? `Page ${i + 1} — ${firstLine}`
          : `Page ${i + 1}`
        : title;
    sections.push(...splitLongTextIntoSections(heading, pageText, sections.length + 1));
  }

  return sections;
}

async function extractPptxSections(buffer: Buffer): Promise<ManualSection[]> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || '0', 10);
      return numA - numB;
    });

  const sections: ManualSection[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.file(slideFiles[i])?.async('string');
    if (!xml) continue;
    const lines = xml
      .split(/<\/a:p>/i)
      .map((para) => {
        const texts = Array.from(para.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi)).map((m) =>
          decodeHtmlEntities(m[1])
        );
        return cleanText(texts.join(''));
      })
      .filter(Boolean);

    if (lines.length === 0) continue;
    const firstLine = lines[0];
    const heading =
      firstLine.length <= 80 ? `Slide ${i + 1} — ${firstLine}` : `Slide ${i + 1}`;
    const body = lines.length > 1 && firstLine.length <= 80 ? lines.slice(1).join('\n') : lines.join('\n');
    sections.push(...splitLongTextIntoSections(heading, body || firstLine, sections.length + 1));
  }

  return sections;
}

function extractXlsxSections(buffer: Buffer): ManualSection[] {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sections: ManualSection[] = [];

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });
    const lines: string[] = [];

    for (const row of rows.slice(0, MAX_XLSX_ROWS_PER_SHEET)) {
      if (!Array.isArray(row)) continue;
      const cells = row
        .map((cell) => (cell == null ? '' : String(cell).trim()))
        .filter((v) => v.length > 0);
      if (cells.length > 0) {
        lines.push(cells.join(' | '));
      }
    }

    if (lines.length > 0) {
      sections.push(
        ...splitLongTextIntoSections(`Sheet: ${sheetName}`, lines.join('\n'), sections.length + 1)
      );
    }
  }

  return sections;
}

function extractTextFileSections(raw: string, title: string): ManualSection[] {
  const cleaned = cleanText(raw);
  if (!cleaned) return [];

  const lines = cleaned.split('\n');
  const sections: ManualSection[] = [];
  let heading = title;
  let bucket: string[] = [];

  const flush = () => {
    const text = cleanText(bucket.join('\n'));
    if (text) {
      sections.push(...splitLongTextIntoSections(heading, text, sections.length + 1));
    }
    bucket = [];
  };

  for (const line of lines) {
    const mdHeading = line.match(/^#{1,4}\s+(.+)$/);
    if (mdHeading) {
      flush();
      heading = mdHeading[1].trim().slice(0, 140);
    } else {
      bucket.push(line);
    }
  }
  flush();

  return sections;
}

function trimDocSections(sections: ManualSection[]): { sections: ManualSection[]; charCount: number } {
  const out: ManualSection[] = [];
  let total = 0;

  for (const s of sections) {
    if (total >= MAX_DOC_CHARS) break;
    const remaining = MAX_DOC_CHARS - total;
    const content = s.content.length > remaining ? s.content.slice(0, remaining) : s.content;
    out.push({
      id: `s-${out.length + 1}`,
      heading: s.heading,
      content,
      order: out.length + 1,
    });
    total += content.length + s.heading.length;
  }

  return { sections: out, charCount: total };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms (${label})`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function parseSingleManualFile(
  fullPath: string,
  relativePath: string,
  ext: ManualFileExt,
  stat: { size: number; mtimeMs: number }
): Promise<IndexedManualDoc> {
  const fileName = path.basename(relativePath);
  const title = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const normalizedRel = relativePath.replace(/\\/g, '/');
  const firstSlash = normalizedRel.indexOf('/');
  const category = firstSlash === -1 ? 'General' : normalizedRel.slice(0, firstSlash);

  const buffer = await fs.readFile(fullPath);
  let rawSections: ManualSection[] = [];

  if (ext === '.docx') {
    rawSections = await extractDocxSections(buffer, title);
  } else if (ext === '.pdf') {
    rawSections = await extractPdfSections(buffer, title);
  } else if (ext === '.pptx') {
    rawSections = await extractPptxSections(buffer);
  } else if (ext === '.xlsx' || ext === '.xlsm') {
    rawSections = extractXlsxSections(buffer);
  } else {
    rawSections = extractTextFileSections(buffer.toString('utf-8'), title);
  }

  if (rawSections.length === 0) {
    rawSections = [
      {
        id: 's-1',
        heading: title,
        content: `(No extractable text found — document may contain scanned images only. Open original file: ${fileName})`,
        order: 1,
      },
    ];
  }

  const { sections, charCount } = trimDocSections(rawSections);

  return {
    id: makeDocId(normalizedRel),
    title,
    fileName,
    relativePath: normalizedRel,
    category,
    ext,
    sizeBytes: stat.size,
    mtimeMs: stat.mtimeMs,
    modifiedAt: new Date(stat.mtimeMs).toISOString(),
    sections,
    charCount,
  };
}

interface DiscoveredFile {
  fullPath: string;
  relativePath: string;
  ext: ManualFileExt;
  size: number;
  mtimeMs: number;
}

async function discoverManualFiles(rootDir: string): Promise<DiscoveredFile[]> {
  const files: DiscoveredFile[] = [];

  async function walk(currentDir: string) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('~$') || entry.name.startsWith('.')) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase() as ManualFileExt;
        if (!ALLOWED_MANUAL_EXTENSIONS.has(ext)) continue;
        try {
          const stat = await fs.stat(fullPath);
          const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
          files.push({
            fullPath,
            relativePath,
            ext,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
          });
        } catch {
          // Skip unreadable entry
        }
      }
    }
  }

  await walk(rootDir);
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return files;
}

function tokenize(textNorm: string, dropStopwords = false): string[] {
  const rawTokens = textNorm
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 || /^\d+$/.test(t));

  if (!dropStopwords) return rawTokens;
  const filtered = rawTokens.filter((t) => !STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : rawTokens;
}

function buildRuntimeIndex(meta: ManualIndexMeta, docs: IndexedManualDoc[]): RuntimeIndex {
  const docFreq = new Map<string, number>();
  let totalSectionWords = 0;
  let totalSections = 0;

  const searchable: SearchableDoc[] = docs.map((doc) => {
    const titleNorm = normalizeSearchText(doc.title);
    const pathNorm = normalizeSearchText(doc.relativePath);
    const categoryNorm = normalizeSearchText(doc.category);
    const uniqueDocTokens = new Set<string>([
      ...tokenize(titleNorm),
      ...tokenize(categoryNorm),
    ]);

    const sections: SearchableSection[] = doc.sections.map((section) => {
      const headingNorm = normalizeSearchText(section.heading);
      const contentNorm = normalizeSearchText(section.content);
      const tokens = tokenize(`${headingNorm} ${contentNorm}`);
      for (const tok of tokens) uniqueDocTokens.add(tok);
      totalSectionWords += tokens.length;
      totalSections++;
      return {
        section,
        headingNorm,
        contentNorm,
        wordCount: Math.max(1, tokens.length),
      };
    });

    for (const tok of uniqueDocTokens) {
      docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
    }

    const fullNorm = `${titleNorm}\n${categoryNorm}\n${sections
      .map((s) => `${s.headingNorm}\n${s.contentNorm}`)
      .join('\n')}`;

    return {
      doc,
      titleNorm,
      pathNorm,
      categoryNorm,
      fullNorm,
      sections,
    };
  });

  return {
    meta,
    docs,
    searchable,
    docFreq,
    avgSectionWords: totalSections > 0 ? totalSectionWords / totalSections : 80,
  };
}

async function loadPersistedCache(rootDir: string): Promise<PersistedIndex | null> {
  try {
    const raw = await fs.readFile(INDEX_CACHE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as PersistedIndex;
    if (
      parsed &&
      parsed.version === CACHE_SCHEMA_VERSION &&
      Array.isArray(parsed.docs) &&
      parsed.meta?.rootDir === rootDir
    ) {
      return parsed;
    }
  } catch {
    // No cache yet or invalid JSON
  }
  return null;
}

export async function rebuildManualIndex(forceRebuild = false): Promise<RuntimeIndex> {
  if (inFlightBuild && !forceRebuild) {
    return inFlightBuild;
  }

  const job = (async () => {
    const startedAt = Date.now();
    const rootDir = getManualRootDir();

    try {
      await fs.access(rootDir);
    } catch {
      throw new Error(`IT Manual folder not found or inaccessible: ${rootDir}`);
    }

    const existingCache = forceRebuild ? null : await loadPersistedCache(rootDir);
    const existingByPath = new Map<string, IndexedManualDoc>();
    if (existingCache) {
      for (const d of existingCache.docs) {
        existingByPath.set(d.relativePath.toLowerCase(), d);
      }
    }

    const discovered = await discoverManualFiles(rootDir);
    const docs: IndexedManualDoc[] = [];
    const failedFiles: ManualIndexFailedFile[] = [];

    const concurrency = 4;
    for (let i = 0; i < discovered.length; i += concurrency) {
      const batch = discovered.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        batch.map(async (file) => {
          const prev = existingByPath.get(file.relativePath.toLowerCase());
          if (
            prev &&
            prev.sizeBytes === file.size &&
            Math.abs(prev.mtimeMs - file.mtimeMs) < 5
          ) {
            return { ok: true as const, doc: prev };
          }
          try {
            const doc = await withTimeout(
              parseSingleManualFile(file.fullPath, file.relativePath, file.ext, {
                size: file.size,
                mtimeMs: file.mtimeMs,
              }),
              PER_FILE_TIMEOUT_MS,
              file.relativePath
            );
            return { ok: true as const, doc };
          } catch (err) {
            return {
              ok: false as const,
              relativePath: file.relativePath,
              error: err instanceof Error ? err.message : 'Failed to parse document',
            };
          }
        })
      );

      for (const res of batchResults) {
        if (res.ok) {
          docs.push(res.doc);
        } else {
          failedFiles.push({ relativePath: res.relativePath, error: res.error });
        }
      }
    }

    docs.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    const totalSections = docs.reduce((sum, d) => sum + d.sections.length, 0);

    const meta: ManualIndexMeta = {
      rootDir,
      indexedAt: new Date().toISOString(),
      totalDocs: docs.length,
      totalSections,
      failedCount: failedFiles.length,
      failedFiles,
      durationMs: Date.now() - startedAt,
    };

    const persisted: PersistedIndex = {
      version: CACHE_SCHEMA_VERSION,
      meta,
      docs,
    };

    try {
      await fs.writeFile(INDEX_CACHE_PATH, JSON.stringify(persisted), 'utf-8');
    } catch {
      // Non-fatal if cache file cannot be written
    }

    const runtime = buildRuntimeIndex(meta, docs);
    memoryIndex = runtime;
    return runtime;
  })();

  inFlightBuild = job;
  try {
    return await job;
  } finally {
    if (inFlightBuild === job) {
      inFlightBuild = null;
    }
  }
}

export async function getManualIndex(): Promise<RuntimeIndex> {
  const rootDir = getManualRootDir();
  if (memoryIndex && memoryIndex.meta.rootDir === rootDir) {
    return memoryIndex;
  }

  const cached = await loadPersistedCache(rootDir);
  if (cached && cached.docs.length > 0) {
    const runtime = buildRuntimeIndex(cached.meta, cached.docs);
    memoryIndex = runtime;
    return runtime;
  }

  return rebuildManualIndex(false);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while ((idx = haystack.indexOf(needle, idx)) !== -1) {
    count++;
    idx += needle.length;
    if (count >= 25) break;
  }
  return count;
}

function buildCategories(docs: IndexedManualDoc[]): ManualCategorySummary[] {
  const map = new Map<string, number>();
  for (const doc of docs) {
    map.set(doc.category, (map.get(doc.category) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => {
      if (a.name === 'General') return -1;
      if (b.name === 'General') return 1;
      return a.name.localeCompare(b.name);
    });
}

function trimGuideSectionContent(content: string, maxLen = 1400): string {
  if (content.length <= maxLen) return content;
  const slice = content.slice(0, maxLen);
  const lastBreak = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf('. '));
  return `${(lastBreak > maxLen * 0.55 ? slice.slice(0, lastBreak + 1) : slice).trim()}…`;
}

export async function searchManuals(params: {
  query?: string;
  category?: string;
  ext?: string;
  limit?: number;
}): Promise<ManualSearchResponse> {
  const index = await getManualIndex();
  const rawQuery = (params.query || '').trim();
  const categoryFilter = (params.category || '').trim();
  const extFilter = (params.ext || '').trim().toLowerCase();
  const limit = Math.min(Math.max(params.limit || 40, 1), 150);

  const categories = buildCategories(index.docs);

  const filteredSearchable = index.searchable.filter((item) => {
    if (categoryFilter && categoryFilter !== 'All' && item.doc.category !== categoryFilter) {
      return false;
    }
    if (extFilter && extFilter !== 'all' && item.doc.ext !== extFilter) {
      return false;
    }
    return true;
  });

  if (!rawQuery) {
    const browseResults: ManualSearchResult[] = filteredSearchable.slice(0, limit).map((item) => ({
      id: item.doc.id,
      title: item.doc.title,
      fileName: item.doc.fileName,
      relativePath: item.doc.relativePath,
      category: item.doc.category,
      ext: item.doc.ext,
      sizeBytes: item.doc.sizeBytes,
      modifiedAt: item.doc.modifiedAt,
      sectionCount: item.doc.sections.length,
      score: 0,
      matchedTerms: [],
      topSections: item.doc.sections.slice(0, 1).map((s) => ({
        id: s.id,
        heading: s.heading,
        content: trimGuideSectionContent(s.content, 320),
        score: 0,
      })),
    }));

    return {
      meta: index.meta,
      categories,
      results: browseResults,
      quickGuide: null,
      totalMatches: filteredSearchable.length,
      query: '',
    };
  }

  const queryNorm = normalizeSearchText(rawQuery);
  const queryCompact = queryNorm.replace(/[^a-z0-9]/g, '');
  const queryTokens = Array.from(new Set(tokenize(queryNorm, true)));
  const totalDocs = Math.max(1, index.docs.length);

  const scoredDocs: ManualSearchResult[] = [];

  for (const item of filteredSearchable) {
    let docScore = 0;
    const matchedTermsSet = new Set<string>();

    // Exact phrase & compound-word boosts (e.g. "OneDrive" <-> "One Drive", "OpenVPN" <-> "Open VPN")
    if (queryNorm.length >= 3) {
      if (item.titleNorm.includes(queryNorm)) docScore += 65;
      if (item.categoryNorm.includes(queryNorm)) docScore += 35;
      if (item.pathNorm.includes(queryNorm)) docScore += 25;
    }
    if (queryCompact.length >= 4) {
      if (item.titleNorm.replace(/[^a-z0-9]/g, '').includes(queryCompact)) {
        docScore += 40;
        matchedTermsSet.add(queryCompact);
      }
      if (item.categoryNorm.replace(/[^a-z0-9]/g, '').includes(queryCompact)) {
        docScore += 25;
        matchedTermsSet.add(queryCompact);
      }
    }

    // Token scoring on metadata
    for (const tok of queryTokens) {
      const df = index.docFreq.get(tok) || 1;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5)) + 0.5;

      const titleHit = item.titleNorm.includes(tok);
      const catHit = item.categoryNorm.includes(tok);
      const pathHit = item.pathNorm.includes(tok);

      if (titleHit) {
        docScore += 14 * idf;
        matchedTermsSet.add(tok);
      }
      if (catHit) {
        docScore += 8 * idf;
        matchedTermsSet.add(tok);
      }
      if (pathHit && !titleHit && !catHit) {
        docScore += 5 * idf;
        matchedTermsSet.add(tok);
      }
    }

    // Score each section (BM25-inspired)
    const scoredSections: ManualMatchedSection[] = [];
    for (const sec of item.sections) {
      let secScore = 0;
      let secMatchedCount = 0;

      if (queryNorm.length >= 3) {
        if (sec.headingNorm.includes(queryNorm)) secScore += 28;
        if (sec.contentNorm.includes(queryNorm)) secScore += 18;
      }

      for (const tok of queryTokens) {
        const df = index.docFreq.get(tok) || 1;
        const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5)) + 0.5;

        const headingMatches = countOccurrences(sec.headingNorm, tok);
        const bodyMatches = countOccurrences(sec.contentNorm, tok);

        if (headingMatches > 0 || bodyMatches > 0) {
          secMatchedCount++;
          matchedTermsSet.add(tok);
        }
        if (headingMatches > 0) {
          secScore += 8 * idf;
        }
        if (bodyMatches > 0) {
          const k1 = 1.4;
          const b = 0.6;
          const normLen = sec.wordCount / Math.max(1, index.avgSectionWords);
          const bm25Tf = (bodyMatches * (k1 + 1)) / (bodyMatches + k1 * (1 - b + b * normLen));
          secScore += 4.5 * bm25Tf * idf;
        }
      }

      if (queryTokens.length > 1 && secMatchedCount === queryTokens.length) {
        secScore += 14;
      }

      if (secScore > 0) {
        scoredSections.push({
          id: sec.section.id,
          heading: sec.section.heading,
          content: sec.section.content,
          score: Math.round(secScore * 10) / 10,
        });
      }
    }

    scoredSections.sort((a, b) => b.score - a.score);

    if (scoredSections.length > 0) {
      // Combine top 2 section scores into document score
      docScore += scoredSections[0].score + (scoredSections[1]?.score || 0) * 0.35;
    }

    if (docScore <= 0) continue;

    // All-terms coverage bonus
    if (queryTokens.length > 1 && matchedTermsSet.size === queryTokens.length) {
      docScore += 22;
    } else if (queryTokens.length > 1) {
      docScore *= 0.45 + 0.55 * (matchedTermsSet.size / queryTokens.length);
    }

    // Slight preference for prose manuals (.docx / .pdf / .pptx) over raw tracking spreadsheets
    if (item.doc.ext === '.docx' || item.doc.ext === '.pdf') {
      docScore += 2.5;
    } else if (item.doc.ext === '.pptx') {
      docScore += 1;
    }

    const topSections =
      scoredSections.length > 0
        ? scoredSections.slice(0, 3).map((s) => ({
            ...s,
            content: trimGuideSectionContent(s.content, 1100),
          }))
        : item.doc.sections.slice(0, 2).map((s) => ({
            id: s.id,
            heading: s.heading,
            content: trimGuideSectionContent(s.content, 900),
            score: 1,
          }));

    scoredDocs.push({
      id: item.doc.id,
      title: item.doc.title,
      fileName: item.doc.fileName,
      relativePath: item.doc.relativePath,
      category: item.doc.category,
      ext: item.doc.ext,
      sizeBytes: item.doc.sizeBytes,
      modifiedAt: item.doc.modifiedAt,
      sectionCount: item.doc.sections.length,
      score: Math.round(docScore * 10) / 10,
      matchedTerms: Array.from(matchedTermsSet),
      topSections,
    });
  }

  scoredDocs.sort((a, b) => b.score - a.score);

  const topDoc = scoredDocs[0] || null;
  let quickGuide: ManualQuickGuide | null = null;
  if (topDoc) {
    const fullDoc = index.docs.find((d) => d.id === topDoc.id);
    // For the recommended quick guide, return up to 4 most relevant sections in reading order
    const matchedIds = new Set(topDoc.topSections.map((s) => s.id));
    let guideSections: ManualMatchedSection[] = topDoc.topSections;

    if (fullDoc) {
      const ordered = fullDoc.sections
        .filter((s) => matchedIds.has(s.id))
        .map((s) => ({
          id: s.id,
          heading: s.heading,
          content: trimGuideSectionContent(s.content, 1800),
          score: topDoc.topSections.find((ts) => ts.id === s.id)?.score || 0,
        }));
      // If the document is short (<= 4 sections), show the whole guide in order!
      if (fullDoc.sections.length <= 4) {
        guideSections = fullDoc.sections.map((s) => ({
          id: s.id,
          heading: s.heading,
          content: trimGuideSectionContent(s.content, 1800),
          score: topDoc.topSections.find((ts) => ts.id === s.id)?.score || 0,
        }));
      } else if (ordered.length > 0) {
        guideSections = ordered;
      }
    }

    quickGuide = {
      docId: topDoc.id,
      title: topDoc.title,
      fileName: topDoc.fileName,
      relativePath: topDoc.relativePath,
      category: topDoc.category,
      ext: topDoc.ext,
      modifiedAt: topDoc.modifiedAt,
      matchedTerms: topDoc.matchedTerms,
      sections: guideSections,
    };
  }

  return {
    meta: index.meta,
    categories,
    results: scoredDocs.slice(0, limit),
    quickGuide,
    totalMatches: scoredDocs.length,
    query: rawQuery,
  };
}

export async function getManualDocumentById(docId: string): Promise<IndexedManualDoc | null> {
  const index = await getManualIndex();
  return index.docs.find((d) => d.id === docId) || null;
}

export function resolveSafeManualFilePath(relativePath: string): {
  fullPath: string;
  fileName: string;
  ext: ManualFileExt;
} | null {
  const cleaned = relativePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\0') || cleaned.includes('..')) return null;

  const rootDir = path.resolve(getManualRootDir());
  const fullPath = path.resolve(rootDir, cleaned);

  const rootLower = rootDir.toLowerCase();
  const fullLower = fullPath.toLowerCase();
  const prefix = rootLower.endsWith(path.sep) ? rootLower : `${rootLower}${path.sep}`;
  if (!fullLower.startsWith(prefix)) return null;

  const ext = path.extname(fullPath).toLowerCase() as ManualFileExt;
  if (!ALLOWED_MANUAL_EXTENSIONS.has(ext)) return null;

  return {
    fullPath,
    fileName: path.basename(fullPath),
    ext,
  };
}
