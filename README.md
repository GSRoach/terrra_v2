# TERRA — The Living Atlas of Our World

TERRA is an interactive 3D digital Earth platform built with **Next.js (App Router, Static Export)**, **React 19**, **MapLibre GL JS**, and open geographic datasets.

> "Let everyone explore the world, understand the world, and leave their own records for the world."

## Features

- **3D Globe & Vector Atlas Fallback**: MapLibre GL JS native WebGL globe projection with **Esri World Imagery** (256×256 px native raster tiles; effective resolution varies by region). When external imagery fails (after 5 tile errors), TERRA automatically falls back to its local vector atlas with a bilingual status notice and clickable map attribution entry.
- **UTC Solar Day/Night Shading**: Estimates the subsolar point from current UTC time and shades the day/night terminator using the sphere surface-normal and light-vector dot product (`N·L`, cosine of solar zenith angle / sine of solar altitude), with gradient approximations for the twilight band and atmospheric limb glow.
- **244 Countries & Territories**:
  - Country boundaries derived from **Natural Earth 1:10M (China POV)** with tiered Douglas-Peucker simplification (244 entities; 193 with capital records; 240 flag index references across 235 unique SVGs, with 238 SVG files in `public/flags/`).
  - **241 First-Level Administrative (Admin-1) Shards** (3,554 divisions and 7,276 assigned populated places out of 7,342 upstream Natural Earth records):
    - Global non-China divisions upgraded to **geoBoundaries gbOpen ADM1 (CC BY 4.0)** with topology-preserving Visvalingam simplification via `mapshaper` (186 entities replaced; 57 fallback entries, of which 54 use Natural Earth Admin-1 and 3 territories have no Admin-1 shard).
    - China's 34 provincial-level divisions use **Alibaba DataV.GeoAtlas** boundaries transformed from **GCJ-02 → WGS84** via `gcoord` and unified to `0.0001°` precision via `mapshaper`, with role-specific `seatType` labels (national capital, provincial capital, autonomous region capital, municipality seat, SAR administrative center).
- **Curated Editorial Content & Global Places Atlas**:
  - **16** curated country/territory geographic & cultural profiles.
  - **32** curated places across 8 categories (4 per category: *Natural Wonders*, *Mountains*, *Lakes & Rivers*, *Cities*, *Architecture*, *Cultural Heritage*, *Historical Sites*, *Travel Destinations*), supporting transboundary country associations (e.g., Mount Qomolangma / Everest linked to both China and Nepal) with structured source citations and review dates.
- **Local-First Personal Notes**: Visually isolated *"My Notes / 我的记录"* panel on curated places and countries stored locally in browser `localStorage` (`terra_user_notes_v1`) with create, edit, delete, and one-click JSON backup export.
- **URL State Synchronization & Bilingual UI**: Syncs `?view=...&country=...&admin1=...&place=...` with browser history and supports seamless English / 简体中文 switching.

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in a WebGL-capable browser.

## Geodata Pipeline & Integrity Gate

Static geodata under `public/data/` and `public/flags/` is built atomically via staging directories and tracked in `public/data/manifest.json` and `public/data/admin1/_build-audit.json`:

```bash
node scripts/fetch-geoboundaries.mjs
node scripts/build-data.mjs
node scripts/build-admin.mjs
npm run verify:data
```

## Production Static Export & Verification

TERRA builds as a pure static export (`output: "export"` into `out/`), copying and SHA-256 verifying the locked MapLibre worker (`public/maplibre-worker.mjs`) in `prebuild`, with Cloudflare Pages cache headers defined in `public/_headers`.

```bash
npm run verify:data
npx tsc --noEmit
npm run lint
npm run build
npm run test:e2e
# Optional: compare Esri raster tileSize 256 vs 512 at z=5 and z=12
node scripts/e2e-regression.mjs --compare-tilesize
```
