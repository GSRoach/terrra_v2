// Fetches high-precision global ADM1 boundaries from geoBoundaries gbOpen (CC BY 4.0)
// and applies adaptive topology-preserving simplification via mapshaper.
//
// - Skips CHN (China uses DataV GCJ-02 -> WGS84 pipeline in scripts/build-admin.mjs)
// - Caches raw and simplified GeoJSON files under .cache/geoboundaries/
// - Falls back gracefully (recording reasons in _fetch-audit.json) without aborting builds
//
// Usage: node scripts/fetch-geoboundaries.mjs [--force]

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import mapshaper from "mapshaper";

const ROOT = join(import.meta.dirname, "..");
const CACHE_DIR = join(ROOT, ".cache", "geoboundaries");
const COUNTRIES_INDEX_PATH = join(ROOT, "public", "data", "countries-index.json");
const GB_META_URL = "https://www.geoboundaries.org/api/current/gbOpen/ALL/ADM1/";
const CONCURRENCY = 5;
const MAX_RETRIES = 3;
const FORCE = process.argv.includes("--force");

mkdirSync(CACHE_DIR, { recursive: true });

function isValidGeoJsonFile(filePath) {
  if (!existsSync(filePath)) return false;
  try {
    const stat = statSync(filePath);
    if (stat.size < 20) return false;
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return (
      parsed &&
      parsed.type === "FeatureCollection" &&
      Array.isArray(parsed.features) &&
      parsed.features.length > 0
    );
  } catch {
    return false;
  }
}

async function fetchWithRetry(url, label, retries = MAX_RETRIES) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const controller = new AbortController();
      const timeoutMs = attempt === 1 ? 45_000 : 60_000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            "User-Agent": "TERRA-Atlas-DataPipeline/2.0 (https://github.com/terra)",
            Accept: "application/json, application/geo+json;q=0.9, */*;q=0.8",
          },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        const backoff = 800 * 2 ** (attempt - 1);
        await new Promise((r) => setTimeout(r, backoff));
      }
    }
  }
  throw new Error(`Failed ${label} after ${retries} attempts: ${lastErr?.message ?? lastErr}`);
}

function getSimplifyPct(rawBytes) {
  if (rawBytes > 2 * 1024 * 1024) return "10%";
  if (rawBytes >= 500 * 1024) return "20%";
  return "40%";
}

async function simplifyWithMapshaper(rawBuffer, rawBytes) {
  const pct = getSimplifyPct(rawBytes);
  const primaryCmd = `-i in.geojson -simplify ${pct} visvalingam keep-shapes -clean -o out.geojson precision=0.0001 format=geojson`;
  try {
    const output = await mapshaper.applyCommands(primaryCmd, { "in.geojson": rawBuffer });
    const outBuf = output["out.geojson"];
    if (outBuf && outBuf.length > 20) {
      const parsed = JSON.parse(outBuf.toString("utf8"));
      if (parsed?.type === "FeatureCollection" && Array.isArray(parsed.features) && parsed.features.length > 0) {
        return { buffer: outBuf, pct, cleaned: true };
      }
    }
  } catch {
    // Fall through to no-clean retry for topological edge cases
  }

  const fallbackCmd = `-i in.geojson -simplify ${pct} visvalingam keep-shapes -o out.geojson precision=0.0001 format=geojson`;
  const output = await mapshaper.applyCommands(fallbackCmd, { "in.geojson": rawBuffer });
  const outBuf = output["out.geojson"];
  if (!outBuf || outBuf.length <= 20) {
    throw new Error("mapshaper produced empty GeoJSON output");
  }
  const parsed = JSON.parse(outBuf.toString("utf8"));
  if (!parsed?.features?.length) {
    throw new Error("mapshaper produced 0 features");
  }
  return { buffer: outBuf, pct, cleaned: false };
}

async function runPool(items, concurrency, worker) {
  let nextIdx = 0;
  const results = new Array(items.length);
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function main() {
  if (!existsSync(COUNTRIES_INDEX_PATH)) {
    throw new Error(`Missing ${COUNTRIES_INDEX_PATH}. Run scripts/build-data.mjs first.`);
  }

  const countries = JSON.parse(readFileSync(COUNTRIES_INDEX_PATH, "utf8")).countries;
  const allCountryIds = new Set(countries.map((c) => c.id));

  // Fetch or reuse cached metadata JSON
  const metaCachePath = join(CACHE_DIR, "_gbopen_adm1_meta.json");
  let gbList = null;
  let metaSource = "network";
  try {
    console.log(`Fetching geoBoundaries gbOpen ADM1 metadata from ${GB_META_URL} ...`);
    const metaText = await fetchWithRetry(GB_META_URL, "gbOpen ADM1 metadata", MAX_RETRIES);
    const parsed = JSON.parse(metaText);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error("Unexpected geoBoundaries metadata payload");
    }
    gbList = parsed;
    writeFileSync(metaCachePath, metaText, "utf8");
  } catch (err) {
    if (existsSync(metaCachePath)) {
      console.warn(`Metadata fetch failed (${err.message}); using cached metadata.`);
      gbList = JSON.parse(readFileSync(metaCachePath, "utf8"));
      metaSource = "cache";
    } else {
      console.warn(`Metadata fetch failed (${err.message}) and no cache exists; all non-CHN countries will fall back to Natural Earth.`);
      gbList = [];
      metaSource = "unavailable";
    }
  }

  const gbByIso3 = new Map();
  for (const item of gbList) {
    const iso = typeof item.boundaryISO === "string" ? item.boundaryISO.trim().toUpperCase() : "";
    if (iso && item.gjDownloadURL) {
      gbByIso3.set(iso, item);
    }
  }

  console.log(`Loaded ${gbByIso3.size} geoBoundaries ADM1 entries (source: ${metaSource}). Processing ${countries.length} entities (concurrency=${CONCURRENCY})...`);

  let completed = 0;
  const entries = await runPool(countries, CONCURRENCY, async (country) => {
    const countryId = country.id;
    const result = {
      countryId,
      iso3: country.iso3 ?? null,
      nameEn: country.nameEn ?? countryId,
      status: "fallback_missing",
      gbISO: null,
      gjDownloadURL: null,
      simplifyPct: null,
      rawBytes: 0,
      simplifiedBytes: 0,
      cachedRaw: false,
      cachedSimplified: false,
      error: null,
    };

    if (countryId === "CHN") {
      result.status = "skipped_china";
      completed += 1;
      return result;
    }

    // Match gbOpen by countryId first; only fall back to country.iso3 when that iso3 is not another country's primary id
    let gbMeta = gbByIso3.get(countryId.toUpperCase());
    if (!gbMeta && country.iso3) {
      const candidateIso3 = country.iso3.toUpperCase();
      if (candidateIso3 !== countryId.toUpperCase() && !allCountryIds.has(candidateIso3)) {
        gbMeta = gbByIso3.get(candidateIso3);
      }
    }

    if (!gbMeta) {
      result.status = "fallback_missing_in_gb";
      completed += 1;
      return result;
    }

    result.gbISO = gbMeta.boundaryISO;
    result.gjDownloadURL = gbMeta.gjDownloadURL;

    const rawPath = join(CACHE_DIR, `${countryId}.raw.geojson`);
    const simpPath = join(CACHE_DIR, `${countryId}.simplified.geojson`);

    try {
      // Step 1: Download raw GeoJSON (or reuse valid cache)
      if (!FORCE && isValidGeoJsonFile(rawPath)) {
        result.cachedRaw = true;
      } else {
        const rawText = await fetchWithRetry(gbMeta.gjDownloadURL, `${countryId} (${gbMeta.boundaryISO})`);
        const parsed = JSON.parse(rawText);
        if (!parsed || parsed.type !== "FeatureCollection" || !Array.isArray(parsed.features) || parsed.features.length === 0) {
          throw new Error("Downloaded file is not a non-empty GeoJSON FeatureCollection");
        }
        writeFileSync(rawPath, rawText, "utf8");
      }

      const rawBuf = readFileSync(rawPath);
      result.rawBytes = rawBuf.byteLength;
      result.simplifyPct = getSimplifyPct(result.rawBytes);

      // Step 2: Simplify via mapshaper (or reuse valid cache)
      if (!FORCE && isValidGeoJsonFile(simpPath)) {
        result.cachedSimplified = true;
        result.simplifiedBytes = statSync(simpPath).size;
      } else {
        const { buffer } = await simplifyWithMapshaper(rawBuf, result.rawBytes);
        writeFileSync(simpPath, buffer);
        result.simplifiedBytes = buffer.byteLength;
      }

      result.status = "ok";
    } catch (err) {
      result.status = result.rawBytes > 0 ? "fallback_simplify_failed" : "fallback_download_failed";
      result.error = err?.message ?? String(err);
      // Remove any corrupt simplified file so build-admin cleanly falls back
      if (existsSync(simpPath) && !isValidGeoJsonFile(simpPath)) {
        rmSync(simpPath, { force: true });
      }
    }

    completed += 1;
    if (completed % 25 === 0 || completed === countries.length) {
      console.log(`  progress: ${completed}/${countries.length}`);
    }
    return result;
  });

  const okEntries = entries.filter((e) => e.status === "ok");
  const fallbackEntries = entries.filter((e) => e.status.startsWith("fallback_"));
  const totalRawBytes = okEntries.reduce((s, e) => s + e.rawBytes, 0);
  const totalSimplifiedBytes = okEntries.reduce((s, e) => s + e.simplifiedBytes, 0);

  const audit = {
    generatedAt: new Date().toISOString(),
    metadataUrl: GB_META_URL,
    metadataSource: metaSource,
    totalEntities: countries.length,
    okCount: okEntries.length,
    skippedChinaCount: entries.filter((e) => e.status === "skipped_china").length,
    fallbackCount: fallbackEntries.length,
    totalRawBytes,
    totalSimplifiedBytes,
    compressionRatio: totalRawBytes > 0 ? Number((totalSimplifiedBytes / totalRawBytes).toFixed(4)) : null,
    fallbacks: fallbackEntries.map((e) => ({
      countryId: e.countryId,
      iso3: e.iso3,
      nameEn: e.nameEn,
      status: e.status,
      error: e.error,
    })),
    entries,
  };

  writeFileSync(join(CACHE_DIR, "_fetch-audit.json"), JSON.stringify(audit, null, 2) + "\n", "utf8");

  console.log(
    `geoBoundaries fetch complete: ${okEntries.length} succeeded, ${fallbackEntries.length} fallback, 1 skipped (CHN).`,
  );
  console.log(
    `Total size: ${(totalRawBytes / (1024 * 1024)).toFixed(2)} MB raw -> ${(totalSimplifiedBytes / (1024 * 1024)).toFixed(2)} MB simplified.`,
  );
}

main().catch((err) => {
  console.error("fetch-geoboundaries failed:", err);
  process.exit(1);
});
