import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  getLocalDateKey,
  parseRawUnitAccountsPayload,
  readScheduleConfig,
  recordApamaSnapshotFromDataset,
  resolveDataRoot,
  writeScheduleConfig,
} from "../src/lib/apamaHistoryCore.mjs";

const DEFAULT_MAILBOX_COUNT_URL =
  "https://apama.undp.org/wf/MailboxCountDetails?un=CO/RSCTR";
const DEFAULT_UNIT_ACCOUNTS_URL = buildUnitAccountsUrl(DEFAULT_APAMA_UNIT_ID);

const args = process.argv.slice(2);
const wantHeadless = args.includes("--headless");
const noFallback = args.includes("--no-fallback");
const noHistory = args.includes("--no-history");
const triggerArg = args.find((a) => a.startsWith("--trigger="));
const trigger = triggerArg ? triggerArg.slice("--trigger=".length) : "script";
const modeArg = args.find((a) => a.startsWith("--mode="));
const explicitMode = modeArg ? modeArg.slice("--mode=".length) : "";
const rawUrlArg = args.find((a) => !a.startsWith("--"));

const isUnitAccountsMode =
  explicitMode === "unit-accounts" ||
  (!explicitMode && Boolean(rawUrlArg && /UnitAccountsGroups/i.test(rawUrlArg)));

const targetUrl =
  rawUrlArg ||
  (isUnitAccountsMode ? DEFAULT_UNIT_ACCOUNTS_URL : DEFAULT_MAILBOX_COUNT_URL);
const targetHost = new URL(targetUrl).hostname;

const projectRoot = process.cwd();
const dataRoot = resolveDataRoot(projectRoot);
fs.mkdirSync(dataRoot, { recursive: true });

const profileDir = (process.env.APAMA_PROFILE_DIR || "").trim()
  ? path.resolve(process.env.APAMA_PROFILE_DIR.trim())
  : path.join(dataRoot, process.env.PLAYWRIGHT_PROFILE_DIR_NAME || ".edge-profile");
const outJsonPath = path.join(
  dataRoot,
  isUnitAccountsMode ? "apama-unit-accounts.json" : "apama-mailbox-details.json"
);
const outCsvPath = path.join(
  dataRoot,
  isUnitAccountsMode ? "apama-unit-accounts.csv" : "apama-mailbox-details.csv"
);

function emitProgress(step, percent, message, detail = "") {
  const safeMsg = String(message || "").replace(/[\r\n|]+/g, " ").trim();
  const safeDetail = String(detail || "").replace(/[\r\n|]+/g, " ").trim();
  console.log(`[PROGRESS] ${step}|${percent}|${safeMsg}|${safeDetail}`);
}

function escapeCsvCell(val) {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function isTargetReadyUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.hostname === targetHost && !u.pathname.startsWith("/.auth");
  } catch {
    return false;
  }
}

function getPreferredLoginEmail() {
  const fromEnv = (process.env.APAMA_LOGIN_EMAIL || "").trim().toLowerCase();
  if (fromEnv) return fromEnv;
  try {
    const cfg = readScheduleConfig(projectRoot);
    if (cfg?.preferredLoginEmail) {
      return String(cfg.preferredLoginEmail).trim().toLowerCase();
    }
  } catch {
    // ignore config read error
  }
  return "";
}

async function tryAutoPickMicrosoftAccount(page) {
  const preferredEmail = getPreferredLoginEmail();

  // Give Microsoft's account picker / KMSI screen up to a few seconds to render
  for (let round = 0; round < 6; round++) {
    if (isTargetReadyUrl(page.url())) return { picked: true, email: preferredEmail || null };

    const result = await page
      .evaluate((wantedEmail) => {
        const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
        const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

        // 1. If "Stay signed in?" (KMSI) screen is showing, check "Don't show again" and click Yes
        const kmsiHeading = clean(document.body?.innerText || "");
        if (/stay signed in\?/i.test(kmsiHeading)) {
          const checkbox = document.querySelector("#KmsiCheckboxField");
          if (checkbox && checkbox instanceof HTMLInputElement && !checkbox.checked) {
            checkbox.click();
          }
          const yesBtn = document.querySelector("#idSIButton9");
          if (yesBtn && yesBtn instanceof HTMLElement) {
            yesBtn.click();
            return { action: "kmsi_yes", email: null };
          }
        }

        // 2. If "Pick an account" screen is showing, find account tiles
        const candidates = [];
        const nodes = [
          ...document.querySelectorAll(
            '#tilesHolder [data-test-id], .table[role="button"], div[data-test-id*="@"], .tile[role="listitem"]'
          ),
        ];

        const seen = new Set();
        for (const node of nodes) {
          if (!(node instanceof HTMLElement)) continue;
          const id = (node.id || "").toLowerCase();
          const testId = (node.getAttribute("data-test-id") || "").trim();
          if (id === "othertile" || testId.toLowerCase() === "othertile") continue;

          const txt = clean(node.innerText || node.textContent || "");
          if (/use another account/i.test(txt)) continue;

          const m = (testId + " " + txt).match(emailRe);
          if (!m) continue;
          const email = m[0].toLowerCase();
          if (seen.has(email)) continue;
          seen.add(email);

          const rect = node.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;

          const clickTarget =
            node.querySelector('[role="button"]') ||
            node.closest('[role="button"]') ||
            node;

          candidates.push({
            email,
            isSignedIn: /\bsigned in\b/i.test(txt),
            isConnectedOnly: /connected to windows/i.test(txt) && !/\bsigned in\b/i.test(txt),
            el: clickTarget,
          });
        }

        if (candidates.length === 0) {
          return { action: "none", email: null };
        }

        // Priority 1: Exact preferredLoginEmail (saved from previous sign-in or APAMA_LOGIN_EMAIL)
        let chosen = wantedEmail
          ? candidates.find((c) => c.email === wantedEmail)
          : null;

        // Priority 2: Tile explicitly marked "Signed in" (avoids "Connected to Windows" service accounts)
        if (!chosen) {
          chosen = candidates.find((c) => c.isSignedIn);
        }

        // Priority 3: If only 1 non-service account tile exists (never auto-pick "Connected to Windows" machine default account), click it
        if (!chosen && candidates.length === 1 && !candidates[0].isConnectedOnly) {
          chosen = candidates[0];
        }

        if (chosen && chosen.el instanceof HTMLElement) {
          chosen.el.click();
          return { action: "picked_account", email: chosen.email };
        }

        return { action: "none", email: null };
      }, preferredEmail)
      .catch(() => ({ action: "none", email: null }));

    if (result.action === "picked_account") {
      console.log(`[SSO] "Pick an account" ekraninda otomatik secildi: ${result.email}`);
      emitProgress("sso", 48, "Authenticating with Microsoft SSO...", `Account: ${result.email}`);
      if (result.email && result.email !== preferredEmail) {
        try {
          writeScheduleConfig(
            { preferredLoginEmail: result.email, signedInUserEmail: result.email },
            projectRoot
          );
        } catch {
          // ignore
        }
      }
      await page.waitForTimeout(2000);
      // After picking an account, KMSI ("Stay signed in?") might appear next — keep looping!
      continue;
    }

    if (result.action === "kmsi_yes") {
      console.log('[SSO] "Stay signed in?" otomatik onaylandi.');
      emitProgress("sso", 54, "Confirming Microsoft session...", 'Approved "Stay signed in" prompt');
      await page.waitForTimeout(2000);
      continue;
    }

    await page.waitForTimeout(1000);
  }

  return { picked: isTargetReadyUrl(page.url()), email: preferredEmail || null };
}

function cleanStaleChromiumLocks(dir) {
  for (const lockName of ["SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    const p = path.join(dir, lockName);
    try {
      // lstatSync detects dangling symlinks (Chromium SingletonLock on Linux is a symlink)
      fs.lstatSync(p);
      fs.unlinkSync(p);
    } catch {
      // Either doesn't exist or actively locked by a live browser on Windows
    }
  }
}

async function scrapeWithMode(headless) {
  fs.mkdirSync(profileDir, { recursive: true });
  cleanStaleChromiumLocks(profileDir);

  const envChannel = process.env.PLAYWRIGHT_CHANNEL;
  const browserChannel =
    envChannel !== undefined
      ? envChannel.trim()
      : process.platform === "win32"
        ? "msedge"
        : "";
  const executablePath = (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "").trim() || undefined;
  const browserLabel = browserChannel || (executablePath ? "Chromium" : "Playwright Chromium");

  console.log(
    `[1/4] ${browserLabel} baslatiliyor (${headless ? "headless" : "gorunur"}, profil: ${profileDir})...`
  );
  emitProgress("launch", 12, "Starting secure browser session...", `Using ${browserLabel}`);

  const launchArgs = [
    "--disable-features=WebAuthenticationUseNativeWinApi,msImplicitSignIn,msSeamlessWebToBrowserSignIn,msWebToBrowserSignIn,CloudApAuth",
    "--auth-server-allowlist=_",
  ];
  if (process.platform === "linux") {
    launchArgs.push("--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage");
    if (!headless) {
      launchArgs.push("--window-size=1280,800", "--window-position=0,0");
    }
  }

  const launchOptions = {
    headless,
    viewport: headless ? { width: 1440, height: 900 } : null,
    ...(browserChannel ? { channel: browserChannel } : {}),
    ...(executablePath ? { executablePath } : {}),
    ...(launchArgs.length > 0 ? { args: launchArgs } : {}),
  };

  const context = await chromium.launchPersistentContext(profileDir, launchOptions);

  // Prevent headless background checks from ever triggering Windows Hello / native passkey popups on the server
  await context.addInitScript(() => {
    try {
      if (typeof window.PublicKeyCredential !== "undefined") {
        Object.defineProperty(
          window.PublicKeyCredential,
          "isUserVerifyingPlatformAuthenticatorAvailable",
          { value: () => Promise.resolve(false), configurable: true }
        );
        if (typeof window.PublicKeyCredential.isConditionalMediationAvailable === "function") {
          Object.defineProperty(window.PublicKeyCredential, "isConditionalMediationAvailable", {
            value: () => Promise.resolve(false),
            configurable: true,
          });
        }
      }
      if (navigator.credentials) {
        const origGet = navigator.credentials.get?.bind(navigator.credentials);
        if (origGet) {
          navigator.credentials.get = (options) => {
            if (options && options.publicKey) {
              return Promise.reject(
                new DOMException("Platform passkey disabled in background sync.", "NotAllowedError")
              );
            }
            return origGet(options);
          };
        }
      }
    } catch {
      // ignore
    }
  });

  try {
    const page = context.pages()[0] || (await context.newPage());
    try {
      const cdp = await context.newCDPSession(page);
      await cdp.send("WebAuthn.enable", { enableUI: false });
    } catch {
      // ignore if CDP WebAuthn is unavailable
    }
    console.log(`[2/4] Adrese gidiliyor: ${targetUrl}`);
    emitProgress("navigate", 26, "Connecting to UNDP APAMA...", targetUrl);
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });

    if (!isTargetReadyUrl(page.url())) {
      if (headless) {
        emitProgress("sso", 40, "Verifying Microsoft SSO session...", "Checking saved credentials");
        // Automatically click the signed-in account on Microsoft "Pick an account" / "Stay signed in?" screens
        await tryAutoPickMicrosoftAccount(page);
        if (!isTargetReadyUrl(page.url())) {
          emitProgress("sso", 56, "Waiting for APAMA redirect...", "Completing SSO handshake");
          try {
            await page.waitForURL((u) => isTargetReadyUrl(u.toString()), {
              timeout: 15_000,
            });
          } catch {
            // Check one last time in case KMSI appeared after redirect
            await tryAutoPickMicrosoftAccount(page);
            if (!isTargetReadyUrl(page.url())) {
              return { needsInteractiveLogin: true };
            }
          }
        }
      } else {
        console.log(
          "[!] Microsoft girisi gerekiyor. Lutfen acilan Edge penceresinde oturum acin (5 dk sure)..."
        );
        await page.waitForURL((u) => isTargetReadyUrl(u.toString()), {
          timeout: 300_000,
        });
        console.log("[✓] Giris basarili, hedef sayfaya yonlendirildi:", page.url());
      }
    } else {
      emitProgress("sso", 50, "Microsoft SSO session verified", "Already signed in to APAMA");
    }

    emitProgress("loading_table", 66, "Loading live account directory...", "Waiting for APAMA table data");
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});

    // Handle delayed client-side redirect to Microsoft SSO after initial domcontentloaded
    if (!isTargetReadyUrl(page.url())) {
      if (headless) {
        emitProgress("sso", 52, "Verifying Microsoft SSO session...", "Completing redirected SSO sign-in");
        await tryAutoPickMicrosoftAccount(page);
        if (!isTargetReadyUrl(page.url())) {
          try {
            await page.waitForURL((u) => isTargetReadyUrl(u.toString()), { timeout: 15_000 });
          } catch {
            await tryAutoPickMicrosoftAccount(page);
            if (!isTargetReadyUrl(page.url())) {
              return { needsInteractiveLogin: true };
            }
          }
        }
        await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
      }
    }

    const primarySelector = isUnitAccountsMode
      ? "#MainContent_gridUnitAccounts, table"
      : "#MainContent_gridMbCount, table";
    await page.waitForSelector(primarySelector, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1000);

    console.log("[3/4] Tablo verileri ayiklaniyor...");
    emitProgress("extracting", 80, "Extracting mailbox accounts...", "Reading all records from APAMA");
    const result = await page.evaluate(async () => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
      const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

      let signedInName = null;
      let signedInEmail = null;
      try {
        const resp = await fetch("/.auth/me", { credentials: "include" });
        if (resp.ok) {
          const authData = await resp.json();
          const first = Array.isArray(authData) ? authData[0] : authData;
          if (typeof first?.user_id === "string" && emailRe.test(first.user_id)) {
            signedInEmail = first.user_id.trim().toLowerCase();
          }
          const claims = Array.isArray(first?.user_claims) ? first.user_claims : [];
          const findClaim = (names) => {
            for (const target of names) {
              const hit = claims.find((c) => {
                const t = String(c?.typ || "").toLowerCase();
                return t === target || t.endsWith("/" + target);
              });
              if (typeof hit?.val === "string" && hit.val.trim()) {
                return hit.val.trim();
              }
            }
            return null;
          };
          const cEmail = findClaim(["emailaddress", "preferred_username", "upn", "unique_name", "email"]);
          const cGiven = findClaim(["givenname", "given_name"]);
          const cSurname = findClaim(["surname", "family_name"]);
          const cFullName = findClaim(["name", "displayname"]);
          const combinedName = [cGiven, cSurname].filter(Boolean).join(" ").trim();
          if (!signedInEmail && cEmail && emailRe.test(cEmail)) {
            signedInEmail = cEmail.toLowerCase();
          }
          signedInName = combinedName || cFullName || null;
        }
      } catch {
        // Ignore if /.auth/me is unavailable
      }

      const dtTables = new Map();
      try {
        const jq = window.jQuery || window.$;
        if (jq && jq.fn && jq.fn.dataTable) {
          const allDt = jq.fn.dataTable.tables({ api: true });
          const count = allDt.length || 0;
          for (let i = 0; i < count; i++) {
            const api = jq(allDt.table(i).node()).DataTable();
            const node = api.table().node();
            const nodes = api.rows({ search: "none" }).nodes().toArray();
            dtTables.set(node, nodes);
          }
        }
      } catch {
        // Ignore if DataTables API is not present
      }

      const tables = [...document.querySelectorAll("table")].map((table, idx) => {
        let headers = [];
        const theadRows = table.tHead ? [...table.tHead.rows] : [];
        if (theadRows.length > 0) {
          const headerRow = theadRows[theadRows.length - 1];
          headers = [...headerRow.cells].map((c) => clean(c.innerText || c.textContent));
        }

        let rowElements;
        if (dtTables.has(table)) {
          rowElements = dtTables.get(table);
        } else if (table.tBodies && table.tBodies.length > 0) {
          rowElements = [...table.tBodies].flatMap((tb) => [...tb.rows]);
        } else {
          rowElements = [...table.rows];
        }

        const rawRows = rowElements.map((tr) =>
          [...tr.cells].map((c) => clean(c.innerText || c.textContent))
        );

        if (headers.length === 0 && rawRows.length > 0) {
          const firstRow = rowElements[0];
          if (firstRow && [...firstRow.cells].every((c) => c.tagName === "TH")) {
            headers = rawRows.shift();
          }
        }

        const records =
          headers.length > 0
            ? rawRows.map((cells) => {
                const obj = {};
                headers.forEach((h, i) => {
                  const key = h || `col_${i + 1}`;
                  obj[key] = cells[i] ?? "";
                });
                return obj;
              })
            : rawRows;

        return {
          index: idx,
          id: table.id || null,
          className: table.className || null,
          usedDataTablesAllRows: dtTables.has(table),
          headers,
          rowCount: rawRows.length,
          records,
          rawRows,
        };
      });

      // Also inspect APAMA header table for displayed user name (e.g. "Fatih Yavuz")
      if (!signedInName) {
        for (const t of tables) {
          for (const row of t.rawRows || []) {
            if (!Array.isArray(row) || row.length < 2) continue;
            if (!row.some((c) => /APAMA\s+UNDP\s+Account\s+Provisioning/i.test(String(c || "")))) {
              continue;
            }
            for (let i = row.length - 1; i >= 0; i--) {
              const txt = clean(row[i]);
              if (!txt || /APAMA|UNDP Account Provisioning/i.test(txt)) continue;
              signedInName = txt;
              const m = txt.match(emailRe);
              if (m && !signedInEmail) signedInEmail = m[0].toLowerCase();
              break;
            }
            if (signedInName) break;
          }
          if (signedInName) break;
        }
      }

      return {
        url: window.location.href,
        title: document.title,
        scrapedAt: new Date().toISOString(),
        signedInUser:
          signedInName || signedInEmail
            ? { name: signedInName, email: signedInEmail }
            : null,
        tableCount: tables.length,
        tables,
      };
    });

    return { needsInteractiveLogin: false, result };
  } finally {
    await context.close();
  }
}

async function main() {
  let attempt = await scrapeWithMode(wantHeadless);

  if (attempt.needsInteractiveLogin) {
    if (noFallback) {
      throw new Error("Microsoft SSO interactive login required.");
    }
    console.log(
      "[!] Headless oturum suresi dolmus, gorunur Edge penceresi ile tekrar deneniyor..."
    );
    attempt = await scrapeWithMode(false);
  }

  const { result } = attempt;
  if (!result || result.tableCount === 0) {
    throw new Error("Sayfada tablo verisi bulunamadi.");
  }

  const preferredId = isUnitAccountsMode
    ? "MainContent_gridUnitAccounts"
    : "MainContent_gridMbCount";
  const primary =
    result.tables.find((t) => t.id === preferredId) ||
    [...result.tables].sort((a, b) => b.rowCount - a.rowCount)[0];

  fs.writeFileSync(outJsonPath, JSON.stringify(result, null, 2), "utf8");

  const csvLines = [];
  if (primary.headers.length > 0) {
    csvLines.push(primary.headers.map(escapeCsvCell).join(","));
  }
  for (const row of primary.rawRows) {
    csvLines.push(row.map(escapeCsvCell).join(","));
  }
  fs.writeFileSync(outCsvPath, "\uFEFF" + csvLines.join("\r\n"), "utf8");
  emitProgress("extracting", 88, `Fetched ${primary.rowCount} accounts from APAMA`, "Preparing snapshot comparison");

  if (isUnitAccountsMode && !noHistory) {
    const dataset = parseRawUnitAccountsPayload(result);
    const { snapshot } = recordApamaSnapshotFromDataset(dataset, {
      projectRoot,
      trigger,
      checkedAt: dataset.scrapedAt || new Date().toISOString(),
      forceRecord: true,
    });
    const recordedAt = snapshot.checkedAt;
    const identityPatch = {};
    if (dataset.signedInUser?.name) identityPatch.signedInUserName = dataset.signedInUser.name;
    if (dataset.signedInUser?.email) {
      identityPatch.signedInUserEmail = dataset.signedInUser.email;
      identityPatch.preferredLoginEmail = dataset.signedInUser.email;
    }
    writeScheduleConfig(
      {
        unitId: dataset.unitId,
        unit: dataset.unit,
        ...identityPatch,
        lastAttemptAt: recordedAt,
        lastAttemptDateKey: getLocalDateKey(recordedAt),
        lastSuccessAt: recordedAt,
        lastSuccessDateKey: getLocalDateKey(recordedAt),
        lastStatus: "success",
        lastError: null,
      },
      projectRoot
    );
    console.log(
      `[History] Kaydedildi (${dataset.unit}): +${snapshot.addedCount} eklendi, -${snapshot.removedCount} silindi, ~${snapshot.modifiedCount} degisti.`
    );
  }

  console.log(`[4/4] Tamamlandi! (${primary.rowCount} satir)`);
}

main().catch((err) => {
  console.error("[HATA]", err);
  process.exit(1);
});
