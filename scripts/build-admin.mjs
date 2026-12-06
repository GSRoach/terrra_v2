// Builds per-country Admin-1 (provinces/states) boundary GeoJSONs, structured
// province + city indexes, build audit report, global search index, and manifest.
//
// Upgrades in Phase 1:
// - China boundaries: DataV GCJ-02 -> WGS84 datum fix via gcoord + mapshaper precision=0.0001
// - Global non-China boundaries: prefers high-precision geoBoundaries gbOpen simplified cache
//   (.cache/geoboundaries/<ISO3>.simplified.geojson) with Natural Earth metadata enrichment & fallback
// - Seat role classification: seatType enum ("capital" | "provincial_capital" | "autonomous_capital"
//   | "municipality" | "sar_center" | "none") + normalized alias/ID matching (explicit Macau <-> Macao)
// - Place provenance: sourceId (upstream NE_ID) & assignMethod ("geometry" | "admin_name" | "nearest_center" | "manual")
// - Atomic staging build under public/data/.staging/<timestamp> + _build-audit.json + manifest.json
//
// Usage: node scripts/build-admin.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import gcoord from "gcoord";
import mapshaper from "mapshaper";
import {
  atomicMoveFile,
  atomicSwapDirectory,
  cleanupStagingDir,
  createStagingDir,
  DATA_DIR,
  ROOT_DIR,
  writeDataManifest,
} from "./lib/data-utils.mjs";

const src = join(ROOT_DIR, "data-src");
const gbCacheDir = join(ROOT_DIR, ".cache", "geoboundaries");
const outDir = join(DATA_DIR, "admin1");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const text = (v) => {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed || trimmed === "-99" || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "null") {
    return undefined;
  }
  return trimmed;
};
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// Seat role display dictionary (bilingual)
const seatTypeLabels = {
  capital: { en: "National Capital", zh: "首都" },
  provincial_capital: { en: "Provincial Capital", zh: "省会" },
  autonomous_capital: { en: "Autonomous Region Capital", zh: "自治区首府" },
  municipality: { en: "Municipality Seat", zh: "直辖市驻地" },
  sar_center: { en: "SAR Administrative Center", zh: "特别行政区行政中心" },
  none: { en: "None", zh: "无" },
};

// Standard metadata for China's 34 provincial-level divisions (matched by adcode)
const chinaProvincesMeta = {
  110000: { iso: "CN-BJ", en: "Beijing", typeEn: "Municipality", typeZh: "直辖市", seatType: "capital" },
  120000: { iso: "CN-TJ", en: "Tianjin", typeEn: "Municipality", typeZh: "直辖市", seatType: "municipality" },
  130000: { iso: "CN-HE", en: "Hebei", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  140000: { iso: "CN-SX", en: "Shanxi", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  150000: { iso: "CN-NM", en: "Inner Mongolia", typeEn: "Autonomous Region", typeZh: "自治区", seatType: "autonomous_capital" },
  210000: { iso: "CN-LN", en: "Liaoning", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  220000: { iso: "CN-JL", en: "Jilin", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  230000: { iso: "CN-HL", en: "Heilongjiang", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  310000: { iso: "CN-SH", en: "Shanghai", typeEn: "Municipality", typeZh: "直辖市", seatType: "municipality" },
  320000: { iso: "CN-JS", en: "Jiangsu", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  330000: { iso: "CN-ZJ", en: "Zhejiang", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  340000: { iso: "CN-AH", en: "Anhui", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  350000: { iso: "CN-FJ", en: "Fujian", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  360000: { iso: "CN-JX", en: "Jiangxi", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  370000: { iso: "CN-SD", en: "Shandong", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  410000: { iso: "CN-HA", en: "Henan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  420000: { iso: "CN-HB", en: "Hubei", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  430000: { iso: "CN-HN", en: "Hunan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  440000: { iso: "CN-GD", en: "Guangdong", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  450000: { iso: "CN-GX", en: "Guangxi", typeEn: "Autonomous Region", typeZh: "自治区", seatType: "autonomous_capital" },
  460000: { iso: "CN-HI", en: "Hainan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  500000: { iso: "CN-CQ", en: "Chongqing", typeEn: "Municipality", typeZh: "直辖市", seatType: "municipality" },
  510000: { iso: "CN-SC", en: "Sichuan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  520000: { iso: "CN-GZ", en: "Guizhou", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  530000: { iso: "CN-YN", en: "Yunnan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  540000: { iso: "CN-XZ", en: "Tibet (Xizang)", typeEn: "Autonomous Region", typeZh: "自治区", seatType: "autonomous_capital" },
  610000: { iso: "CN-SN", en: "Shaanxi", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  620000: { iso: "CN-GS", en: "Gansu", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  630000: { iso: "CN-QH", en: "Qinghai", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  640000: { iso: "CN-NX", en: "Ningxia", typeEn: "Autonomous Region", typeZh: "自治区", seatType: "autonomous_capital" },
  650000: { iso: "CN-XJ", en: "Xinjiang", typeEn: "Autonomous Region", typeZh: "自治区", seatType: "autonomous_capital" },
  710000: { iso: "CN-TW", en: "Taiwan", typeEn: "Province", typeZh: "省", seatType: "provincial_capital" },
  810000: { iso: "CN-HK", en: "Hong Kong", typeEn: "Special Administrative Region", typeZh: "特别行政区", seatType: "sar_center" },
  820000: { iso: "CN-MO", en: "Macao", typeEn: "Special Administrative Region", typeZh: "特别行政区", seatType: "sar_center" },
};

// Normalized alias map + stable NE_ID matching for China's 34 administrative seats
const chinaSeatRules = {
  "CN-BJ": { aliases: ["Beijing", "Peking", "北京"], neIds: [] },
  "CN-TJ": { aliases: ["Tianjin", "Tientsin", "天津"], neIds: [] },
  "CN-HE": { aliases: ["Shijiazhuang", "石家庄"], neIds: [] },
  "CN-SX": { aliases: ["Taiyuan", "太原"], neIds: [] },
  "CN-NM": { aliases: ["Hohhot", "Huhehaote", "呼和浩特"], neIds: [] },
  "CN-LN": { aliases: ["Shenyang", "沈阳"], neIds: [] },
  "CN-JL": { aliases: ["Changchun", "长春"], neIds: [] },
  "CN-HL": { aliases: ["Harbin", "哈尔滨"], neIds: [] },
  "CN-SH": { aliases: ["Shanghai", "上海"], neIds: [] },
  "CN-JS": { aliases: ["Nanjing", "Nanking", "南京"], neIds: [] },
  "CN-ZJ": { aliases: ["Hangzhou", "杭州"], neIds: [] },
  "CN-AH": { aliases: ["Hefei", "合肥"], neIds: [] },
  "CN-FJ": { aliases: ["Fuzhou", "福州"], neIds: [] },
  "CN-JX": { aliases: ["Nanchang", "南昌"], neIds: [] },
  "CN-SD": { aliases: ["Jinan", "济南"], neIds: [] },
  "CN-HA": { aliases: ["Zhengzhou", "郑州"], neIds: [] },
  "CN-HB": { aliases: ["Wuhan", "武汉"], neIds: [] },
  "CN-HN": { aliases: ["Changsha", "长沙"], neIds: [] },
  "CN-GD": { aliases: ["Guangzhou", "Canton", "广州"], neIds: [] },
  "CN-GX": { aliases: ["Nanning", "南宁"], neIds: [] },
  "CN-HI": { aliases: ["Haikou", "海口"], neIds: [] },
  "CN-CQ": { aliases: ["Chongqing", "Chungking", "重庆"], neIds: [] },
  "CN-SC": { aliases: ["Chengdu", "成都"], neIds: [] },
  "CN-GZ": { aliases: ["Guiyang", "贵阳"], neIds: [] },
  "CN-YN": { aliases: ["Kunming", "昆明"], neIds: [] },
  "CN-XZ": { aliases: ["Lhasa", "拉萨"], neIds: [] },
  "CN-SN": { aliases: ["Xi'an", "Xian", "Sian", "西安"], neIds: [] },
  "CN-GS": { aliases: ["Lanzhou", "兰州"], neIds: [] },
  "CN-QH": { aliases: ["Xining", "西宁"], neIds: [] },
  "CN-NX": { aliases: ["Yinchuan", "银川"], neIds: [] },
  "CN-XJ": { aliases: ["Urumqi", "Ürümqi", "Wulumuqi", "乌鲁木齐"], neIds: [] },
  "CN-TW": { aliases: ["Taipei", "Taibei", "台北"], neIds: [] },
  "CN-HK": { aliases: ["Hong Kong", "Hongkong", "Xianggang", "香港"], neIds: [] },
  "CN-MO": { aliases: ["Macao", "Macau", "Aomen", "澳门", "澳門"], neIds: [1159149085] },
};

// Fixes for known Natural Earth translation / border anomalies in China
const chinaCityFixes = {
  Zhuozhou: { forceDivision: "CN-HE", nameZh: "涿州" },
  Changping: { nameZh: "昌平" },
  Hangu: { nameZh: "汉沽" },
};

const adminTypeZh = {
  State: "州",
  Province: "省",
  Prefecture: "都道府县",
  Region: "大区",
  Oblast: "州",
  Republic: "共和国",
  Krai: "边疆区",
  Territory: "领地",
  "Federal District": "联邦特区",
  District: "区",
  Department: "省",
  Canton: "州",
  County: "郡",
  Governorate: "省",
  Municipality: "直辖市",
  "Autonomous Region": "自治区",
  "Union Territory": "中央直辖区",
  "Autonomous Community": "自治区",
  "Special City": "特别市",
  "Metropolitan City": "广域市",
};

const mergeCountryMap = {
  TWN: "CHN",
  HKG: "CHN",
  MAC: "CHN",
};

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
  const out = [];
  for (let i = 0; i < ring.length; i += 1) {
    if (keep[i]) out.push(ring[i]);
  }
  return out.length >= 4 ? out : ring;
}

function cleanRing(ring, tol) {
  const simp = simplifyRing(ring, tol);
  const res = [];
  for (const [x, y] of simp) {
    const pt = [round(x, 4), round(y, 4)];
    const prev = res[res.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) res.push(pt);
  }
  if (res.length && (res[0][0] !== res.at(-1)[0] || res[0][1] !== res.at(-1)[1])) {
    res.push([...res[0]]);
  }
  return res.length >= 4 ? res : null;
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  if (geometry.type === "GeometryCollection" && Array.isArray(geometry.geometries)) {
    return geometry.geometries.flatMap((g) => polygonsOf(g));
  }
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

function computeBounds(polygons) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const ranked = polygons.map((p) => ({ p, a: ringArea(p[0]) }));
  const largest = Math.max(0, ...ranked.map((r) => r.a));
  const mainPolys = ranked.filter((r) => r.a >= largest * 0.1).map((r) => r.p[0]);
  const pts = (mainPolys.length ? mainPolys : polygons.map((p) => p[0])).flat();

  let minXShift = Infinity;
  let maxXShift = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    const xs = x < 0 ? x + 360 : x;
    if (xs < minXShift) minXShift = xs;
    if (xs > maxXShift) maxXShift = xs;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const [w, e] = maxXShift - minXShift < maxX - minX ? [minXShift, maxXShift] : [minX, maxX];
  return [round(w, 3), round(minY, 3), round(e, 3), round(maxY, 3)];
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygons(lon, lat, polygons) {
  for (const poly of polygons) {
    if (!pointInRing(lon, lat, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h += 1) {
      if (pointInRing(lon, lat, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function normStr(s) {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function haversineMeters([lon1, lat1], [lon2, lat2]) {
  const R = 6_371_000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function inferNonChinaSeatType(division) {
  const hasCountryCap = division.cities.some((c) => c.capital === "country");
  if (hasCountryCap) return "capital";
  const hasAdminCap = division.cities.some((c) => c.capital === "admin1");
  if (!hasAdminCap) return "none";
  const t = (division.typeEn || "").toLowerCase();
  if (t.includes("autonomous")) return "autonomous_capital";
  if (t.includes("municipality") || t.includes("special city") || t.includes("metropolitan city")) {
    return "municipality";
  }
  return "provincial_capital";
}

function matchesChinaSeat(divisionId, cityProps, nameEn) {
  const rule = chinaSeatRules[divisionId];
  if (!rule) return false;
  const neId = cityProps.NE_ID;
  if (neId !== undefined && rule.neIds.includes(Number(neId))) return true;
  const candidates = [nameEn, text(cityProps.NAME), text(cityProps.NAME_ZH)].filter(Boolean).map(normStr);
  const aliasSet = new Set(rule.aliases.map(normStr));
  return candidates.some((c) => aliasSet.has(c));
}

async function unifyChinaWithMapshaper(fc) {
  const inputJson = JSON.stringify(fc);
  try {
    const cleaned = await mapshaper.applyCommands(
      "-i in.geojson -clean gap-fill-area=0 -o out.geojson precision=0.0001 format=geojson",
      { "in.geojson": inputJson },
    );
    const parsed = JSON.parse(cleaned["out.geojson"].toString("utf8"));
    if (parsed?.features?.length === fc.features.length) {
      return parsed;
    }
  } catch {
    // Fall back to precision-only pass
  }
  const unified = await mapshaper.applyCommands(
    "-i in.geojson -o out.geojson precision=0.0001 format=geojson",
    { "in.geojson": inputJson },
  );
  return JSON.parse(unified["out.geojson"].toString("utf8"));
}

async function main() {
  const countriesIdx = readJson(join(DATA_DIR, "countries-index.json"));
  const validCountryIds = new Set(countriesIdx.countries.map((c) => c.id));
  const iso2ToCountryId = new Map(countriesIdx.countries.filter((c) => c.iso2).map((c) => [c.iso2, c.id]));

  const neAdmin1 = readJson(join(src, "ne_10m_admin_1_states_provinces.geojson"));
  const chinaDataV = readJson(join(src, "datav_china_full.json"));
  const placesSrc = readJson(join(src, "ne_10m_populated_places.geojson"));

  const fetchAuditPath = join(gbCacheDir, "_fetch-audit.json");
  const fetchAudit = existsSync(fetchAuditPath) ? readJson(fetchAuditPath) : null;
  const fetchEntryByCountry = new Map((fetchAudit?.entries ?? []).map((e) => [e.countryId, e]));

  // Map<countryId, Array<divisionRecord>>
  const divisionsByCountry = new Map();
  const boundarySourceByCountry = new Map();

  function addDivision(countryId, div) {
    if (!divisionsByCountry.has(countryId)) divisionsByCountry.set(countryId, []);
    divisionsByCountry.get(countryId).push(div);
  }

  // ------------------------------------------------------------------ 1. China (DataV GCJ-02 -> WGS84)
  const chinaRawProvinces = chinaDataV.features.filter((feature) => {
    const p = feature.properties;
    const adcode = Number(p.adcode);
    return Boolean(chinaProvincesMeta[adcode] && p.name && p.adchar !== "JD");
  });

  // Measure sample shift on Beijing center before/after GCJ-02 -> WGS84
  const bjRawCenter = chinaRawProvinces.find((f) => Number(f.properties.adcode) === 110000)?.properties?.center;
  const bjWgsCenter = Array.isArray(bjRawCenter)
    ? gcoord.transform([...bjRawCenter], gcoord.GCJ02, gcoord.WGS84)
    : null;
  const chinaSampleShiftMeters =
    bjRawCenter && bjWgsCenter ? round(haversineMeters(bjRawCenter, bjWgsCenter), 1) : null;

  const chinaWgsFeatures = chinaRawProvinces.map((feature) => {
    const cloned = structuredClone(feature);
    gcoord.transform(cloned, gcoord.GCJ02, gcoord.WGS84);
    if (Array.isArray(cloned.properties.center)) {
      cloned.properties.center = gcoord.transform([...cloned.properties.center], gcoord.GCJ02, gcoord.WGS84);
    }
    return cloned;
  });

  const chinaUnified = await unifyChinaWithMapshaper({
    type: "FeatureCollection",
    features: chinaWgsFeatures,
  });

  for (const feature of chinaUnified.features) {
    const p = feature.properties;
    const adcode = Number(p.adcode);
    const meta = chinaProvincesMeta[adcode];
    if (!meta || !p.name || p.adchar === "JD") continue;

    const rawPolys = polygonsOf(feature.geometry);
    const polygons = rawPolys
      .map((poly) => poly.map((r) => cleanRing(r, 0)).filter(Boolean))
      .filter((poly) => poly.length > 0);
    if (!polygons.length) continue;

    const bounds = computeBounds(polygons);
    const center = Array.isArray(p.center)
      ? [round(p.center[0], 4), round(p.center[1], 4)]
      : [round((bounds[0] + bounds[2]) / 2, 4), round((bounds[1] + bounds[3]) / 2, 4)];

    addDivision("CHN", {
      id: meta.iso,
      iso: meta.iso,
      nameEn: meta.en,
      nameZh: p.name,
      typeEn: meta.typeEn,
      typeZh: meta.typeZh,
      seatType: meta.seatType,
      center,
      bounds,
      rawPolys: polygons,
      polygons,
      cities: [],
    });
  }
  boundarySourceByCountry.set("CHN", "datav_wgs84");

  // ------------------------------------------------------------------ 2. Natural Earth Admin-1 lookup
  const neFeaturesByCountry = new Map();
  for (const feature of neAdmin1.features) {
    const p = feature.properties;
    if (p.FCLASS_CN === "Unrecognized") continue;
    const rawCountryId = p.adm0_a3;
    if (rawCountryId === "CHN" || mergeCountryMap[rawCountryId]) continue;

    const countryId = validCountryIds.has(rawCountryId) ? rawCountryId : iso2ToCountryId.get(text(p.iso_a2));
    if (!countryId) continue;

    if (!neFeaturesByCountry.has(countryId)) neFeaturesByCountry.set(countryId, []);
    neFeaturesByCountry.get(countryId).push(feature);
  }

  // ------------------------------------------------------------------ 3. Global non-China divisions
  const geoBoundariesReplacedCountries = [];
  const geoBoundariesFallbackCountries = [];
  let seq = 0;

  for (const country of countriesIdx.countries) {
    const countryId = country.id;
    if (countryId === "CHN") continue;

    const neFeatures = neFeaturesByCountry.get(countryId) ?? [];
    const gbFilePath = join(gbCacheDir, `${countryId}.simplified.geojson`);

    let usedGeoBoundaries = false;
    let fallbackReason = null;

    if (existsSync(gbFilePath)) {
      try {
        const gbData = readJson(gbFilePath);
        if (gbData?.type === "FeatureCollection" && Array.isArray(gbData.features) && gbData.features.length > 0) {
          // Build Natural Earth metadata lookup for bilingual name_zh / iso / type enrichment
          const neMetaList = neFeatures.map((f) => {
            const p = f.properties;
            const polys = polygonsOf(f.geometry);
            return {
              iso: text(p.iso_3166_2),
              adm1Code: text(p.adm1_code),
              nameEn: text(p.name_en) ?? text(p.name),
              nameZh: text(p.name_zh),
              typeEn: text(p.type_en) ?? text(p.type),
              lon: typeof p.longitude === "number" ? p.longitude : null,
              lat: typeof p.latitude === "number" ? p.latitude : null,
              polys,
            };
          });
          const neByIso = new Map(neMetaList.filter((m) => m.iso).map((m) => [m.iso.toUpperCase(), m]));
          const neByNormName = new Map(
            neMetaList.filter((m) => m.nameEn).map((m) => [normStr(m.nameEn), m]),
          );

          const gbDivs = [];
          for (const feature of gbData.features) {
            const p = feature.properties ?? {};
            const rawPolys = polygonsOf(feature.geometry);
            const polygons = rawPolys
              .map((poly) => poly.map((r) => cleanRing(r, 0)).filter(Boolean))
              .filter((poly) => poly.length > 0);
            if (!polygons.length) continue;

            const shapeName = text(p.shapeName) ?? text(p.name_en) ?? text(p.NAME_1) ?? text(p.name);
            const shapeIso = text(p.shapeISO);
            const shapeId = text(p.shapeID);

            // Match Natural Earth metadata by ISO, normalized name, or spatial center containment
            const bounds = computeBounds(polygons);
            const center = [round((bounds[0] + bounds[2]) / 2, 4), round((bounds[1] + bounds[3]) / 2, 4)];

            let neMatch =
              (shapeIso && neByIso.get(shapeIso.toUpperCase())) ||
              (shapeName && neByNormName.get(normStr(shapeName))) ||
              null;

            if (!neMatch && shapeName) {
              const target = normStr(shapeName);
              neMatch =
                neMetaList.find(
                  (m) =>
                    m.nameEn &&
                    (normStr(m.nameEn).includes(target) || target.includes(normStr(m.nameEn))),
                ) ?? null;
            }
            if (!neMatch) {
              neMatch =
                neMetaList.find(
                  (m) =>
                    m.lon !== null &&
                    m.lat !== null &&
                    pointInPolygons(m.lon, m.lat, polygons),
                ) ?? null;
            }

            const nameEn = shapeName ?? neMatch?.nameEn;
            if (!nameEn) continue;

            seq += 1;
            const iso = shapeIso ?? neMatch?.iso;
            const id = iso ?? shapeId ?? neMatch?.adm1Code ?? `${countryId}-${seq}`;
            const typeEn = neMatch?.typeEn ?? text(p.shapeType) ?? "Admin-1";

            gbDivs.push({
              id,
              iso,
              nameEn,
              nameZh: neMatch?.nameZh,
              typeEn: typeEn === "ADM1" ? undefined : typeEn,
              typeZh: typeEn && adminTypeZh[typeEn] ? adminTypeZh[typeEn] : undefined,
              seatType: "none",
              center,
              bounds,
              rawPolys: polygons,
              polygons,
              cities: [],
            });
          }

          if (gbDivs.length > 0) {
            for (const d of gbDivs) addDivision(countryId, d);
            usedGeoBoundaries = true;
            boundarySourceByCountry.set(countryId, "geoboundaries");
            geoBoundariesReplacedCountries.push(countryId);
          } else {
            fallbackReason = "geoboundaries_zero_valid_polygons";
          }
        } else {
          fallbackReason = "geoboundaries_empty_feature_collection";
        }
      } catch (err) {
        fallbackReason = `geoboundaries_parse_error:${err.message}`;
      }
    } else {
      const fetchEntry = fetchEntryByCountry.get(countryId);
      fallbackReason = fetchEntry?.status ?? "geoboundaries_not_cached";
    }

    if (!usedGeoBoundaries) {
      geoBoundariesFallbackCountries.push({
        countryId,
        nameEn: country.nameEn ?? countryId,
        reason: fallbackReason,
        hasNaturalEarthFallback: neFeatures.length > 0,
      });

      if (neFeatures.length > 0) {
        boundarySourceByCountry.set(countryId, "natural_earth");
        for (const feature of neFeatures) {
          const p = feature.properties;
          const nameEn = text(p.name_en) ?? text(p.name);
          if (!nameEn) continue;

          const rawPolys = polygonsOf(feature.geometry);
          if (!rawPolys.length) continue;

          const areas = rawPolys.map((poly) => ringArea(poly[0]));
          const maxArea = Math.max(0, ...areas);
          const tol = maxArea < 0.3 ? 0.006 : maxArea < 4 ? 0.012 : 0.022;
          const polygons = rawPolys
            .filter((_, idx) => areas[idx] >= maxArea * 0.001 || areas[idx] >= 0.005)
            .map((poly) => poly.map((r) => cleanRing(r, tol)).filter(Boolean))
            .filter((poly) => poly.length > 0);
          if (!polygons.length) {
            const fb = rawPolys
              .map((poly) => poly.map((r) => cleanRing(r, 0)).filter(Boolean))
              .filter((p2) => p2.length > 0);
            if (!fb.length) continue;
            polygons.push(...fb);
          }

          seq += 1;
          const id = text(p.iso_3166_2) ?? text(p.adm1_code) ?? `${countryId}-${seq}`;
          const bounds = computeBounds(polygons);
          const center =
            typeof p.longitude === "number" && typeof p.latitude === "number"
              ? [round(p.longitude, 4), round(p.latitude, 4)]
              : [round((bounds[0] + bounds[2]) / 2, 4), round((bounds[1] + bounds[3]) / 2, 4)];
          const typeEn = text(p.type_en) ?? text(p.type);

          addDivision(countryId, {
            id,
            iso: text(p.iso_3166_2),
            nameEn,
            nameZh: text(p.name_zh),
            typeEn,
            typeZh: typeEn ? adminTypeZh[typeEn] : undefined,
            seatType: "none",
            center,
            bounds,
            rawPolys,
            polygons,
            cities: [],
          });
        }
      }
    }
  }

  // ------------------------------------------------------------------ 4. Assign populated places with provenance
  const countryLevelCapitalDrop = {
    MMR: ["Rangoon", "Yangon"],
    ZAF: ["Johannesburg"],
    CHN: ["Taipei", "Hong Kong", "Macau", "Macao"],
  };

  let assignedCount = 0;
  const assignCounts = { geometry: 0, admin_name: 0, nearest_center: 0, manual: 0 };
  const unmappedCountryCodes = new Set();
  let unmappedCountryPlaces = 0;
  let unassignedDivisionPlaces = 0;
  const dedupedSameName = [];
  const nonGeometryAssignments = [];

  for (const feature of placesSrc.features) {
    const p = feature.properties;
    const rawAdm0 = p.ADM0_A3;
    const mappedCountry = mergeCountryMap[rawAdm0] ?? rawAdm0;
    const countryId = validCountryIds.has(mappedCountry) ? mappedCountry : iso2ToCountryId.get(text(p.ISO_A2));
    if (!countryId) {
      unmappedCountryPlaces += 1;
      if (rawAdm0) unmappedCountryCodes.add(rawAdm0);
      continue;
    }

    const divs = divisionsByCountry.get(countryId);
    if (!divs || !divs.length) {
      unassignedDivisionPlaces += 1;
      continue;
    }

    const lon = round(p.LONGITUDE, 4);
    const lat = round(p.LATITUDE, 4);
    const nameEn = text(p.NAME_EN) ?? text(p.NAME);
    if (!nameEn) continue;
    const sourceId = p.NE_ID !== undefined && p.NE_ID !== null ? String(p.NE_ID) : `${countryId}:${normStr(nameEn)}`;

    const cnFix = countryId === "CHN" ? chinaCityFixes[p.NAME] ?? chinaCityFixes[nameEn] : undefined;

    let matched = null;
    let assignMethod = null;

    // Step A: Manual division override
    if (cnFix?.forceDivision) {
      matched = divs.find((d) => d.id === cnFix.forceDivision) ?? null;
      if (matched) assignMethod = "manual";
    }

    // Step B: Exact Point-in-Polygon against high-res division polygons
    if (!matched) {
      for (const d of divs) {
        const [w, s, e, n] = d.bounds;
        const lonInBox = (lon >= w - 0.5 && lon <= e + 0.5) || (lon + 360 >= w - 0.5 && lon + 360 <= e + 0.5);
        if (!lonInBox || lat < s - 0.5 || lat > n + 0.5) continue;
        if (pointInPolygons(lon, lat, d.rawPolys)) {
          matched = d;
          assignMethod = "geometry";
          break;
        }
      }
    }

    // Step C: Fallback to ADM1NAME string match (for coastal points slightly outside polygons)
    if (!matched && p.ADM1NAME) {
      const target = normStr(p.ADM1NAME);
      if (target) {
        matched =
          divs.find(
            (d) =>
              normStr(d.nameEn) === target ||
              (d.nameZh && normStr(d.nameZh) === target) ||
              normStr(d.nameEn).includes(target) ||
              target.includes(normStr(d.nameEn)),
          ) ?? null;
        if (matched) assignMethod = "admin_name";
      }
    }

    // Step D: Fallback to nearest division center within 1.5 degrees
    if (!matched) {
      let bestDist = 2.25; // 1.5^2
      for (const d of divs) {
        const dx = lon - d.center[0];
        const dy = lat - d.center[1];
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDist) {
          bestDist = distSq;
          matched = d;
        }
      }
      if (matched) assignMethod = "nearest_center";
    }

    if (!matched || !assignMethod) {
      unassignedDivisionPlaces += 1;
      continue;
    }

    const wasMergedTerritory = Boolean(mergeCountryMap[rawAdm0]);
    const isCountryCap =
      !wasMergedTerritory &&
      p.FEATURECLA === "Admin-0 capital" &&
      p.ADM0CAP === 1 &&
      !countryLevelCapitalDrop[countryId]?.includes(p.NAME);

    let isAdmin1Cap =
      !isCountryCap &&
      (p.FEATURECLA === "Admin-1 capital" ||
        p.FEATURECLA === "Admin-1 region capital" ||
        (wasMergedTerritory &&
          (p.FEATURECLA === "Admin-0 capital" || p.FEATURECLA === "Admin-0 region capital")));

    // Enforce normalized alias + stable ID seat matching for China's 34 divisions
    if (countryId === "CHN" && !isCountryCap) {
      isAdmin1Cap = matchesChinaSeat(matched.id, p, nameEn);
    }

    // Deduplicate same city name inside a division
    if (matched.cities.some((c) => normStr(c.nameEn) === normStr(nameEn))) {
      dedupedSameName.push({
        countryId,
        divisionId: matched.id,
        nameEn,
        sourceId,
      });
      continue;
    }

    const citySeatType = isCountryCap
      ? "capital"
      : isAdmin1Cap
        ? countryId === "CHN"
          ? matched.seatType
          : undefined
        : undefined;

    matched.cities.push({
      sourceId,
      assignMethod,
      nameEn,
      nameZh: cnFix?.nameZh ?? text(p.NAME_ZH),
      lon,
      lat,
      capital: isCountryCap ? "country" : isAdmin1Cap ? "admin1" : undefined,
      seatType: citySeatType,
      pop: typeof p.POP_MAX === "number" && p.POP_MAX > 0 ? p.POP_MAX : undefined,
      rank: typeof p.RANK_MAX === "number" ? p.RANK_MAX : 0,
    });

    assignCounts[assignMethod] += 1;
    assignedCount += 1;
    if (assignMethod !== "geometry") {
      nonGeometryAssignments.push({
        countryId,
        divisionId: matched.id,
        nameEn,
        sourceId,
        assignMethod,
        adm1Name: text(p.ADM1NAME) ?? null,
      });
    }
  }

  // Finalize seatType on non-China divisions and cities
  for (const [countryId, divs] of divisionsByCountry.entries()) {
    if (countryId === "CHN") continue;
    for (const d of divs) {
      d.seatType = inferNonChinaSeatType(d);
      for (const c of d.cities) {
        if (c.capital === "country") c.seatType = "capital";
        else if (c.capital === "admin1") c.seatType = d.seatType === "capital" ? "provincial_capital" : d.seatType;
      }
    }
  }

  // ------------------------------------------------------------------ 5. Write staged shards atomically
  const stagingDir = createStagingDir("admin1");
  const stagedAdminDir = join(stagingDir, "admin1");
  mkdirSync(stagedAdminDir, { recursive: true });

  const manifest = {};
  let totalDivisions = 0;

  try {
    for (const [countryId, divs] of divisionsByCountry.entries()) {
      if (!divs.length) continue;

      const seenIds = new Set();
      const cleanDivs = [];
      for (const d of divs) {
        let uid = d.id;
        let suffix = 2;
        while (seenIds.has(uid)) {
          uid = `${d.id}-${suffix}`;
          suffix += 1;
        }
        seenIds.add(uid);
        d.id = uid;

        d.cities.sort((a, b) => {
          const capScore = (c) => (c.capital === "country" ? 3 : c.capital === "admin1" ? 2 : 1);
          return capScore(b) - capScore(a) || (b.pop ?? 0) - (a.pop ?? 0) || b.rank - a.rank;
        });

        cleanDivs.push(d);
      }

      if (countryId !== "CHN") {
        cleanDivs.sort((a, b) => a.nameEn.localeCompare(b.nameEn));
      }

      const geojson = {
        type: "FeatureCollection",
        features: cleanDivs.map((d) => ({
          type: "Feature",
          id: d.id,
          properties: {
            id: d.id,
            name_en: d.nameEn,
            name_zh: d.nameZh ?? d.nameEn,
            country: countryId,
          },
          geometry:
            d.polygons.length === 1
              ? { type: "Polygon", coordinates: d.polygons[0] }
              : { type: "MultiPolygon", coordinates: d.polygons },
        })),
      };

      const bSource = boundarySourceByCountry.get(countryId);
      const sourceLabel =
        bSource === "datav_wgs84"
          ? "Alibaba DataV.GeoAtlas (GCJ-02 -> WGS84) & Natural Earth 1:10m Populated Places"
          : bSource === "geoboundaries"
            ? "geoBoundaries gbOpen ADM1 (CC BY 4.0) & Natural Earth 1:10m Populated Places"
            : "Natural Earth 1:10m Admin-1 States/Provinces & Populated Places";

      const jsonIndex = {
        countryId,
        source: sourceLabel,
        boundarySource: bSource,
        divisions: cleanDivs.map((d) => {
          const sLabels = seatTypeLabels[d.seatType] ?? seatTypeLabels.none;
          return {
            id: d.id,
            iso: d.iso,
            nameEn: d.nameEn,
            nameZh: d.nameZh,
            typeEn: d.typeEn,
            typeZh: d.typeZh,
            seatType: d.seatType,
            seatLabelEn: sLabels.en,
            seatLabelZh: sLabels.zh,
            center: d.center,
            bounds: d.bounds,
            cities: d.cities.map(({ sourceId, assignMethod, nameEn, nameZh, lon, lat, capital, seatType, pop }) => ({
              sourceId,
              assignMethod,
              nameEn,
              ...(nameZh ? { nameZh } : {}),
              lon,
              lat,
              ...(capital ? { capital } : {}),
              ...(seatType ? { seatType } : {}),
              ...(pop ? { pop } : {}),
            })),
          };
        }),
      };

      writeFileSync(join(stagedAdminDir, `${countryId}.geojson`), JSON.stringify(geojson));
      writeFileSync(join(stagedAdminDir, `${countryId}.json`), JSON.stringify(jsonIndex));

      manifest[countryId] = cleanDivs.length;
      totalDivisions += cleanDivs.length;
    }

    writeFileSync(join(stagedAdminDir, "_manifest.json"), JSON.stringify(manifest));

    // Build audit JSON
    const buildAudit = {
      generatedAt: new Date().toISOString(),
      places: {
        upstreamTotal: placesSrc.features.length,
        assignedTotal: assignedCount,
        byAssignMethod: assignCounts,
        unmappedCountryCount: unmappedCountryCodes.size,
        unmappedCountryCodes: [...unmappedCountryCodes].sort(),
        unmappedCountryPlaces,
        unassignedDivisionPlaces,
        dedupedSameNameCount: dedupedSameName.length,
        dedupedSameName,
        nonGeometryAssignmentsCount: nonGeometryAssignments.length,
        nonGeometryAssignments,
      },
      boundaries: {
        totalAdmin1Shards: Object.keys(manifest).length,
        totalDivisions,
        geoBoundariesReplacedCount: geoBoundariesReplacedCountries.length,
        geoBoundariesReplacedCountries: geoBoundariesReplacedCountries.sort(),
        geoBoundariesFallbackCount: geoBoundariesFallbackCountries.length,
        geoBoundariesFallbackCountries,
        chinaDatumTransform: {
          source: "Alibaba DataV.GeoAtlas",
          from: "GCJ-02",
          to: "WGS84",
          divisionsCount: divisionsByCountry.get("CHN")?.length ?? 0,
          beijingCenterShiftMeters: chinaSampleShiftMeters,
        },
        geoBoundariesSizeStats: fetchAudit
          ? {
              totalRawBytes: fetchAudit.totalRawBytes,
              totalSimplifiedBytes: fetchAudit.totalSimplifiedBytes,
              compressionRatio: fetchAudit.compressionRatio,
            }
          : null,
      },
    };
    writeFileSync(join(stagedAdminDir, "_build-audit.json"), JSON.stringify(buildAudit, null, 2) + "\n");

    // ------------------------------------------------------------------ 6. Build global search index
    const countryTuples = countriesIdx.countries.map((c) => [
      c.id,
      c.nameEn ?? "",
      c.nameZh ?? "",
      c.label[0],
      c.label[1],
      c.iso2 ?? "",
    ]);

    const divisionTuples = [];
    const cityTuples = [];

    for (const [countryId, divs] of divisionsByCountry.entries()) {
      for (const d of divs) {
        divisionTuples.push([
          d.id,
          countryId,
          d.nameEn,
          d.nameZh ?? "",
          d.center[0],
          d.center[1],
        ]);
        for (const city of d.cities) {
          cityTuples.push([
            countryId,
            d.id,
            city.nameEn,
            city.nameZh ?? "",
            city.lon,
            city.lat,
            city.capital === "country" ? 3 : city.capital === "admin1" ? 2 : city.pop && city.pop > 500_000 ? 1 : 0,
          ]);
        }
      }
    }

    const stagedSearchPath = join(stagingDir, "search-index.json");
    writeFileSync(
      stagedSearchPath,
      JSON.stringify({ c: countryTuples, d: divisionTuples, p: cityTuples }),
    );

    // Atomically swap admin1 directory and search-index.json
    atomicSwapDirectory(stagedAdminDir, outDir);
    atomicMoveFile(stagedSearchPath, join(DATA_DIR, "search-index.json"));

    console.log(
      `Built Admin-1 shards for ${Object.keys(manifest).length} countries (${geoBoundariesReplacedCountries.length} geoBoundaries, ${geoBoundariesFallbackCountries.length} fallback, CHN DataV WGS84 shift=${chinaSampleShiftMeters}m), ${totalDivisions} divisions, ${assignedCount}/${placesSrc.features.length} cities assigned (geometry=${assignCounts.geometry}, admin_name=${assignCounts.admin_name}, nearest_center=${assignCounts.nearest_center}, manual=${assignCounts.manual}).`,
    );
    console.log(
      `Built global search index: ${countryTuples.length} countries, ${divisionTuples.length} divisions, ${cityTuples.length} cities.`,
    );
  } finally {
    cleanupStagingDir(stagingDir);
  }

  writeDataManifest();
}

main().catch((err) => {
  console.error("build-admin failed:", err);
  process.exit(1);
});
