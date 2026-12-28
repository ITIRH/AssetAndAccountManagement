'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  type?: ToastType;
  message: string;
  durationMs?: number;
  action?: ToastAction;
}

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
  durationMs: number;
  action?: ToastAction;
}

type ToastListener = (item: ToastItem) => void;

const listeners = new Set<ToastListener>();

function emitToast(options: ToastOptions) {
  const type = options.type ?? 'info';
  const defaultDuration = type === 'error' || type === 'warning' ? 6000 : 4000;
  const item: ToastItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    message: options.message,
    durationMs: options.durationMs ?? (options.action ? 8000 : defaultDuration),
    action: options.action,
  };
  listeners.forEach((fn) => fn(item));
}

export const toast = {
  show: (options: ToastOptions) => emitToast(options),
  success: (message: string, extra?: Omit<ToastOptions, 'type' | 'message'>) =>
    emitToast({ type: 'success', message, ...extra }),
  error: (message: string, extra?: Omit<ToastOptions, 'type' | 'message'>) =>
    emitToast({ type: 'error', message, ...extra }),
  warning: (message: string, extra?: Omit<ToastOptions, 'type' | 'message'>) =>
    emitToast({ type: 'warning', message, ...extra }),
  info: (message: string, extra?: Omit<ToastOptions, 'type' | 'message'>) =>
    emitToast({ type: 'info', message, ...extra }),
};

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedRef = useRef(false);

  const startTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!pausedRef.current) {
        onDismiss(item.id);
      }
    }, item.durationMs);
  }, [item.durationMs, item.id, onDismiss]);

  useEffect(() => {
    startTimer();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [startTimer]);

  const styles = {
    success: {
      wrapper: 'bg-white border-emerald-200',
      iconBg: 'bg-emerald-50 text-emerald-600',
      actionBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      Icon: CheckCircle2,
    },
    error: {
      wrapper: 'bg-white border-rose-200',
      iconBg: 'bg-rose-50 text-rose-600',
      actionBtn: 'bg-rose-600 hover:bg-rose-700 text-white',
      Icon: AlertCircle,
    },
    warning: {
      wrapper: 'bg-white border-amber-200',
      iconBg: 'bg-amber-50 text-amber-600',
      actionBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
      Icon: AlertTriangle,
    },
    info: {
      wrapper: 'bg-white border-sky-200',
      iconBg: 'bg-sky-50 text-[#006EB5]',
      actionBtn: 'bg-[#006EB5] hover:bg-[#005590] text-white',
      Icon: Info,
    },
  }[item.type];

  const Icon = styles.Icon;

  return (
    <div
      role="status"
      onMouseEnter={() => {
        pausedRef.current = true;
        if (timerRef.current) clearTimeout(timerRef.current);
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
        startTimer();
      }}
      className={`toast-enter pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-lg ${styles.wrapper}`}
    >
      <div className={`p-1 rounded-lg shrink-0 mt-0.5 ${styles.iconBg}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0 text-xs leading-relaxed text-slate-800 font-medium">
        <p className="break-words">{item.message}</p>
        {item.action && (
          <button
            type="button"
            onClick={() => {
              item.action?.onClick();
              onDismiss(item.id);
            }}
            className={`mt-2 inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${styles.actionBtn}`}
          >
            {item.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        aria-label="Dismiss notification"
        className="p-0.5 text-slate-400 hover:text-slate-700 rounded-md shrink-0 transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default function ToastViewport() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const handler: ToastListener = (item) => {
      setToasts((prev) => [...prev.slice(-4), item]);
    };
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-20 right-4 z-50 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none print:hidden"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>
  );
}
