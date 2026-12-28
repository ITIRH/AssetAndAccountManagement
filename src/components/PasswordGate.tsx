'use client';

import React, { useState, useEffect } from 'react';
import { Lock, KeyRound, ShieldAlert } from 'lucide-react';

declare global {
  interface Window {
    __IRH_APP_MOUNTED__?: boolean;
  }
}

export default function PasswordGate({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);

  const CORRECT_PASSWORD = 'ITTools';

  useEffect(() => {
    window.__IRH_APP_MOUNTED__ = true;
    try {
      const isAuth = localStorage.getItem('passwordAuthenticated') === 'true';
      setAuthenticated(isAuth);
    } catch {
      setAuthenticated(false);
    }
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password === CORRECT_PASSWORD) {
      try {
        localStorage.setItem('passwordAuthenticated', 'true');
      } catch {
        // Continue even if storage is unavailable
      }
      setAuthenticated(true);
      setError(false);
    } else {
      setError(true);
    }
  };

  // Avoid flash of content while checking localStorage
  if (authenticated === null) {
    return (
      <div
        id="irh-gate-spinner"
        className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50"
      >
        <div className="w-6 h-6 border-2 border-[#006EB5] border-t-transparent rounded-full animate-spin"></div>
        <button
          id="irh-gate-reload"
          type="button"
          onClick={() => window.location.reload()}
          style={{ display: 'none' }}
          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#006EB5] hover:bg-[#005590] rounded-lg shadow-xs transition-colors"
        >
          Taking longer than expected — Reload
        </button>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-100/60 p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200/80 p-8 text-center animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 bg-sky-50 text-[#006EB5] rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-sm border border-sky-100">
            <Lock className="w-8 h-8" />
          </div>

          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">UNDP IRH IT</h2>
          <p className="text-sm text-slate-500 mt-1 mb-6">
            Enter password to continue
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <KeyRound className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(false);
                }}
                placeholder="Password"
                className={`w-full pl-11 pr-4 py-3 rounded-xl border text-sm font-medium focus:outline-none transition-all ${
                  error
                    ? 'border-rose-400 bg-rose-50/30 text-rose-900 focus:ring-2 focus:ring-rose-200'
                    : 'border-slate-300 focus:border-[#006EB5] focus:ring-2 focus:ring-sky-100'
                }`}
                autoFocus
              />
            </div>

            {error && (
              <div className="flex items-center space-x-1.5 text-xs text-rose-600 font-medium justify-center">
                <ShieldAlert className="w-4 h-4" />
                <span>Incorrect password.</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 px-4 bg-[#006EB5] hover:bg-[#005590] text-white text-sm font-semibold rounded-xl shadow-sm hover:shadow transition-all"
            >
              Sign In
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
