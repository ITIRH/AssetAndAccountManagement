'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  BookOpen,
  Search,
  RefreshCw,
  FileText,
  FileSpreadsheet,
  Presentation,
  FolderOpen,
  Download,
  ExternalLink,
  Copy,
  Check,
  X,
  ArrowLeft,
  Sparkles,
  AlertCircle,
  Loader2,
  Clock,
  Layers,
  ChevronRight,
} from 'lucide-react';
import {
  IndexedManualDoc,
  ManualFileExt,
  ManualSearchResponse,
  ManualSearchResult,
  formatBytes,
  normalizeSearchText,
} from '@/lib/manualTypes';
import { copyTextSafely } from '@/lib/clipboard';

const QUICK_TOPICS = [
  'VPN',
  'MFA',
  'Passwordless',
  'Intune',
  'Disk Imaging',
  'OneDrive',
  'Cisco',
  'Polycom',
  'Xibo',
  'BGAN',
  'Conference room',
  'UPS',
];

const FILE_TYPE_FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'All Types' },
  { id: '.docx', label: 'Word (.docx)' },
  { id: '.pdf', label: 'PDF (.pdf)' },
  { id: '.pptx', label: 'Slides (.pptx)' },
  { id: '.xlsx', label: 'Excel (.xlsx)' },
  { id: '.txt', label: 'Text (.txt)' },
];

function getFileExtStyle(ext: ManualFileExt): {
  label: string;
  badgeClass: string;
  Icon: typeof FileText;
} {
  switch (ext) {
    case '.pdf':
      return {
        label: 'PDF',
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        Icon: FileText,
      };
    case '.docx':
      return {
        label: 'DOCX',
        badgeClass: 'bg-sky-50 text-[#006EB5] border-sky-200',
        Icon: FileText,
      };
    case '.xlsx':
    case '.xlsm':
      return {
        label: ext.replace('.', '').toUpperCase(),
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        Icon: FileSpreadsheet,
      };
    case '.pptx':
      return {
        label: 'PPTX',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
        Icon: Presentation,
      };
    default:
      return {
        label: ext.replace('.', '').toUpperCase(),
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        Icon: FileText,
      };
  }
}

function formatDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function buildFileUrl(relativePath: string, download = false): string {
  const base = `/api/manuals/file?path=${encodeURIComponent(relativePath)}`;
  return download ? `${base}&download=1` : base;
}

/**
 * Highlights matched search terms inside plain text (diacritic-insensitive).
 */
function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  const cleanTerms = useMemo(
    () =>
      Array.from(new Set(terms.map((t) => normalizeSearchText(t).trim()).filter((t) => t.length >= 2))).sort(
        (a, b) => b.length - a.length
      ),
    [terms]
  );

  if (cleanTerms.length === 0 || !text) {
    return <>{text}</>;
  }

  // Fold per-character so offsets map 1:1 to original string when lengths match
  const foldedChars: string[] = [];
  const indexMap: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const folded = normalizeSearchText(text[i]);
    for (let j = 0; j < folded.length; j++) {
      foldedChars.push(folded[j]);
      indexMap.push(i);
    }
  }
  const foldedText = foldedChars.join('');

  const ranges: Array<[number, number]> = [];
  for (const term of cleanTerms) {
    let start = 0;
    while ((start = foldedText.indexOf(term, start)) !== -1) {
      const origStart = indexMap[start];
      const origEnd = indexMap[Math.min(start + term.length - 1, indexMap.length - 1)] + 1;
      ranges.push([origStart, origEnd]);
      start += term.length;
      if (ranges.length > 60) break;
    }
  }

  if (ranges.length === 0) return <>{text}</>;

  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) {
      last[1] = Math.max(last[1], r[1]);
    } else {
      merged.push([r[0], r[1]]);
    }
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < merged.length; i++) {
    const [s, e] = merged[i];
    if (s > cursor) nodes.push(text.slice(cursor, s));
    nodes.push(
      <mark
        key={`${s}-${e}-${i}`}
        className="bg-amber-200/80 text-slate-900 rounded px-0.5 font-medium"
      >
        {text.slice(s, e)}
      </mark>
    );
    cursor = e;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));

  return <>{nodes}</>;
}

/**
 * Renders structured guide lines cleanly (numbered steps, bullet items, tables, paragraphs).
 */
function GuideContentLines({ content, terms }: { content: string; terms: string[] }) {
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  return (
    <div className="space-y-1.5 text-xs sm:text-[13px] leading-relaxed text-slate-700">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        const numberedMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2">
              <span className="font-mono text-[11px] font-bold text-[#006EB5] bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5 shrink-0 mt-0.5">
                {numberedMatch[1]}
              </span>
              <p className="flex-1 break-words">
                <HighlightedText text={numberedMatch[2]} terms={terms} />
              </p>
            </div>
          );
        }

        if (trimmed.startsWith('• ') || trimmed.startsWith('- ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#006EB5] font-bold mt-0.5 shrink-0">•</span>
              <p className="flex-1 break-words">
                <HighlightedText text={trimmed.slice(2)} terms={terms} />
              </p>
            </div>
          );
        }

        if (trimmed.includes(' | ')) {
          return (
            <div
              key={idx}
              className="font-mono text-[11px] bg-slate-50 border border-slate-200/80 rounded-md px-2.5 py-1.5 text-slate-700 overflow-x-auto whitespace-pre-wrap break-words"
            >
              <HighlightedText text={trimmed} terms={terms} />
            </div>
          );
        }

        return (
          <p key={idx} className="break-words">
            <HighlightedText text={trimmed} terms={terms} />
          </p>
        );
      })}
    </div>
  );
}

export default function ManualsPage() {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedExt, setSelectedExt] = useState('all');

  const [data, setData] = useState<ManualSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reindexing, setReindexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [activeDoc, setActiveDoc] = useState<IndexedManualDoc | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => clearTimeout(t);
  }, [query]);

  const fetchSearchResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedCategory && selectedCategory !== 'All') params.set('category', selectedCategory);
      if (selectedExt && selectedExt !== 'all') params.set('ext', selectedExt);
      params.set('limit', '60');

      const res = await fetch(`/api/manuals?${params.toString()}`, { cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) {
        setError(payload.error || 'Failed to load IT Manuals index.');
      } else {
        setData(payload as ManualSearchResponse);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach IT Manuals API.');
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, selectedCategory, selectedExt]);

  useEffect(() => {
    fetchSearchResults();
  }, [fetchSearchResults]);

  const handleOpenDocument = async (docId: string) => {
    setLoadingDoc(true);
    try {
      const res = await fetch(`/api/manuals?docId=${encodeURIComponent(docId)}`, {
        cache: 'no-store',
      });
      const payload = await res.json();
      if (res.ok && payload.document) {
        setActiveDoc(payload.document as IndexedManualDoc);
      } else {
        showToast('error', payload.error || 'Could not load document content.');
      }
    } catch {
      showToast('error', 'Failed to fetch full document.');
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleReindex = async (force = false) => {
    setReindexing(true);
    try {
      const res = await fetch('/api/manuals/reindex', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force }),
      });
      const payload = await res.json();
      if (!res.ok) {
        showToast('error', payload.error || 'Re-index failed.');
      } else {
        const meta = payload.meta;
        showToast(
          'success',
          `Indexed ${meta.totalDocs} manuals (${meta.totalSections} sections) in ${(meta.durationMs / 1000).toFixed(1)}s${
            meta.failedCount ? ` • ${meta.failedCount} skipped` : ''
          }`
        );
        await fetchSearchResults();
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Re-index request failed.');
    } finally {
      setReindexing(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    }
  };

  const activeHighlightTerms = useMemo(() => {
    if (!debouncedQuery) return [];
    const tokens = normalizeSearchText(debouncedQuery)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
    return Array.from(new Set([debouncedQuery, ...tokens]));
  }, [debouncedQuery]);

  const handleSelectResult = (item: ManualSearchResult) => {
    handleOpenDocument(item.id);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? (
            <Check className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header & Search Hero */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-[#006EB5] shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                IT Manual &amp; Procedure Index
              </h1>
              <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {data?.meta ? (
                  <>
                    <span>
                      <strong className="text-slate-700">{data.meta.totalDocs}</strong> indexed guides
                    </span>
                    <span className="text-slate-300">•</span>
                    <span>
                      <strong className="text-slate-700">{data.meta.totalSections}</strong> searchable sections
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="inline-flex items-center gap-1" title={data.meta.rootDir}>
                      <Clock className="w-3 h-3" />
                      Synced {formatDateShort(data.meta.indexedAt)}
                    </span>
                  </>
                ) : (
                  <span>Local full-text indexer for UNDP IRH IT Manuals (OneDrive)</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleReindex(false)}
              disabled={reindexing}
              title="Scan OneDrive IT Manual folder for new or modified documents"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#006EB5] ${reindexing ? 'animate-spin' : ''}`} />
              <span>{reindexing ? 'Indexing...' : 'Re-index Folder'}</span>
            </button>
          </div>
        </div>

        {/* Search Box */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (activeDoc) setActiveDoc(null);
            }}
            placeholder="Search what you need a guide for... (e.g. OpenVPN, MFA, Disk Imaging, Intune, Polycom, Cisco, UPS)"
            className="w-full pl-10 pr-10 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#006EB5] focus:ring-2 focus:ring-sky-500/15 transition-all"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveDoc(null);
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick Topic Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-400 mr-1">Quick topics:</span>
          {QUICK_TOPICS.map((topic) => {
            const isSelected = debouncedQuery.toLowerCase() === topic.toLowerCase();
            return (
              <button
                key={topic}
                type="button"
                onClick={() => {
                  setQuery(topic);
                  setSelectedCategory('All');
                  setActiveDoc(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  isSelected
                    ? 'bg-[#006EB5] text-white border-[#006EB5]'
                    : 'bg-slate-50 hover:bg-sky-50 text-slate-600 hover:text-[#006EB5] border-slate-200 hover:border-sky-200'
                }`}
              >
                {topic}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Could not load IT Manual index</p>
            <p className="mt-0.5 opacity-90">{error}</p>
          </div>
        </div>
      )}

      {/* Recommended Best-Match Guide (shown immediately when searching and not in full reader) */}
      {!activeDoc && !loading && data?.quickGuide && (
        <div className="bg-white rounded-2xl border-2 border-[#006EB5]/30 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-gradient-to-r from-sky-50/90 to-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#006EB5] text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                <Sparkles className="w-3 h-3" />
                Best Guide Match
              </span>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {data.quickGuide.title}
              </h2>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-medium text-slate-600 shrink-0">
                {data.quickGuide.category}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    'quick-guide',
                    `${data.quickGuide!.title}\n\n${data.quickGuide!.sections
                      .map((s) => `## ${s.heading}\n${s.content}`)
                      .join('\n\n')}`
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
              >
                {copiedKey === 'quick-guide' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    <span>Copy Steps</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleOpenDocument(data.quickGuide!.docId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Read Full Guide</span>
              </button>
              <a
                href={buildFileUrl(data.quickGuide.relativePath, data.quickGuide.ext !== '.pdf')}
                target={data.quickGuide.ext === '.pdf' ? '_blank' : undefined}
                rel={data.quickGuide.ext === '.pdf' ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-sky-300 hover:text-[#006EB5] text-xs font-medium text-slate-700 transition-colors"
              >
                {data.quickGuide.ext === '.pdf' ? (
                  <>
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open PDF</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </>
                )}
              </a>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span className="font-mono text-slate-600 bg-slate-50 border border-slate-200 rounded px-2 py-0.5">
                {data.quickGuide.relativePath}
              </span>
              <span>•</span>
              <span>Updated {formatDateShort(data.quickGuide.modifiedAt)}</span>
            </div>

            <div className="space-y-3">
              {data.quickGuide.sections.map((sec) => (
                <div
                  key={sec.id}
                  className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/90 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70">
                    <h3 className="text-xs font-bold text-slate-900">
                      <HighlightedText text={sec.heading} terms={activeHighlightTerms} />
                    </h3>
                  </div>
                  <GuideContentLines content={sec.content} terms={activeHighlightTerms} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Two-Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: File Type + Topic Folders */}
        <aside className="lg:col-span-3 space-y-4">
          {/* File Type Filter */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-3.5 space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 px-1">
              File Format
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {FILE_TYPE_FILTERS.map((ft) => {
                const active = selectedExt === ft.id;
                return (
                  <button
                    key={ft.id}
                    type="button"
                    onClick={() => {
                      setSelectedExt(ft.id);
                      setActiveDoc(null);
                    }}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      active
                        ? 'bg-sky-50 border-sky-200 text-[#006EB5] font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {ft.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Topic Folders */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-3.5 space-y-2">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Topic Folders
              </h3>
              <span className="text-[10px] font-mono text-slate-400">
                {data?.categories.length ?? 0}
              </span>
            </div>
            <div className="space-y-0.5 max-h-[460px] overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('All');
                  setActiveDoc(null);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  selectedCategory === 'All'
                    ? 'bg-sky-50 text-[#006EB5] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>All Folders</span>
                </span>
                <span className="font-mono text-[10px] opacity-75">{data?.meta.totalDocs ?? 0}</span>
              </button>

              {(data?.categories || []).map((cat) => {
                const active = selectedCategory === cat.name;
                return (
                  <button
                    key={cat.name}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.name);
                      setActiveDoc(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left ${
                      active
                        ? 'bg-sky-50 text-[#006EB5] font-semibold'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{cat.name}</span>
                    <span className="font-mono text-[10px] opacity-75 shrink-0">{cat.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Area: Full Guide Reader OR Ranked Results */}
        <section className="lg:col-span-9">
          {loadingDoc ? (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center">
              <Loader2 className="w-7 h-7 text-[#006EB5] animate-spin mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-500">Loading full guide...</p>
            </div>
          ) : activeDoc ? (
            /* Full Extracted Guide Reader */
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
              <div className="p-5 bg-slate-50/70 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveDoc(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#006EB5] transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Manuals</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          `doc-${activeDoc.id}`,
                          `${activeDoc.title}\nSource: ${activeDoc.relativePath}\n\n${activeDoc.sections
                            .map((s) => `## ${s.heading}\n${s.content}`)
                            .join('\n\n')}`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      {copiedKey === `doc-${activeDoc.id}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          <span>Copy All</span>
                        </>
                      )}
                    </button>
                    <a
                      href={buildFileUrl(activeDoc.relativePath, activeDoc.ext !== '.pdf')}
                      target={activeDoc.ext === '.pdf' ? '_blank' : undefined}
                      rel={activeDoc.ext === '.pdf' ? 'noopener noreferrer' : undefined}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold transition-colors"
                    >
                      {activeDoc.ext === '.pdf' ? (
                        <>
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Original PDF</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" />
                          <span>Download Original</span>
                        </>
                      )}
                    </a>
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900">{activeDoc.title}</h2>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                        getFileExtStyle(activeDoc.ext).badgeClass
                      }`}
                    >
                      {getFileExtStyle(activeDoc.ext).label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-[11px] text-slate-500">
                    <span className="font-mono text-slate-600">{activeDoc.relativePath}</span>
                    <span>•</span>
                    <span>{formatBytes(activeDoc.sizeBytes)}</span>
                    <span>•</span>
                    <span>{activeDoc.sections.length} section(s)</span>
                    <span>•</span>
                    <span>Modified {formatDateShort(activeDoc.modifiedAt)}</span>
                  </div>
                </div>

                {/* Quick Section Jump Pills */}
                {activeDoc.sections.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activeDoc.sections.slice(0, 14).map((sec) => (
                      <a
                        key={sec.id}
                        href={`#manual-sec-${sec.id}`}
                        className="px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:border-sky-300 hover:text-[#006EB5] text-[11px] text-slate-600 truncate max-w-[220px] transition-colors"
                      >
                        {sec.heading}
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-5 space-y-4">
                {activeDoc.sections.map((sec) => {
                  const secNorm = normalizeSearchText(`${sec.heading} ${sec.content}`);
                  const hasMatch =
                    activeHighlightTerms.length > 0 &&
                    activeHighlightTerms.some((t) => secNorm.includes(normalizeSearchText(t)));

                  return (
                    <div
                      key={sec.id}
                      id={`manual-sec-${sec.id}`}
                      className={`p-4 rounded-xl border space-y-2.5 scroll-mt-20 ${
                        hasMatch
                          ? 'bg-sky-50/40 border-sky-200'
                          : 'bg-slate-50/50 border-slate-200/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70">
                        <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                          <HighlightedText text={sec.heading} terms={activeHighlightTerms} />
                        </h3>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {hasMatch && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Match
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopy(`sec-${sec.id}`, `${sec.heading}\n\n${sec.content}`)}
                            title="Copy section"
                            className="p-1 rounded hover:bg-white text-slate-400 hover:text-slate-700"
                          >
                            {copiedKey === `sec-${sec.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <GuideContentLines content={sec.content} terms={activeHighlightTerms} />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : loading ? (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-14 text-center space-y-2">
              <Loader2 className="w-8 h-8 text-[#006EB5] animate-spin mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                {data ? 'Searching IT manuals...' : 'Building local IT Manual index (first load)...'}
              </p>
              <p className="text-xs text-slate-400">
                Reading .docx, .pdf, .pptx, .xlsx and .txt manuals locally — cached afterward for instant search.
              </p>
            </div>
          ) : (data?.results.length ?? 0) === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-12 text-center space-y-2">
              <Search className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-base font-bold text-slate-800">No matching manuals found</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Try broader keywords (e.g. &ldquo;VPN&rdquo;, &ldquo;Intune&rdquo;, &ldquo;Cisco&rdquo;) or reset your folder/file-type filters.
              </p>
              {(selectedCategory !== 'All' || selectedExt !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('All');
                    setSelectedExt('all');
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-sky-50 text-[#006EB5] text-xs font-semibold hover:bg-sky-100"
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-xs font-semibold text-slate-600">
                  {debouncedQuery ? (
                    <>
                      Found <strong className="text-slate-900">{data?.totalMatches}</strong> matching manual(s) for{' '}
                      <span className="text-[#006EB5]">&ldquo;{debouncedQuery}&rdquo;</span>
                    </>
                  ) : (
                    <>
                      Showing <strong className="text-slate-900">{data?.results.length}</strong> of{' '}
                      <strong className="text-slate-900">{data?.totalMatches}</strong> manuals
                      {selectedCategory !== 'All' ? ` in ${selectedCategory}` : ''}
                    </>
                  )}
                </p>
                {data && data.meta.failedCount > 0 && (
                  <span
                    title={data.meta.failedFiles.map((f) => `${f.relativePath}: ${f.error}`).join('\n')}
                    className="text-[11px] text-amber-600 cursor-help"
                  >
                    {data.meta.failedCount} file(s) skipped during indexing
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {(data?.results || []).map((item) => {
                  const extMeta = getFileExtStyle(item.ext);
                  const ExtIcon = extMeta.Icon;

                  return (
                    <div
                      key={item.id}
                      className="bg-white rounded-2xl border border-slate-200/90 hover:border-sky-300 shadow-2xs transition-all overflow-hidden"
                    >
                      <div className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => handleSelectResult(item)}
                            className="text-left group min-w-0 flex-1"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <ExtIcon className="w-4 h-4 text-[#006EB5] shrink-0" />
                              <h3 className="text-sm font-bold text-slate-900 group-hover:text-[#006EB5] transition-colors break-words">
                                <HighlightedText text={item.title} terms={activeHighlightTerms} />
                              </h3>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${extMeta.badgeClass}`}
                              >
                                {extMeta.label}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-medium shrink-0">
                                {item.category}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-slate-400">
                              <span className="font-mono truncate max-w-md">{item.relativePath}</span>
                              <span>•</span>
                              <span className="inline-flex items-center gap-1">
                                <Layers className="w-3 h-3" />
                                {item.sectionCount} section{item.sectionCount === 1 ? '' : 's'}
                              </span>
                              <span>•</span>
                              <span>{formatBytes(item.sizeBytes)}</span>
                              <span>•</span>
                              <span>{formatDateShort(item.modifiedAt)}</span>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSelectResult(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[#006EB5] text-xs font-semibold transition-colors"
                            >
                              <span>Open Guide</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={buildFileUrl(item.relativePath, item.ext !== '.pdf')}
                              target={item.ext === '.pdf' ? '_blank' : undefined}
                              rel={item.ext === '.pdf' ? 'noopener noreferrer' : undefined}
                              title={item.ext === '.pdf' ? 'Open original PDF' : 'Download original file'}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:border-sky-300 hover:text-[#006EB5] text-slate-500 transition-colors"
                            >
                              {item.ext === '.pdf' ? (
                                <ExternalLink className="w-3.5 h-3.5" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </a>
                          </div>
                        </div>

                        {/* Matched section preview */}
                        {item.topSections.length > 0 && (
                          <div className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-1">
                            <p className="text-[11px] font-bold text-slate-700">
                              <HighlightedText
                                text={item.topSections[0].heading}
                                terms={activeHighlightTerms}
                              />
                            </p>
                            <p className="text-xs text-slate-600 line-clamp-3 whitespace-pre-line leading-relaxed">
                              <HighlightedText
                                text={item.topSections[0].content}
                                terms={activeHighlightTerms}
                              />
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
