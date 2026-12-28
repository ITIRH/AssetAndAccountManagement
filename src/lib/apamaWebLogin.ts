import fs from 'node:fs';
import path from 'node:path';
import { chromium, type BrowserContext, type Page } from 'playwright-core';
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  resolveDataRoot,
  writeScheduleConfig,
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
  finishingPromise: Promise<void> | null;
  lastScreenshot: string | null;
  lastUrl: string;
  detectedEmail: string | null;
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
      finishingPromise: null,
      lastScreenshot: null,
      lastUrl: '',
      detectedEmail: null,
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
  return s.status === 'starting' || s.status === 'awaiting_login' || s.finishingPromise !== null;
}

export async function waitForApamaWebLoginToFinish(): Promise<void> {
  const s = getSession();
  if (s.finishingPromise) {
    await s.finishingPromise;
  }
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

async function extractEmailFromPage(page: Page | null): Promise<string | null> {
  if (!page || page.isClosed()) return null;
  try {
    return await page.evaluate(() => {
      const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
      // 1. Microsoft login email input or displayed identity banner
      const input = document.querySelector('input[name="loginfmt"], input[type="email"]') as HTMLInputElement | null;
      if (input?.value && emailRe.test(input.value)) {
        return input.value.trim().toLowerCase();
      }
      const displayName = document.querySelector('#displayName')?.textContent || '';
      const dm = displayName.match(emailRe);
      if (dm) return dm[0].toLowerCase();
      // 2. Microsoft "Pick an account" tile marked "Signed in"
      const tiles = [...document.querySelectorAll('[data-test-id], .table[role="button"], .tile')];
      for (const el of tiles) {
        const txt = (el.textContent || '').trim();
        if (/signed in/i.test(txt)) {
          const m = txt.match(emailRe);
          if (m) return m[0].toLowerCase();
        }
      }
      // 3. APAMA page header/navbar user email if visible
      const header = document.querySelector('header, nav, .navbar, #LoginName, [id*="User"], [id*="Login"]');
      const hm = (header?.textContent || '').match(emailRe);
      if (hm) return hm[0].toLowerCase();
      return null;
    });
  } catch {
    return null;
  }
}

function finishAuthenticatedSession(s: LoginSessionState): Promise<void> {
  if (s.finishingPromise) return s.finishingPromise;
  s.finishingPromise = (async () => {
    try {
      // Allow APAMA page & EasyAuth session cookies to finish writing into persistent profile
      await s.page?.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
      if (!s.detectedEmail) {
        s.detectedEmail = await extractEmailFromPage(s.page);
      }
      if (s.detectedEmail) {
        writeScheduleConfig({ preferredLoginEmail: s.detectedEmail });
      }
      await new Promise((r) => setTimeout(r, 1000));
    } catch {
      // ignore
    } finally {
      await closeApamaWebLoginSession('authenticated');
      s.finishingPromise = null;
    }
  })();
  return s.finishingPromise;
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
  s.detectedEmail = null;
  s.finishingPromise = null;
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

  if (s.finishingPromise) {
    await s.finishingPromise;
  }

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
    // Wait until browser context is fully closed and profile lock is released
    // BEFORE reporting 'authenticated' to the frontend so immediate sync never collides!
    await finishAuthenticatedSession(s);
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
      // Detect which Microsoft account tile the user clicked (if on "Pick an account")
      try {
        const clickedEmail = await s.page.evaluate(
          ({ cx, cy }) => {
            const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
            const el = document.elementFromPoint(cx, cy);
            if (!el) return null;
            const tile = el.closest('[data-test-id], .table[role="button"], .tile, [role="button"]');
            const testId = tile?.getAttribute('data-test-id') || '';
            const m1 = testId.match(emailRe);
            if (m1) return m1[0].toLowerCase();
            const txt = tile?.textContent || el.textContent || '';
            const m2 = txt.match(emailRe);
            return m2 ? m2[0].toLowerCase() : null;
          },
          { cx: px, cy: py }
        );
        if (clickedEmail) {
          s.detectedEmail = clickedEmail;
          writeScheduleConfig({ preferredLoginEmail: clickedEmail });
        }
      } catch {
        // ignore detection errors
      }
      await s.page.mouse.click(px, py);
      await s.page.waitForTimeout(250);
    } else if (payload.action === 'type' && typeof payload.text === 'string' && payload.text.length > 0) {
      const emailMatch = payload.text.trim().match(/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/);
      if (emailMatch) {
        s.detectedEmail = emailMatch[0].toLowerCase();
        writeScheduleConfig({ preferredLoginEmail: s.detectedEmail });
      }
      await s.page.keyboard.insertText(payload.text);
      await s.page.waitForTimeout(150);
    } else if (payload.action === 'key' && typeof payload.key === 'string' && payload.key.trim()) {
      if (!s.detectedEmail) {
        const found = await extractEmailFromPage(s.page);
        if (found) {
          s.detectedEmail = found;
          writeScheduleConfig({ preferredLoginEmail: found });
        }
      }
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
