// Builds TERRA's static geodata from Natural Earth (1:10m China POV) and flag-icons.
// Uses atomic staging writes and updates public/data/manifest.json.
//
// Inputs (data-src/):
//   ne_10m_admin_0_countries_chn.geojson  Natural Earth 1:10m Admin 0 countries, China POV (public domain)
//   ne_10m_populated_places.geojson       Natural Earth 1:10m populated places (public domain)
//   package/flags/4x3/*.svg               flag-icons 7.x (MIT), extracted from `npm pack flag-icons`
//
// Outputs:
//   public/data/countries-50m.geojson  country polygons for the globe (id = ADM0_A3)
//   public/data/countries-index.json   country metadata for panels and the atlas
//   public/data/cities.geojson         capitals and major cities
//   public/data/manifest.json          build manifest with checksums & counts
//   public/flags/<iso2>.svg            flags for the countries above
//
// Usage: node scripts/build-data.mjs

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  atomicMoveFile,
  cleanupStagingDir,
  createStagingDir,
  DATA_DIR,
  FLAGS_DIR,
  ROOT_DIR,
  writeDataManifest,
} from "./lib/data-utils.mjs";

const src = join(ROOT_DIR, "data-src");
const flagSrc = join(src, "package", "flags", "4x3");

const readJson = (file) => JSON.parse(readFileSync(join(src, file), "utf8"));
const text = (value) => (typeof value === "string" && value.trim() && value !== "-99" ? value.trim() : undefined);
const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------- countries
const countriesSrc = readJson("ne_10m_admin_0_countries_chn.geojson");

// Douglas-Peucker simplification on a closed geographic ring (degrees).
function simplifyRing(ring, tolerance) {
  if (ring.length <= 8 || tolerance <= 0) return ring;
  const sqTol = tolerance * tolerance;
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxSqDist = 0;
    let index = 0;
    const [ax, ay] = ring[first];
    const [bx, by] = ring[last];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    for (let i = first + 1; i < last; i += 1) {
      const [px, py] = ring[i];
      let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (ax + t * dx);
      const ey = py - (ay + t * dy);
      const sqDist = ex * ex + ey * ey;
      if (sqDist > maxSqDist) {
        maxSqDist = sqDist;
        index = i;
      }
    }
    if (maxSqDist > sqTol) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const outRing = [];
  for (let i = 0; i < ring.length; i += 1) {
    if (keep[i]) outRing.push(ring[i]);
  }
  return outRing.length >= 4 ? outRing : ring;
}

function cleanRing(ring, tolerance = 0.025) {
  const simplified = simplifyRing(ring, tolerance);
  const result = [];
  for (const [x, y] of simplified) {
    const point = [round(x, 4), round(y, 4)];
    const last = result[result.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) result.push(point);
  }
  if (result.length && (result[0][0] !== result.at(-1)[0] || result[0][1] !== result.at(-1)[1])) {
    result.push([...result[0]]);
  }
  return result.length >= 4 ? result : null;
}

function cleanPolygon(polygon, tolerance = 0.025) {
  const rings = polygon.map((ring) => cleanRing(ring, tolerance));
  if (!rings[0]) return null;
  return rings.filter(Boolean);
}

function polygonsOf(geometry) {
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += ((x2 - x1) * (y1 + y2)) / 2 * Math.cos((((y1 + y2) / 2) * Math.PI) / 180);
  }
  return Math.abs(sum);
}

function mainBounds(polygons) {
  const ranked = polygons.map((polygon) => ({ polygon, area: ringArea(polygon[0]) }));
  const largest = Math.max(...ranked.map((part) => part.area));
  const parts = ranked.filter((part) => part.area >= largest * 0.2).map((part) => part.polygon[0]);
  const points = parts.flat();
  const lats = points.map(([, y]) => y);
  const window = (shift) => {
    const lons = points.map(([x]) => (shift && x < 0 ? x + 360 : x));
    return [Math.min(...lons), Math.max(...lons)];
  };
  const a = window(false);
  const b = window(true);
  const [west, east] = b[1] - b[0] < a[1] - a[0] ? b : a;
  return [round(west, 3), round(Math.min(...lats), 3), round(east, 3), round(Math.max(...lats), 3)];
}

// Territories merged into their sovereign country geometry & index.
const mergeInto = {
  TWN: "CHN",
  HKG: "CHN",
  MAC: "CHN",
};

const nameOverrides = {
  CHN: { en: "China", zh: "中国" },
  KOR: { zh: "韩国" },
  PRK: { zh: "朝鲜" },
  CYN: { zh: "北塞浦路斯" },
  IOA: { zh: "澳属印度洋领地" },
};

// Collect merged raw polygons per target ID first
const mergedPolygonsById = new Map();
const primaryFeatureById = new Map();

for (const feature of countriesSrc.features) {
  const rawId = feature.properties.ADM0_A3;
  const targetId = mergeInto[rawId] ?? rawId;
  if (!mergedPolygonsById.has(targetId)) mergedPolygonsById.set(targetId, []);
  mergedPolygonsById.get(targetId).push(...polygonsOf(feature.geometry));
  if (rawId === targetId) {
    primaryFeatureById.set(targetId, feature);
  }
}

const features = [];
const index = [];
for (const [id, feature] of primaryFeatureById.entries()) {
  const p = feature.properties;
  const rawPolygons = mergedPolygonsById.get(id) ?? [];
  const rawAreas = rawPolygons.map((poly) => ringArea(poly[0]));
  const maxArea = Math.max(0, ...rawAreas);

  // Preserve high coastline & island fidelity for China and small island nations
  const isChina = id === "CHN";
  const tol = isChina ? 0.011 : maxArea < 0.35 ? 0.01 : 0.055;
  const minAreaKeep = isChina ? 0.003 : 0.03;
  const minRatioKeep = isChina ? 0.00008 : 0.0015;

  const polygons = rawPolygons
    .filter((_, idx) => rawAreas[idx] >= maxArea * minRatioKeep || rawAreas[idx] >= minAreaKeep)
    .map((poly) => cleanPolygon(poly, tol))
    .filter(Boolean);

  if (!polygons.length) {
    const fallback = rawPolygons.map((poly) => cleanPolygon(poly, 0)).filter(Boolean);
    if (!fallback.length) continue;
    polygons.push(...fallback);
  }

  const nameEn = nameOverrides[id]?.en ?? text(p.NAME_EN) ?? text(p.NAME) ?? text(p.ADMIN);
  const nameZh = nameOverrides[id]?.zh ?? text(p.NAME_ZH);
  features.push({
    type: "Feature",
    id,
    properties: { adm0_a3: id, name_en: nameEn, name_zh: nameZh },
    geometry: polygons.length === 1
      ? { type: "Polygon", coordinates: polygons[0] }
      : { type: "MultiPolygon", coordinates: polygons },
  });
  index.push({
    id,
    iso2: text(p.ISO_A2) ?? text(p.ISO_A2_EH),
    iso3: text(p.ISO_A3) ?? text(p.ISO_A3_EH),
    nameEn,
    nameZh,
    formalEn: text(p.FORMAL_EN),
    continent: text(p.CONTINENT),
    region: text(p.REGION_UN),
    subregion: text(p.SUBREGION),
    population: typeof p.POP_EST === "number" && p.POP_EST > 0 ? p.POP_EST : undefined,
    populationYear: typeof p.POP_YEAR === "number" && p.POP_YEAR > 0 ? p.POP_YEAR : undefined,
    wikidata: text(p.WIKIDATAID),
    label: [round(p.LABEL_X, 3), round(p.LABEL_Y, 3)],
    bounds: mainBounds(polygons),
    capitals: [],
    cities: [],
  });
}

const byId = new Map(index.map((country) => [country.id, country]));
const byIso2 = new Map(index.filter((c) => c.iso2).map((country) => [country.iso2, country]));

// ------------------------------------------------------------------ places
const placesSrc = readJson("ne_10m_populated_places.geojson");

const capitalOverrides = {
  MMR: { drop: ["Rangoon", "Yangon"] },
  ZAF: { drop: ["Johannesburg"], roles: { Pretoria: "executive", "Cape Town": "legislative", Bloemfontein: "judicial" } },
  BOL: { roles: { Sucre: "constitutional", "La Paz": "seat" } },
  CIV: { roles: { Yamoussoukro: "official", Abidjan: "seat" } },
  SDS: { add: ["Juba"] },
  CHN: { drop: ["Taipei", "Hong Kong", "Macau", "Macao"] },
};

const cities = [];
for (const feature of placesSrc.features) {
  const p = feature.properties;
  const mappedAdm0 = mergeInto[p.ADM0_A3] ?? p.ADM0_A3;
  const country = byId.get(mappedAdm0) ?? byIso2.get(text(p.ISO_A2));
  if (!country) continue;
  const nameEn = text(p.NAME_EN) ?? text(p.NAME);
  const override = capitalOverrides[country.id];
  const wasMergedTerritory = Boolean(mergeInto[p.ADM0_A3]);
  const rawIsCapital =
    (!wasMergedTerritory && p.FEATURECLA === "Admin-0 capital" && p.ADM0CAP === 1) ||
    Boolean(override?.add?.includes(p.NAME));
  const dropped = rawIsCapital && override?.drop?.includes(p.NAME);
  const place = {
    id: p.NE_ID,
    nameEn,
    nameZh: text(p.NAME_ZH),
    lon: round(p.LONGITUDE, 4),
    lat: round(p.LATITUDE, 4),
    scalerank: p.SCALERANK,
    rank: p.RANK_MAX,
    capital: rawIsCapital && !dropped,
    role: rawIsCapital && !dropped ? override?.roles?.[p.NAME] : undefined,
    country,
  };
  if (place.capital) country.capitals.push(place);
  if (place.capital || p.SCALERANK <= 4) cities.push(place);
  if (!place.capital) country.cities.push(place);
}

const brief = ({ nameEn, nameZh, lon, lat, role }) => ({ nameEn, nameZh, lon, lat, ...(role ? { role } : {}) });
for (const country of index) {
  country.capitals = country.capitals.sort((a, b) => a.scalerank - b.scalerank).map(brief);
  country.cities = country.cities
    .sort((a, b) => b.rank - a.rank || a.scalerank - b.scalerank)
    .slice(0, 8)
    .map(brief);
}

// ------------------------------------------------------------------- flags
mkdirSync(FLAGS_DIR, { recursive: true });
let flagCount = 0;
for (const country of index) {
  const code = country.iso2?.toLowerCase();
  if (code && /^[a-z]{2}$/.test(code) && existsSync(join(flagSrc, `${code}.svg`))) {
    copyFileSync(join(flagSrc, `${code}.svg`), join(FLAGS_DIR, `${code}.svg`));
    country.flag = code;
    flagCount += 1;
  }
}

// ------------------------------------------------------------------ atomic output
mkdirSync(DATA_DIR, { recursive: true });
const stagingDir = createStagingDir("data");
const source = "Natural Earth 1:10m Admin 0 – Countries (China POV, public domain)";

try {
  const stagedCountriesGeo = join(stagingDir, "countries-50m.geojson");
  const stagedCountriesIdx = join(stagingDir, "countries-index.json");
  const stagedCitiesGeo = join(stagingDir, "cities.geojson");

  writeFileSync(
    stagedCountriesGeo,
    JSON.stringify({ type: "FeatureCollection", source, features }),
  );
  writeFileSync(
    stagedCountriesIdx,
    JSON.stringify({
      source,
      citiesSource: "Natural Earth 1:10m Populated Places (public domain)",
      countries: index.sort((a, b) => (a.nameEn ?? a.id).localeCompare(b.nameEn ?? b.id)),
    }),
  );
  writeFileSync(
    stagedCitiesGeo,
    JSON.stringify({
      type: "FeatureCollection",
      source: "Natural Earth 1:10m Populated Places (public domain)",
      features: cities.map((city) => ({
        type: "Feature",
        id: city.id,
        properties: {
          name_en: city.nameEn,
          name_zh: city.nameZh,
          country: city.country.id,
          capital: city.capital ? 1 : 0,
          scalerank: city.scalerank,
        },
        geometry: { type: "Point", coordinates: [city.lon, city.lat] },
      })),
    }),
  );

  atomicMoveFile(stagedCountriesGeo, join(DATA_DIR, "countries-50m.geojson"));
  atomicMoveFile(stagedCountriesIdx, join(DATA_DIR, "countries-index.json"));
  atomicMoveFile(stagedCitiesGeo, join(DATA_DIR, "cities.geojson"));
} finally {
  cleanupStagingDir(stagingDir);
}

writeDataManifest();

const withCapital = index.filter((c) => c.capitals.length).length;
console.log(`countries: ${index.length} (capital: ${withCapital}, flag: ${flagCount})`);
console.log(`cities: ${cities.length} (capitals: ${cities.filter((c) => c.capital).length})`);
