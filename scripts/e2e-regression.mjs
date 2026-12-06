// Static-export Playwright E2E & performance regression suite for TERRA.
// Serves `out/` over a built-in Node HTTP static server (no Next.js Node server).
//
// Usage:
//   npm run test:e2e
//   node scripts/e2e-regression.mjs --compare-tilesize

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright-core";

const ROOT = join(import.meta.dirname, "..");
const OUT_DIR = join(ROOT, "out");
const REPORT_PATH = join(ROOT, "reports", "e2e-latest.json");
const COMPARE_TILESIZE = process.argv.includes("--compare-tilesize");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/geo+json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function findBrowserExecutable() {
  const candidates = [
    process.env.TERRA_BROWSER_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/microsoft-edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      let reqPath = decodeURIComponent(urlObj.pathname);
      if (reqPath === "/") reqPath = "/index.html";

      const safePath = normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
      let filePath = join(rootDir, safePath);

      if (existsSync(filePath) && statSync(filePath).isDirectory()) {
        filePath = join(filePath, "index.html");
      } else if (!existsSync(filePath) && existsSync(`${filePath}.html`)) {
        filePath = `${filePath}.html`;
      }

      if (!existsSync(filePath) || !statSync(filePath).isFile()) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const ext = extname(filePath).toLowerCase();
      const headers = {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      };
      if (reqPath.startsWith("/data/")) {
        headers["Cache-Control"] = "public, max-age=3600, stale-while-revalidate=86400";
      } else if (reqPath === "/maplibre-worker.mjs" || reqPath.startsWith("/flags/")) {
        headers["Cache-Control"] = "public, max-age=31536000, immutable";
      }

      res.writeHead(200, headers);
      res.end(readFileSync(filePath));
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

async function createCleanContext(browser, { blockEsri = true, esriStatus = null } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  if (esriStatus !== null) {
    await page.route("https://server.arcgisonline.com/**", (route) =>
      route.fulfill({ status: esriStatus, contentType: "text/plain", body: "Service Unavailable" }),
    );
  } else if (blockEsri) {
    await page.route("https://server.arcgisonline.com/**", (route) => route.abort("failed"));
  }

  return { context, page, pageErrors };
}

async function waitForGlobeReady(page) {
  await page.waitForSelector('.earth-scene[data-earth-status="ready"]', { timeout: 25_000 });
}

async function runCase(name, fn) {
  const started = Date.now();
  try {
    const details = await fn();
    const durationMs = Date.now() - started;
    console.log(`  PASS [${name}] (${durationMs}ms)`);
    return { name, passed: true, durationMs, details };
  } catch (err) {
    const durationMs = Date.now() - started;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`  FAIL [${name}] (${durationMs}ms): ${message}`);
    return { name, passed: false, durationMs, error: message };
  }
}

async function main() {
  if (!existsSync(join(OUT_DIR, "index.html"))) {
    console.error(`Missing static export at ${OUT_DIR}. Run "npm run build" first.`);
    process.exit(1);
  }

  const executablePath = findBrowserExecutable();
  console.log(`Launching headless browser: ${executablePath ?? "bundled chromium"}`);

  const { server, baseUrl } = await startStaticServer(OUT_DIR);
  console.log(`Static export server listening on ${baseUrl} (root: out/)`);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--enable-webgl", "--ignore-gpu-blocklist", "--no-sandbox"],
  });

  const results = [];

  try {
    // 1. Cold start ready: globe ready, maplibre-worker 200, lighting canvas present, attribution popover works, 0 pageerrors
    results.push(
      await runCase("cold_start_ready", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { blockEsri: true });
        try {
          const workerStatuses = [];
          page.on("response", (res) => {
            if (res.url().includes("/maplibre-worker.mjs")) {
              workerStatuses.push(res.status());
            }
          });

          const t0 = Date.now();
          await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);
          const readyMs = Date.now() - t0;

          await page.waitForTimeout(300);

          const lightingCheck = await page.evaluate(() => {
            const canvas = document.querySelector(".earth-lighting-canvas");
            return {
              hasCanvas: Boolean(canvas),
              width: canvas?.width ?? 0,
              height: canvas?.height ?? 0,
            };
          });

          if (!workerStatuses.includes(200)) {
            throw new Error(`Expected /maplibre-worker.mjs HTTP 200, got: ${JSON.stringify(workerStatuses)}`);
          }
          if (!lightingCheck.hasCanvas || lightingCheck.width === 0) {
            throw new Error(`Lighting canvas not initialized: ${JSON.stringify(lightingCheck)}`);
          }

          // Verify attribution button & popover
          await page.click(".earth-attribution-btn");
          const popoverText = await page.locator("#terra-attribution-popover").textContent();
          if (!popoverText?.includes("Natural Earth") || !popoverText?.includes("geoBoundaries")) {
            throw new Error(`Attribution popover missing required sources: ${popoverText}`);
          }

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }

          return { readyMs, workerStatuses, lightingCheck };
        } finally {
          await context.close();
        }
      }),
    );

    // 2. Imagery 503 fallback -> auto switches to vector atlas after 5 errors & country click still works
    results.push(
      await runCase("imagery_fallback_503", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { esriStatus: 503 });
        try {
          let esriRequests = 0;
          page.on("request", (req) => {
            if (req.url().includes("server.arcgisonline.com")) esriRequests += 1;
          });

          await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);

          await page.waitForSelector('.earth-scene[data-imagery-fallback="true"][data-view-mode="atlas"]', {
            timeout: 15_000,
          });
          const noticeText = await page.locator(".earth-notice").textContent();
          if (!noticeText?.toLowerCase().includes("vector atlas")) {
            throw new Error(`Unexpected fallback notice: ${noticeText}`);
          }

          // Verify country clicking on the globe still works after fallback (center [20, 20] lands on Chad)
          const box = await page.locator(".earth-map .maplibregl-canvas").boundingBox();
          if (!box) throw new Error("Map canvas bounding box unavailable");
          await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.56);
          await page.waitForSelector('.country-panel[data-open="true"]', { timeout: 10_000 });
          const clickedCountryId = await page.locator(".country-panel").getAttribute("data-country-id");

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }
          return { esriRequests, noticeText, clickedCountryId };
        } finally {
          await context.close();
        }
      }),
    );

    // 3. Search "北京" differentiates city vs province/municipality; selecting province loads CHN boundary & consistent panel
    results.push(
      await runCase("search_and_admin_consistency", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { blockEsri: true });
        try {
          const loadedAdminUrls = [];
          page.on("response", (res) => {
            if (res.url().includes("/data/admin1/CHN.")) {
              loadedAdminUrls.push({ url: new URL(res.url()).pathname, status: res.status() });
            }
          });

          await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);

          // Switch to Chinese
          await page.click('button[lang="zh-CN"]');
          const input = page.locator(".terra-search-input");
          await input.click();
          await input.fill("北京");

          await page.waitForSelector('.terra-search[data-index-status="ready"]', { timeout: 15_000 });
          await page.waitForSelector(".terra-search-item", { timeout: 10_000 });

          const items = await page.locator(".terra-search-item").allTextContents();
          const hasCity = items.some((t) => t.includes("北京") && t.includes("城市"));
          const hasDivision = items.some((t) => t.includes("北京市") && t.includes("省 / 州"));
          if (!hasCity || !hasDivision) {
            throw new Error(`Expected both city and province results for 北京, got: ${JSON.stringify(items)}`);
          }

          // Click the province/municipality entry ("北京市")
          await page.locator(".terra-search-item", { hasText: "省 / 州" }).first().click();

          await page.waitForSelector('.country-panel[data-open="true"][data-country-id="CHN"]', { timeout: 15_000 });
          await page.waitForSelector('[data-selected-division="CN-BJ"]', { timeout: 15_000 });
          await page.waitForTimeout(400);

          const hasGeoJson200 = loadedAdminUrls.some((r) => r.url === "/data/admin1/CHN.geojson" && r.status === 200);
          const hasJson200 = loadedAdminUrls.some((r) => r.url === "/data/admin1/CHN.json" && r.status === 200);
          if (!hasGeoJson200 || !hasJson200) {
            throw new Error(`Expected CHN.json & CHN.geojson HTTP 200, got: ${JSON.stringify(loadedAdminUrls)}`);
          }

          const currentUrl = new URL(page.url());
          if (currentUrl.searchParams.get("country") !== "CHN" || currentUrl.searchParams.get("admin1") !== "CN-BJ") {
            throw new Error(`URL not synced with CHN/CN-BJ: ${page.url()}`);
          }

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }
          return { itemsCount: items.length, loadedAdminUrls, syncedUrl: currentUrl.search };
        } finally {
          await context.close();
        }
      }),
    );

    // 4. Intercept CHN.json -> 500, verify error state + Retry button, unblock and retry to recover
    results.push(
      await runCase("admin_shard_failure_and_retry", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { blockEsri: true });
        try {
          let shouldFail = true;
          await page.route("**/data/admin1/CHN.json", (route) => {
            if (shouldFail) {
              return route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" });
            }
            return route.continue();
          });

          await page.goto(`${baseUrl}/?country=CHN`, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);

          await page.waitForSelector('.country-panel[data-open="true"][data-country-id="CHN"]', { timeout: 15_000 });
          await page.waitForSelector('[data-admin-status="error"]', { timeout: 15_000 });

          const errorText = await page.locator(".country-admin-error").textContent();
          const retryBtn = page.locator(".country-admin-error button");
          if (!(await retryBtn.isVisible())) {
            throw new Error("Retry button not visible on admin error state");
          }

          // Unblock CHN.json and click Retry
          shouldFail = false;
          await retryBtn.click();

          await page.waitForSelector('[data-admin-status="ok"]', { timeout: 15_000 });
          const divRows = await page.locator(".country-admin-row").count();
          if (divRows !== 34) {
            throw new Error(`Expected 34 Chinese divisions after retry, got ${divRows}`);
          }

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }
          return { errorText: errorText?.trim(), recoveredDivisions: divRows };
        } finally {
          await context.close();
        }
      }),
    );

    // 5. Transboundary place & URL restore (?place=everest) -> CHN & NPL both list Everest
    results.push(
      await runCase("transboundary_place_and_url_restore", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { blockEsri: true });
        try {
          await page.goto(`${baseUrl}/?place=everest`, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);

          await page.waitForSelector('[data-place-card-id="mount-qomolangma"]', { timeout: 15_000 });
          const cardText = await page.locator('[data-place-card-id="mount-qomolangma"]').textContent();
          if (!cardText?.includes("2026-11-29")) {
            throw new Error("Place detail card missing lastReviewedAt date");
          }

          const hasChnBtn = await page.locator('[data-view-country-id="CHN"]').isVisible();
          const hasNplBtn = await page.locator('[data-view-country-id="NPL"]').isVisible();
          if (!hasChnBtn || !hasNplBtn) {
            throw new Error(`Expected both CHN and NPL country buttons (CHN=${hasChnBtn}, NPL=${hasNplBtn})`);
          }

          // Visit China panel and verify Everest is listed
          await page.click('[data-view-country-id="CHN"]');
          await page.waitForSelector('.country-panel[data-open="true"][data-country-id="CHN"]', { timeout: 10_000 });
          const chnHasEverest = await page.locator('[data-related-place-id="mount-qomolangma"]').isVisible();
          if (!chnHasEverest) {
            throw new Error("China country panel missing Mount Qomolangma (Everest)");
          }

          // Reopen Everest from China panel, then jump to Nepal panel and verify Everest is listed there too
          await page.click('[data-related-place-id="mount-qomolangma"]');
          await page.waitForSelector('[data-place-card-id="mount-qomolangma"]', { timeout: 10_000 });
          await page.click('[data-view-country-id="NPL"]');
          await page.waitForSelector('.country-panel[data-open="true"][data-country-id="NPL"]', { timeout: 10_000 });
          const nplHasEverest = await page.locator('[data-related-place-id="mount-qomolangma"]').isVisible();
          if (!nplHasEverest) {
            throw new Error("Nepal country panel missing Mount Qomolangma (Everest)");
          }

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }
          return { chnHasEverest, nplHasEverest };
        } finally {
          await context.close();
        }
      }),
    );

    // 6. Local-first personal notes: create -> reload persistence -> edit -> delete
    results.push(
      await runCase("local_first_user_notes_crud", async () => {
        const { context, page, pageErrors } = await createCleanContext(browser, { blockEsri: true });
        try {
          await page.goto(`${baseUrl}/?place=everest`, { waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);
          await page.waitForSelector('[data-notes-target="place:mount-qomolangma"]', { timeout: 15_000 });

          // Create note
          await page.fill('[data-notes-content-input="true"]', "Clear morning view of North Col.");
          await page.click('[data-notes-save-btn="true"]');
          await page.waitForSelector('[data-notes-first-save="true"]', { timeout: 5_000 });
          const createdText = await page.locator('[data-note-content="true"]').first().textContent();
          if (createdText !== "Clear morning view of North Col.") {
            throw new Error(`Unexpected saved note text: ${createdText}`);
          }

          // Reload and verify persistence
          await page.reload({ waitUntil: "domcontentloaded" });
          await waitForGlobeReady(page);
          await page.waitForSelector('[data-note-content="true"]', { timeout: 15_000 });
          const persistedText = await page.locator('[data-note-content="true"]').first().textContent();
          if (persistedText !== "Clear morning view of North Col.") {
            throw new Error(`Note did not persist after reload: ${persistedText}`);
          }

          // Edit note
          await page.click('[data-note-edit-btn="true"]');
          await page.fill('[data-note-edit-input="true"]', "Updated observation: high altitude clouds.");
          await page.click('[data-note-edit-save="true"]');
          await page.waitForFunction(() => {
            const el = document.querySelector('[data-note-content="true"]');
            return el?.textContent === "Updated observation: high altitude clouds.";
          });

          // Delete note
          await page.click('[data-note-delete-btn="true"]');
          await page.waitForSelector('[data-notes-empty="true"]', { timeout: 5_000 });

          if (pageErrors.length > 0) {
            throw new Error(`Uncaught page errors: ${pageErrors.join("; ")}`);
          }
          return { created: true, persistedAfterReload: true, edited: true, deleted: true };
        } finally {
          await context.close();
        }
      }),
    );

    // 7. Optional Esri tileSize comparison (--compare-tilesize): 256 vs 512 at z=5 and z=12
    if (COMPARE_TILESIZE) {
      results.push(
        await runCase("esri_tilesize_compare", async () => {
          const matrix = [];
          for (const z of [5, 12]) {
            for (const tileSize of [256, 512]) {
              const { context, page } = await createCleanContext(browser, { blockEsri: false });
              try {
                let requestCount = 0;
                let completedCount = 0;
                let totalBytes = 0;
                page.on("request", (req) => {
                  if (req.url().includes("server.arcgisonline.com/ArcGIS/rest/services/World_Imagery")) {
                    requestCount += 1;
                  }
                });
                page.on("response", async (res) => {
                  if (res.url().includes("server.arcgisonline.com/ArcGIS/rest/services/World_Imagery")) {
                    completedCount += 1;
                    try {
                      const body = await res.body();
                      totalBytes += body.byteLength;
                    } catch {
                      // Ignore aborted responses
                    }
                  }
                });

                await page.goto(`${baseUrl}/?tileSize=${tileSize}&z=${z}&lon=116.4&lat=39.9`, {
                  waitUntil: "domcontentloaded",
                });
                await waitForGlobeReady(page);
                await page.waitForTimeout(3500);
                matrix.push({ z, tileSize, requestCount, completedCount, totalBytes });
              } finally {
                await context.close();
              }
            }
          }
          return { matrix };
        }),
      );
    }
  } finally {
    await browser.close();
    server.close();
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  const report = {
    generatedAt: new Date().toISOString(),
    staticRoot: "out/",
    browser: executablePath ?? "bundled chromium",
    compareTileSize: COMPARE_TILESIZE,
    summary: {
      total: results.length,
      passed: passedCount,
      failed: failedCount,
    },
    cases: results,
  };

  mkdirSync(join(ROOT, "reports"), { recursive: true });
  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`\nE2E report written to reports/e2e-latest.json (${passedCount}/${results.length} passed).`);

  if (failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("E2E regression crashed:", err);
  process.exit(1);
});
