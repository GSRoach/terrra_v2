// Data integrity verification gate for TERRA static geodata.
// Exits with code 1 if any assertion fails.
//
// Usage: npm run verify:data

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const DATA_DIR = join(ROOT, "public", "data");
const FLAGS_DIR = join(ROOT, "public", "flags");
const ADMIN1_DIR = join(DATA_DIR, "admin1");

const VALID_SEAT_TYPES = new Set([
  "capital",
  "provincial_capital",
  "autonomous_capital",
  "municipality",
  "sar_center",
  "none",
]);

const VALID_ASSIGN_METHODS = new Set(["geometry", "admin_name", "nearest_center", "manual"]);

const failures = [];
function assert(cond, message) {
  if (!cond) {
    failures.push(message);
    console.error(`FAIL: ${message}`);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function walkCoords(coords, fn) {
  if (!Array.isArray(coords) || coords.length === 0) return;
  if (typeof coords[0] === "number" && typeof coords[1] === "number") {
    fn(coords[0], coords[1]);
    return;
  }
  for (const child of coords) walkCoords(child, fn);
}

console.log("=== TERRA Data Verification Gate ===");

// 1. countries-index.json entity count === countries-50m.geojson feature count (244)
const countriesIndex = readJson(join(DATA_DIR, "countries-index.json"));
const countriesGeo = readJson(join(DATA_DIR, "countries-50m.geojson"));
const countries = countriesIndex.countries ?? [];
const geoFeatures = countriesGeo.features ?? [];

assert(countries.length === 244, `Expected 244 countries in countries-index.json, got ${countries.length}`);
assert(
  countries.length === geoFeatures.length,
  `countries-index.json (${countries.length}) !== countries-50m.geojson (${geoFeatures.length})`,
);

const indexIds = new Set(countries.map((c) => c.id));
const geoIds = new Set(geoFeatures.map((f) => f.id));
for (const id of indexIds) {
  assert(geoIds.has(id), `Country ID ${id} in countries-index.json missing from countries-50m.geojson`);
}
console.log(`[1/5] Country entities verified: ${countries.length} index === ${geoFeatures.length} GeoJSON features`);

// 2. All referenced flag SVGs exist in public/flags/ + report orphans
const referencedFlags = countries.map((c) => c.flag).filter(Boolean);
const uniqueReferencedFlags = new Set(referencedFlags);
for (const code of uniqueReferencedFlags) {
  const flagPath = join(FLAGS_DIR, `${code}.svg`);
  assert(existsSync(flagPath), `Referenced flag SVG missing: public/flags/${code}.svg`);
}
const allFlagFiles = readdirSync(FLAGS_DIR)
  .filter((f) => f.endsWith(".svg"))
  .sort();
const orphanFlagFiles = allFlagFiles.filter((f) => !uniqueReferencedFlags.has(f.replace(/\.svg$/, "")));
console.log(
  `[2/5] Flags verified: ${referencedFlags.length} index refs (${uniqueReferencedFlags.size} unique SVGs) / ${allFlagFiles.length} files in public/flags/ (${orphanFlagFiles.length} orphan: ${orphanFlagFiles.join(", ") || "none"})`,
);

// 3. admin1/_manifest.json shards exist & search-index.json reverse lookup
const adminManifest = readJson(join(ADMIN1_DIR, "_manifest.json"));
const searchIndex = readJson(join(DATA_DIR, "search-index.json"));
const shardDivisionSets = new Map();
const shardIds = Object.keys(adminManifest);
let totalShardDivisions = 0;

for (const cid of shardIds) {
  const jsonPath = join(ADMIN1_DIR, `${cid}.json`);
  const geoPath = join(ADMIN1_DIR, `${cid}.geojson`);
  assert(existsSync(jsonPath), `Missing Admin-1 JSON shard: ${cid}.json`);
  assert(existsSync(geoPath), `Missing Admin-1 GeoJSON shard: ${cid}.geojson`);
  if (!existsSync(jsonPath) || !existsSync(geoPath)) continue;

  const shard = readJson(jsonPath);
  const shardGeo = readJson(geoPath);
  const divCount = shard.divisions?.length ?? 0;
  assert(divCount === adminManifest[cid], `Shard ${cid}.json divisions (${divCount}) !== manifest (${adminManifest[cid]})`);
  assert(
    divCount === (shardGeo.features?.length ?? 0),
    `Shard ${cid}.json divisions (${divCount}) !== ${cid}.geojson features (${shardGeo.features?.length ?? 0})`,
  );
  totalShardDivisions += divCount;
  const divIds = new Set((shard.divisions ?? []).map((d) => d.id));
  shardDivisionSets.set(cid, divIds);

  // Spot-check place provenance fields
  for (const d of shard.divisions ?? []) {
    assert(VALID_SEAT_TYPES.has(d.seatType), `Invalid seatType "${d.seatType}" in ${cid}/${d.id}`);
    for (const city of d.cities ?? []) {
      assert(Boolean(city.sourceId), `Missing sourceId on city ${city.nameEn} in ${cid}/${d.id}`);
      assert(
        VALID_ASSIGN_METHODS.has(city.assignMethod),
        `Invalid assignMethod "${city.assignMethod}" on city ${city.nameEn} in ${cid}/${d.id}`,
      );
    }
  }
}

let missingDivRefs = 0;
for (const [divId, cid] of searchIndex.d ?? []) {
  const set = shardDivisionSets.get(cid);
  if (!set || !set.has(divId)) {
    missingDivRefs += 1;
    if (missingDivRefs <= 5) {
      assert(false, `search-index division (${cid}/${divId}) not found in Admin-1 shard`);
    }
  }
}
if (missingDivRefs > 5) {
  assert(false, `Total ${missingDivRefs} division refs in search-index.json missing from Admin-1 shards`);
}

let missingCityRefs = 0;
for (const [cid, divId, nameEn] of searchIndex.p ?? []) {
  const set = shardDivisionSets.get(cid);
  if (!set || !set.has(divId)) {
    missingCityRefs += 1;
    if (missingCityRefs <= 5) {
      assert(false, `search-index city (${cid}/${divId}/${nameEn}) not found in Admin-1 shard`);
    }
  }
}
if (missingCityRefs > 5) {
  assert(false, `Total ${missingCityRefs} city refs in search-index.json missing from Admin-1 shards`);
}
console.log(
  `[3/5] Admin-1 shards & search-index cross-check verified: ${shardIds.length} shards, ${totalShardDivisions} divisions, ${(searchIndex.d ?? []).length} search divisions, ${(searchIndex.p ?? []).length} search cities`,
);

// 4. CHN.json 34 provincial divisions (including Macao), seatType check & legal WGS84 bounds
const chnJson = readJson(join(ADMIN1_DIR, "CHN.json"));
const chnGeo = readJson(join(ADMIN1_DIR, "CHN.geojson"));
assert(chnJson.divisions.length === 34, `Expected 34 divisions in CHN.json, got ${chnJson.divisions.length}`);
assert(chnGeo.features.length === 34, `Expected 34 features in CHN.geojson, got ${chnGeo.features.length}`);

for (const div of chnJson.divisions) {
  assert(
    VALID_SEAT_TYPES.has(div.seatType) && div.seatType !== "none",
    `CHN division ${div.id} (${div.nameEn}) has invalid seatType: ${div.seatType}`,
  );
  assert(Boolean(div.seatLabelEn && div.seatLabelZh), `CHN division ${div.id} missing bilingual seatLabel`);
  const hasSeatCity = div.cities.some((c) => c.capital === "country" || c.capital === "admin1");
  assert(hasSeatCity, `CHN division ${div.id} (${div.nameEn}) has no matched seat city`);
}

const macao = chnJson.divisions.find((d) => d.id === "CN-MO");
assert(Boolean(macao), "Missing CN-MO (Macao) in CHN.json");
assert(macao?.seatType === "sar_center", `Expected CN-MO seatType="sar_center", got ${macao?.seatType}`);
assert(
  Boolean(macao?.cities?.some((c) => c.capital === "admin1" && c.seatType === "sar_center")),
  "CN-MO seat city (Macau/Macao) must be tagged capital='admin1' and seatType='sar_center'",
);

let minLon = Infinity;
let maxLon = -Infinity;
let minLat = Infinity;
let maxLat = -Infinity;
let coordCount = 0;
for (const feature of chnGeo.features) {
  walkCoords(feature.geometry?.coordinates, (lon, lat) => {
    coordCount += 1;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  });
}
assert(coordCount > 1000, `Unexpectedly few coordinates in CHN.geojson (${coordCount})`);
assert(
  minLon >= 72 && maxLon <= 136 && minLat >= 3 && maxLat <= 55,
  `CHN.geojson coordinates out of legal WGS84 China bounds: lon=[${minLon}, ${maxLon}], lat=[${minLat}, ${maxLat}]`,
);

// Verify manifest & build audit exist
const manifestPath = join(DATA_DIR, "manifest.json");
const auditPath = join(ADMIN1_DIR, "_build-audit.json");
assert(existsSync(manifestPath), "Missing public/data/manifest.json");
assert(existsSync(auditPath), "Missing public/data/admin1/_build-audit.json");
const audit = existsSync(auditPath) ? readJson(auditPath) : null;
assert(
  (audit?.boundaries?.chinaDatumTransform?.beijingCenterShiftMeters ?? 0) > 100,
  `Expected measurable GCJ-02 -> WGS84 shift (>100m), got ${audit?.boundaries?.chinaDatumTransform?.beijingCenterShiftMeters}m`,
);

console.log(
  `[4/5] CHN.json verified: ${chnJson.divisions.length} divisions (Macao seatType=${macao?.seatType}, seat matched), WGS84 lon=[${minLon.toFixed(4)}, ${maxLon.toFixed(4)}], lat=[${minLat.toFixed(4)}, ${maxLat.toFixed(4)}], Beijing datum shift=${audit?.boundaries?.chinaDatumTransform?.beijingCenterShiftMeters}m`,
);

// 5. Print uncompressed byte sizes of core first-screen payloads
const coreFiles = [
  "countries-index.json",
  "countries-50m.geojson",
  "search-index.json",
  "cities.geojson",
  "manifest.json",
];
console.log("[5/5] First-screen & core data uncompressed byte sizes:");
let coreTotal = 0;
for (const rel of coreFiles) {
  const full = join(DATA_DIR, rel);
  assert(existsSync(full), `Missing core data file: public/data/${rel}`);
  if (existsSync(full)) {
    const bytes = statSync(full).size;
    coreTotal += bytes;
    console.log(`  - public/data/${rel}: ${bytes.toLocaleString()} bytes (${(bytes / 1024).toFixed(1)} KB)`);
  }
}
console.log(`  Total listed: ${coreTotal.toLocaleString()} bytes (${(coreTotal / 1024).toFixed(1)} KB)`);

if (failures.length > 0) {
  console.error(`\nData verification FAILED with ${failures.length} error(s).`);
  process.exit(1);
}
console.log("\nAll Phase 1 data verification checks PASSED.");
