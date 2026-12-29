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
  signedInUser?: {
    name: string | null;
    email: string | null;
  } | null;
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
  detectedName: string | null;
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
      detectedName: null,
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

async function extractIdentityFromPage(
  page: Page | null
): Promise<{ name: string | null; email: string | null }> {
  if (!page || page.isClosed()) return { name: null, email: null };
  try {
    return await page.evaluate(async () => {
      const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
      const clean = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim();
      let email: string | null = null;
      let name: string | null = null;

      // 0. If on APAMA host, check APAMA header table & Azure EasyAuth /.auth/me
      if (window.location.hostname.toLowerCase().includes('apama')) {
        // APAMA top banner table: ["", "", "APAMA UNDP Account Provisioning and Management Application", "Fatih Yavuz"]
        const rows = [...document.querySelectorAll<HTMLTableRowElement>('table tr')];
        for (const tr of rows) {
          const cells = [...tr.cells].map((c) => clean(c.textContent));
          if (cells.some((c) => /APAMA\s+UNDP\s+Account\s+Provisioning/i.test(c))) {
            for (let i = cells.length - 1; i >= 0; i--) {
              const txt = cells[i];
              if (!txt || /APAMA|UNDP Account Provisioning/i.test(txt)) continue;
              name = txt;
              const m = txt.match(emailRe);
              if (m && !email) email = m[0].toLowerCase();
              break;
            }
            if (name) break;
          }
        }

        try {
          const resp = await fetch('/.auth/me', { credentials: 'include' });
          if (resp.ok) {
            const data = await resp.json();
            const first = Array.isArray(data) ? data[0] : data;
            if (typeof first?.user_id === 'string' && emailRe.test(first.user_id)) {
              email = first.user_id.trim().toLowerCase();
            }
            const claims = Array.isArray(first?.user_claims) ? first.user_claims : [];
            const findClaim = (names: string[]) => {
              for (const target of names) {
                const hit = claims.find((c: { typ?: string; val?: string }) => {
                  const t = String(c?.typ || '').toLowerCase();
                  return t === target || t.endsWith(`/${target}`);
                });
                if (typeof hit?.val === 'string' && hit.val.trim()) {
                  return hit.val.trim();
                }
              }
              return null;
            };
            const cEmail = findClaim(['emailaddress', 'preferred_username', 'upn', 'unique_name', 'email']);
            const cGiven = findClaim(['givenname', 'given_name']);
            const cSurname = findClaim(['surname', 'family_name']);
            const cFullName = findClaim(['name', 'displayname']);
            const combinedName = [cGiven, cSurname].filter(Boolean).join(' ').trim();
            if (!email && cEmail && emailRe.test(cEmail)) {
              email = cEmail.toLowerCase();
            }
            if (!name) {
              name = combinedName || cFullName || null;
            }
          }
        } catch {
          // /.auth/me may be disabled; ignore
        }
      }

      // 1. Microsoft login email input or displayed identity banner
      if (!email) {
        const input = document.querySelector('input[name="loginfmt"], input[type="email"]') as HTMLInputElement | null;
        if (input?.value && emailRe.test(input.value)) {
          email = input.value.trim().toLowerCase();
        }
      }
      if (!email) {
        const displayName = document.querySelector('#displayName')?.textContent || '';
        const dm = displayName.match(emailRe);
        if (dm) email = dm[0].toLowerCase();
      }
      // 2. Microsoft "Pick an account" tile marked "Signed in"
      if (!email) {
        const tiles = [...document.querySelectorAll('[data-test-id], .table[role="button"], .tile')];
        for (const el of tiles) {
          const txt = clean(el.textContent);
          if (/signed in/i.test(txt)) {
            const m = txt.match(emailRe);
            if (m) {
              email = m[0].toLowerCase();
              break;
            }
          }
        }
      }
      // 3. APAMA page header/navbar user email if visible
      if (!email) {
        const header = document.querySelector('header, nav, .navbar, #LoginName, [id*="User"], [id*="Login"]');
        const hm = (header?.textContent || '').match(emailRe);
        if (hm) email = hm[0].toLowerCase();
      }
      return { name, email };
    });
  } catch {
    return { name: null, email: null };
  }
}

function finishAuthenticatedSession(s: LoginSessionState): Promise<void> {
  if (s.finishingPromise) return s.finishingPromise;
  s.finishingPromise = (async () => {
    try {
      // Allow APAMA page & EasyAuth session cookies to finish writing into persistent profile
      await s.page?.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
      const identity = await extractIdentityFromPage(s.page);
      if (identity.email) s.detectedEmail = identity.email;
      if (identity.name) s.detectedName = identity.name;

      const configPatch: Record<string, unknown> = {
        lastStatus: 'idle',
        lastError: null,
      };
      if (s.detectedEmail) {
        configPatch.preferredLoginEmail = s.detectedEmail;
        configPatch.signedInUserEmail = s.detectedEmail;
      }
      if (s.detectedName) {
        configPatch.signedInUserName = s.detectedName;
      }
      writeScheduleConfig(configPatch);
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

const BLOCK_WEBAUTHN_INIT_SCRIPT = () => {
  try {
    if (typeof window.PublicKeyCredential !== 'undefined') {
      Object.defineProperty(
        window.PublicKeyCredential,
        'isUserVerifyingPlatformAuthenticatorAvailable',
        {
          value: () => Promise.resolve(false),
          configurable: true,
        }
      );
      if (typeof window.PublicKeyCredential.isConditionalMediationAvailable === 'function') {
        Object.defineProperty(window.PublicKeyCredential, 'isConditionalMediationAvailable', {
          value: () => Promise.resolve(false),
          configurable: true,
        });
      }
    }
    if (navigator.credentials) {
      const origGet = navigator.credentials.get?.bind(navigator.credentials);
      const origCreate = navigator.credentials.create?.bind(navigator.credentials);
      if (origGet) {
        navigator.credentials.get = ((options?: CredentialRequestOptions) => {
          if (options && 'publicKey' in options && options.publicKey) {
            return Promise.reject(
              new DOMException('Platform passkey disabled for remote sign-in.', 'NotAllowedError')
            );
          }
          return origGet(options);
        }) as typeof navigator.credentials.get;
      }
      if (origCreate) {
        navigator.credentials.create = ((options?: CredentialCreationOptions) => {
          if (options && 'publicKey' in options && options.publicKey) {
            return Promise.reject(
              new DOMException('Platform passkey disabled for remote sign-in.', 'NotAllowedError')
            );
          }
          return origCreate(options);
        }) as typeof navigator.credentials.create;
      }
    }
  } catch {
    // ignore init script errors
  }
};

async function escapeWindowsDefaultAccountScreen(page: Page, switchAccount: boolean): Promise<void> {
  for (let round = 0; round < 5; round++) {
    if (page.isClosed() || isTargetReadyUrl(page.url())) return;

    const action = await page
      .evaluate((forceUseOther) => {
        const clean = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim();
        const bodyText = clean(document.body?.innerText || '');

        // 1. If already on the clean email input screen, we are done!
        const emailInput = document.querySelector<HTMLInputElement>(
          'input[name="loginfmt"]:not([type="hidden"])'
        );
        if (emailInput) {
          const rect = emailInput.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            return 'ready_email';
          }
        }

        // 2. If Microsoft landed on Windows Hello / Passkey verification ("Face, fingerprint, PIN or security key")
        //    or failed passkey screen for the host's default Windows account, click Back (#idBtn_Back).
        if (
          /face,\s*fingerprint,\s*pin|security window|security key|passkey|making sure it|couldn'?t sign you in|sign-in option/i.test(
            bodyText
          )
        ) {
          const backBtn = document.querySelector<HTMLElement>(
            '#idBtn_Back, button.backButton, [aria-label="Back"]'
          );
          if (backBtn) {
            backBtn.click();
            return 'clicked_back';
          }
          const cancelBtn = document.querySelector<HTMLElement>(
            '#idBtn_Cancel, button[data-report-event*="Cancel"]'
          );
          if (cancelBtn) {
            cancelBtn.click();
            return 'clicked_cancel';
          }
        }

        // 3. On "Pick an account": if switching account OR only Windows-connected default account(s) exist
        //    (e.g. service.irh@undp.org "Connected to Windows"), click "Use another account" (#otherTile).
        const otherTile = document.querySelector<HTMLElement>('#otherTile, [data-test-id="otherTile"]');
        if (otherTile) {
          const rect = otherTile.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const tiles = [
              ...document.querySelectorAll<HTMLElement>(
                '#tilesHolder [data-test-id], .table[role="button"], div[data-test-id*="@"]'
              ),
            ].filter((el) => {
              const id = (el.id || '').toLowerCase();
              const testId = (el.getAttribute('data-test-id') || '').toLowerCase();
              if (id === 'othertile' || testId === 'othertile') return false;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            });

            const hasSignedInTile = tiles.some((el) =>
              /\bsigned in\b/i.test(clean(el.innerText || el.textContent))
            );
            const allConnectedOnly =
              tiles.length > 0 &&
              tiles.every(
                (el) =>
                  /connected to windows/i.test(clean(el.innerText || el.textContent)) &&
                  !/\bsigned in\b/i.test(clean(el.innerText || el.textContent))
              );

            if (forceUseOther || (!hasSignedInTile && allConnectedOnly)) {
              otherTile.click();
              return 'clicked_other_account';
            }
          }
        }

        return 'none';
      }, switchAccount)
      .catch(() => 'none');

    if (action === 'ready_email') return;
    if (action === 'clicked_back' || action === 'clicked_cancel' || action === 'clicked_other_account') {
      await page.waitForTimeout(900);
      continue;
    }
    await page.waitForTimeout(500);
  }
}

export async function startApamaWebLoginSession(options?: {
  switchAccount?: boolean;
}): Promise<ApamaWebLoginFrame> {
  const s = getSession();
  const switchAccount = Boolean(options?.switchAccount);

  // If already awaiting login (and not requesting a fresh account switch), just return current frame
  if (!switchAccount && s.status === 'awaiting_login' && s.page && !s.page.isClosed()) {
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
  s.detectedName = null;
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

    const launchArgs: string[] = [
      '--disable-features=WebAuthenticationUseNativeWinApi,msImplicitSignIn,msSeamlessWebToBrowserSignIn,msWebToBrowserSignIn,CloudApAuth',
      '--auth-server-allowlist=_',
    ];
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

    // Block Windows Hello / platform passkey requests before any page script executes
    await context.addInitScript(BLOCK_WEBAUTHN_INIT_SCRIPT);

    const page = context.pages()[0] || (await context.newPage());
    s.context = context;
    s.page = page;

    // Also suppress native OS WebAuthn UI at the Chromium CDP engine level
    try {
      const cdp = await context.newCDPSession(page);
      await cdp.send('WebAuthn.enable', { enableUI: false });
    } catch {
      // Ignore if CDP WebAuthn domain is unavailable
    }

    // Ensure Entra ID shows account selection instead of silently auto-selecting the host's Windows default account
    let injectedPromptOnce = false;
    await page.route('https://login.microsoftonline.com/**/oauth2/**', async (route) => {
      const req = route.request();
      if (
        !injectedPromptOnce &&
        req.isNavigationRequest() &&
        req.frame() === page.mainFrame() &&
        req.url().includes('/authorize')
      ) {
        try {
          const u = new URL(req.url());
          if (!u.searchParams.get('prompt')) {
            u.searchParams.set('prompt', 'select_account');
            injectedPromptOnce = true;
            await route.fulfill({
              status: 302,
              headers: { location: u.toString() },
            });
            return;
          }
        } catch {
          // fall through
        }
      }
      await route.continue();
    });

    if (switchAccount) {
      await context.clearCookies().catch(() => {});
      writeScheduleConfig({
        preferredLoginEmail: null,
        signedInUserName: null,
        signedInUserEmail: null,
        lastStatus: 'auth_required',
        lastError: null,
      });
    }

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

    let currentUrl = page.url();
    s.lastUrl = currentUrl;

    if (isTargetReadyUrl(currentUrl)) {
      await finishAuthenticatedSession(s);
      return getApamaWebLoginFrame();
    }

    // Automatically escape Windows default account (e.g. service.irh) / passkey screen so user gets a clean login form
    await escapeWindowsDefaultAccountScreen(page, switchAccount);
    currentUrl = page.url();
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
      signedInUser:
        s.detectedName || s.detectedEmail
          ? { name: s.detectedName, email: s.detectedEmail }
          : null,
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
      signedInUser:
        s.detectedName || s.detectedEmail
          ? { name: s.detectedName, email: s.detectedEmail }
          : null,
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
        const identity = await extractIdentityFromPage(s.page);
        if (identity.email) {
          s.detectedEmail = identity.email;
          writeScheduleConfig({ preferredLoginEmail: identity.email, signedInUserEmail: identity.email });
        }
        if (identity.name) {
          s.detectedName = identity.name;
          writeScheduleConfig({ signedInUserName: identity.name });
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
