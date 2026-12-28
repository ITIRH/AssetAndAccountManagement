import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  resolveDataRoot,
} from './apamaHistoryCore.mjs';

export type ApamaWebLoginStatus =
  | 'idle'
  | 'starting'
  | 'awaiting_login'
  | 'authenticated'
  | 'error'
  | 'closed';

export interface ApamaWebLoginFrame {
  status: ApamaWebLoginStatus;
  url: string;
  error: string | null;
  width: number;
  height: number;
  screenshot: string | null;
  updatedAt: number;
}

const VIEWPORT_WIDTH = 1024;
const VIEWPORT_HEIGHT = 680;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const TARGET_URL = buildUnitAccountsUrl(DEFAULT_APAMA_UNIT_ID);
const TARGET_HOST = new URL(TARGET_URL).hostname;

interface LoginSessionState {
  status: ApamaWebLoginStatus;
  context: BrowserContext | null;
  page: Page | null;
  error: string | null;
  lastActivityAt: number;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  closing: boolean;
  finishingAuth: boolean;
  lastScreenshot: string | null;
  lastUrl: string;
  inFlightScreenshot: Promise<string | null> | null;
}

const globalForLogin = globalThis as typeof globalThis & {
  __apamaWebLoginSession?: LoginSessionState;
};

function getSession(): LoginSessionState {
  if (!globalForLogin.__apamaWebLoginSession) {
    globalForLogin.__apamaWebLoginSession = {
      status: 'idle',
      context: null,
      page: null,
      error: null,
      lastActivityAt: 0,
      cleanupTimer: null,
      closing: false,
      finishingAuth: false,
      lastScreenshot: null,
      lastUrl: '',
      inFlightScreenshot: null,
    };
  }
  return globalForLogin.__apamaWebLoginSession;
}

function getProfileDir(): string {
  const dataRoot = resolveDataRoot(process.cwd());
  const envProfile = (process.env.APAMA_PROFILE_DIR || '').trim();
  if (envProfile) return path.resolve(envProfile);
  return path.join(/*turbopackIgnore: true*/ dataRoot, process.env.PLAYWRIGHT_PROFILE_DIR_NAME || '.edge-profile');
}

function isTargetReadyUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return u.hostname === TARGET_HOST && !u.pathname.startsWith('/.auth');
  } catch {
    return false;
  }
}

export function isApamaWebLoginActive(): boolean {
  const s = getSession();
  return s.status === 'starting' || s.status === 'awaiting_login';
}

function resetIdleTimer(s: LoginSessionState) {
  s.lastActivityAt = Date.now();
  if (s.cleanupTimer) clearTimeout(s.cleanupTimer);
  s.cleanupTimer = setTimeout(() => {
    void closeApamaWebLoginSession('closed');
  }, IDLE_TIMEOUT_MS);
  if (typeof s.cleanupTimer.unref === 'function') {
    s.cleanupTimer.unref();
  }
}

export async function closeApamaWebLoginSession(
  nextStatus: ApamaWebLoginStatus = 'closed'
): Promise<void> {
  const s = getSession();
  if (s.closing) return;
  s.closing = true;
  if (s.cleanupTimer) {
    clearTimeout(s.cleanupTimer);
    s.cleanupTimer = null;
  }
  const ctx = s.context;
  s.context = null;
  s.page = null;
  s.inFlightScreenshot = null;
  s.finishingAuth = false;
  s.status = nextStatus;

  if (ctx) {
    try {
      await ctx.close();
    } catch {
      // ignore close errors
    }
  }
  s.closing = false;
}

async function finishAuthenticatedSession(s: LoginSessionState) {
  if (s.finishingAuth) return;
  s.finishingAuth = true;
  try {
    // Allow APAMA page & EasyAuth session cookies to finish writing into persistent profile
    await s.page?.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
  } catch {
    // ignore
  }
  await closeApamaWebLoginSession('authenticated');
}

export async function startApamaWebLoginSession(): Promise<ApamaWebLoginFrame> {
  const s = getSession();

  // If already awaiting login, just return current frame
  if (s.status === 'awaiting_login' && s.page && !s.page.isClosed()) {
    resetIdleTimer(s);
    return getApamaWebLoginFrame();
  }

  // Close any previous stale session first
  if (s.context) {
    await closeApamaWebLoginSession('closed');
  }

  s.status = 'starting';
  s.error = null;
  s.lastScreenshot = null;
  s.lastUrl = TARGET_URL;
  s.finishingAuth = false;
  resetIdleTimer(s);

  try {
    const profileDir = getProfileDir();
    fs.mkdirSync(profileDir, { recursive: true });

    const envChannel = process.env.PLAYWRIGHT_CHANNEL;
    const browserChannel =
      envChannel !== undefined
        ? envChannel.trim()
        : process.platform === 'win32'
          ? 'msedge'
          : '';
    const executablePath =
      (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '').trim() || undefined;

    const launchArgs: string[] = [];
    if (process.platform === 'linux') {
      launchArgs.push('--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage');
    }

    // Always headless so NO window ever pops up on the server's desktop!
    const context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      viewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
      ...(browserChannel ? { channel: browserChannel } : {}),
      ...(executablePath ? { executablePath } : {}),
      ...(launchArgs.length > 0 ? { args: launchArgs } : {}),
    });

    const page = context.pages()[0] || (await context.newPage());
    s.context = context;
    s.page = page;

    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        const currentUrl = page.url();
        s.lastUrl = currentUrl;
        if (isTargetReadyUrl(currentUrl) && s.status === 'awaiting_login') {
          void finishAuthenticatedSession(s);
        }
      }
    });

    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(1200);

    const currentUrl = page.url();
    s.lastUrl = currentUrl;

    if (isTargetReadyUrl(currentUrl)) {
      await finishAuthenticatedSession(s);
      return getApamaWebLoginFrame();
    }

    s.status = 'awaiting_login';
    resetIdleTimer(s);
    return getApamaWebLoginFrame();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to start Microsoft SSO login browser.';
    s.error = msg;
    await closeApamaWebLoginSession('error');
    return {
      status: 'error',
      url: s.lastUrl,
      error: msg,
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      screenshot: null,
      updatedAt: Date.now(),
    };
  }
}

export async function getApamaWebLoginFrame(): Promise<ApamaWebLoginFrame> {
  const s = getSession();

  if (s.status !== 'awaiting_login' || !s.page || s.page.isClosed()) {
    return {
      status: s.status,
      url: s.lastUrl,
      error: s.error,
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      screenshot: s.lastScreenshot,
      updatedAt: Date.now(),
    };
  }

  resetIdleTimer(s);
  const currentUrl = s.page.url();
  s.lastUrl = currentUrl;

  if (isTargetReadyUrl(currentUrl)) {
    void finishAuthenticatedSession(s);
    return {
      status: 'authenticated',
      url: currentUrl,
      error: null,
      width: VIEWPORT_WIDTH,
      height: VIEWPORT_HEIGHT,
      screenshot: s.lastScreenshot,
      updatedAt: Date.now(),
    };
  }

  try {
    if (!s.inFlightScreenshot) {
      s.inFlightScreenshot = s.page
        .screenshot({ type: 'jpeg', quality: 75 })
        .then((buf) => `data:image/jpeg;base64,${buf.toString('base64')}`)
        .catch(() => s.lastScreenshot)
        .finally(() => {
          s.inFlightScreenshot = null;
        });
    }
    const shot = await s.inFlightScreenshot;
    if (shot) s.lastScreenshot = shot;
  } catch {
    // Keep last screenshot on transient navigation frames
  }

  return {
    status: s.status,
    url: s.lastUrl,
    error: s.error,
    width: VIEWPORT_WIDTH,
    height: VIEWPORT_HEIGHT,
    screenshot: s.lastScreenshot,
    updatedAt: Date.now(),
  };
}

export async function sendApamaWebLoginInput(payload: {
  action: 'click' | 'type' | 'key' | 'scroll';
  x?: number;
  y?: number;
  text?: string;
  key?: string;
  deltaY?: number;
}): Promise<ApamaWebLoginFrame> {
  const s = getSession();
  if (s.status !== 'awaiting_login' || !s.page || s.page.isClosed()) {
    return getApamaWebLoginFrame();
  }

  resetIdleTimer(s);

  try {
    if (payload.action === 'click' && typeof payload.x === 'number' && typeof payload.y === 'number') {
      const px = Math.max(0, Math.min(VIEWPORT_WIDTH - 1, Math.round(payload.x * VIEWPORT_WIDTH)));
      const py = Math.max(0, Math.min(VIEWPORT_HEIGHT - 1, Math.round(payload.y * VIEWPORT_HEIGHT)));
      await s.page.mouse.click(px, py);
      await s.page.waitForTimeout(250);
    } else if (payload.action === 'type' && typeof payload.text === 'string' && payload.text.length > 0) {
      await s.page.keyboard.insertText(payload.text);
      await s.page.waitForTimeout(150);
    } else if (payload.action === 'key' && typeof payload.key === 'string' && payload.key.trim()) {
      await s.page.keyboard.press(payload.key.trim());
      await s.page.waitForTimeout(250);
    } else if (payload.action === 'scroll' && typeof payload.deltaY === 'number') {
      await s.page.mouse.wheel(0, Math.max(-600, Math.min(600, payload.deltaY)));
      await s.page.waitForTimeout(150);
    }

    const currentUrl = s.page.url();
    s.lastUrl = currentUrl;
    if (isTargetReadyUrl(currentUrl)) {
      await finishAuthenticatedSession(s);
    }
  } catch (err) {
    // Navigation mid-input can throw harmlessly; ignore if page is still alive
    if (s.page?.isClosed()) {
      s.error = err instanceof Error ? err.message : 'Login browser closed unexpectedly.';
      s.status = 'error';
    }
  }

  return getApamaWebLoginFrame();
}
