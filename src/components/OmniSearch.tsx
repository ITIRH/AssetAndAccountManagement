'use client';

import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  Search,
  User,
  Tag,
  Hash,
  Laptop,
  X,
  Loader2,
  CornerDownLeft
} from 'lucide-react';
import { SearchResultItem } from '@/lib/types';
import { saveRecentItem } from '@/lib/recentHistory';

interface OmniSearchProps {
  autoFocus?: boolean;
  size?: 'large' | 'medium';
  placeholder?: string;
  defaultValue?: string;
}

export default function OmniSearch({
  autoFocus = false,
  size = 'large',
  placeholder = "Search staff name, asset tag, or serial number...",
  defaultValue = ""
}: OmniSearchProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState(defaultValue);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [activeFilter, setActiveFilter] = useState<'all' | 'employee' | 'asset' | 'serial'>('all');
  const [ctrlPressed, setCtrlPressed] = useState(false);
  const [kPressed, setKPressed] = useState(false);
  const [comboActive, setComboActive] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hasUserInteracted = useRef(false);
  const resultsQueryRef = useRef<string>('');
  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comboTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeqRef = useRef<number>(0);

  const triggerComboAnimation = () => {
    if (comboTimerRef.current) {
      clearTimeout(comboTimerRef.current);
      comboTimerRef.current = null;
    }
    setComboActive(false);
    requestAnimationFrame(() => {
      setComboActive(true);
      comboTimerRef.current = setTimeout(() => {
        setComboActive(false);
        comboTimerRef.current = null;
      }, 500);
    });
  };

  const cancelPendingSearch = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  // Keep input synced when defaultValue prop changes (e.g. navigating between /search?q=... URLs)
  useEffect(() => {
    setQuery(defaultValue);
    resultsQueryRef.current = '';
    setResults([]);
    setSelectedIndex(-1);
    setIsOpen(false);
    hasUserInteracted.current = false;
  }, [defaultValue]);

  // Close dropdown and cancel pending searches whenever pathname changes
  useEffect(() => {
    cancelPendingSearch();
    setIsOpen(false);
    setIsLoading(false);
    hasUserInteracted.current = false;
    if (!defaultValue) {
      setQuery('');
      setResults([]);
      resultsQueryRef.current = '';
      setSelectedIndex(-1);
    }
  }, [pathname, defaultValue]);

  // Clean up transient dropdown state if component hides or unmounts
  useLayoutEffect(() => {
    return () => {
      cancelPendingSearch();
      if (comboTimerRef.current) {
        clearTimeout(comboTimerRef.current);
        comboTimerRef.current = null;
      }
      setIsOpen(false);
    };
  }, []);

  const executeSearch = async (searchText: string, openOnFinish: boolean): Promise<SearchResultItem[]> => {
    const trimmed = searchText.trim();
    if (!trimmed) {
      resultsQueryRef.current = '';
      setResults([]);
      setSelectedIndex(-1);
      setIsLoading(false);
      return [];
    }

    cancelPendingSearch();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    setIsLoading(true);
    try {
      const res = await fetch(`/api/unifiedSearch?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
        cache: 'no-store'
      });
      if (!res.ok) return [];
      const data = await res.json();
      const items: SearchResultItem[] = data.results || [];

      // Only apply if this is still the latest request
      if (seq === requestSeqRef.current) {
        resultsQueryRef.current = trimmed;
        setResults(items);
        setSelectedIndex(items.length > 0 ? 0 : -1);
        if (openOnFinish && hasUserInteracted.current) {
          setIsOpen(true);
        }
      }
      return items;
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Search error:', err);
      }
      return [];
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  // Debounced live search when user types
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      cancelPendingSearch();
      resultsQueryRef.current = '';
      setResults([]);
      setSelectedIndex(-1);
      setIsLoading(false);
      return;
    }

    if (!hasUserInteracted.current) {
      return;
    }

    setIsLoading(true);
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      executeSearch(trimmed, true);
    }, 120);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Click outside listener
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard shortcut (Ctrl/Cmd + K) + tactile keycap press animations
  useEffect(() => {
    function isKKey(e: KeyboardEvent) {
      return e.code === 'KeyK' || e.key.toLowerCase() === 'k';
    }

    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.key === 'Control' || e.key === 'Meta') {
        setCtrlPressed(true);
      }

      if ((e.metaKey || e.ctrlKey) && isKKey(e)) {
        e.preventDefault();
        setCtrlPressed(true);
        setKPressed(true);
        triggerComboAnimation();
        inputRef.current?.focus();
        inputRef.current?.select();
        if (query.trim()) {
          hasUserInteracted.current = true;
          setIsOpen(true);
          if (resultsQueryRef.current !== query.trim()) {
            executeSearch(query.trim(), true);
          }
        }
      }
    }

    function handleGlobalKeyUp(e: KeyboardEvent) {
      if (e.key === 'Control' || e.key === 'Meta') {
        setCtrlPressed(false);
        setKPressed(false);
      } else if (isKKey(e)) {
        setKPressed(false);
      }
    }

    function resetPressedKeys() {
      setCtrlPressed(false);
      setKPressed(false);
    }

    function handleVisibilityChange() {
      if (document.hidden) {
        resetPressedKeys();
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('keyup', handleGlobalKeyUp);
    window.addEventListener('blur', resetPressedKeys);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('keyup', handleGlobalKeyUp);
      window.removeEventListener('blur', resetPressedKeys);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const filterList = (list: SearchResultItem[]) => {
    if (activeFilter === 'all') return list;
    return list.filter(r => {
      if (activeFilter === 'employee') return r.type === 'employee';
      if (activeFilter === 'asset') return r.type === 'asset' || r.type === 'model';
      if (activeFilter === 'serial') return r.type === 'serial';
      return true;
    });
  };

  const filteredResults = filterList(results);

  const handleSelect = (item: SearchResultItem) => {
    cancelPendingSearch();
    requestSeqRef.current++;

    saveRecentItem({
      id: item.id,
      type: item.type,
      title: item.title,
      subtitle: item.subtitle,
      tag: item.tag || (item.type === 'asset' ? item.id : undefined),
      serial: item.serial || (item.type === 'serial' ? item.id : undefined),
      custodian: item.owner,
      department: item.department || undefined,
      location: item.location,
      status: item.status,
      url: item.url
    });

    setIsOpen(false);
    setIsLoading(false);
    hasUserInteracted.current = false;

    const currentFull = typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : pathname;

    if (item.url === currentFull) {
      router.refresh();
    } else {
      router.push(item.url);
    }
  };

  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredResults.length > 0) {
        setSelectedIndex(prev => (prev < filteredResults.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredResults.length > 0) {
        setSelectedIndex(prev => (prev > 0 ? prev - 1 : filteredResults.length - 1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      if (!trimmed) return;

      // Only trust currently rendered results if they match the exact current query and aren't stale
      const resultsAreFresh = resultsQueryRef.current === trimmed && !isLoading;
      if (resultsAreFresh && filteredResults.length > 0) {
        const target =
          selectedIndex >= 0 && filteredResults[selectedIndex]
            ? filteredResults[selectedIndex]
            : filteredResults[0];
        if (target) {
          handleSelect(target);
          return;
        }
      }

      // Fetch fresh results immediately for the current query before navigating
      const freshItems = await executeSearch(trimmed, false);
      const freshFiltered = filterList(freshItems);
      const target = freshFiltered[0] || freshItems[0];

      if (target) {
        handleSelect(target);
        return;
      }

      // If no matches found in database, route to search explorer page
      cancelPendingSearch();
      setIsOpen(false);
      setIsLoading(false);
      hasUserInteracted.current = false;
      const targetUrl = `/search?q=${encodeURIComponent(trimmed)}`;
      const currentFull = typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : pathname;
      if (targetUrl === currentFull) {
        router.refresh();
      } else {
        router.push(targetUrl);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const getItemIcon = (type: SearchResultItem['type']) => {
    switch (type) {
      case 'employee':
        return <User className="w-3.5 h-3.5 text-[#006EB5]" />;
      case 'asset':
        return <Tag className="w-3.5 h-3.5 text-emerald-700" />;
      case 'serial':
        return <Hash className="w-3.5 h-3.5 text-purple-700" />;
      default:
        return <Laptop className="w-3.5 h-3.5 text-amber-700" />;
    }
  };

  const getTypeBadge = (type: SearchResultItem['type']) => {
    switch (type) {
      case 'employee':
        return (
          <span className="inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-semibold leading-4 bg-sky-50 text-[#006EB5] border border-sky-200 rounded-md whitespace-nowrap">
            Staff
          </span>
        );
      case 'asset':
        return (
          <span className="inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-semibold leading-4 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md whitespace-nowrap">
            Tag
          </span>
        );
      case 'serial':
        return (
          <span className="inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-semibold leading-4 bg-purple-50 text-purple-700 border border-purple-200 rounded-md whitespace-nowrap">
            Serial
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-semibold leading-4 bg-amber-50 text-amber-700 border border-amber-200 rounded-md whitespace-nowrap">
            Device
          </span>
        );
    }
  };

  const getCleanSubtitle = (item: SearchResultItem) => {
    let base = item.subtitle || '';
    if (item.owner && item.title.includes(item.owner)) {
      base = base.replace(/\s*•\s*Custodian:\s*.*$/i, '').trim();
    }
    if (item.department && !base.toLowerCase().includes(item.department.toLowerCase())) {
      return base ? `${base} • ${item.department}` : item.department;
    }
    return base;
  };

  const isLarge = size === 'large';

  return (
    <div ref={containerRef} className="relative w-full">
      {/* shadcn-style Command Input */}
      <div
        className={`relative flex items-center w-full bg-white rounded-xl border transition-all shadow-xs ${
          comboActive ? 'search-shortcut-pulse ' : ''
        }${
          isOpen && query.trim()
            ? 'border-slate-800 ring-1 ring-slate-800'
            : 'border-slate-200 hover:border-slate-300 focus-within:border-slate-800 focus-within:ring-1 focus-within:ring-slate-800'
        }`}
      >
        <div className="pl-3.5 text-slate-400 shrink-0">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-600" />
          ) : (
            <Search className="w-4 h-4 text-slate-400" />
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            const nextVal = e.target.value;
            hasUserInteracted.current = true;
            // Invalidate previous query's results immediately so Enter never jumps to a stale result
            if (nextVal.trim() !== resultsQueryRef.current) {
              resultsQueryRef.current = '';
              setResults([]);
            }
            setQuery(nextVal);
            setSelectedIndex(-1);
          }}
          onFocus={() => {
            const trimmed = query.trim();
            if (trimmed) {
              hasUserInteracted.current = true;
              setIsOpen(true);
              if (resultsQueryRef.current !== trimmed) {
                executeSearch(trimmed, true);
              }
            }
          }}
          onKeyDown={handleKeyDown}
          autoFocus={autoFocus}
          placeholder={placeholder}
          className={`min-w-0 flex-1 bg-transparent border-0 focus:outline-none focus:ring-0 text-slate-900 placeholder:text-slate-400 text-sm font-normal ${
            isLarge ? 'py-3 px-3' : 'py-2 px-2.5'
          }`}
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              cancelPendingSearch();
              resultsQueryRef.current = '';
              setQuery('');
              setResults([]);
              setSelectedIndex(-1);
              setIsOpen(false);
              setIsLoading(false);
              inputRef.current?.focus();
            }}
            className="p-1 mr-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Minimalist shadcn kbd with tactile Ctrl + K animation */}
        <button
          type="button"
          tabIndex={-1}
          aria-label="Focus search (Ctrl + K)"
          onClick={() => {
            triggerComboAnimation();
            inputRef.current?.focus();
            inputRef.current?.select();
          }}
          className="pr-3 hidden sm:flex items-center gap-1 shrink-0 select-none cursor-pointer focus:outline-none"
        >
          <kbd
            className={`kbd-shortcut-key inline-flex h-5 items-center justify-center rounded px-1.5 font-mono text-[10px] font-medium whitespace-nowrap leading-none ${
              comboActive ? 'is-triggered' : ctrlPressed ? 'is-pressed' : ''
            }`}
          >
            Ctrl
          </kbd>
          <span
            className={`kbd-shortcut-plus text-[10px] font-mono leading-none ${
              comboActive ? 'is-triggered' : ''
            }`}
          >
            +
          </span>
          <kbd
            className={`kbd-shortcut-key inline-flex h-5 w-5 items-center justify-center rounded font-mono text-[10px] font-medium whitespace-nowrap leading-none ${
              comboActive
                ? 'is-triggered is-triggered-delay'
                : kPressed
                  ? 'is-pressed'
                  : ''
            }`}
          >
            K
          </kbd>
        </button>
      </div>

      {/* shadcn-style Command Results Dropdown */}
      {isOpen && query.trim() && (
        <div
          className={`absolute top-full mt-1.5 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-50 p-1.5 animate-in fade-in zoom-in-95 duration-100 ${
            isLarge
              ? 'left-0 right-0'
              : 'left-0 right-0 sm:left-auto sm:right-0 sm:w-[440px] max-w-[calc(100vw-2rem)]'
          }`}
        >
          {/* Filter Pills */}
          <div className="flex items-center gap-1 p-1 bg-slate-50/70 rounded-lg border border-slate-100 mb-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'employee', label: 'Staff' },
                { id: 'asset', label: 'Asset Tags' },
                { id: 'serial', label: 'Serials' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveFilter(tab.id);
                  setSelectedIndex(0);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-all ${
                  activeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80 font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Results list */}
          <div className="max-h-80 overflow-y-auto space-y-0.5">
            {isLoading && filteredResults.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" />
                <span>Searching database...</span>
              </div>
            ) : filteredResults.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-xs">
                No matches found for &quot;{query}&quot;
              </div>
            ) : (
              filteredResults.map((item, index) => {
                const isSelected = selectedIndex === index;
                const cleanSubtitle = getCleanSubtitle(item);
                return (
                  <button
                    key={`${item.type}-${item.id}`}
                    type="button"
                    onClick={() => handleSelect(item)}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 transition-colors ${
                      isSelected
                        ? 'bg-slate-100 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                      {getItemIcon(item.type)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-slate-900 text-xs truncate">
                          {item.title}
                        </span>
                        {item.status && (
                          <span
                            title={item.status}
                            aria-label={item.status}
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              item.status === 'Active' ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                        )}
                      </div>

                      {cleanSubtitle && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {cleanSubtitle}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5 pl-1">
                      {getTypeBadge(item.type)}
                      <CornerDownLeft
                        className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-opacity ${
                          isSelected ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer Action */}
          <div className="mt-1.5 pt-1.5 px-2.5 pb-0.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
            <span>{filteredResults.length} match{filteredResults.length === 1 ? '' : 'es'}</span>
            <span className="inline-flex items-center gap-1.5">
              <span>Press</span>
              <kbd className="px-1.5 py-0.5 text-[9px] font-mono bg-slate-100 border border-slate-200 rounded text-slate-700 font-semibold shadow-2xs">Enter ↵</kbd>
              <span>to open</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
