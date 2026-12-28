import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_APAMA_UNIT_ID,
  buildUnitAccountsUrl,
  getLocalDateKey,
  parseRawUnitAccountsPayload,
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

async function scrapeWithMode(headless) {
  fs.mkdirSync(profileDir, { recursive: true });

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

  const launchArgs = [];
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

  try {
    const page = context.pages()[0] || (await context.newPage());
    console.log(`[2/4] Adrese gidiliyor: ${targetUrl}`);
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });

    if (!isTargetReadyUrl(page.url())) {
      if (headless) {
        try {
          await page.waitForURL((u) => isTargetReadyUrl(u.toString()), {
            timeout: 12_000,
          });
        } catch {
          return { needsInteractiveLogin: true };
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
    }

    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    const primarySelector = isUnitAccountsMode
      ? "#MainContent_gridUnitAccounts, table"
      : "#MainContent_gridMbCount, table";
    await page.waitForSelector(primarySelector, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1000);

    console.log("[3/4] Tablo verileri ayiklaniyor...");
    const result = await page.evaluate(() => {
      const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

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

      return {
        url: window.location.href,
        title: document.title,
        scrapedAt: new Date().toISOString(),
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

  if (isUnitAccountsMode && !noHistory) {
    const dataset = parseRawUnitAccountsPayload(result);
    const { snapshot } = recordApamaSnapshotFromDataset(dataset, {
      projectRoot,
      trigger,
      checkedAt: dataset.scrapedAt || new Date().toISOString(),
      forceRecord: true,
    });
    const recordedAt = snapshot.checkedAt;
    writeScheduleConfig(
      {
        unitId: dataset.unitId,
        unit: dataset.unit,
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
