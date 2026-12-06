// Computes the real-time subsolar point and multi-band atmospheric twilight
// polygons using exact spherical trigonometry around the antisolar point.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export type SubsolarPoint = {
  lon: number;
  lat: number;
};

function julianDay(date: Date): number {
  return date.getTime() / 86_400_000 + 2440587.5;
}

function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function getSubsolarPoint(date: Date = new Date()): SubsolarPoint {
  const jd = julianDay(date);
  const n = jd - 2451545.0;

  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;

  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const epsilon = (23.439 - 0.0000004 * n) * RAD;

  const sinDec = Math.sin(epsilon) * Math.sin(lambda);
  const dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));
  const ra = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
  const gmstDeg = (280.46061837 + 360.98564736629 * n) % 360;

  return {
    lon: normalizeLon(ra * DEG - gmstDeg),
    lat: dec * DEG,
  };
}

/**
 * Generates an exact spherical cap polygon centered on the antisolar point
 * with angular radius `radiusDeg` (90 deg = geometric terminator).
 */
function buildAntisolarCap(sun: SubsolarPoint, radiusDeg: number): [number, number][] {
  const antiLat = -sun.lat;
  const antiLon = normalizeLon(sun.lon + 180);
  const lat0 = antiLat * RAD;
  const alpha = radiusDeg * RAD;
  const steps = 144;

  const rawPoints: [number, number][] = [];
  for (let i = 0; i < steps; i += 1) {
    const bearing = (i / steps) * 2 * Math.PI;
    const sinLat = Math.sin(lat0) * Math.cos(alpha) + Math.cos(lat0) * Math.sin(alpha) * Math.cos(bearing);
    const lat = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const dLon = Math.atan2(
      Math.sin(bearing) * Math.sin(alpha) * Math.cos(lat0),
      Math.cos(alpha) - Math.sin(lat0) * Math.sin(lat),
    );
    rawPoints.push([antiLon + dLon * DEG, Math.max(-89.9, Math.min(89.9, lat * DEG))]);
  }

  const containsPole = 90 - Math.abs(antiLat) < radiusDeg;
  if (!containsPole) {
    rawPoints.push(rawPoints[0]);
    return rawPoints;
  }

  // Cap encloses a pole: normalize longitudes to [-180, 180], sort west->east,
  // and close over the night pole cleanly without antimeridian artifacts.
  const poleLat = antiLat >= 0 ? 89.95 : -89.95;
  const sorted = rawPoints
    .map(([lon, lat]): [number, number] => [normalizeLon(lon), lat])
    .sort((a, b) => a[0] - b[0]);

  const edgeLat = (sorted[0][1] + sorted[sorted.length - 1][1]) / 2;
  const ring: [number, number][] = [
    [-180, edgeLat],
    ...sorted,
    [180, edgeLat],
    [180, poleLat],
    [-180, poleLat],
    [-180, edgeLat],
  ];
  return ring;
}

/**
 * Generates 5 concentric twilight/night bands for a smooth, physically-based
 * atmospheric day/night transition.
 */
export function buildNightTerminatorGeoJSON(date: Date = new Date()) {
  const sun = getSubsolarPoint(date);
  const bands = [
    { radius: 92.0, opacity: 0.08 }, // Civil twilight onset
    { radius: 89.0, opacity: 0.10 }, // Geometric terminator / civil-nautical
    { radius: 85.5, opacity: 0.12 }, // Nautical twilight
    { radius: 81.5, opacity: 0.14 }, // Astronomical twilight
    { radius: 76.0, opacity: 0.18 }, // Deep night core
  ];

  return {
    type: "FeatureCollection" as const,
    features: bands.map((band, index) => ({
      type: "Feature" as const,
      id: index,
      properties: {
        opacity: band.opacity,
        subsolarLon: sun.lon,
        subsolarLat: sun.lat,
      },
      geometry: {
        type: "Polygon" as const,
        coordinates: [buildAntisolarCap(sun, band.radius)],
      },
    })),
  };
}
