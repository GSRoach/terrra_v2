import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

export const ROOT_DIR = join(import.meta.dirname, "..", "..");
export const DATA_DIR = join(ROOT_DIR, "public", "data");
export const FLAGS_DIR = join(ROOT_DIR, "public", "flags");
export const STAGING_ROOT = join(DATA_DIR, ".staging");

export function createStagingDir(prefix = "build") {
  const stamp = `${prefix}-${Date.now()}-${process.pid}`;
  const dir = join(STAGING_ROOT, stamp);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function cleanupStagingDir(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(STAGING_ROOT) && readdirSync(STAGING_ROOT).length === 0) {
      rmSync(STAGING_ROOT, { recursive: true, force: true });
    }
  } catch {
    // Best-effort cleanup
  }
}

/**
 * Windows-safe atomic file replacement from a staged file into destination.
 */
export function atomicMoveFile(stagedFile, targetFile) {
  mkdirSync(dirname(targetFile), { recursive: true });
  try {
    renameSync(stagedFile, targetFile);
  } catch {
    const tmpTarget = `${targetFile}.tmp-${Date.now()}`;
    copyFileSync(stagedFile, tmpTarget);
    rmSync(targetFile, { force: true });
    renameSync(tmpTarget, targetFile);
    rmSync(stagedFile, { force: true });
  }
}

/**
 * Windows-safe atomic directory replacement from a staged directory into targetDir.
 */
export function atomicSwapDirectory(stagedDir, targetDir) {
  mkdirSync(dirname(targetDir), { recursive: true });
  const backupDir = `${targetDir}.bak-${Date.now()}-${process.pid}`;
  let movedOld = false;
  try {
    if (existsSync(targetDir)) {
      renameSync(targetDir, backupDir);
      movedOld = true;
    }
    renameSync(stagedDir, targetDir);
    if (movedOld) {
      rmSync(backupDir, { recursive: true, force: true });
    }
  } catch (err) {
    if (movedOld && !existsSync(targetDir) && existsSync(backupDir)) {
      try {
        renameSync(backupDir, targetDir);
      } catch {
        // Restore failed; rethrow original error
      }
    }
    throw err;
  }
}

export function sha256File(filePath) {
  const buf = readFileSync(filePath);
  return {
    sizeBytes: buf.byteLength,
    sha256: createHash("sha256").update(buf).digest("hex"),
  };
}

/**
 * Computes and atomically writes public/data/manifest.json from real files on disk.
 */
export function writeDataManifest() {
  const pkg = JSON.parse(readFileSync(join(ROOT_DIR, "package.json"), "utf8"));
  const countriesIndexPath = join(DATA_DIR, "countries-index.json");
  const citiesPath = join(DATA_DIR, "cities.geojson");
  const adminManifestPath = join(DATA_DIR, "admin1", "_manifest.json");
  const adminAuditPath = join(DATA_DIR, "admin1", "_build-audit.json");
  const searchIndexPath = join(DATA_DIR, "search-index.json");

  const countriesData = existsSync(countriesIndexPath)
    ? JSON.parse(readFileSync(countriesIndexPath, "utf8"))
    : { countries: [] };
  const countries = countriesData.countries ?? [];

  const citiesData = existsSync(citiesPath)
    ? JSON.parse(readFileSync(citiesPath, "utf8"))
    : { features: [] };

  const adminManifest = existsSync(adminManifestPath)
    ? JSON.parse(readFileSync(adminManifestPath, "utf8"))
    : {};

  const adminAudit = existsSync(adminAuditPath)
    ? JSON.parse(readFileSync(adminAuditPath, "utf8"))
    : null;

  const searchData = existsSync(searchIndexPath)
    ? JSON.parse(readFileSync(searchIndexPath, "utf8"))
    : { c: [], d: [], p: [] };

  const referencedFlags = countries.map((c) => c.flag).filter(Boolean);
  const uniqueFlags = new Set(referencedFlags);
  const flagFiles = existsSync(FLAGS_DIR)
    ? readdirSync(FLAGS_DIR).filter((f) => f.endsWith(".svg"))
    : [];

  const coreRelativePaths = [
    "countries-index.json",
    "countries-50m.geojson",
    "cities.geojson",
    "search-index.json",
    "admin1/_manifest.json",
    "admin1/_build-audit.json",
    "admin1/CHN.json",
    "admin1/CHN.geojson",
  ];

  const files = {};
  for (const rel of coreRelativePaths) {
    const abs = join(DATA_DIR, rel);
    if (existsSync(abs) && statSync(abs).isFile()) {
      files[rel] = sha256File(abs);
    }
  }

  const admin1ShardIds = Object.keys(adminManifest);
  const admin1DivisionsTotal = Object.values(adminManifest).reduce((sum, n) => sum + Number(n || 0), 0);

  const manifest = {
    version: `${pkg.version ?? "0.1.0"}-data.2`,
    generatedAt: new Date().toISOString(),
    sources: [
      {
        id: "natural-earth-admin0-chn",
        name: "Natural Earth 1:10M Admin-0 Countries (China POV)",
        license: "Public Domain",
        url: "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
        notes: "Country/territory polygons with tiered Douglas-Peucker simplification and China POV sovereignty merge (TWN/HKG/MAC into CHN).",
      },
      {
        id: "natural-earth-places",
        name: "Natural Earth 1:10M Populated Places",
        license: "Public Domain",
        url: "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
        notes: "Global capitals, major cities, and Admin-1 assigned populated places.",
      },
      {
        id: "geoboundaries-gbopen-adm1",
        name: "geoBoundaries gbOpen ADM1",
        license: "CC BY 4.0",
        url: "https://www.geoboundaries.org/",
        notes: "High-precision global Admin-1 boundaries (WGS84), topology-preserving Visvalingam simplification via mapshaper.",
      },
      {
        id: "datav-geoatlas-china",
        name: "阿里云 DataV.GeoAtlas 中国省级行政区划边界",
        license: "Public GeoAtlas Reference",
        url: "https://datav.aliyun.com/portal/school/atlas/area_selector",
        notes: "34 provincial-level divisions of China, transformed from GCJ-02 to WGS84 via gcoord and unified to 0.0001° precision via mapshaper.",
      },
      {
        id: "natural-earth-admin1-fallback",
        name: "Natural Earth 1:10M Admin-1 States & Provinces (Fallback & Metadata)",
        license: "Public Domain",
        url: "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/",
        notes: "Used for bilingual metadata enrichment and automatic fallback where geoBoundaries gbOpen ADM1 is unavailable.",
      },
      {
        id: "flag-icons",
        name: "flag-icons 7.x",
        license: "MIT",
        url: "https://github.com/lipis/flag-icons",
        notes: "4:3 SVG country & territory flags.",
      },
    ],
    counts: {
      countries: countries.length,
      countriesWithCapital: countries.filter((c) => (c.capitals?.length ?? 0) > 0).length,
      admin1Shards: admin1ShardIds.length,
      admin1Divisions: admin1DivisionsTotal,
      admin1Places: adminAudit?.places?.assignedTotal ?? searchData.p?.length ?? 0,
      upstreamPlaces: adminAudit?.places?.upstreamTotal ?? null,
      globalCities: citiesData.features?.length ?? 0,
      flagsReferenced: referencedFlags.length,
      flagsUniqueReferenced: uniqueFlags.size,
      flagsDirectoryFiles: flagFiles.length,
      geoBoundariesReplaced: adminAudit?.boundaries?.geoBoundariesReplacedCount ?? 0,
      geoBoundariesFallback: adminAudit?.boundaries?.geoBoundariesFallbackCount ?? 0,
    },
    files,
  };

  const stagingDir = createStagingDir("manifest");
  try {
    const stagedManifest = join(stagingDir, "manifest.json");
    writeFileSync(stagedManifest, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    atomicMoveFile(stagedManifest, join(DATA_DIR, "manifest.json"));
  } finally {
    cleanupStagingDir(stagingDir);
  }
  return manifest;
}
