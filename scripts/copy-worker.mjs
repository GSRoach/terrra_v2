// Copies the locked MapLibre GL JS Web Worker into public/maplibre-worker.mjs
// and verifies SHA-256 byte-for-byte integrity for static export compatibility.
//
// Usage: node scripts/copy-worker.mjs

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const SRC = join(ROOT, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const DEST = join(ROOT, "public", "maplibre-worker.mjs");

function sha256(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

if (!existsSync(SRC)) {
  console.error(`Missing MapLibre worker source: ${SRC}`);
  process.exit(1);
}

mkdirSync(dirname(DEST), { recursive: true });
const srcHash = sha256(SRC);

if (!existsSync(DEST) || sha256(DEST) !== srcHash) {
  copyFileSync(SRC, DEST);
}

const destHash = sha256(DEST);
if (srcHash !== destHash) {
  console.error(`SHA-256 mismatch after copying maplibre-worker.mjs (${srcHash} !== ${destHash})`);
  process.exit(1);
}

console.log(`Synced public/maplibre-worker.mjs (sha256=${destHash.slice(0, 16)}...)`);
