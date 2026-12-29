'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CornerDownLeft,
  Delete,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import type { ApamaWebLoginFrame } from '@/lib/apamaWebLogin';
import { toast } from '@/components/ToastProvider';

interface ApamaWebLoginModalProps {
  open: boolean;
  switchAccount?: boolean;
  onClose: () => void;
  onAuthenticated: (signedInUser?: { name: string | null; email: string | null } | null) => void;
}

export default function ApamaWebLoginModal({
  open,
  switchAccount = false,
  onClose,
  onAuthenticated,
}: ApamaWebLoginModalProps) {
  const [frame, setFrame] = useState<ApamaWebLoginFrame | null>(null);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quickInput, setQuickInput] = useState('');
  const [maskInput, setMaskInput] = useState(false);
  const [clickMarker, setClickMarker] = useState<{ x: number; y: number } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const completedRef = useRef(false);
  const typeBufferRef = useRef('');
  const typeFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAuthRef = useRef(onAuthenticated);
  onAuthRef.current = onAuthenticated;

  const handleFrameUpdate = useCallback((next: ApamaWebLoginFrame) => {
    setFrame(next);
    if (next.status === 'authenticated' && !completedRef.current) {
      completedRef.current = true;
      toast.success('Microsoft SSO sign-in completed. Syncing APAMA now...');
      onAuthRef.current(next.signedInUser ?? null);
    }
  }, []);

  const closeRemoteSession = useCallback(async () => {
    try {
      await fetch('/api/mailboxes/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'close' }),
      });
    } catch {
      // ignore close errors
    }
  }, []);

  // Start headless SSO browser session when modal opens
  useEffect(() => {
    if (!open) {
      completedRef.current = false;
      setFrame(null);
      setQuickInput('');
      return;
    }

    let cancelled = false;
    completedRef.current = false;
    setStarting(true);

    async function start() {
      try {
        const res = await fetch('/api/mailboxes/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'start', switchAccount }),
          cache: 'no-store',
        });
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          toast.error(json?.error || 'Could not start Microsoft SSO login.');
          onClose();
          return;
        }
        handleFrameUpdate(json as ApamaWebLoginFrame);
      } catch {
        if (!cancelled) {
          toast.error('Failed to connect to server login session.');
          onClose();
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    }

    void start();

    return () => {
      cancelled = true;
      if (typeFlushTimerRef.current) {
        clearTimeout(typeFlushTimerRef.current);
        typeFlushTimerRef.current = null;
      }
      typeBufferRef.current = '';
      if (!completedRef.current) {
        void closeRemoteSession();
      }
    };
  }, [open, switchAccount, onClose, handleFrameUpdate, closeRemoteSession]);

  // Poll live screenshots while awaiting Microsoft SSO / MFA
  useEffect(() => {
    if (!open || starting || frame?.status !== 'awaiting_login') return;

    let stopped = false;
    let inFlight = false;

    const tick = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        const res = await fetch('/api/mailboxes/auth', { cache: 'no-store' });
        if (res.ok && !stopped) {
          const json = (await res.json()) as ApamaWebLoginFrame;
          handleFrameUpdate(json);
        }
      } catch {
        // retry on next tick
      } finally {
        inFlight = false;
      }
    };

    const intervalId = setInterval(() => {
      void tick();
    }, 800);

    return () => {
      stopped = true;
      clearInterval(intervalId);
    };
  }, [open, starting, frame?.status, handleFrameUpdate]);

  const sendInput = useCallback(
    async (payload: Record<string, unknown>) => {
      setBusy(true);
      try {
        const res = await fetch('/api/mailboxes/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          cache: 'no-store',
        });
        if (res.ok) {
          const json = (await res.json()) as ApamaWebLoginFrame;
          handleFrameUpdate(json);
        }
      } finally {
        setBusy(false);
      }
    },
    [handleFrameUpdate]
  );

  const flushTypedText = useCallback(() => {
    const text = typeBufferRef.current;
    typeBufferRef.current = '';
    typeFlushTimerRef.current = null;
    if (text) {
      void sendInput({ action: 'type', text });
    }
  }, [sendInput]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const img = e.currentTarget.querySelector('img');
    const rect = (img || e.currentTarget).getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;

    canvasRef.current?.focus();
    setClickMarker({ x: x * 100, y: y * 100 });
    setTimeout(() => setClickMarker(null), 450);

    void sendInput({ action: 'click', x, y });
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (frame?.status !== 'awaiting_login') return;

    if (e.key === 'Escape') {
      e.preventDefault();
      handleManualClose();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      flushTypedText();
      void sendInput({ action: 'key', key: 'Control+a' });
      return;
    }

    const specialKeys = ['Enter', 'Backspace', 'Tab', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (specialKeys.includes(e.key)) {
      e.preventDefault();
      flushTypedText();
      void sendInput({ action: 'key', key: e.key });
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      typeBufferRef.current += e.key;
      if (typeFlushTimerRef.current) clearTimeout(typeFlushTimerRef.current);
      typeFlushTimerRef.current = setTimeout(flushTypedText, 140);
    }
  };

  const handleQuickSend = async (e: React.FormEvent, pressEnter = false) => {
    e.preventDefault();
    const val = quickInput;
    if (!val && !pressEnter) return;
    setQuickInput('');
    if (val) {
      await sendInput({ action: 'type', text: val });
    }
    if (pressEnter) {
      await sendInput({ action: 'key', key: 'Enter' });
    }
  };

  const handleManualClose = () => {
    void closeRemoteSession();
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 print:hidden">
      <div className="w-full max-w-4xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 rounded-lg bg-sky-50 text-[#006EB5] border border-sky-200 shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">
                {switchAccount ? 'Switch APAMA Microsoft Account' : 'APAMA Microsoft SSO Sign-In'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {switchAccount
                  ? 'Previous session cleared. Sign in with the Microsoft account you want to use for APAMA.'
                  : 'Click directly on the screen below and type, or use the input bar. Choose “Stay signed in → Yes”.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleManualClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors shrink-0"
            aria-label="Close sign-in modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Browser Viewport */}
        <div className="p-3 bg-slate-100/80 flex-1 overflow-auto flex items-center justify-center">
          {starting || !frame || frame.status === 'starting' ? (
            <div className="py-24 text-center space-y-2.5 text-slate-500">
              <RefreshCw className="w-6 h-6 animate-spin text-[#006EB5] mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                Opening Microsoft login page...
              </p>
            </div>
          ) : frame.status === 'authenticated' ? (
            <div className="py-24 text-center space-y-2 text-emerald-700">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold">Signed in! Syncing APAMA...</p>
            </div>
          ) : frame.status === 'error' ? (
            <div className="py-20 text-center space-y-2 text-rose-700 max-w-md">
              <p className="text-sm font-bold">Could not load Microsoft login</p>
              <p className="text-xs text-slate-600">{frame.error}</p>
            </div>
          ) : (
            <div
              ref={canvasRef}
              tabIndex={0}
              onClick={handleCanvasClick}
              onKeyDown={handleCanvasKeyDown}
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > 10) {
                  void sendInput({ action: 'scroll', deltaY: e.deltaY });
                }
              }}
              className="relative w-full max-w-[920px] aspect-[1024/680] bg-white rounded-xl border border-slate-300 shadow-sm overflow-hidden cursor-pointer select-none focus:outline-none focus:ring-2 focus:ring-[#006EB5]"
            >
              {frame.screenshot ? (
                <img
                  src={frame.screenshot}
                  alt="Microsoft SSO Login"
                  draggable={false}
                  className="w-full h-full object-contain block"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                  Loading login screen...
                </div>
              )}

              {clickMarker && (
                <span
                  style={{ left: `${clickMarker.x}%`, top: `${clickMarker.y}%` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-[#006EB5] bg-sky-400/25 animate-ping"
                />
              )}

              {busy && (
                <div className="pointer-events-none absolute top-2 right-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-medium flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Sending...</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Quick Type / Control Bar (works great for passwords & mobile) */}
        {frame?.status === 'awaiting_login' && (
          <form
            onSubmit={(e) => void handleQuickSend(e, true)}
            className="px-4 py-2.5 bg-white border-t border-slate-200 flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={maskInput ? 'password' : 'text'}
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder="Click a field above, then type email/password here and press Enter..."
                className="w-full pl-3 pr-9 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#006EB5]"
              />
              <button
                type="button"
                onClick={() => setMaskInput((v) => !v)}
                title={maskInput ? 'Show text' : 'Hide password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {maskInput ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="button"
              disabled={!quickInput}
              onClick={(e) => void handleQuickSend(e, false)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#006EB5] border border-sky-200 text-xs font-semibold disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Type</span>
            </button>

            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#006EB5] hover:bg-[#005590] text-white text-xs font-semibold"
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
              <span>Send &amp; Enter</span>
            </button>

            <button
              type="button"
              onClick={() => void sendInput({ action: 'key', key: 'Backspace' })}
              title="Send Backspace"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold"
            >
              <Delete className="w-3.5 h-3.5" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
